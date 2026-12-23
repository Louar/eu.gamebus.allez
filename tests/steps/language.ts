import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { Given, When, Then } = createBdd();

Given('my browser language is {string}', async ({ page }, language: string) => {
	await page.addInitScript((value) => {
		Object.defineProperty(navigator, 'languages', { value: [value] });
		Object.defineProperty(navigator, 'language', { value });
	}, language);
});

When('I choose English in Dutch settings', async ({ page }) => {
	await page.goto('./');
	await page.getByRole('button', { name: 'Instellingen' }).click();
	await page.getByRole('radio', { name: 'English' }).click();
	await expect(page.getByTestId('planner-start')).toContainText('Start workout');
});

Then('the home page and workout player use {string}', async ({ page }, language: string) => {
	const nl = language === 'nl';
	const start = nl ? 'Training starten' : 'Start workout';
	await page.goto('./');
	await expect(page.locator('html')).toHaveAttribute('lang', language);
	await expect(page.getByTestId('planner-start')).toContainText(start);
	await expect(page.getByRole('button', { name: nl ? 'Instellingen' : 'Settings' })).toBeVisible();

	const workout = { v: 1, steps: [{ exercise: 'squat', duration: 30 }] };
	const encoded = Buffer.from(JSON.stringify(workout)).toString('base64url');
	await page.goto(`workouts2/${encoded}/`);
	await expect(page.locator('html')).toHaveAttribute('lang', language);
	await expect(page.locator('summary')).toHaveText(
		nl ? /Trainingsdetails\s*1 oefening/ : /Workout details\s*1 exercise/
	);
	await page.getByRole('button', { name: start, exact: true }).click();
	await page.getByRole('button', { name: nl ? 'Nu starten' : 'Start now', exact: true }).click();
	await page.evaluate(() =>
		(window as Window & { __alez: { advance(seconds: number): void } }).__alez.advance(5)
	);
	await expect(
		page.getByRole('button', { name: nl ? 'Pauzeren' : 'Pause', exact: true })
	).toBeVisible();
});
