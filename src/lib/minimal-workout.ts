import { exercises, type ExerciseId } from './motion.ts';
import { setupOrder } from './exercise-categories.ts';
export { groups, eligible, type Group } from './exercise-categories.ts';
import type { Step, Workout } from './workout';

export const workoutDefaults = { steps: 3, rounds: 1, rest: 15 };
export const quickLimits = { count: 25, rounds: 10, seconds: 420, increment: 5, rest: 60 };
const interval = 30;

export function quickPreset(seconds: number, exercises: number, rest: number) {
	if (
		![seconds, exercises, rest].every((n) => Number.isSafeInteger(n) && n >= 0) ||
		rest > quickLimits.rest
	)
		return null;
	const timed = seconds > 0;
	// Automatic rest runs between intervals, not after the last required completion.
	const target = timed
		? Math.max(seconds, exercises * (interval + rest) - rest, interval)
		: exercises || workoutDefaults.steps;
	const increment = timed ? quickLimits.increment : 1;
	let best = null;
	for (let rounds = 1; rounds <= quickLimits.rounds; rounds++) {
		const perRound = Math.max(
			timed ? interval : 1,
			Math.ceil(target / (rounds * increment)) * increment
		);
		if (perRound > (timed ? quickLimits.seconds : quickLimits.count)) continue;
		const total = rounds * perRound;
		if (best && total >= (timed ? best.duration : best.exercises)) continue;
		best = {
			duration: timed ? total : 0,
			exercises: timed ? Math.floor((total + rest) / (interval + rest)) : total,
			rounds,
			count: timed ? workoutDefaults.steps : perRound,
			secondsPerRound: timed ? perRound : undefined
		};
	}
	return best;
}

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
		count = Math.min(catalog.length, Math.ceil((duration * rounds) / (interval + rest)));
	if (
		!Number.isSafeInteger(count) ||
		count < 1 ||
		count > quickLimits.count ||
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
	// Group within a draw, never across a refill of the exercise pool.
	const ordered: ExerciseId[] = [];
	for (let i = 0; i < selected.length; i += catalog.length) {
		ordered.push(...setupOrder(selected.slice(i, i + catalog.length)));
	}
	const repeats = ordered.some((id, i) => id === ordered[(i + 1) % ordered.length]);
	const steps = (repeats ? selected : ordered).map((exercise): Step => {
		if (duration !== undefined) return { exercise, duration: interval };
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
