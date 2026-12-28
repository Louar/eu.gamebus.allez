import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { encodeWorkout } from '../../src/lib/workout';

const { Given, When, Then } = createBdd();
const prescription = encodeWorkout({
	v: 1,
	trainer: { work: 15, name: 'Morning mobility', message: 'Keep a steady pace' },
	steps: [{ exercise: 'squat', duration: 15 }],
	repeat: { rounds: 1 },
	rest: 0
});

type PlayerWindow = Window & {
	__alez: { advance(seconds: number): void; visibility(hidden: boolean): void };
};

Given('I launch a trainer test with recording {string}', async ({ page }, recording: string) => {
	await page.addInitScript((recording) => {
		localStorage.setItem('alez.saveWorkouts', recording);
		localStorage.setItem('alez.camera', '0');
		localStorage.setItem('alez.sound', '0');
		sessionStorage.setItem('alez.interrupted', 'unrelated draft');
	}, recording);
	await page.goto(`workouts/create/${prescription}/`);
	await page.getByTestId('trainer-preview').click();
	await expect(page.getByTestId('trainer-test')).toBeVisible();
	await page.evaluate(() => {
		// The wrapper forwards the database receiver with apply.
		// eslint-disable-next-line @typescript-eslint/unbound-method
		const transaction = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (...args) {
			if (this.name === 'alez' && args[1] === 'readwrite')
				sessionStorage.setItem('historyWrite', 'yes');
			return transaction.apply(this, args);
		};
	});
	await page.getByTestId('trainer-test').click();
	await expect(page.getByTestId('stage')).toHaveAttribute('data-trainer-test', 'true');
});

When('I change test settings and pause during real playback', async ({ page }) => {
	await page.getByRole('button', { name: 'Sound mode: Silent' }).click();
	await page.getByRole('button', { name: 'Camera tracking' }).click();
	await page.getByRole('button', { name: 'Start now' }).click();
	await page.evaluate(() => (window as unknown as PlayerWindow).__alez.advance(9));
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'exercise');
	await page.evaluate(() => (window as unknown as PlayerWindow).__alez.visibility(true));
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
});

When('I leave test playback by {string}', async ({ page }, exit: string) => {
	if (exit === 'back') await page.goBack();
	else if (exit === 'completion')
		await page.evaluate(() => (window as unknown as PlayerWindow).__alez.advance(30));
	else {
		await page.getByRole('button', { name: 'Finish', exact: true }).click();
		await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
	}
});

Then('I am back in the editor without saving activity or settings', async ({ page }) => {
	await expect(page.getByTestId('trainer-preview')).toBeVisible();
	await expect(page.getByTestId('trainer-test')).toBeHidden();
	expect(
		await page.evaluate(() => [
			localStorage.getItem('alez.camera'),
			localStorage.getItem('alez.sound'),
			sessionStorage.getItem('alez.interrupted'),
			sessionStorage.getItem('historyWrite')
		])
	).toEqual(['0', '0', 'unrelated draft', null]);
});

Given('I follow a trainer link with a test query parameter', async ({ page }) => {
	await page.goto(`workouts/${prescription}/?trainerTest=true`);
});

Then('I can review the prescription before starting and return to its setup', async ({ page }) => {
	const preview = page.getByTestId('workout-preview');
	await expect(preview).toContainText('Morning mobility');
	await expect(preview).toContainText('Keep a steady pace');
	await expect(preview.getByRole('link', { name: 'Back to setup' })).toHaveAttribute(
		'href',
		new RegExp(`/workouts/create/${prescription}/?$`)
	);
	await expect(page.getByTestId('stage')).toHaveCount(0);
});
