import { members, metadata } from './exercise-categories.ts';
import { poolFor, restBefore, type Workout } from './workout.ts';

const bands = ['low', 'medium', 'high'] as const;
type Band = (typeof bands)[number];
type Rating = Band | 'mixed' | 'varies' | 'unavailable';

/** Count a repeated template without expanding it. BigInts keep even a one-second
 * majority exact when multiplying large (individually safe) targets and rounds. */
export function circuitSummary(workout: Workout) {
	const { steps, repeat } = workout;
	const cap = repeat && 'duration' in repeat ? BigInt(repeat.duration) : null;
	const rounds = BigInt(repeat && 'rounds' in repeat ? repeat.rounds : 1);
	const between = steps.length ? BigInt(restBefore(workout, 0)) : 0n;
	let roundTime = 0n;
	let count = 0;
	let conflict = false;
	let paceDependent = false;
	const rows = steps.map((step, index) => {
		const before = index ? BigInt(restBefore(workout, index)) : 0n;
		const seconds = BigInt(
			'rest' in step
				? step.rest
				: 'duration' in step
					? step.duration
					: 'hold' in step
						? step.hold
						: 0
		);
		const pool = poolFor(step, workout.trainer?.restrictions);
		roundTime += before;
		const start = roundTime;
		roundTime += seconds;
		if ('exercise' in step) {
			count++;
			if (!pool.length) conflict = true;
			if ('reps' in step && (cap === null || start < cap)) paceDependent = true;
		}
		return { step, before, seconds, pool, start, random: 'group' in step || 'filter' in step };
	});

	// With reps, zero seconds is only a lower bound used for reachability.
	// The UI shows the template rather than claiming exact totals under a cap.
	const uncertain = cap !== null && paceDependent;
	const cycle = roundTime + between;
	const cycles = cap === null ? rounds : uncertain || !cycle ? 0n : cap / cycle;
	const tail = cap === null ? 0n : cap - cycles * cycle;
	let work = 0n,
		hold = 0n,
		reps = 0n,
		intervals = 0n;
	let cutoff: 'work' | 'rest' | null = null;
	let missing = false;
	const breakdown = bands.map((band) => ({ band, min: 0n, max: 0n, reps: 0n }));
	const required = new Set<string>();
	const possible = new Set<string>();
	for (const { step, start, before, seconds, pool } of rows) {
		const remaining = tail - start;
		const partial = remaining <= 0n ? 0n : remaining < seconds ? remaining : seconds;
		if (remaining < 0n && remaining > -before) cutoff = 'rest';
		if (partial && partial < seconds) cutoff = 'rest' in step ? 'rest' : 'work';
		if ('rest' in step) continue;
		const times = uncertain ? 1n : cycles + (remaining > 0n ? 1n : 0n);
		if (!times) continue;
		const active = uncertain ? seconds : seconds * cycles + partial;
		const repetitions = 'reps' in step ? BigInt(step.reps) * times : 0n;
		intervals += times;
		work += active;
		reps += repetitions;
		if ('hold' in step) hold += active;
		if (uncertain && remaining <= 0n) continue;

		const levels = new Set<Band>();
		const traits = pool.map((id) => {
			const move = metadata(id);
			if (!bands.includes(move.intensity)) missing = true;
			levels.add(move.intensity);
			const flags = [
				members.floor.includes(id) ? 'floor' : members.standing.includes(id) ? 'standing' : 'seated'
			];
			if (move.equipment !== 'none') flags.push(move.equipment);
			if (move.jumping) flags.push('jumping');
			return flags;
		});
		for (const flag of new Set(traits.flat())) {
			possible.add(flag);
			if (traits.every((flags) => flags.includes(flag)) && !(uncertain && start > 0n))
				required.add(flag);
		}
		for (const item of breakdown) {
			if (!levels.has(item.band)) continue;
			item.max += active;
			item.reps += repetitions;
			if (levels.size === 1) item.min += active;
		}
	}
	if (tail > roundTime) cutoff = 'rest';
	const present = breakdown.filter((item) => item.max || item.reps);
	function rating(): Rating {
		if (missing || conflict || !present.length) return 'unavailable';
		if (present.length === 1) return present[0].band;
		if (reps) return 'varies';
		// A random slot contributes to every possible maximum but only a unanimous minimum.
		const winner = present.find((item) => item.min * 2n > work);
		return winner?.band ?? (present.some((item) => item.max * 2n > work) ? 'varies' : 'mixed');
	}
	const total = !count ? 0n : (cap ?? roundTime * rounds + between * (rounds - 1n));
	return {
		rows,
		count,
		conflict,
		cap,
		between,
		rounds,
		total,
		work,
		hold,
		reps,
		intervals,
		skipped: cap !== null && !uncertain ? Math.max(0, count - Number(intervals)) : 0,
		rest: (uncertain ? roundTime : total) - work,
		uncertain,
		cutoff: uncertain ? null : cutoff,
		intensity: rating(),
		breakdown: present,
		possible,
		required,
		repeats: cap === null ? rounds > 1n : cap > roundTime
	};
}
