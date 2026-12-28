import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { Given, When, Then } = createBdd();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const advance = (page: Page, seconds: number) =>
	page.evaluate(
		(s) => (window as typeof window & { __alez: { advance(s: number): void } }).__alez.advance(s),
		seconds
	);

Given(/^a scheduled 30 second timer with history (on|off)$/, async ({ page }, history: string) => {
	await page.goto('./');
	await expect(page.getByTestId('planner-start')).toBeVisible();
	const workout = {
		v: 1,
		rest: 0,
		steps: [{ exercise: 'march-in-place', duration: 30 }],
		repeat: { duration: 30 }
	};
	await page.evaluate(
		({ workout, history }) => {
			localStorage.setItem('alez.saveWorkouts', history);
			return new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('alez');
				open.onerror = () => reject(new Error(open.error?.message));
				open.onsuccess = () => {
					const tx = open.result.transaction(['scheduled', 'goals'], 'readwrite');
					tx.objectStore('scheduled').add({
						id: 'extra',
						status: 'planned',
						scheduledAt: new Date(Date.now() + 3600000),
						cue: '',
						timeZone: 'UTC',
						routine: {
							version: 1,
							workout,
							timerOnly: true,
							preferences: { camera: false, sound: false }
						}
					});
					tx.objectStore('goals').add({
						start: '2025-01-01',
						createdAt: new Date(),
						period: 'daily',
						minimumDuration: 30,
						minimumNrOfWorkouts: 2
					});
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(new Error(tx.error?.message));
					open.result.close();
				};
			});
		},
		{ workout, history }
	);
	await page.goto(
		`./workouts/${Buffer.from(JSON.stringify(workout)).toString('base64url')}/?plan=extra`
	);
	await button(page, 'Start workout').click();
	await button(page, 'Start now').click();
});

When('I finish the planned timer and one extra block', async ({ page }) => {
	for (const duration of ['30 sec', '1 min']) {
		await advance(page, 35);
		await expect(button(page, 'Done')).toBeEnabled();
		await expect(page.getByText(`${duration} completed`, { exact: true })).toBeVisible();
		await button(page, 'Continue for 30 sec').click();
	}
});

When('I reload during another extension and finish early', async ({ page }) => {
	await advance(page, 18);
	await expect(page.getByTestId('workout-clock')).toContainText('1:13');
	await page.reload();
	await button(page, 'Start workout').click();
	await expect(page.getByRole('heading', { name: 'Interrupted workout · 1:13' })).toBeVisible();
	await button(page, 'Resume').click();
	await expect(page.getByTestId('workout-clock')).toContainText('1:13');
	await button(page, 'Resume').click();
	await advance(page, 4);
	await button(page, 'Finish').click();
	await button(page, 'Finish workout').click();
});

Then(
	/^one 77 second recap returns to Today with history (on|off)$/,
	async ({ page }, history: string) => {
		await expect(button(page, 'Done')).toBeEnabled();
		await expect(page.getByRole('heading')).toContainText('1 min 17 sec');
		await button(page, 'Workout details').click();
		await expect(page.getByText(history === 'on' ? '0 → 1/2' : '0 → 0/2')).toBeVisible();
		await expect(page.getByTestId('result')).toHaveCount(3);
		await button(page, 'Done').evaluate((node: HTMLButtonElement) => {
			node.click();
			node.click();
		});
		await expect(page.getByTestId('planner-start')).toBeVisible();
		const state = await page.evaluate(async () => {
			const db = await new Promise<IDBDatabase>((resolve) => {
				const open = indexedDB.open('alez');
				open.onsuccess = () => resolve(open.result);
			});
			const rows = (table: string) =>
				new Promise<{ id: number; workoutId?: number; duration: number; status: string }[]>(
					(resolve) => {
						const request = db.transaction(table).objectStore(table).getAll();
						request.onsuccess = () => resolve(request.result);
					}
				);
			const result = {
				workouts: await rows('workouts'),
				steps: await rows('workoutSteps'),
				plans: await rows('scheduled'),
				drafts: await rows('drafts'),
				history: localStorage.getItem('alez.saveWorkouts'),
				interruption: sessionStorage.getItem('alez.interrupted')
			};
			db.close();
			return result;
		});
		expect(state.history).toBe(history);
		expect(state.interruption).toBeNull();
		expect(state.drafts).toHaveLength(0);
		expect(state.plans).toMatchObject([{ status: 'completed' }]);
		expect(state.plans[0].workoutId).toBe(state.workouts[0]?.id);
		expect(state.workouts).toMatchObject(
			history === 'on' ? [{ duration: 77, extended: true, outcome: 'partial' }] : []
		);
		expect(state.steps.map((s) => s.duration)).toEqual(history === 'on' ? [30, 30, 17] : []);
	}
);
