import Dexie, { liveQuery, type Table } from 'dexie';
import {
	activityEntry,
	activeSeconds,
	hasEffort,
	verificationEligible,
	type ActivitySnapshot
} from './lifecycle.ts';
import { dayOffset, localDay, type Goal } from './goals.ts';
import { localPlan, type Scheduled } from './planning.ts';
import { goalChange } from './goal-edit.ts';
import { simulateHistory } from './goal-preview.ts';
import { scenario, storageKey } from './scenarios.ts';
import type { Participation } from './evidence.ts';
import { recapFacts } from './recap.ts';
import { routineKey } from './intent.ts';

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
	intent?: ActivitySnapshot['intent'];
	participation?: Participation;
	preciseDuration?: number;
	completedRoutine?: string;
	pauses?: number;
	refusedCamera?: boolean;
	extended?: boolean;
	shortened?: boolean;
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
	scheduled: Table<Scheduled, string>;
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
// Additive migration: retain legacy goal reminders in `plans`. They have no
// executable snapshot or known time zone, so never synthesize appointments.
db.version(4).stores({ scheduled: 'id, scheduledAt, status, workoutId' });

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
	const { clearRecommendations, setDraft } = await import('./today.js');
	const { clearAcknowledgements } = await import('./activity.js');
	const { clearReviews } = await import('./goal-review.js');
	const tables = db.tables;
	await db.transaction('rw', tables, async () => {
		await Promise.all(tables.map((table) => table.clear()));
	});
	clearAcknowledgements();
	setDraft();
	const cleared = clearRecommendations();
	clearReviews();
	if (!cleared) throw new Error('preferences-unavailable');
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

export const openPlans = liveQuery(() => db.scheduled.where('status').equals('planned').toArray());
export const getPlan = (id: string) => db.scheduled.get(id);

export async function savePlan(plan: Scheduled) {
	if (!(plan.scheduledAt > new Date()) || plan.status !== 'planned')
		throw new Error('invalid-plan');
	await db.scheduled.add(plan);
}

async function changePlan(plan: Scheduled, fields: Partial<Omit<Scheduled, 'routine' | 'id'>>) {
	const count = await db.scheduled
		.where('id')
		.equals(plan.id)
		.and((p) => p.status === 'planned' && p.scheduledAt.getTime() === plan.scheduledAt.getTime())
		.modify({ ...fields, updatedAt: new Date() });
	if (!count) throw new Error('stale-plan');
}

export async function reschedulePlan(plan: Scheduled, scheduledAt: Date, cue = plan.cue) {
	if (!(scheduledAt > new Date())) throw new Error('invalid-plan');
	await changePlan(plan, {
		scheduledAt,
		cue,
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
	});
}

export function removePlan(plan: Scheduled) {
	return changePlan(plan, { status: 'cancelled' });
}

export function markExported(plan: Scheduled, calendarUid: string) {
	return changePlan(plan, { calendarUid, exportedAt: new Date() });
}

function completePlan(id: string, workoutId?: number) {
	return db.scheduled
		.where('id')
		.equals(id)
		.and((p) => p.status === 'planned')
		.modify({
			status: 'completed',
			updatedAt: new Date(),
			...(workoutId !== undefined && { workoutId })
		});
}

export async function resolvePlan(planId: string | undefined, snapshot: ActivitySnapshot) {
	if (planId && recapFacts(snapshot).complete) await completePlan(planId);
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
	effort?: Effort,
	planId?: string
) {
	const { workout: plan, results, sessionId, isCompleted } = snapshot;
	if (!hasEffort(snapshot)) {
		if (sessionId) await discardDraft(sessionId);
		return false;
	}
	const date = (seconds: number) => new Date(origin + seconds * 1000);
	const createdAt = date(startClock);
	const entry = activityEntry(snapshot, createdAt);
	const facts = recapFacts(snapshot);
	const { workoutTemplates, workoutStepTemplates, workouts, workoutSteps } = db;
	return db.transaction(
		'rw',
		[workoutTemplates, workoutStepTemplates, workouts, workoutSteps, db.scheduled, db.drafts],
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
				intent: snapshot.intent,
				participation: facts.state,
				preciseDuration: snapshot.elapsed,
				completedRoutine: facts.complete && !snapshot.extended ? routineKey(plan) : undefined,
				completedRounds: snapshot.completedRounds,
				status: isCompleted ? 'completed' : 'aborted',
				...entry,
				...(effort && { effort }),
				sessionId,
				pauses: snapshot.pauses,
				refusedCamera: snapshot.refusedCamera,
				extended: snapshot.extended,
				shortened: snapshot.shortened,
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
					status: r.skipped ? 'skipped' : r.partial ? 'aborted' : 'completed',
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
			if (planId && facts.complete) await completePlan(planId, workoutId);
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
		const { goal, shorten } = change;
		const updatedAt = new Date();
		if (editing) {
			await db.goals.delete(editing.start);
		}
		if (shorten) {
			const end = dayOffset(goal.start, -1);
			await db.goals.update(shorten.start, { end, updatedAt });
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
		[workouts, workoutSteps, workoutTemplates, workoutStepTemplates, db.scheduled],
		async () => {
			const workout = await workouts.get(id);
			if (!workout) return;
			await workoutSteps.where('workoutId').equals(id).delete();
			await workouts.delete(id);
			await db.scheduled.where('workoutId').equals(id).modify({ workoutId: undefined });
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
		[db.goals, db.scheduled, db.coverage, db.workouts, db.workoutSteps],
		async () => {
			const plans = (await db.scheduled.orderBy('scheduledAt').toArray()).map(localPlan);
			const coverage = await db.coverage.toArray();
			const goals = await db.goals.reverse().toArray();
			const skipped = new Map<number, string[]>();
			const results = new Map<number, NonNullable<Workout['completedSteps']>>();
			await db.workoutSteps.each(
				({ status, workoutId, exercise, duration, round, repetitions, quality }) => {
					if (status === 'skipped')
						skipped.set(workoutId, [...(skipped.get(workoutId) ?? []), exercise]);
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
				plans,
				workouts: workouts.map((w) => {
					const completedSteps = results.get(w.id!) ?? w.completedSteps;
					const rounds = new Set(completedSteps?.map((s) => s.round).filter(Number.isInteger));
					return {
						...w,
						...(skipped.has(w.id!) && { skipped: skipped.get(w.id!) }),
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
