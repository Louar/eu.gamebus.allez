import assert from 'node:assert/strict';
import test from 'node:test';
import { simulateHistory } from '../src/lib/goal-preview.ts';
import { dayOffset, localDay, meets, monday } from '../src/lib/goals.ts';
import { progressIndex } from '../src/lib/progress.ts';

for (const today of ['2026-12-20', '2026-12-21', '2027-01-01', '2028-02-29']) {
	test(`deterministic isolated scenario states on ${today}`, () => {
		const first = simulateHistory(today, 'first');
		assert.deepEqual(first, { goals: [], workouts: [], coverage: [], plan: undefined });
		for (const [scenario, count] of [
			['sample', 1],
			['reached', 3],
			['returning', 0]
		]) {
			const data = simulateHistory(today, scenario);
			assert.deepEqual(data, simulateHistory(today, scenario));
			assert.ok(data.workouts.every((w) => localDay(w.start) <= today));
			const index = progressIndex(data, today);
			const { goal, row } = index.days.get(today).slot;
			assert.equal(row.start, monday(today));
			assert.equal(row.count, count);
			assert.equal(row.met, scenario === 'reached');
			assert.equal(index.returning, scenario === 'returning');
			assert.equal(goal.minimumQuality, undefined);
			const workout = { start: new Date(`${today}T00:00`), duration: 600, exercises: 3 };
			for (const quality of [0, 77, 99, undefined]) assert.ok(meets({ ...workout, quality }, goal));
			if (scenario === 'sample') {
				assert.equal(localDay(data.workouts.at(-1).start), dayOffset(today, -730));
				assert.ok(data.workouts.some((w) => w.duration < 600));
				const past = index.reports[0].rows.slice(1);
				assert.ok(past.some((r) => r.met) && past.some((r) => !r.met));
			}
			data.workouts.unshift(workout);
			const updated = progressIndex(data, today);
			assert.equal(updated.returning, false);
			assert.equal(updated.days.get(today).slot.row.count, count + 1);
		}
	});
}

test('prototype bridge never sends even a camera-verified session', async (t) => {
	const messages = [];
	globalThis.window = {
		parent: { postMessage: (msg) => messages.push(msg) },
		removeEventListener() {}
	};
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: { getItem: () => 'sample:test' }
	});
	t.after(() => {
		delete globalThis.window;
		delete globalThis.localStorage;
	});
	const { connectGameBus } = await import('../src/lib/gamebus.ts');
	const bridge = connectGameBus(() => {});
	bridge.start();
	bridge.finish({ verificationEligible: true, sessionId: 'demo' });
	bridge.destroy();
	assert.deepEqual(messages, []);
});

test(
	'real and prototype storage across Today, workout preview and goals',
	{ skip: !process.env.ALEZ_DEV_URL },
	async (t) => {
		const { chromium, expect } = await import('@playwright/test');
		const browser = await chromium.launch();
		t.after(() => browser.close());
		const context = await browser.newContext({
			baseURL: process.env.ALEZ_DEV_URL,
			viewport: { width: 320, height: 640 }
		});
		const page = await context.newPage();
		await page.goto('/', { waitUntil: 'networkidle' });
		await page.evaluate(async () => {
			const history = await import('/src/lib/history.ts');
			await history.setRecording(true);
			await history.saveDraft('real', { private: true });
		});
		const open = () => page.getByRole('button', { name: 'Settings', exact: true }).click();
		const toggle = page.getByRole('switch', { name: 'Prototyping' });
		const live = await page.context().newPage();
		await live.goto('/', { waitUntil: 'networkidle' });
		await live.evaluate(async () => (await import('/src/lib/offline.ts')).workoutBusy.set(true));
		await open();
		await toggle.click();
		await expect(page.getByText('Switching when active workouts finish.')).toBeVisible();
		assert.equal(await live.evaluate(() => localStorage.getItem('alez.prototype')), null);
		await live.evaluate(async () => (await import('/src/lib/offline.ts')).workoutBusy.set(false));
		await live.close();
		await expect(page.getByRole('radio', { name: 'First visit' })).toBeChecked();
		await page.getByRole('switch', { name: 'Dark mode' }).click();
		await page.getByRole('switch', { name: 'Spoken coaching' }).click();
		await page.goto('/workouts/', { waitUntil: 'networkidle' });
		await open();
		await expect(page.getByRole('switch', { name: 'Spoken coaching' })).toBeChecked();
		await expect(page.getByRole('switch', { name: 'Dark mode' })).toBeChecked();
		for (const name of ['Sample history (2 years)', 'Returning after a break', 'Goal reached']) {
			await page.getByRole('radio', { name }).click();
			await expect(page.getByText(`Prototyping · ${name}`, { exact: true })).toBeVisible();
			await open();
			await expect(page.getByRole('radio', { name })).toBeChecked();
		}
		await page.goto('/goals/', { waitUntil: 'networkidle' });
		await open();
		await expect(page.getByRole('radio', { name: 'Goal reached' })).toBeChecked();
		await page.evaluate(async () => {
			const history = await import('/src/lib/history.ts');
			await history.clearLocalData();
			await history.setRecording(false);
		});
		await toggle.click();
		await expect(page.getByText(/Prototyping ·/)).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'No active goal' })).toBeVisible();
		await open();
		await expect(toggle).not.toBeChecked();
		await expect(page.getByRole('switch', { name: 'Save workouts locally' })).toBeChecked();
		await expect(page.getByRole('switch', { name: 'Dark mode' })).not.toBeChecked();
		assert.deepEqual(
			await page.evaluate(async () => (await import('/src/lib/history.ts')).loadDraft()),
			{ sessionId: 'real', state: { private: true } }
		);
	}
);
