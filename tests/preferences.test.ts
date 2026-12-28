import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
	avoidExercise,
	circuit,
	clearRecommendations,
	currentChoices,
	customize,
	dismissSuggestion,
	hasPreferences,
	occurrenceOptions,
	preferencesDiffer,
	readChoices,
	rememberPreferences,
	replaceOccurrence,
	replay,
	resetPreferences,
	saveFeedback,
	setDraft,
	suggestionDismissed,
	type Choices
} from '../src/lib/today.ts';
import {
	changedPreferences,
	rememberedFields,
	resolvePreferences,
	storedPreferences
} from '../src/lib/today-preferences.ts';
import {
	appearanceCache,
	readDeviceFlag,
	rememberAppearance
} from '../src/lib/device-preferences.ts';

function storage(t: TestContext) {
	const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	const values = new Map<string, string>();
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: {
			getItem: (key: string) => values.get(key) ?? null,
			setItem: (key: string, value: string) => values.set(key, value),
			removeItem: (key: string) => values.delete(key)
		}
	});
	t.after(() => {
		setDraft();
		if (old) Object.defineProperty(globalThis, 'localStorage', old);
		else Reflect.deleteProperty(globalThis, 'localStorage');
	});
	return values;
}

test('fresh install, opening, cancel and session overrides do not write', (t) => {
	const values = storage(t);
	const original = readChoices();
	const draft = customize(original, { ...original, quiet: true, rest: 14 });
	setDraft(draft);
	assert.ok(preferencesDiffer(currentChoices()));
	setDraft();
	assert.deepEqual(currentChoices(), original);
	assert.equal(hasPreferences(), false);
	assert.equal(values.size, 0);
});

test('only final changes, not a suggested duration, swapped movement or earlier draft, are saved', (t) => {
	const values = storage(t);
	const opened: Choices = {
		...readChoices(),
		seconds: 90,
		quiet: true,
		excludedGroups: ['core', 'upper']
	};
	const edited: Choices = { ...opened, list: ['squat'], excludedGroups: ['upper', 'core'] };
	rememberPreferences(edited, changedPreferences(edited, opened), opened);
	assert.equal(values.has('alez.today'), false);
	edited.easy = true;
	rememberPreferences(edited, changedPreferences(edited, opened), opened);
	assert.deepEqual(rememberedFields(), ['easy']);
	assert.deepEqual(storedPreferences().explicit, { easy: true });
});

test('repeat saves a filtered draw as the exercise actually performed', (t) => {
	storage(t);
	saveFeedback('right', 'session', {
		v: 1,
		rest: 10,
		steps: [{ exercise: 'march-in-place', filter: { standing: true }, duration: 30 }]
	});
	assert.deepEqual(replay()?.steps, [{ exercise: 'march-in-place', duration: 30 }]);
});

test('Reset targets only named restrictions, preserving repeat, saved avoidance and device settings', (t) => {
	const values = storage(t);
	values.set('alez.camera', '1');
	values.set('alez.sound', '0');
	const workout = circuit(readChoices(), 90);
	saveFeedback('right', 'session', workout);
	avoidExercise('plank');
	rememberPreferences({ seconds: 60, quiet: false, rest: 0 }, ['seconds', 'quiet', 'rest']);
	assert.deepEqual(rememberedFields(), ['quiet', 'rest', 'seconds']);
	resetPreferences();
	assert.deepEqual(rememberedFields(), []);
	assert.deepEqual(storedPreferences().explicit, { excludedExercises: ['plank'] });
	assert.deepEqual(replay(), workout);
	assert.equal(readDeviceFlag('camera'), true);
	assert.equal(readDeviceFlag('sound'), false);
});

test('old default A follows safer B after unrelated edits and two reloads, intentional A does not', (t) => {
	const values = storage(t);
	const a = readChoices();
	const b = { ...a, rest: a.rest + 5 };
	for (const explicit of [false, true]) {
		values.clear();
		if (explicit) rememberPreferences(a, ['rest']);
		else values.set('alez.today', JSON.stringify({ ...a, fixedRest: true, seconds: 600 }));
		const resolved = resolvePreferences(b);
		rememberPreferences({ ...resolved, quiet: true, morePrep: true, seconds: 120 }, ['quiet']);
		const persisted = values.get('alez.today');
		for (let reload = 0; reload < 2; reload++) {
			assert.equal(resolvePreferences(b).rest, explicit ? a.rest : b.rest);
			assert.deepEqual(
				storedPreferences().explicit,
				explicit ? { rest: a.rest, quiet: true } : { quiet: true }
			);
			assert.equal(values.get('alez.today'), persisted);
		}
	}
});

test('ambiguous legacy data remains recoverable, only conservative limits apply', (t) => {
	const values = storage(t);
	const old = {
		standing: true,
		wall: true,
		rest: 25,
		seconds: 60,
		list: ['plank'],
		excludedExercises: ['squat'],
		excludedGroups: ['core'],
		replay: circuit(readChoices(), 120)
	};
	values.set('alez.today', JSON.stringify(old));
	const result = readChoices();
	assert.ok(result.standing && !result.wall);
	assert.equal(result.seconds, 60);
	assert.equal(result.rest, 25);
	assert.equal(replay(), undefined);
	assert.deepEqual(result.excludedGroups, ['core']);
	assert.deepEqual(result.excludedExercises, ['squat']);
	assert.equal(hasPreferences(), false);
	assert.equal(values.get('alez.today'), JSON.stringify(old));
	rememberPreferences({ ...result, quiet: true }, ['quiet']);
	assert.deepEqual(storedPreferences().legacy, old);
	assert.deepEqual(storedPreferences().explicit, { quiet: true });
	clearRecommendations();
	assert.equal(storedPreferences().legacy?.replay, undefined);
	assert.deepEqual(readChoices().excludedExercises, ['squat']);
});

test('reset preserves exclusions and other choices; undo merges later changes', (t) => {
	const values = storage(t);
	values.set('alez.camera', '0');
	values.set('alez.saveWorkouts', 'off');
	rememberPreferences({ rest: 14, standing: true }, ['rest', 'standing']);
	avoidExercise('squat');
	const undo = resetPreferences();
	assert.equal(hasPreferences(), false);
	assert.equal(readChoices().rest, 10);
	assert.deepEqual(readChoices().excludedExercises, ['squat']);
	rememberPreferences({ rest: 20 }, ['rest']);
	avoidExercise('plank');
	undo();
	assert.ok(readChoices().standing);
	assert.equal(readChoices().rest, 20);
	assert.deepEqual(new Set(readChoices().excludedExercises), new Set(['plank', 'squat']));
	assert.equal(values.get('alez.camera'), '0');
	assert.equal(values.get('alez.saveWorkouts'), 'off');
});

test('feedback and replay never promote generated session values, undo is scoped', (t) => {
	storage(t);
	rememberPreferences({ seconds: 600 }, ['seconds']);
	const workout = circuit(readChoices(), 120);
	saveFeedback('right', 'one', workout);
	assert.deepEqual(replay(), workout);
	saveFeedback('hard', 'two', workout);
	rememberPreferences({ ...readChoices(), quiet: true }, ['quiet']);
	saveFeedback(undefined, 'one', workout);
	assert.equal(storedPreferences().before?.session, 'two');
	saveFeedback(undefined, 'two', workout);
	assert.deepEqual(replay(), workout);
	assert.deepEqual(storedPreferences().explicit, { seconds: 600, quiet: true });
	for (const key of ['quiet', 'shorter', 'morePrep', 'timer', 'repeat']) {
		dismissSuggestion(key, 42);
		assert.ok(suggestionDismissed(key, 42));
		assert.ok(!suggestionDismissed(key, 43));
	}
	clearRecommendations();
	assert.equal(replay(), undefined);
	assert.deepEqual(storedPreferences().explicit, { seconds: 600, quiet: true });
});

test('device denials survive changes and only deliberate appearance choices override a new default', (t) => {
	const values = storage(t);
	values.set('alez.camera', '0');
	values.set('alez.mode', 'light');
	values.set('alez.speech', '0');
	assert.equal(values.get(appearanceCache('light')), 'light');
	assert.equal(values.get(appearanceCache('system')), 'system');
	assert.equal(values.has('alez.appearance'), false);
	rememberAppearance('light');
	assert.equal(values.get(appearanceCache('system')), 'light');
	assert.equal(readDeviceFlag('camera'), false);
	assert.equal(readDeviceFlag('speech'), false);
	assert.equal(readDeviceFlag('sound', false), false);
	assert.equal(readDeviceFlag('sound', true), true);
	assert.ok(!values.has('alez.sound') && !values.has('alez.saveWorkouts'));
});

test('adding one exclusion cannot promote a previous temporary removal or revoke an avoidance', (t) => {
	storage(t);
	avoidExercise('plank');
	const temporary: Choices = {
		...readChoices(),
		excludedExercises: ['squat'],
		excludedGroups: ['upper']
	};
	rememberPreferences(
		{ ...temporary, excludedExercises: ['squat', 'burpee'], excludedGroups: ['upper', 'core'] },
		['excludedExercises', 'excludedGroups'],
		temporary
	);
	assert.deepEqual(new Set(readChoices().excludedExercises), new Set(['plank', 'burpee']));
	assert.deepEqual(readChoices().excludedGroups, ['core']);
});

test('prototype namespace is pinned and cannot write through to real preferences', async (t) => {
	const values = storage(t);
	rememberPreferences({ rest: 12 }, ['rest']);
	values.set('alez.prototype', 'sample:demo');
	const scenario = (await import(
		new URL('../src/lib/scenarios.ts?prototype', import.meta.url).href
	)) as typeof import('../src/lib/scenarios.ts');
	t.mock.module('../src/lib/scenarios.ts', { namedExports: { storageKey: scenario.storageKey } });
	const demo = (await import(
		new URL('../src/lib/today-preferences.ts?prototype', import.meta.url).href
	)) as typeof import('../src/lib/today-preferences.ts');
	assert.equal(demo.hasPreferences(), false);
	values.delete('alez.prototype');
	demo.rememberPreferences({ rest: 22 }, ['rest']);
	assert.equal(demo.storedPreferences().explicit.rest, 22);
	assert.ok(values.has('alez.prototype.demo.alez.today'));
	assert.equal(readChoices().rest, 12);
});

test('target one occurrence, preserving timings, rest, neighbors and original plan', (t) => {
	storage(t);
	for (const seconds of [120, 600]) {
		const choices: Choices = { ...readChoices(), quiet: true };
		const workout = circuit(choices, seconds);
		if (seconds === 600) workout.steps[14] = { ...workout.steps[0] };
		const plan = structuredClone(workout);
		const list = workout.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : []));
		const options = occurrenceOptions(choices, list, 0);
		const ids = [...options.suggestions.map((s) => s.id), ...options.more];
		assert.ok(!ids.includes(list[1]) && !ids.includes('jumping-jack'));
		const edit = replaceOccurrence(workout, choices, 0, ids[0]);
		const result = circuit(edit, seconds);
		assert.deepEqual(result.steps[0], { ...plan.steps[0], exercise: ids[0] });
		assert.deepEqual(result.steps.slice(1), plan.steps.slice(1));
		assert.equal(result.rest, plan.rest);
		assert.deepEqual(workout, plan);
		assert.deepEqual(storedPreferences().explicit, {});
	}
});
