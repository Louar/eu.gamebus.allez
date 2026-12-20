import Dexie, { type Table } from 'dexie';
import type { ActivitySnapshot } from './lifecycle';
import { dayOffset, localDay, meets, progress, validMoment, type Goal, type Plan } from './goals';
import { goalChange } from './goal-edit.ts';

const preference = 'alez.saveWorkouts';
export function recording() {
	try {
		return localStorage.getItem(preference) === 'on';
	} catch {
		return false;
	}
}
export async function setRecording(enabled: boolean) {
	localStorage.setItem(preference, enabled ? 'on' : 'off');
	await db.coverage.put({ at: Date.now(), enabled });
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
type Workout = Timing & { id?: number; workoutTemplateId: number; status: 'completed' | 'aborted' };
type Step = Timing & {
	workoutId: number;
	workoutStepTemplateId?: number;
	exercise: string;
	model?: string;
	round: number;
	order: number;
	status: 'completed' | 'skipped' | 'aborted';
	repetitions?: number;
};

// Dexie opens lazily, on the first explicit read or write.
const db = new Dexie('alez') as Dexie & {
	workoutTemplates: Table<Template, number>;
	workoutStepTemplates: Table<StepTemplate, number>;
	workouts: Table<Workout, number>;
	workoutSteps: Table<Step, number>;
	goals: Table<Goal, string>;
	plans: Table<Plan, string>;
	coverage: Table<{ at: number; enabled: boolean }, number>;
};
db.version(1).stores({
	workoutTemplates: '++id',
	workoutStepTemplates: '++id, workoutTemplateId',
	workouts: '++id, workoutTemplateId, start',
	workoutSteps: '++id, workoutId, workoutStepTemplateId',
	goals: 'start'
});
db.version(2).stores({ plans: 'goal', coverage: 'at' });

export async function savePlan(plan: Plan) {
	await db.transaction('rw', db.goals, db.plans, async () => {
		const goal = await db.goals.get(plan.goal);
		const now = new Date();
		const current = goal && progress(goal, [], localDay(now))[0];
		if (
			!current ||
			current.start !== plan.period ||
			!validMoment(plan.day, plan.time, now, current.end)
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
		.and(
			(p) =>
				p.period === plan.period && p.day === plan.day && p.time === plan.time && p.cue === plan.cue
		)
		.delete();
}

export async function saveWorkout(
	snapshot: ActivitySnapshot,
	origin: number,
	startClock: number,
	endClock: number,
	model: string
) {
	if (!recording()) return;
	const { workout: plan, results, elapsed, isCompleted } = snapshot;
	const date = (seconds: number) => new Date(origin + seconds * 1000);
	const createdAt = date(startClock);
	const scores = results.flatMap((r) => r.quality ?? []);
	const { workoutTemplates, workoutStepTemplates, workouts, workoutSteps } = db;
	await db.transaction(
		'rw',
		[workoutTemplates, workoutStepTemplates, workouts, workoutSteps, db.plans, db.goals],
		async () => {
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
				status: isCompleted ? 'completed' : 'aborted',
				start: createdAt,
				end: date(endClock),
				duration: Math.floor(elapsed),
				activeExerciseTime: Math.floor(results.reduce((sum, r) => sum + r.elapsed, 0) + 1e-8),
				quality: scores.length
					? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
					: undefined
			};
			const workoutId = await workouts.add(workout);
			await workoutSteps.bulkAdd(
				results.map((r): Step => ({
					workoutId,
					workoutStepTemplateId: ids[r.stepIndex],
					exercise: r.exercise,
					model: r.model ?? model,
					round: r.round,
					order: r.stepIndex + 1,
					status: r.partial ? 'aborted' : 'completed',
					repetitions: ['plank', 'squat-hold'].includes(r.exercise) ? undefined : r.reps,
					duration: Math.floor(r.elapsed),
					activeExerciseTime: Math.floor(r.elapsed),
					start: date(r.startedAt ?? startClock),
					end: date(r.endedAt ?? endClock),
					quality: r.quality ?? undefined
				}))
			);
			const pending = await db.plans.toCollection().first();
			if (isCompleted && pending && localDay(createdAt) >= pending.period) {
				const goal = await db.goals.get(pending.goal);
				const exercises = results.filter((r) => !r.partial).length;
				if (goal && meets({ ...workout, exercises }, goal)) await db.plans.delete(pending.goal);
			}
		}
	);
}

export async function saveGoal(draft: Goal, editing?: Goal, reviewed?: string) {
	return db.transaction('rw', [db.goals, db.plans], async () => {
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
		return true;
	});
}

export function history() {
	return db.transaction(
		'r',
		[db.goals, db.plans, db.coverage, db.workouts, db.workoutSteps],
		async () => {
			const plan = await db.plans.toCollection().first();
			const coverage = await db.coverage.toArray();
			const goals = await db.goals.reverse().toArray();
			const counts = new Map<number, number>();
			await db.workoutSteps.each((step) => {
				if (step.status === 'completed')
					counts.set(step.workoutId, (counts.get(step.workoutId) ?? 0) + 1);
			});
			const workouts = await db.workouts
				.orderBy('start')
				.reverse()
				.filter((w) => w.status === 'completed')
				.toArray();
			return {
				goals,
				coverage,
				plan,
				workouts: workouts.map((w) => ({ ...w, exercises: counts.get(w.id!) ?? 0 }))
			};
		}
	);
}
export type HistoryData = Awaited<ReturnType<typeof history>>;
