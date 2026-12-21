import Dexie, { type Table } from 'dexie';
import {
	activityEntry,
	activeSeconds,
	hasEffort,
	verificationEligible,
	type ActivitySnapshot
} from './lifecycle.ts';
import {
	dayOffset,
	localDay,
	monday,
	meets,
	progress,
	validMoment,
	type Goal,
	type Plan
} from './goals.ts';
import { goalChange } from './goal-edit.ts';
import { simulateHistory } from './goal-preview.ts';
import { scenario, storageKey } from './scenarios.ts';

const preference = storageKey('alez.saveWorkouts');
export function recording() {
	try {
		const value = localStorage.getItem(preference);
		return value === null ? !!scenario && scenario !== 'first' : value === 'on';
	} catch {
		return false;
	}
}
export async function setRecording(enabled: boolean) {
	if (enabled) return withConsent(true, () => Promise.resolve(true));
	localStorage.setItem(preference, 'off');
	await db.transaction('rw', db.coverage, db.drafts, async () => {
		await db.drafts.clear();
		await db.coverage.put({ at: Date.now(), enabled: false });
	});
}

type Created = { createdAt: Date; updatedAt?: Date };
type Template = Created & {
	name?: string;
	targetRounds?: number;
	targetDuration?: number;
	restDuration?: number;
	targetQuality?: number;
	muscleGroupsIncluded?: string[];
	muscleGroupsExcluded?: string[];
	exercisesIncluded?: string[];
	exercisesExcluded?: string[];
	defaultStepTargetRepetitions?: number;
	defaultStepTargetDuration?: number;
	defaultStepTargetQuality?: number;
	isVisible: boolean;
};
type StepTemplate = Created & {
	workoutTemplateId: number;
	order: number;
	exercise?: string;
	muscleGroup?: string;
	targetRepetitions?: number;
	targetDuration?: number;
	targetQuality?: number;
};
type Timing = {
	start: Date;
	end: Date;
	duration: number;
	activeExerciseTime: number;
	quality?: number;
};
export type Effort = 'too-easy' | 'just-right' | 'too-hard';
type Workout = Timing & {
	completedRounds?: number;
	completedSteps?: Pick<Step, 'exercise' | 'duration' | 'round' | 'repetitions' | 'quality'>[];
	exercises?: number;
	effort?: Effort;
	id?: number;
	sessionId?: string;
	verificationEligible?: boolean;
	workoutTemplateId: number;
	status: 'completed' | 'aborted';
};
type Step = Timing & {
	workoutId: number;
	workoutStepTemplateId?: number;
	exercise: string;
	model?: string;
	source?: ActivitySnapshot['results'][number]['source'];
	round: number;
	order: number;
	status: 'completed' | 'skipped' | 'aborted';
	repetitions?: number;
};

// Dexie opens lazily, on the first explicit read or write.
const db = new Dexie(storageKey('alez')) as Dexie & {
	workoutTemplates: Table<Template, number>;
	workoutStepTemplates: Table<StepTemplate, number>;
	workouts: Table<Workout, number>;
	workoutSteps: Table<Step, number>;
	goals: Table<Goal, string>;
	plans: Table<Plan, string>;
	coverage: Table<{ at: number; enabled: boolean }, number>;
	drafts: Table<{ sessionId: string; state: unknown }, string>;
};
db.version(1).stores({
	workoutTemplates: '++id',
	workoutStepTemplates: '++id, workoutTemplateId',
	workouts: '++id, workoutTemplateId, start',
	workoutSteps: '++id, workoutId, workoutStepTemplateId',
	goals: 'start'
});
db.version(2).stores({ plans: 'goal', coverage: 'at' });
// Old rows lack sessionId and therefore don't participate in the unique index.
db.version(3).stores({
	workouts: '++id, workoutTemplateId, start, &sessionId',
	drafts: 'sessionId'
});

// Populate runs only when creating a fresh sandbox. Deleting its records does
// not silently re-create them on the next visit.
const seed = scenario;
if (seed)
	db.on('populate', async () => {
		const sample = simulateHistory(localDay(new Date()), seed);
		await db.goals.bulkPut(sample.goals);
		await db.workouts.bulkPut(sample.workouts);
		await db.coverage.bulkPut(sample.coverage);
	});

export async function clearLocalData() {
	const tables = db.tables;
	await db.transaction('rw', tables, async () => {
		await Promise.all(tables.map((table) => table.clear()));
	});
}

export async function saveDraft<T>(sessionId: string, state: T) {
	if (!recording() || !sessionId) return false;
	const draft = structuredClone({ sessionId, state });
	return db.transaction('rw', db.drafts, db.workouts, async () => {
		if ((await db.workouts.get({ sessionId })) || !recording()) return false;
		await db.drafts.clear();
		await db.drafts.put(draft);
		return true;
	});
}

export async function loadDraft<T>() {
	if (!recording()) return;
	const draft = await db.drafts.toCollection().first();
	if (draft && recording()) return { sessionId: draft.sessionId, state: draft.state as T };
}

export function discardDraft(sessionId: string) {
	return db.drafts.delete(sessionId);
}

export async function savePlan(plan: Plan) {
	await db.transaction('rw', db.goals, db.plans, async () => {
		const goal = await db.goals.get(plan.goal);
		const now = new Date();
		const current = goal && progress(goal, [], localDay(now))[0];
		if (
			!current ||
			current.start !== plan.period ||
			!validMoment(plan.day, plan.time, now, current.effectiveEnd)
		)
			throw new Error('invalid-plan');
		await db.plans.clear();
		await db.plans.put(plan);
	});
}

export function removePlan(plan: Plan) {
	return db.plans
		.where('goal')
		.equals(plan.goal)
		.and((p) => p.day === plan.day && p.time === plan.time && p.cue === plan.cue)
		.delete();
}

export function saveWorkout(...args: Parameters<typeof storeWorkout>) {
	if (!recording()) return Promise.resolve(false);
	return db.transaction('rw', db.tables, () => recording() && storeWorkout(...args));
}

export function updateEffort(sessionId: string, effort?: Effort) {
	return db.workouts.where('sessionId').equals(sessionId).modify({ effort });
}

async function storeWorkout(
	snapshot: ActivitySnapshot,
	origin: number,
	startClock: number,
	endClock: number,
	model: string,
	effort?: Effort
) {
	const { workout: plan, results, sessionId, isCompleted } = snapshot;
	if (!hasEffort(snapshot)) {
		if (sessionId) await discardDraft(sessionId);
		return false;
	}
	const date = (seconds: number) => new Date(origin + seconds * 1000);
	const createdAt = date(startClock);
	const { exercises, ...entry } = activityEntry(snapshot, createdAt);
	const { workoutTemplates, workoutStepTemplates, workouts, workoutSteps } = db;
	return db.transaction(
		'rw',
		[workoutTemplates, workoutStepTemplates, workouts, workoutSteps, db.plans, db.goals, db.drafts],
		async () => {
			if (sessionId && (await workouts.get({ sessionId }))) return false;
			if (sessionId) await db.drafts.delete(sessionId);
			const workoutTemplateId = await workoutTemplates.add({
				createdAt,
				isVisible: true,
				restDuration: plan.rest,
				targetRounds: !plan.repeat ? 1 : 'rounds' in plan.repeat ? plan.repeat.rounds : undefined,
				targetDuration: plan.repeat && 'duration' in plan.repeat ? plan.repeat.duration : undefined
			});
			const ids = await workoutStepTemplates.bulkAdd(
				plan.steps.map((s, i) => ({
					workoutTemplateId,
					createdAt,
					order: i + 1,
					exercise: 'exercise' in s ? s.exercise : undefined,
					muscleGroup: 'group' in s ? s.group : undefined,
					targetRepetitions: 'reps' in s ? s.reps : undefined,
					targetDuration:
						'duration' in s ? s.duration : 'hold' in s ? s.hold : 'rest' in s ? s.rest : undefined
				})),
				{ allKeys: true }
			);
			const workout: Workout = {
				workoutTemplateId,
				completedRounds: snapshot.completedRounds,
				status: isCompleted ? 'completed' : 'aborted',
				...entry,
				...(effort && { effort }),
				sessionId,
				verificationEligible: verificationEligible(snapshot),
				end: date(endClock),
				activeExerciseTime: activeSeconds(snapshot)
			};
			const workoutId = await workouts.add(workout);
			await workoutSteps.bulkAdd(
				results.map((r): Step => ({
					workoutId,
					workoutStepTemplateId: ids[r.stepIndex],
					exercise: r.exercise,
					source: r.source,
					model: r.source && r.source !== 'camera' ? undefined : (r.model ?? model),
					round: r.round,
					order: r.stepIndex + 1,
					status: r.partial ? 'aborted' : 'completed',
					repetitions:
						(r.source && r.source !== 'camera') || ['plank', 'squat-hold'].includes(r.exercise)
							? undefined
							: r.reps,
					duration: Math.floor(r.elapsed),
					activeExerciseTime: Math.floor(r.elapsed),
					start: date(r.startedAt ?? startClock),
					end: date(r.endedAt ?? endClock),
					quality: r.source && r.source !== 'camera' ? undefined : (r.quality ?? undefined)
				}))
			);
			const pending = await db.plans.toCollection().first();
			if ((isCompleted || sessionId) && pending && localDay(createdAt) >= pending.period) {
				const goal = await db.goals.get(pending.goal);
				if (goal && meets({ ...workout, exercises }, goal)) await db.plans.delete(pending.goal);
			}
			return true;
		}
	);
}

// Validate and commit the goal, optional session and coverage together. Do not
// expose recording consent until all requested writes have succeeded.
async function withConsent(enable: boolean, write: () => Promise<boolean>) {
	let changed = false;
	try {
		return await db.transaction('rw', db.tables, async () => {
			if (!enable && !recording()) throw new Error('tracking-disabled');
			if (!(await write())) return false;
			if (!recording()) {
				if (!enable) throw new Error('tracking-disabled');
				await db.coverage.put({ at: Date.now(), enabled: true });
				localStorage.setItem(preference, 'on');
				changed = true;
			}
			return true;
		});
	} catch (error) {
		if (changed) localStorage.setItem(preference, 'off');
		throw error;
	}
}

export function enableAndSave(...args: Parameters<typeof saveWorkout>) {
	return withConsent(true, () => storeWorkout(...args));
}

export async function saveGoal(
	draft: Goal,
	editing?: Goal,
	reviewed?: string,
	consent?: { enable: boolean; include?: Parameters<typeof saveWorkout> }
) {
	return withConsent(consent?.enable ?? false, async () => {
		const change = goalChange(await db.goals.toArray(), draft, editing);
		if (!change || ((change.review || reviewed !== undefined) && reviewed !== change.token))
			return false;
		const { goal, shorten, replace } = change;
		const updatedAt = new Date();
		if (editing) {
			await db.goals.delete(editing.start);
			await db.plans.delete(editing.start);
		}
		if (replace) await db.plans.delete(goal.start);
		if (shorten) {
			const end = dayOffset(goal.start, -1);
			await db.goals.update(shorten.start, { end, updatedAt });
			const plan = await db.plans.get(shorten.start);
			if (plan && plan.day > end) await db.plans.delete(shorten.start);
		}
		await db.goals.put(editing ? { ...goal, createdAt: editing.createdAt, updatedAt } : goal);
		if (consent?.include && !(await storeWorkout(...consent.include)))
			throw new Error('session-not-saved');
		return true;
	});
}

export function deleteWorkout(id: number) {
	const { workouts, workoutSteps, workoutTemplates, workoutStepTemplates } = db;
	return db.transaction(
		'rw',
		[workouts, workoutSteps, workoutTemplates, workoutStepTemplates],
		async () => {
			const workout = await workouts.get(id);
			if (!workout) return;
			await workoutSteps.where('workoutId').equals(id).delete();
			await workouts.delete(id);
			const template = workout.workoutTemplateId;
			if (
				template &&
				(await workoutTemplates.get(template))?.isVisible === false &&
				!(await workouts.where('workoutTemplateId').equals(template).count())
			) {
				await workoutStepTemplates.where('workoutTemplateId').equals(template).delete();
				await workoutTemplates.delete(template);
			}
		}
	);
}

export function history() {
	return db.transaction(
		'r',
		[db.goals, db.plans, db.coverage, db.workouts, db.workoutSteps],
		async () => {
			const plan = await db.plans.toCollection().first();
			const coverage = await db.coverage.toArray();
			const goals = await db.goals.reverse().toArray();
			if (plan && goals.find((g) => g.start === plan.goal)?.period === 'weekly') {
				plan.period = monday(plan.day);
			}
			const results = new Map<number, NonNullable<Workout['completedSteps']>>();
			await db.workoutSteps.each(
				({ status, workoutId, exercise, duration, round, repetitions, quality }) => {
					if (status !== 'completed') return;
					const steps = results.get(workoutId) ?? [];
					steps.push({ exercise, duration, round, repetitions, quality });
					results.set(workoutId, steps);
				}
			);
			const workouts = await db.workouts
				.orderBy('start')
				.reverse()
				.filter((w) => w.status === 'completed' || !!w.sessionId)
				.toArray();
			return {
				goals,
				coverage,
				plan,
				workouts: workouts.map((w) => {
					const completedSteps = results.get(w.id!) ?? w.completedSteps;
					const rounds = new Set(completedSteps?.map((s) => s.round).filter(Number.isInteger));
					return {
						...w,
						completedSteps,
						completedRounds: w.completedRounds ?? (rounds.size || undefined),
						exercises: completedSteps?.length ?? w.exercises ?? 0
					};
				})
			};
		}
	);
}
export type HistoryData = Awaited<ReturnType<typeof history>>;
