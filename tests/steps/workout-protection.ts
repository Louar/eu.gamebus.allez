import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { Given, When, Then } = createBdd();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stage = (page: Page, phase: string) =>
	expect(page.getByTestId('stage')).toHaveAttribute('data-stage', phase);
const advance = (page: Page, seconds: number) =>
	page.evaluate(
		(s) => (window as typeof window & { __alez: { advance(s: number): void } }).__alez.advance(s),
		seconds
	);

async function progress(page: Page) {
	return {
		phase: await page.getByTestId('stage').getAttribute('data-stage'),
		movement: await page.getByTestId('current-exercise').locator('h1').innerText(),
		elapsed: await page.getByTestId('workout-clock').innerText(),
		remaining: await page.getByTestId('counter').innerText(),
		bar: await page.getByTestId('exercise-progress').locator('.remaining i').getAttribute('style')
	};
}

Given(/^I enter today's workout with history (on|off)$/, async ({ page }, history: string) => {
	await page.addInitScript((value) => localStorage.setItem('alez.saveWorkouts', value), history);
	await page.goto('./');
	await page.getByTestId('planner-start').getByRole('button').first().click();
	await stage(page, 'ready');
});

When('I begin the five-second countdown', async ({ page }) => {
	await button(page, 'Start now').click();
	await stage(page, 'countdown');
	await expect(page.getByTestId('counter')).toHaveText('5');
});

Then('the rest clock reads {string}', async ({ page }, clock: string) => {
	await stage(page, 'rest');
	await expect(page.getByTestId('rest-clock')).toHaveText(clock);
});

async function readInstructions(page: Page) {
	const before = await progress(page);
	await button(page, 'Exercise instructions').press('Enter');
	await expect(page.getByRole('dialog')).toBeVisible();
	await advance(page, 15);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toBeHidden();
	await advance(page, 2);
	expect(await progress(page)).toEqual(before);
}

When('I read exercise instructions for 15 seconds', async ({ page }) => readInstructions(page));
When('I pause before reading exercise instructions', async ({ page }) => {
	await button(page, 'Pause').click();
	await readInstructions(page);
});
Then('the player is still waiting for Start now', async ({ page }) => {
	await stage(page, 'ready');
	await expect(button(page, 'Start now')).toBeEnabled();
});
Then('the same phase is paused until I resume', async ({ page }) => {
	await expect(button(page, 'Resume')).toBeFocused();
	await page.keyboard.press('Space');
	await expect(button(page, 'Pause')).toBeFocused();
});
Then('the player is exercising', async ({ page }) => stage(page, 'exercise'));
Then('the next movement starts once with 30 seconds left', async ({ page }) => {
	await stage(page, 'exercise');
	await expect(page.getByTestId('current-exercise')).toContainText('Standing reaches');
	await expect(page.getByTestId('counter')).toHaveText('0:30');
	await advance(page, 1);
	await expect(page.getByTestId('counter')).toHaveText('0:29');
	await expect(page.getByTestId('workout-clock')).toContainText('0:41');
});

Then(
	/^I can resume safely after trying (Finish|the logo|browser Back)( while paused)?$/,
	async ({ page }, action: string, paused: string) => {
		const before = await progress(page);
		if (paused) await button(page, 'Pause').click();
		if (action === 'browser Back') {
			const workout = page.url();
			await page.goBack();
			await expect(page).toHaveURL(workout);
		} else if (action === 'the logo') await page.getByRole('link', { name: 'Alez' }).click();
		else await button(page, 'Finish').press('Enter');
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('button', { name: 'Finish workout' })).toBeVisible();
		await advance(page, 15);
		await dialog.getByRole('button', { name: 'Resume' }).press('Enter');
		await expect(dialog).toBeHidden();
		await expect(button(page, 'Pause')).toBeFocused();
		await page.keyboard.press('Space');
		await expect(button(page, 'Resume')).toBeFocused();
		await expect(dialog).toBeHidden();
		expect(await progress(page)).toEqual(before);
		await page.keyboard.press('Space');
		await expect(button(page, 'Pause')).toBeFocused();
	}
);

Then(
	/^confirming Finish ends the workout once with history (on|off)$/,
	async ({ page }, history: string) => {
		await expect(page.getByTestId('workout-clock')).toContainText('0:18');
		// No pose frames were supplied. Switch to timer mode before recording effort.
		await button(page, 'Camera tracking').click();
		await advance(page, 12);
		await button(page, 'Finish').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Finish workout' }).click();
		await stage(page, 'summary');
		await expect(page.getByRole('dialog')).toBeHidden();
		const count = () =>
			page.evaluate(
				() =>
					new Promise<number>((resolve, reject) => {
						const open = indexedDB.open('alez');
						open.onerror = () => reject(new Error(open.error?.message));
						open.onsuccess = () => {
							const rows = open.result.transaction('workouts').objectStore('workouts').count();
							rows.onsuccess = () => resolve(rows.result);
							rows.onerror = () => reject(new Error(rows.error?.message));
							open.result.close();
						};
					})
			);
		await expect.poll(count).toBe(history === 'on' ? 1 : 0);
		expect(await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'))).toBe(history);
	}
);

When(
	/^I activate Start now twice by (Enter|pointer) in (Mirror|Guide|Equal|timer)$/,
	async ({ page }, input: string, view: string) => {
		if (view === 'timer') await button(page, 'Camera tracking').click();
		else
			await page
				.getByRole('group', { name: 'Workout view' })
				.getByRole('button', { name: view })
				.click();
		const start = button(page, 'Start now');
		if (input === 'pointer') await start.dblclick();
		else {
			await start.press('Enter');
			await page.keyboard.press('Enter');
		}
	}
);

Then(
	'countdown survives and Pause and Resume stay in place through work and rest',
	async ({ page }) => {
		await stage(page, 'countdown');
		if (await button(page, 'Resume').isVisible()) await button(page, 'Resume').click();
		const pause = button(page, 'Pause');
		const resume = button(page, 'Resume');
		const position = await pause.boundingBox();
		for (const phase of ['countdown', 'exercise', 'rest']) {
			await stage(page, phase);
			expect(await pause.boundingBox()).toEqual(position);
			await pause.click();
			await expect(resume).toBeVisible();
			expect(await resume.boundingBox()).toEqual(position);
			await resume.click();
			if (phase !== 'rest') await advance(page, phase === 'countdown' ? 5 : 30);
		}
	}
);
