import { plannedSeconds } from './calendar.ts';
import { workoutDefaults } from './minimal-workout.ts';
import type { Workout } from './workout.ts';

export type WorkoutIntent = {
	origin:
		'intro' | 'return' | 'shortened' | 'goal' | 'repeat' | 'scheduled' | 'additional' | 'unknown';
	seconds: number;
	routine?: string;
	planId?: string;
	goalId?: string;
	target?: number;
	returning?: boolean;
	shortened?: boolean;
	repeat?: boolean;
};

// Group draws have already happened. Compare the actual exercises, not a generator seed.
export function routineKey(workout: Workout) {
	const { repeat, rest = workoutDefaults.rest } = workout;
	return JSON.stringify([
		repeat && 'duration' in repeat ? ['seconds', repeat.duration] : ['rounds', repeat?.rounds ?? 1],
		rest,
		...(workout.roundRest === undefined ? [] : [['roundRest', workout.roundRest]]),
		...workout.steps.map((s) =>
			'rest' in s
				? ['rest', s.rest]
				: [
						s.exercise,
						...('duration' in s
							? ['work', s.duration]
							: 'reps' in s
								? ['reps', s.reps]
								: ['hold', s.hold])
					]
		)
	]);
}

type Completion = { sessionId?: string; completedRoutine?: string };

export function progression(workout: Workout, history: Completion[], target?: number) {
	if (plannedSeconds(workout) !== 120 || (target !== undefined && target <= 120)) return;
	const key = routineKey(workout);
	const ids = new Set(
		history.flatMap((w) => (w.completedRoutine === key && w.sessionId ? [w.sessionId] : []))
	);
	if (!ids.size || ids.size % 3) return;
	return { count: ids.size, seconds: Math.min(180, target ?? 180), key };
}

// Only lengthen supported timed routines. Cycle the same movements, never add harder ones.
export function longerRoutine(workout: Workout, seconds: number): Workout | undefined {
	const rest = workout.rest ?? workoutDefaults.rest;
	if (
		seconds <= plannedSeconds(workout) ||
		workout.roundRest !== undefined ||
		!workout.steps.length ||
		!workout.steps.every((s) => 'duration' in s)
	)
		return;
	const steps = workout.steps;
	const average = steps.reduce((sum, s) => sum + s.duration, 0) / steps.length;
	const count = Math.max(steps.length, Math.round((seconds + rest) / (average + rest)));
	const work = seconds - (count - 1) * rest;
	if (work < count || count > 150) return;
	return {
		v: 1,
		rest,
		repeat: { duration: seconds },
		steps: Array.from({ length: count }, (_, i) => ({
			exercise: steps[i % steps.length].exercise,
			duration: Math.floor(work / count) + Number(i < work % count)
		}))
	};
}
