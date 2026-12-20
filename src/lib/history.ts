import Dexie, { type Table } from 'dexie';
import type { ActivitySnapshot } from './lifecycle';
import { dayOffset, type Goal } from './goals';

const preference = 'alez.saveWorkouts';
export function recording() {
	try {
		return localStorage.getItem(preference) === 'on';
	} catch {
		return false;
	}
}
export function setRecording(enabled: boolean) {
	localStorage.setItem(preference, enabled ? 'on' : 'off');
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
};
db.version(1).stores({
	workoutTemplates: '++id',
	workoutStepTemplates: '++id, workoutTemplateId',
	workouts: '++id, workoutTemplateId, start',
	workoutSteps: '++id, workoutId, workoutStepTemplateId',
	goals: 'start'
});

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
		[workoutTemplates, workoutStepTemplates, workouts, workoutSteps],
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
			const workoutId = await workouts.add({
				workoutTemplateId,
				status: isCompleted ? 'completed' : 'aborted',
				start: createdAt,
				end: date(endClock),
				duration: Math.floor(elapsed),
				activeExerciseTime: Math.floor(results.reduce((sum, r) => sum + r.elapsed, 0) + 1e-8),
				quality: scores.length
					? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
					: undefined
			});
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
		}
	);
}

export async function saveGoal(goal: Goal) {
	await db.transaction('rw', db.goals, async () => {
		const previous = await db.goals.where('start').below(goal.start).last();
		if (previous && (!previous.end || previous.end >= goal.start)) {
			await db.goals.update(previous.start, {
				end: dayOffset(goal.start, -1),
				updatedAt: new Date()
			});
		}
		const next = await db.goals.where('start').above(goal.start).first();
		const end =
			next && (!goal.end || goal.end >= next.start) ? dayOffset(next.start, -1) : goal.end;
		await db.goals.put({ ...goal, end });
	});
}

export async function history() {
	const goals = await db.goals.reverse().toArray();
	const counts = new Map<number, number>();
	await db.workoutSteps.each((step) => {
		if (step.status === 'completed')
			counts.set(step.workoutId, (counts.get(step.workoutId) ?? 0) + 1);
	});
	const workouts = await db.workouts.filter((w) => w.status === 'completed').toArray();
	return { goals, workouts: workouts.map((w) => ({ ...w, exercises: counts.get(w.id!) ?? 0 })) };
}
