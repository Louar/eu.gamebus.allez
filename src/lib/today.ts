import { eligible, members, metadata, setupOrder, type Intensity } from './exercise-categories.ts';
import { storageKey } from './scenarios.ts';
import { dayOffset, localDay, type Entry, type Goal } from './goals.ts';
import { quickLimits } from './minimal-workout.ts';
import { exercises, type ExerciseId } from './motion.ts';
import { parseWorkout, type Workout } from './workout.ts';
import { alternatives, approachability, gentler, progressions } from './variations.ts';

import {
	clearPreferences,
	muscleGroups,
	rememberPreferences,
	resolvePreferences,
	savePreferences,
	storedPreferences
} from './today-preferences.ts';
export {
	maxSeconds,
	muscleGroups,
	rememberPreferences,
	hasPreferences,
	resetPreferences,
	clearRecommendations,
	dismissSuggestion,
	suggestionDismissed,
	type Preference
} from './today-preferences.ts';
type MuscleGroup = (typeof muscleGroups)[number];
type Adjustment = 'variation' | 'different' | 'recovery' | 'repeat' | 'progression' | 'unchanged';
type Routine = {
	list: ExerciseId[];
	rest: number;
	pacingRest?: number;
	replay?: Workout;
	change?: Adjustment;
};
export type Choices = Routine & {
	intensity?: Intensity;
	includeAll?: boolean;
	standing: boolean;
	quiet: boolean;
	easy: boolean;
	wall?: boolean;
	chair?: boolean;
	morePrep?: boolean;
	excludedExercises?: ExerciseId[];
	excludedGroups?: MuscleGroup[];
	seconds?: number;
	fixedRest?: boolean;
	exact?: Workout;
};
const intro: ExerciseId[] = ['march-in-place', 'standing-reaches', 'side-steps'];
const defaults: Choices = {
	intensity: 'low',
	standing: false,
	quiet: false,
	easy: false,
	rest: 10,
	list: intro
};
let draft: { key: string; day: string; choices: Choices } | undefined;

export function setDraft(choices?: Choices) {
	draft = choices
		? { key: storageKey('alez.today'), day: localDay(new Date()), choices }
		: undefined;
}

export function currentChoices(): Choices {
	return draft?.key === storageKey('alez.today') && draft.day === localDay(new Date())
		? draft.choices
		: readChoices();
}

export function clearChoices() {
	setDraft();
	clearPreferences();
}

export function feasibility(workout: Workout) {
	const ids = workout.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : []));
	return {
		standing: ids.every((id) => members.standing.includes(id)),
		floor: ids.some((id) => members.floor.includes(id)),
		seated: ids.some((id) => metadata(id).start === 'seated'),
		wall: ids.some((id) => metadata(id).equipment === 'wall'),
		chair: ids.some((id) => metadata(id).equipment === 'chair'),
		quiet: ids.every((id) => !metadata(id).jumping)
	};
}

export function replacementOptions(choices = currentChoices()): ExerciseId[] {
	return eligible(choices.standing ? ['standing'] : [], choices.excludedGroups ?? []).filter(
		(id) => {
			const move = metadata(id);
			return (
				(!choices.intensity ||
					choices.intensity === 'random' ||
					move.intensity === choices.intensity) &&
				(!choices.quiet || !move.jumping) &&
				(!choices.easy || move.difficulty === 1) &&
				(move.equipment !== 'wall' || choices.wall) &&
				(move.equipment !== 'chair' || choices.chair) &&
				!choices.excludedExercises?.includes(id)
			);
		}
	);
}

export function compatible(workout: Workout, choices = currentChoices()) {
	const pool = replacementOptions(choices);
	return (
		workout.steps.some((step) => 'exercise' in step) &&
		workout.steps.every((step) => !('exercise' in step) || pool.includes(step.exercise))
	);
}

// Draw without replacement for Shuffle and random intensity.
export function randomizedSequence(choices: Choices, seconds: number): ExerciseId[] {
	const pool = replacementOptions(choices);
	const first = seconds === 30 ? choices.list[0] : undefined;
	const list: ExerciseId[] = [];
	if (first && pool.includes(first)) list.push(...pool.splice(pool.indexOf(first), 1));
	while (pool.length) list.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
	return list;
}

export function shuffleSequence(choices: Choices, seconds: number) {
	if (choices.intensity === 'random') {
		const draw = randomizedSequence(choices, 0);
		if (draw.length > 1 && draw[0] === choices.list[0]) [draw[0], draw[1]] = [draw[1], draw[0]];
		return draw;
	}
	const pool = randomizedSequence(choices, seconds).sort(
		(a, b) => approachability(a) - approachability(b)
	);
	const count = intervalCount(choices, seconds);
	const draw = setupOrder(pool.slice(0, count))
		.concat(pool.slice(count))
		.sort((a, b) => approachability(a) - approachability(b));
	if (draw.length > 1 && draw.slice(0, count).every((id, i) => id === choices.list[i])) {
		const sameSetup = draw.findIndex(
			(id, i) => i > 0 && metadata(id).start === metadata(draw[0]).start
		);
		const other = sameSetup > 0 ? sameSetup : 1;
		if (approachability(draw[0]) !== approachability(draw[other])) return draw;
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
	const links = gentler(current);
	function penalty(id: ExerciseId) {
		const candidate = metadata(id);
		return (
			Number(id === next || id === recent.at(-1)) * 1000 +
			Number(recent.includes(id)) * 500 +
			(links.includes(id) ? links.indexOf(id) * 25 : 200) +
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
	choices = currentChoices(),
	allowed: (id: ExerciseId) => boolean = () => true
) {
	const options = rank(current, next, recent, replacementOptions(choices).filter(allowed));
	const fresh = options.filter((id) => id !== next && !recent.includes(id));
	const nonAdjacent = options.filter((id) => id !== next && id !== recent.at(-1));
	const pool = fresh.length ? fresh : nonAdjacent.length ? nonAdjacent : options.slice(0, 1);
	const easier = pool.find((id) => gentler(current).includes(id));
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

export function occurrenceOptions(choices: Choices, list: ExerciseId[], index: number) {
	const next = list[index + 1];
	const previous = list[index - 1];
	return rankedReplacements(
		list[index],
		next,
		list.slice(0, index),
		choices,
		(id) => id !== previous && id !== next
	);
}

export function replaceOccurrence(
	workout: Workout,
	choices: Choices,
	index: number,
	exercise: ExerciseId
): Choices {
	const list = workout.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : []));
	const options = occurrenceOptions(choices, list, index);
	if (
		!options.more.includes(exercise) &&
		!options.suggestions.some((option) => option.id === exercise)
	)
		return choices;
	let position = 0;
	const steps = workout.steps.map((step) => {
		if (!('exercise' in step) || position++ !== index) return step;
		return 'duration' in step ? { exercise, duration: step.duration } : { ...step, exercise };
	});
	return { ...choices, list: list.with(index, exercise), exact: { ...workout, steps } };
}

export function sequence(choices: Choices): ExerciseId[] {
	const allowed = replacementOptions(choices);
	if (!allowed.length) return [];
	const list = choices.list.filter((id) => exercises.includes(id));
	if (!list.length) return allowed.sort((a, b) => approachability(a) - approachability(b));
	for (const [i, id] of list.entries()) {
		if (allowed.includes(id) && (allowed.length === 1 || id !== list[i - 1])) continue;
		const previous = list[(i + list.length - 1) % list.length];
		const next = list[(i + 1) % list.length];
		const ranked = rank(id, next, [previous], allowed);
		list[i] = ranked.find((option) => !list.includes(option)) ?? ranked[0] ?? id;
	}
	return list;
}

export function readChoices(): Choices {
	const choices = resolvePreferences(defaults);
	// Older installations may have excluded every low-intensity option.
	if (!replacementOptions(choices).length && !storedPreferences().explicit.intensity)
		choices.intensity = 'random';
	if (choices.intensity === 'random' && !choices.change)
		choices.list = randomizedSequence(choices, 0);
	return { ...choices, list: sequence(choices) };
}

export function preferencesDiffer(choices: Choices) {
	const saved = readChoices();
	return (
		(['standing', 'easy', 'quiet', 'chair', 'wall', 'morePrep'] as const).some(
			(k) => !!choices[k] !== !!saved[k]
		) ||
		choices.intensity !== saved.intensity ||
		choices.rest !== saved.rest ||
		(choices.seconds ?? 120) !== (saved.seconds ?? 120) ||
		(['excludedExercises', 'excludedGroups'] as const).some(
			(k) => [...(choices[k] ?? [])].sort().join() !== [...(saved[k] ?? [])].sort().join()
		) ||
		(choices.intensity !== 'random' && choices.list.join() !== saved.list.join())
	);
}

export function avoidExercise(id: ExerciseId) {
	const choices = readChoices();
	const updated = {
		...choices,
		excludedExercises: [...new Set([...(choices.excludedExercises ?? []), id])]
	};
	updated.list = sequence(updated);
	if (!updated.list.length) return 'unavailable';
	if (draft) {
		const active = currentChoices();
		const next = {
			...active,
			excludedExercises: [...new Set([...(active.excludedExercises ?? []), id])]
		};
		next.list = sequence(next);
		if (!next.list.length) return 'unavailable';
		setDraft(next);
	}
	return rememberPreferences(updated, ['excludedExercises']) ? 'saved' : 'temporary';
}

export function allowExercise(id: ExerciseId) {
	const saved = readChoices();
	return rememberPreferences(
		{ excludedExercises: saved.excludedExercises?.filter((item) => item !== id) },
		['excludedExercises']
	);
}

export function intervalCount(choices: Choices, seconds: number) {
	const rest = choices.pacingRest ?? choices.rest;
	return Math.max(
		1,
		choices.includeAll ? replacementOptions(choices).length : 0,
		Math.round((seconds + rest) / (30 + rest))
	);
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

// Freeze group draws too: encoded group steps otherwise redraw on every launch.
function snapshot(workout: Workout): Workout | undefined {
	try {
		if (!Array.isArray(workout.steps)) return;
		return parseWorkout({
			...workout,
			steps: workout.steps.map((step) =>
				'group' in step ? { exercise: step.exercise, duration: step.duration } : step
			)
		});
	} catch {
		return;
	}
}

export function replay(choices = currentChoices()) {
	const saved = readChoices();
	const workout = saved.replay && snapshot(saved.replay);
	if (workout && compatible(workout, choices) && compatible(workout, saved)) return workout;
}

export function feedbackChange() {
	return readChoices().change;
}

export function saveFeedback(answer: Feedback | undefined, sessionId: string, workout: Workout) {
	const data = storedPreferences();
	if (!answer) {
		if (data.before?.session !== sessionId) return 'saved';
		data.recommendation = data.before.recommendation;
		delete data.before;
		return savePreferences(data) ? 'saved' : 'temporary';
	}
	// Restore only the prior recommendation; read explicit choices afresh.
	if (data.before?.session !== sessionId)
		data.before = { session: sessionId, recommendation: data.recommendation };
	const base = data.before.recommendation;
	const choices = resolvePreferences(defaults, { ...data, recommendation: base });
	choices.list = sequence(choices);
	const actual = snapshot(workout);
	if (answer === 'right' && actual) {
		choices.replay = actual;
		choices.change = 'repeat';
	} else if (answer === 'hard' || answer === 'easy') {
		choices.change = 'unchanged';
		choices.replay = undefined;
		const duration =
			workout.repeat && 'duration' in workout.repeat
				? workout.repeat.duration
				: (choices.seconds ?? 120);
		const count = intervalCount(choices, duration);
		const active = replacementOptions(draft ? currentChoices() : choices);
		const pool = replacementOptions(choices).filter((id) => active.includes(id));
		const ids = actual?.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : [])) ?? [];
		const source = ids.length ? ids : choices.list.slice(0, count);
		const positions = Array.from(source.keys());
		if (answer === 'hard')
			positions.sort((a, b) => approachability(source[b]) - approachability(source[a]));
		const kinds =
			answer === 'hard' ? (['variation', 'different'] as const) : (['progression'] as const);
		adjust: for (const kind of kinds) {
			for (const i of positions) {
				const id = source[i];
				const candidates =
					kind === 'progression'
						? progressions(id)
						: kind === 'variation'
							? alternatives[id].variation
							: alternatives[id].substitutions;
				const candidate = candidates.find(
					(option) => pool.includes(option) && option !== source[i - 1] && option !== source[i + 1]
				);
				if (!candidate) continue;
				choices.list = sequence({ ...choices, list: source.with(i, candidate) });
				choices.change = kind;
				break adjust;
			}
		}
		if (choices.change === 'unchanged' && answer === 'hard' && !choices.fixedRest && count > 1) {
			const longer = Math.min(choices.rest + 5, restLimit(count, duration));
			if (longer > choices.rest) {
				choices.pacingRest ??= choices.rest;
				choices.rest = longer;
				choices.change = 'recovery';
			}
		}
		if (
			choices.change === 'unchanged' &&
			answer === 'hard' &&
			actual &&
			compatible(actual, choices)
		) {
			choices.replay = actual;
			choices.change = 'repeat';
		}
	}
	data.recommendation = { ...base, replay: choices.replay, change: choices.change };
	if (choices.change === 'recovery') data.recommendation.rest = choices.rest;
	if (
		choices.change === 'variation' ||
		choices.change === 'different' ||
		choices.change === 'progression'
	)
		data.recommendation.list = choices.list;
	const saved = savePreferences(data);
	if (answer === 'easy' && choices.change === 'unchanged') return 'unavailable';
	return saved ? 'saved' : 'temporary';
}

export function circuit(choices: Choices, seconds: number, minimum = 1): Workout {
	const exact = choices.exact;
	if (
		exact?.repeat &&
		'duration' in exact.repeat &&
		exact.repeat.duration === seconds &&
		exact.steps.length >= minimum &&
		compatible(exact, choices)
	)
		return exact;
	const list = sequence(choices);
	if (!list.length) throw new Error('no-exercises');
	// Retain the user's compatible prefix, then exhaust fresh options before cycling.
	const reserve = replacementOptions(choices).filter((id) => !list.includes(id));
	list.push(...reserve.sort((a, b) => approachability(a) - approachability(b)));
	if (list.length > 1 && list.at(-1) === list[0]) list.pop();
	const rest = choices.rest;
	// Split the available work evenly, rather than ending on rest or a tiny final interval.
	const capacity = Math.max(1, Math.floor((seconds + rest) / (10 + rest)));
	const count = Math.max(minimum, Math.min(capacity, intervalCount(choices, seconds)));
	const active = seconds - (count - 1) * rest;
	const interval = Math.floor(active / count);
	if (interval < 1) throw new Error('infeasible-rest');
	// Bound encoded links even for goals outside the quick editor's limits.
	const compact = count > 150;
	const firstRoutine =
		seconds === 120 && rest === 10 && count === 3 && intro.every((id, i) => list[i] === id);
	const steps = Array.from({ length: compact ? list.length : count }, (_, i) => ({
		exercise: list[i % list.length],
		duration: firstRoutine ? (i === 2 ? 40 : 30) : interval + Number(!compact && i < active % count)
	}));
	return {
		v: 1,
		...(choices.intensity && { intensity: choices.intensity }),
		rest: count === 1 ? 0 : rest,
		steps,
		repeat: { duration: seconds }
	};
}

export function extensionSeconds(original: number, elapsed: number, target?: number) {
	return Math.max(
		0,
		Math.min(original, 120, target !== undefined && target > elapsed ? target - elapsed : Infinity)
	);
}

export function continuation(
	seconds: number,
	recent: ExerciseId[],
	choices = currentChoices()
): Workout | undefined {
	const pool = replacementOptions(choices);
	if (!pool.length || !Number.isSafeInteger(seconds) || seconds < 1) return;
	const history = recent.filter((id) => exercises.includes(id)).slice(-4);
	const list: ExerciseId[] = [];
	const count = Math.min(intervalCount(choices, seconds), pool.length);
	while (list.length < count) {
		const last = history.at(-1);
		const previous = last && metadata(last);
		function cost(id: ExerciseId) {
			const move = metadata(id);
			const load = muscleGroups.filter(
				(group) =>
					members[group].includes(id) &&
					history.slice(-2).some((prior) => members[group].includes(prior))
			).length;
			return (
				Number(id === last) * 1000 +
				Number(history.includes(id)) * 30 +
				Number(!!previous && previous.end !== move.start) * 16 +
				Number(!!previous && previous.framing !== move.framing) * 3 +
				Number(move.difficulty > (previous?.difficulty ?? 1)) * 50 +
				load * 5 +
				approachability(id) -
				Number(!!last && gentler(last).includes(id)) * 4
			);
		}
		const fresh = pool.filter((id) => !list.includes(id));
		const next = fresh.sort((a, b) => cost(a) - cost(b))[0];
		list.push(next);
		history.push(next);
	}
	return circuit({ ...choices, list, exact: undefined, includeAll: false }, seconds);
}

export function prepareToday(
	data: { goals: Goal[]; workouts: Entry[] },
	today: string,
	choices: Choices,
	inactiveDays = 7
) {
	const goal = data.goals.find((g) => g.start <= today && (!g.end || g.end >= today));
	const next = data.goals
		.filter((g) => g.start > today)
		.sort((a, b) => a.start.localeCompare(b.start))[0];
	const last = data.workouts.reduce((latest, w) => {
		if (
			!(w.start instanceof Date) ||
			!Number.isFinite(w.start.getTime()) ||
			!(w.duration > 0 || w.exercises > 0)
		)
			return latest;
		const day = localDay(w.start);
		return day <= today && day > latest ? day : latest;
	}, '');
	const returning = !!last && last <= dayOffset(today, -inactiveDays);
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
