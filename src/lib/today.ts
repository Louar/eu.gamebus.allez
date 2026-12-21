import { eligible, members, metadata, setupOrder } from './exercise-categories.ts';
import { storageKey } from './scenarios.ts';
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
	// Retain the interval count when changing rest, independent of total time.
	pacingRest?: number;
	fixedRest?: boolean;
	feedbackBase?: { session: string; list: ExerciseId[]; rest: number };
};
const defaults: Choices = {
	standing: false,
	quiet: false,
	easy: false,
	rest: 10,
	list: setupOrder([
		'squat',
		'reverse-lunge',
		'squat-hold',
		...exercises.filter((id) => !['squat', 'reverse-lunge', 'squat-hold'].includes(id))
	])
};
const temporary = new Map<string, Choices>();

export function feasibility(workout: Workout) {
	const ids = workout.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : []));
	return {
		standing: ids.every((id) => members.standing.includes(id)),
		quiet: ids.every((id) => !metadata(id).jumping)
	};
}

export function replacementOptions(choices = readChoices()): ExerciseId[] {
	// The current cardio group includes both jacks, both jumps and burpees.
	return eligible(choices.standing ? ['standing'] : [], [
		...(choices.excludedGroups ?? []),
		...(choices.quiet ? ['cardio' as const] : [])
	]).filter(
		(id) =>
			(!choices.easy || metadata(id).difficulty === 1) && !choices.excludedExercises?.includes(id)
	);
}

// Raw draw without replacement. Only explicit Shuffle should request randomness.
export function randomizedSequence(choices: Choices, seconds: number): ExerciseId[] {
	const pool = replacementOptions(choices);
	const first = seconds === 30 ? choices.list[0] : undefined;
	const list: ExerciseId[] = [];
	if (first && pool.includes(first)) list.push(...pool.splice(pool.indexOf(first), 1));
	while (pool.length) list.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
	return list;
}

export function shuffleSequence(choices: Choices, seconds: number) {
	const pool = randomizedSequence(choices, seconds);
	const count = intervalCount(choices, seconds);
	const draw = setupOrder(pool.slice(0, count)).concat(setupOrder(pool.slice(count)));
	if (draw.length > 1 && draw.slice(0, count).every((id, i) => id === choices.list[i])) {
		const sameSetup = draw.findIndex(
			(id, i) => i > 0 && metadata(id).start === metadata(draw[0]).start
		);
		const other = sameSetup > 0 ? sameSetup : draw.length - 1;
		[draw[0], draw[other]] = [draw[other], draw[0]];
	}
	return draw;
}

function rank(
	current: ExerciseId,
	next: ExerciseId | undefined,
	recent: ExerciseId[],
	pool: ExerciseId[]
) {
	const source = metadata(current);
	function penalty(id: ExerciseId) {
		const candidate = metadata(id);
		return (
			Number(id === next) * 100 +
			Number(recent.includes(id)) * 50 +
			Number(source.objective !== candidate.objective) * 10 +
			Number(source.framing !== candidate.framing) * 4 +
			candidate.difficulty
		);
	}
	return pool.filter((id) => id !== current).sort((a, b) => penalty(a) - penalty(b));
}

export function rankedReplacements(
	current: ExerciseId,
	next?: ExerciseId,
	recent: ExerciseId[] = [],
	choices = readChoices(),
	allowed: (id: ExerciseId) => boolean = () => true
) {
	const options = rank(current, next, recent, replacementOptions(choices).filter(allowed));
	const fresh = options.filter((id) => id !== next && !recent.includes(id));
	const pool = fresh.length ? fresh : options.slice(0, 1);
	const easier = pool.find((id) => metadata(current).easier.includes(id));
	const standing = pool.find((id) => id !== easier && members.standing.includes(id));
	const different = pool.find((id) => id !== easier && id !== standing);
	const suggestions = [
		...(easier ? [{ id: easier, kind: 'easier' as const }] : []),
		...(standing ? [{ id: standing, kind: 'standing' as const }] : []),
		...(different ? [{ id: different, kind: 'different' as const }] : [])
	];
	return {
		suggestions,
		more: options.filter((id) => !suggestions.some((s) => s.id === id)),
		easier
	};
}

export function sequence(choices: Choices): ExerciseId[] {
	const allowed = replacementOptions(choices);
	if (!allowed.length) return [];
	const list = choices.list.filter((id) => exercises.includes(id));
	if (!list.length) return setupOrder(allowed);
	for (const [i, id] of list.entries()) {
		if (allowed.includes(id)) continue;
		const previous = list[(i + list.length - 1) % list.length];
		const next = list[(i + 1) % list.length];
		const ranked = rank(id, next, [previous], allowed);
		list[i] = ranked.find((option) => !list.includes(option)) ?? ranked[0];
	}
	return list;
}

function validRest(value: unknown): value is number {
	return (
		typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= quickLimits.rest
	);
}

export function readChoices(): Choices {
	const key = storageKey('alez.today');
	const fallback = temporary.get(key);
	if (fallback) return fallback;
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
				rest: validRest(saved.rest) ? saved.rest : defaults.rest,
				pacingRest: validRest(saved.pacingRest) ? saved.pacingRest : undefined,
				fixedRest: saved.fixedRest ?? saved.rest !== defaults.rest,
				feedbackBase:
					Array.isArray(saved.feedbackBase?.list) && validRest(saved.feedbackBase.rest)
						? saved.feedbackBase
						: undefined,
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
	return { ...defaults, list: [...defaults.list] };
}

export function remember(choices: Choices) {
	const key = storageKey('alez.today');
	try {
		localStorage.setItem(key, JSON.stringify(choices));
		temporary.delete(key);
		return true;
	} catch {
		temporary.set(key, choices);
		return false;
	}
}

export function avoidExercise(id: ExerciseId) {
	const choices = readChoices();
	const updated = {
		...choices,
		excludedExercises: [...new Set([...(choices.excludedExercises ?? []), id])]
	};
	updated.list = sequence(updated);
	if (!updated.list.length) return 'unavailable';
	return remember(updated) ? 'saved' : 'temporary';
}

export function intervalCount(choices: Choices, seconds: number) {
	const rest = choices.pacingRest ?? choices.rest;
	return Math.max(1, Math.round((seconds + rest) / (30 + rest)));
}

export function restLimit(count: number, seconds: number) {
	// Leave at least ten seconds per movement.
	return count < 2
		? quickLimits.rest
		: Math.min(quickLimits.rest, Math.floor((seconds - count * 10) / (count - 1)));
}

export function customize(original: Choices, draft: Choices) {
	const updated = { ...draft, list: sequence(draft) };
	if (draft.rest !== original.rest) {
		updated.fixedRest = true;
		updated.pacingRest = original.pacingRest ?? original.rest;
	}
	return updated;
}

export type Feedback = 'easy' | 'right' | 'hard';

export function saveFeedback(answer: Feedback | undefined, sessionId: string, workout: Workout) {
	const current = readChoices();
	// Re-evaluate changed answers against the same starting level, never the previous adaptation.
	const base =
		current.feedbackBase?.session === sessionId
			? current.feedbackBase
			: { session: sessionId, list: current.list, rest: current.rest };
	const choices = { ...current, rest: base.rest, list: base.list, feedbackBase: base };
	choices.list = sequence(choices);
	const duration =
		workout.repeat && 'duration' in workout.repeat
			? workout.repeat.duration
			: (choices.seconds ?? 120);
	const count = intervalCount(choices, duration);
	let changed = false;
	if (answer === 'hard' || answer === 'easy') {
		const pool = replacementOptions(choices);
		let fallback: { index: number; id: ExerciseId } | undefined;
		for (const [i, id] of choices.list.slice(0, count).entries()) {
			const alternatives = pool.filter((option) =>
				answer === 'hard'
					? metadata(id).easier.includes(option)
					: metadata(option).difficulty === metadata(id).difficulty + 1 &&
						metadata(option).easier.includes(id)
			);
			const next = choices.list[(i + 1) % choices.list.length];
			const previous = choices.list[(i + choices.list.length - 1) % choices.list.length];
			const [candidate] = rank(id, next, [previous], alternatives);
			if (!candidate) continue;
			if (candidate === previous || candidate === next) {
				fallback ??= { index: i, id: candidate };
				continue;
			}
			fallback = { index: i, id: candidate };
			break;
		}
		if (fallback) {
			choices.list[fallback.index] = fallback.id;
			changed = true;
		}
		if (changed && answer === 'hard' && !choices.fixedRest && count > 1) {
			choices.pacingRest ??= choices.rest;
			choices.rest = Math.max(choices.rest, Math.min(choices.rest + 5, restLimit(count, duration)));
		}
	}
	const saved = remember(choices);
	if (!changed && (answer === 'easy' || answer === 'hard')) return 'unavailable';
	return saved ? 'saved' : 'temporary';
}

export function circuit(choices: Choices, seconds: number, minimum = 1): Workout {
	const list = sequence(choices);
	if (!list.length) throw new Error('no-exercises');
	const rest = choices.rest;
	// Split the available work evenly, rather than ending on rest or a tiny final interval.
	const capacity = Math.max(1, Math.floor((seconds + rest) / (10 + rest)));
	const count = Math.max(minimum, Math.min(capacity, intervalCount(choices, seconds)));
	const active = seconds - (count - 1) * rest;
	const interval = Math.floor(active / count);
	if (interval < 1) throw new Error('infeasible-rest');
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
