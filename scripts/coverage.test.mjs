import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames } from '../src/lib/motion.ts';
import { encodeWorkout } from '../src/lib/workout.ts';

// Set ALEZ_REPLAY_URL to a VITE_REPLAY=true dev server.
test(
	'camera coverage in the player, recap and IndexedDB',
	{ skip: !process.env.ALEZ_REPLAY_URL },
	async (t) => {
		const { chromium, expect } = await import('@playwright/test');
		const browser = await chromium.launch();
		t.after(() => browser.close());
		const recipe = encodeWorkout({ v: 1, steps: [{ exercise: 'squat', duration: 15 }] });
		for (const mode of ['unavailable', 'measured', 'lost', 'recovered', 'timer']) {
			const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
			if (mode !== 'unavailable')
				await page.addInitScript(() => localStorage.setItem('alez.saveWorkouts', 'on'));
			await page.goto(new URL(`/workouts/${recipe}/`, process.env.ALEZ_REPLAY_URL).href);
			const click = (name) => page.getByRole('button', { name }).click();
			for (const label of ['Start workout', 'Start now', 'Skip countdown']) await click(label);
			const advance = (s) => page.evaluate((s) => window.__alez.advance(s), s);
			const frames = (still) =>
				page.evaluate(
					({ cycle, still }) => {
						const api = window.__alez;
						for (const f of cycle) {
							for (let i = 0; i < 3; i++)
								api.frame({ ...(still ? cycle[0] : f), timestamp: api.now() + 0.05 });
						}
					},
					{ cycle: demoFrames('squat'), still }
				);
			const history = () =>
				page.evaluate(async () => (await (await import('/src/lib/history.ts')).history()).workouts);
			const progress = page.getByTestId('exercise-progress');
			await expect(progress).toContainText('Reps unavailable');
			if (mode === 'measured') {
				await frames(true);
				await expect(progress).toContainText(/0\s*reps/);
				await page.evaluate((f) => {
					const api = window.__alez;
					while (api.now() < 15) api.frame({ ...f, timestamp: api.now() + 0.1 });
				}, demoFrames('squat')[0]);
			} else {
				if (mode === 'lost' || mode === 'recovered') await frames(false);
				await advance(1);
				await expect(page.getByTestId('tracking-overlay')).toBeVisible();
				if (mode === 'timer') await click('Use timer');
				if (mode === 'lost' || mode === 'recovered')
					await expect(progress).toContainText(/1\s*rep/);
				if (mode === 'recovered') {
					await advance(12.5);
					await frames(false);
					await expect(progress).toContainText(/2\s*reps/);
				}
				await advance(15);
			}
			if (mode === 'unavailable' || mode === 'measured') {
				await expect(
					page.getByText(mode === 'measured' ? /didn’t confirm/ : /couldn’t detect/)
				).toBeVisible();
				assert.equal((await history()).length, 0);
				await click(/Record manually/);
				if (mode === 'unavailable') {
					assert.equal((await history()).length, 0);
					await click('Turn on workout history');
					await click('Turn on history and include this workout');
				}
			}
			await expect.poll(async () => (await history()).length).toBe(1);
			const [workout] = await history();
			const step = workout.completedSteps[0];
			assert.equal(step.coverage, mode === 'timer' ? undefined : mode);
			assert.equal(step.repetitions, mode === 'lost' ? 1 : mode === 'recovered' ? 2 : undefined);
			assert.equal(
				step.source,
				mode === 'timer' ? 'timer' : step.repetitions ? 'camera' : 'manual'
			);
			await page.close();
		}
	}
);
