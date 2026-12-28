import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { goals, workouts } from '../goal-fixture';

const { Given, When, Then } = createBdd();

Given('the December goal history is stored on this device', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-20T12:00:00'));
	await page.goto('goals/');
	await expect(page.getByRole('button', { name: 'New goal' }).first()).toBeEnabled();
	await page.evaluate(
		async ({ goals, workouts }) => {
			const db = await new Promise<IDBDatabase>((resolve, reject) => {
				const request = indexedDB.open('alez');
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(new Error(request.error?.message));
			});
			const tx = db.transaction(['goals', 'workouts', 'workoutSteps', 'coverage'], 'readwrite');
			tx.objectStore('coverage').add({ at: +new Date(2026, 8, 1), enabled: true });
			for (const goal of goals) tx.objectStore('goals').add(goal);
			workouts.forEach(({ exercises, ...w }) => {
				tx.objectStore('workouts').add({ ...w, status: 'completed' });
				for (let j = 0; j < exercises; j++)
					tx.objectStore('workoutSteps').add({ workoutId: w.id, status: 'completed' });
			});
			await new Promise<void>((resolve, reject) => {
				tx.oncomplete = () => resolve();
				tx.onerror = () => reject(new Error(tx.error?.message));
			});
			db.close();
		},
		{ goals, workouts }
	);
	await page.reload();
});
Then('the dashboard separates live progress from closed weeks', async ({ page }) => {
	await expect(page.getByText(/reached your goal!/)).toBeVisible();
	await page.getByRole('link', { name: 'History' }).click();
	await expect(page.getByText('2 of 3 weeks met', { exact: false })).toBeVisible();
	await page.getByRole('link', { name: 'Overview' }).click();
	await expect(page.getByText(/3 workouts completed this week/)).toBeVisible();
});
When("I inspect Friday's workout and compare the next goal", async ({ page }) => {
	const friday = page.getByRole('button', { name: /^Fri 18, Friday, December 18/ });
	await friday.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toContainText('8 minutes of exercise');
	await page.keyboard.press('Escape');
	await expect(friday).toBeFocused();
	await page.getByText('See what changes').click();
	await expect(page.getByRole('dialog')).toContainText(/4\s*\/\s*6/);
	await page.keyboard.press('Escape');
});
When('I plan a Monday workout and reload', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-21T12:00:00'));
	await page.reload();
	await page.getByRole('button', { name: /^Mon 21,/ }).click();
	await page.locator('#cue').fill('after lunch');
	await page.getByText('Save plan', { exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
	await page.reload();
});
Then('a new week begins without credit for the plan', async ({ page }) => {
	await expect(page.getByRole('heading', { name: 'Ready for your first workout?' })).toBeVisible();
	await expect(page.getByRole('button', { name: /Workouts counted: 0 of 3/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Sun 27,/ })).toBeVisible();
});
Then('my Monday plan can be edited without counting as a workout', async ({ page }) => {
	await page.getByRole('button', { name: /^Mon 21, .*Planned at 18:00/ }).click();
	await expect(page.locator('#cue')).toHaveValue('after lunch');
	await page.locator('#cue').fill('cancelled');
	await page.keyboard.press('Escape');
	await expect(page.getByText(/after lunch/)).toBeVisible();
});

When('I open Progress and reload', async ({ page }) => {
	await page.getByRole('link', { name: 'Progress' }).click();
	await expect(page).toHaveURL(/#progress$/);
	await page.reload();
});
Then('I see the timeline and distinct recorded efforts', async ({ page }) => {
	await expect(page.locator('[data-position]')).toHaveCount(13);
	await expect(page.locator('[data-day].active')).toHaveCount(7);
	await expect(page.getByText('Active days: 39 · Counted: 31')).toBeVisible();
	await expect(page.getByText('83%', { exact: true })).toBeVisible();
	await expect(page.getByText(/by Tuesday/)).toBeVisible();
});
Then('I can filter and inspect a date without losing the period', async ({ page }) => {
	await page.getByRole('combobox', { name: 'Filter by goal' }).click();
	await page.getByRole('option', { name: /Weekly/ }).click();
	await expect(page.locator('[data-position]')).toHaveCount(4);
	await expect(page.getByText('Active days: 13 · Counted: 10')).toBeVisible();
	const friday = page.locator('[data-day="2026-12-18"]');
	await friday.click();
	await expect(page.getByRole('dialog')).toContainText('8 minutes of exercise');
	await page.keyboard.press('Escape');
	await expect(friday).toBeFocused();
	await expect(page.getByTestId('period-card')).toContainText(/3\s*\/\s*3/);
	await page.getByRole('link', { name: 'History' }).click();
	await expect(page).toHaveURL(/#history$/);
	await expect(page.getByRole('heading', { name: 'Goal history' })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(/#progress$/);
	await expect(page.locator('[data-position]')).toHaveCount(4);
});
