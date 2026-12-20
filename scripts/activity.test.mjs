import assert from 'node:assert/strict';
import test from 'node:test';
import { connectGameBus } from '../src/lib/gamebus.ts';
import { localDay, progress } from '../src/lib/goals.ts';
import { activityEntry, hasEffort } from '../src/lib/lifecycle.ts';

function activity(elapsed, source = 'timer') {
	return {
		sessionId: 'continued',
		verificationEligible: source === 'camera',
		workout: { steps: [{ exercise: 'squat', duration: 600 }] },
		elapsed,
		isCompleted: elapsed >= 600,
		completedRounds: Number(elapsed >= 600),
		results: [
			{
				exercise: 'squat',
				round: 1,
				stepIndex: 0,
				quality: null,
				reps: 0,
				held: 0,
				elapsed,
				source,
				partial: elapsed < 600
			}
		]
	};
}

test('one continuation can qualify; separate sessions do not combine or manufacture scores', () => {
	const start = new Date(2026, 11, 20);
	const goal = {
		start: localDay(start),
		minimumDuration: 600,
		minimumNrOfWorkouts: 3,
		period: 'weekly'
	};
	const count = (times, extra = {}) =>
		progress(
			{ ...goal, ...extra },
			times.map((t) => activityEntry(activity(t), start)),
			goal.start
		)[0].count;
	assert.equal(count([600, 600, 30]), 2);
	assert.equal(count([600, 600, 600]), 3);
	assert.equal(count([300, 300]), 0);
	assert.equal(count([600], { minimumQuality: 0 }), 0);
	assert.equal(count([300], { minimumDuration: 30, minimumNrOfExercises: 1 }), 0);
	assert.equal(hasEffort({ ...activity(0), elapsed: 30 }), false);
});

test('GameBus creates once, excluding mixed, zero-effort and ineligible sessions', (t) => {
	const messages = [];
	const parent = { postMessage: (message) => messages.push(message) };
	let receive;
	globalThis.window = {
		parent,
		addEventListener: (_, listener) => (receive = listener),
		removeEventListener() {},
		setTimeout,
		clearTimeout
	};
	const bridge = connectGameBus(() => {});
	t.after(() => {
		bridge.destroy();
		delete globalThis.window;
	});
	const send = (data) => receive({ source: parent, origin: 'https://example.test', data });
	send({ type: 'TASK', data: {} });
	const finish = (s) => {
		bridge.start();
		bridge.finish(s);
	};
	const valid = activity(600, 'camera');
	finish(activity(0, 'camera'));
	finish({ ...valid, sessionId: undefined, verificationEligible: undefined });
	finish({ ...valid, verificationEligible: false });
	finish({ ...valid, results: [...valid.results, ...activity(1).results] });
	finish(activity(600, 'manual'));
	assert.deepEqual(messages, [{ type: 'IFRAME_READY' }]);
	finish(valid);
	finish(valid);
	assert.equal(messages[1].type, 'SILENT_ACTIVITY');
	send({
		type: 'ACTIVITY_RESULT',
		requestId: messages[1].requestId,
		data: { operation: 'create', success: false }
	});
	finish(valid);
	assert.equal(messages.length, 2);
});

// Set ALEZ_DEV_URL to a running Vite origin for the real IndexedDB test.
test(
	'consent, recovery and concurrent finalization in IndexedDB',
	{ skip: !process.env.ALEZ_DEV_URL },
	async (t) => {
		const { chromium } = await import('@playwright/test');
		const browser = await chromium.launch();
		t.after(() => browser.close());
		const page = await browser.newPage();
		await page.goto(new URL('/src/lib/history.ts', process.env.ALEZ_DEV_URL).href);
		const result = await page.evaluate(
			async ([empty, partial, complete]) => {
				const { saveDraft, loadDraft, setRecording, saveWorkout, history } =
					await import('/src/lib/history.ts');
				const save = (s) => saveWorkout(s, Date.now(), 0, s.elapsed, 'mediapipe');
				const id = partial.sessionId;
				const declined = [await save(complete), await saveDraft(id, partial)];
				await setRecording(true);
				const zero = await save(empty);
				await saveDraft(id, partial);
				await saveDraft(id, complete);
				const recovered = (await loadDraft()).state;
				const saved = await Promise.all([save(recovered), save(recovered)]);
				const stale = await saveDraft(id, partial);
				const cleared = !(await loadDraft());
				await save({ ...partial, sessionId: 'early' });
				await saveDraft('discard', partial);
				await setRecording(false);
				const off = await save({ ...complete, sessionId: 'unsaved' });
				await setRecording(true);
				const workouts = (await history()).workouts.map((w) => [
					w.duration,
					w.exercises,
					w.verificationEligible,
					w.quality ?? null
				]);
				return {
					declined,
					zero,
					saved: saved.filter(Boolean).length,
					stale,
					cleared,
					off,
					workouts,
					revoked: !(await loadDraft())
				};
			},
			[activity(0), activity(30), activity(600)]
		);
		assert.deepEqual(result, {
			declined: [false, false],
			zero: false,
			saved: 1,
			stale: false,
			cleared: true,
			off: false,
			workouts: [
				[30, 0, false, null],
				[600, 1, false, null]
			],
			revoked: true
		});
	}
);
