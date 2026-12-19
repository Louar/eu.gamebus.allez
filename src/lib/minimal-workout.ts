import { exercises, type ExerciseId } from './motion.ts';
export { groups, eligible, type Group } from './exercise-categories.ts';
import type { Step, Workout } from './workout';

export const workoutDefaults = { steps: 3, rounds: 1, rest: 15 };

export function randomWorkout(
	count = workoutDefaults.steps,
	rounds = workoutDefaults.rounds,
	rest = workoutDefaults.rest
): Workout {
	return quickWorkout(count, rounds, rest, [...exercises]);
}

export function quickWorkout(
	count: number,
	rounds: number,
	rest: number,
	catalog: ExerciseId[],
	duration?: number
): Workout {
	if (
		!catalog.length ||
		(duration !== undefined &&
			(!Number.isSafeInteger(duration * rounds) || duration < 1 || !Number.isInteger(duration)))
	)
		throw new Error('invalid-workout');
	if (duration !== undefined)
		count = Math.min(catalog.length, Math.ceil((duration * rounds) / (30 + rest)));
	if (
		!Number.isSafeInteger(count) ||
		count < 1 ||
		count > 25 ||
		!Number.isSafeInteger(rounds) ||
		rounds < 1 ||
		!Number.isSafeInteger(rest) ||
		rest < 0
	)
		throw new Error('invalid-workout');
	const pool = [...catalog];
	const selected: (typeof exercises)[number][] = [];
	for (let i = 0; i < count; i++) {
		// Exhaust the catalog once, then avoid adjacent repeats, including the round boundary.
		if (!pool.length) pool.push(...catalog);
		const distinct = pool.filter((id) => id !== selected[i - 1]);
		const boundary = distinct.filter((id) => i !== count - 1 || id !== selected[0]);
		const choices = boundary.length ? boundary : distinct.length ? distinct : pool;
		const exercise = choices[Math.floor(Math.random() * choices.length)];
		pool.splice(pool.indexOf(exercise), 1);
		selected.push(exercise);
	}
	const steps = selected.map((exercise): Step => {
		if (duration !== undefined) return { exercise, duration: 30 };
		return exercise === 'plank' || exercise === 'squat-hold'
			? { exercise, hold: 15 }
			: { exercise, reps: exercise === 'burpee' ? 4 : 8 };
	});
	return {
		v: 1,
		steps,
		rest,
		repeat: duration === undefined ? { rounds } : { duration: duration * rounds }
	};
}
