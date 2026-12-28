import type { Choices } from './today.ts';
import { intensities } from './exercise-categories.ts';
import { exercises } from './motion.ts';
import { quickLimits } from './minimal-workout.ts';
import { storageKey } from './scenarios.ts';

export const muscleGroups = ['upper', 'lower', 'core', 'full'] as const;
export const maxSeconds = quickLimits.seconds * quickLimits.rounds;
const flags = ['standing', 'quiet', 'easy', 'wall', 'chair'] as const;
export type Preference =
	| (typeof flags)[number]
	| 'intensity'
	| 'rest'
	| 'seconds'
	| 'excludedGroups'
	| 'excludedExercises';
type Overrides = Partial<Pick<Choices, Preference>>;
const keys: Preference[] = [
	...flags,
	'intensity',
	'rest',
	'seconds',
	'excludedGroups',
	'excludedExercises'
];
type Recommendation = Partial<Pick<Choices, 'list' | 'rest' | 'pacingRest' | 'replay' | 'change'>>;
type Stored = {
	version: 2;
	explicit: Overrides;
	legacy?: Partial<Choices> & { feedbackBase?: unknown };
	recommendation?: Recommendation;
	before?: { session: string; recommendation?: Recommendation };
	dismissed?: Record<string, number>;
};
const temporary = new Map<string, Stored>();
const key = () => storageKey('alez.today');

function validRest(value?: number): value is number {
	return value !== undefined && Number.isInteger(value) && value >= 0 && value <= quickLimits.rest;
}

function fields(input: Overrides, keys: readonly Preference[]): Overrides {
	const result: Overrides = {};
	if (keys.includes('intensity') && input.intensity && intensities.includes(input.intensity))
		result.intensity = input.intensity;
	for (const field of flags) {
		if (keys.includes(field) && typeof input[field] === 'boolean') result[field] = input[field];
	}
	if (keys.includes('rest') && validRest(input.rest)) result.rest = input.rest;
	const seconds = input.seconds;
	if (
		keys.includes('seconds') &&
		seconds !== undefined &&
		Number.isInteger(seconds) &&
		seconds >= 30 &&
		seconds <= maxSeconds
	)
		result.seconds = seconds;
	if (keys.includes('excludedExercises') && Array.isArray(input.excludedExercises))
		result.excludedExercises = exercises.filter((id) => input.excludedExercises?.includes(id));
	if (keys.includes('excludedGroups') && Array.isArray(input.excludedGroups))
		result.excludedGroups = muscleGroups.filter((group) => input.excludedGroups?.includes(group));
	return result;
}

// Read-only migration. A pre-versioned object was a resolved mixture, even
// fixedRest could be inferred. No field in it proves a Customize action.
export function storedPreferences(): Stored {
	const fallback = temporary.get(key());
	if (fallback) return structuredClone(fallback);
	try {
		const value = JSON.parse(localStorage.getItem(key()) ?? 'null') as
			Stored | Stored['legacy'] | null;
		if (value && typeof value === 'object') {
			if (!('version' in value)) return { version: 2, explicit: {}, legacy: value };
			if (value.version !== 2)
				return { version: 2, explicit: {}, legacy: value as Partial<Choices> };
			value.explicit = fields(value.explicit ?? {}, keys);
			return value;
		}
	} catch {
		/* No readable local preferences. */
	}
	return { version: 2, explicit: {} };
}

export function resolvePreferences(defaults: Choices, data = storedPreferences()): Choices {
	const { legacy, explicit, recommendation } = data;
	const limits: Overrides = {};
	if (legacy) {
		Object.assign(limits, fields(legacy, ['excludedExercises', 'excludedGroups']));
		for (const field of ['quiet', 'standing', 'easy'] as const)
			if (legacy[field] === true) limits[field] = true;
		if (validRest(legacy.rest) && legacy.rest > defaults.rest) limits.rest = legacy.rest;
		const { seconds } = fields(legacy, ['seconds']);
		if (seconds && seconds < (defaults.seconds ?? 120)) limits.seconds = seconds;
	}
	const result = { ...defaults, ...limits, ...explicit };
	if (explicit.rest !== undefined || limits.rest !== undefined) result.fixedRest = true;
	if (recommendation) {
		if (Array.isArray(recommendation.list)) result.list = recommendation.list;
		if (!result.fixedRest && validRest(recommendation.rest) && recommendation.rest > result.rest) {
			result.pacingRest = result.rest;
			result.rest = recommendation.rest;
		}
		result.replay = recommendation.replay;
		result.change = recommendation.change;
	}
	return result;
}

export function savePreferences(value: Stored) {
	const id = key();
	try {
		localStorage.setItem(id, JSON.stringify(value));
		temporary.delete(id);
		return true;
	} catch {
		temporary.set(id, value);
		return false;
	}
}

export function clearPreferences() {
	temporary.delete(key());
	try {
		localStorage.removeItem(key());
	} catch {
		temporary.set(key(), { version: 2, explicit: {} });
	}
}

function changedItems<T>(pool: readonly T[], prior: T[] = [], draft: T[], saved: T[] = []) {
	return pool.filter((item) =>
		prior.includes(item) === draft.includes(item) ? saved.includes(item) : draft.includes(item)
	);
}

export function changedPreferences(input: Overrides, opened: Overrides) {
	return keys.filter((key) => {
		if (key === 'excludedGroups' || key === 'excludedExercises')
			return [...(input[key] ?? [])].sort().join() !== [...(opened[key] ?? [])].sort().join();
		return input[key] !== opened[key];
	});
}

export function rememberPreferences(
	input: Partial<Choices>,
	touched: readonly Preference[],
	opened?: Choices
) {
	const patch = fields(input, touched);
	if (!Object.keys(patch).length) return true;
	const data = storedPreferences();
	// An earlier temporary edit may already be visible when the dialog opens.
	if (opened && patch.excludedExercises)
		patch.excludedExercises = changedItems(
			exercises,
			opened.excludedExercises,
			patch.excludedExercises,
			data.explicit.excludedExercises ??
				fields(data.legacy ?? {}, ['excludedExercises']).excludedExercises
		);
	if (opened && patch.excludedGroups)
		patch.excludedGroups = changedItems(
			muscleGroups,
			opened.excludedGroups,
			patch.excludedGroups,
			data.explicit.excludedGroups ?? fields(data.legacy ?? {}, ['excludedGroups']).excludedGroups
		);
	Object.assign(data.explicit, patch);
	return savePreferences(data);
}

export function rememberedFields(explicit = storedPreferences().explicit) {
	return keys.filter((key) => key !== 'excludedExercises' && explicit[key] !== undefined);
}

export function hasPreferences() {
	return rememberedFields().length > 0;
}

export function temporaryPreferences() {
	return temporary.has(key());
}

export function resetPreferences() {
	const scope = key();
	const data = storedPreferences();
	const { excludedExercises, ...prior } = data.explicit;
	data.explicit = excludedExercises ? { excludedExercises } : {};
	savePreferences(data);
	return () => {
		if (scope !== key()) return;
		const latest = storedPreferences();
		latest.explicit = { ...prior, ...latest.explicit };
		savePreferences(latest);
	};
}

export function clearRecommendations() {
	const data = storedPreferences();
	if (!data.legacy && !data.recommendation && !data.before && !data.dismissed) return true;
	delete data.before;
	delete data.recommendation;
	delete data.dismissed;
	if (data.legacy) {
		delete data.legacy.feedbackBase;
		delete data.legacy.replay;
		delete data.legacy.list;
		delete data.legacy.change;
	}
	return savePreferences(data);
}

export function dismissSuggestion(kind: string, trigger: number) {
	const data = storedPreferences();
	data.dismissed = { ...data.dismissed, [kind]: trigger };
	return savePreferences(data);
}

export function suggestionDismissed(kind: string, trigger: number) {
	return storedPreferences().dismissed?.[kind] === trigger;
}
