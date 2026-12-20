import { eligible, members } from './exercise-categories.ts';
import { dayOffset, localDay, type Entry, type Goal } from './goals.ts';
import { quickLimits } from './minimal-workout.ts';
import { exercises, type ExerciseId } from './motion.ts';
import type { Workout } from './workout.ts';

export const maxSeconds = quickLimits.seconds * quickLimits.rounds;
export const muscleGroups = ['upper', 'lower', 'core', 'full'] as const;
type MuscleGroup = (typeof muscleGroups)[number];
export type Choices = {
	standing: boolean;
	quiet: boolean;
	easy: boolean;
	list: ExerciseId[];
	excludedExercises?: ExerciseId[];
	excludedGroups?: MuscleGroup[];
	seconds?: number;
	rest: number;
};
const defaults: Choices = {
	standing: false,
	quiet: false,
	easy: false,
	rest: 10,
	list: ['squat', 'reverse-lunge', 'jumping-jack', 'glute-bridge', 'dead-bug']
};
const gentle: ExerciseId[] = ['squat', 'glute-bridge', 'heel-tap', 'dead-bug'];
const key = 'alez.today';
let temporary: Choices | undefined;

export function replacementOptions(choices = readChoices()): ExerciseId[] {
	// The current cardio group includes both jacks, both jumps and burpees.
	return eligible(choices.standing ? ['standing'] : [], [
		...(choices.excludedGroups ?? []),
		...(choices.quiet ? ['cardio' as const] : [])
	]).filter(
		(id) => (!choices.easy || gentle.includes(id)) && !choices.excludedExercises?.includes(id)
	);
}

// Shuffle when preparing a routine. Previews, links and starts reuse this order.
export function randomizedSequence(choices: Choices, seconds: number): ExerciseId[] {
	const pool = replacementOptions(choices);
	const first = seconds === 30 ? choices.list[0] : undefined;
	const list: ExerciseId[] = [];
	if (first && pool.includes(first)) list.push(...pool.splice(pool.indexOf(first), 1));
	while (pool.length) list.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
	return list;
}

export function sequence(choices: Choices): ExerciseId[] {
	const allowed = replacementOptions(choices);
	const list = [...new Set(choices.list.filter((id) => allowed.includes(id)))];
	if (list.length) return list;
	return [...allowed]
		.sort((a, b) => Number(members.floor.includes(a)) - Number(members.floor.includes(b)))
		.slice(0, 5);
}

export function readChoices(): Choices {
	if (temporary) return temporary;
	try {
		const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Choices | null;
		if (saved) {
			const choices = {
				standing: saved.standing === true,
				quiet: saved.quiet === true,
				easy: saved.easy === true,
				list: Array.isArray(saved.list) ? saved.list : defaults.list,
				excludedExercises: exercises.filter(
					(id) => Array.isArray(saved.excludedExercises) && saved.excludedExercises.includes(id)
				),
				excludedGroups: muscleGroups.filter(
					(group) => Array.isArray(saved.excludedGroups) && saved.excludedGroups.includes(group)
				),
				rest:
					Number.isInteger(saved.rest) && saved.rest >= 0 && saved.rest <= quickLimits.rest
						? saved.rest
						: defaults.rest,
				seconds:
					saved.seconds !== undefined &&
					Number.isInteger(saved.seconds) &&
					saved.seconds >= 30 &&
					saved.seconds <= maxSeconds
						? saved.seconds
						: undefined
			};
			return { ...choices, list: sequence(choices) };
		}
	} catch {
		/* Storage may be unavailable. */
	}
	return { ...defaults, list: randomizedSequence(defaults, 120) };
}

export function remember(choices: Choices) {
	try {
		localStorage.setItem(key, JSON.stringify(choices));
		temporary = undefined;
		return true;
	} catch {
		temporary = choices;
		return false;
	}
}

export function circuit(choices: Choices, seconds: number, minimum = 1): Workout {
	const list = sequence(choices);
	if (!list.length) throw new Error('no-exercises');
	const rest = choices.rest;
	// Split the available work evenly, rather than ending on rest or a tiny final interval.
	const count = Math.max(minimum, Math.round((seconds + rest) / (30 + rest)));
	const active = seconds - (count - 1) * rest;
	const interval = Math.floor(active / count);
	// Bound encoded links even for goals outside the quick editor's limits.
	const compact = count > 150;
	const steps = Array.from({ length: compact ? list.length : count }, (_, i) => ({
		exercise: list[i % list.length],
		duration: interval + Number(!compact && i < active % count)
	}));
	return { v: 1, rest: count === 1 ? 0 : rest, steps, repeat: { duration: seconds } };
}

export function prepareToday(
	data: { goals: Goal[]; workouts: Entry[] },
	today: string,
	choices: Choices,
	inactiveDays = 14
) {
	const goal = data.goals.find((g) => g.start <= today && (!g.end || g.end >= today));
	const next = data.goals
		.filter((g) => g.start > today)
		.sort((a, b) => a.start.localeCompare(b.start))[0];
	const last = data.workouts.find((w) => localDay(w.start) <= today);
	const returning = !!last && localDay(last.start) <= dayOffset(today, -inactiveDays);
	const minimum = goal?.minimumNrOfExercises ?? 0;
	const usual = Math.max(
		30,
		goal?.minimumDuration ?? 0,
		minimum * (30 + choices.rest) - choices.rest
	);
	const suggested = goal ? usual : (choices.seconds ?? 120);
	const workout = circuit(choices, suggested, minimum);
	return { goal, next, returning, suggested, workout };
}

export async function recommendation(): Promise<Workout> {
	const { history } = await import('./history.js');
	const data = await history().catch(() => ({ goals: [], workouts: [] }));
	return prepareToday(data, localDay(new Date()), readChoices()).workout;
}
