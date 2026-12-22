import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { encodeWorkout } from '../../src/lib/workout';

const { Given, When, Then } = createBdd();
const advance = (page: Page, seconds: number) =>
	page.evaluate(
		(s) => (window as typeof window & { __alez: { advance(s: number): void } }).__alez.advance(s),
		seconds
	);

Then('I can mute sound in the preview settings', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	const sound = page.getByRole('combobox', { name: 'Sound mode' });
	await expect(sound).toContainText(/Cues only|Cues and spoken coaching/);
	await sound.click();
	await page.getByRole('option', { name: 'Silent' }).click();
	await expect(sound).toContainText('Silent');
	await page.keyboard.press('Escape');
});

Then('I can toggle sound from the live controls', async ({ page }) => {
	const audio = page.getByTestId('session-controls').getByRole('button', { name: /^Sound mode/ });
	await expect(audio).toHaveAccessibleName('Sound mode: Silent');
	const before = (await audio.getAttribute('aria-label'))!;
	await audio.click();
	await expect(audio).not.toHaveAccessibleName(before);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'ready');
});

Given('a workout with two available cameras', async ({ page }) => {
	await page.addInitScript(() => {
		navigator.mediaDevices.enumerateDevices = () =>
			Promise.resolve(
				['Front camera', 'USB camera'].map((label, i) => ({
					deviceId: `camera-${i}`,
					groupId: `group-${i}`,
					kind: 'videoinput' as const,
					label,
					toJSON: () => ({})
				}))
			);
	});
	const encoded = encodeWorkout({ v: 1, steps: [{ exercise: 'squat', duration: 15 }] });
	await page.goto(`workouts/${encoded}/`);
	await expect(page.getByTestId('workout-preview')).toBeVisible();
});

Then('I can select the model from the preview settings', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await page.getByRole('button', { name: 'Advanced' }).click();
	await page.getByRole('combobox', { name: 'Classification model' }).click();
	await page.getByRole('option', { name: /MoveNet/ }).click();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(/model=movenet/);
	await expect(page.getByTestId('workout-preview')).toBeVisible();
	await expect(page.locator('video')).toHaveCount(0);
});

When('I enter the workout', async ({ page }) => {
	await page.getByTestId('workout-preview').getByRole('button', { name: 'Start workout' }).click();
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'ready');
});

Then('changing tracking and audio keeps the workout position', async ({ page }) => {
	await page.getByRole('button', { name: 'Start now' }).click();
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'countdown');
	await page.getByRole('button', { name: 'Skip countdown' }).click();
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'exercise');
	await advance(page, 5);
	await expect(page.getByTestId('workout-clock')).toContainText('00:05');
	await page.getByRole('button', { name: 'Camera tracking' }).click();
	await advance(page, 5);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'exercise');
	await expect(page.getByTestId('workout-clock')).toContainText('00:10');
	await page
		.getByTestId('session-controls')
		.getByRole('button', { name: /^Sound mode/ })
		.click();
	await expect(page.getByTestId('session-controls')).toBeInViewport({ ratio: 1 });
});
