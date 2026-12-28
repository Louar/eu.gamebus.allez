import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createBdd } from 'playwright-bdd';
import { decodeWorkout, normalizeFilter } from '../../src/lib/workout';

const { Given, When, Then } = createBdd();
When('I test four exercises for two rounds and return with Back', async ({ page }) => {
	await page.getByRole('button', { name: 'Step 2 actions' }).click();
	await page.getByRole('menuitem', { name: 'Duplicate' }).click();
	await page.locator('[data-timing]').click();
	await page.getByRole('button', { name: 'Rounds: increase' }).click();
	await page.locator('[data-timing]').click();
	await page.getByTestId('trainer-preview').click();
	await page.getByTestId('trainer-test').click();
	await expect(page.getByTestId('stage')).toBeVisible();
	await page.goBack();
});
Then('I can undo the rounds and adapt an independent copy', async ({ page }) => {
	await expect(page.locator('[data-row]')).toHaveCount(4);
	await expect(page.locator('[data-timing]')).toContainText('2 rounds');
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-timing]')).toContainText('1 round');
	await page.getByRole('button', { name: 'Your circuit', exact: true }).click();
	await page.locator('textarea').fill('Private reminder');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'New workout' }).click();
	await page.getByText('Use a previous workout', { exact: true }).click();
	await page.getByText('Duplicate', { exact: true }).click();
	await expect(page.locator('[data-row]')).toHaveCount(4);
	await page.getByRole('button', { name: 'Your circuit', exact: true }).click();
	await expect(page.locator('textarea')).toHaveValue('');
	expect(
		await page.evaluate(() =>
			Object.keys(localStorage).filter(
				(k) =>
					k.startsWith('alez.creator.v1.') && localStorage.getItem(k)?.includes('Private reminder')
			)
		)
	).toHaveLength(1);
});
Given('I open a clean trainer editor', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('workouts/create/');
	await page.locator('[data-add]').click();
	await expect(page.locator('[data-row]')).toHaveCount(0);
});
When('I add three movements together', async ({ page }) => {
	for (const id of ['march-in-place', 'squat', 'side-steps'])
		await page.locator(`[data-exercise="${id}"]`).click();
	await expect(page.locator('[data-row]')).toHaveCount(0);
	await page.locator('[data-batch-accept]').click();
});
Then('I can undo and redo the batch and change timing', async ({ page }) => {
	const movements = page.locator('[data-movement]');
	const summary = page.locator('[data-circuit-summary]');
	await expect(movements).toHaveText(['March in place', 'Squat', 'Side steps']);
	await expect(summary).toContainText('2:00');
	await page.getByRole('button', { name: 'This workout' }).click();
	const quiet = page.getByRole('menuitemcheckbox', { name: 'No jumping' });
	await quiet.click();
	await expect(quiet).toBeChecked();
	await quiet.click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Add rest' }).click();
	await expect(page.getByRole('dialog').getByRole('slider')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(movements.last()).toHaveText('Rest');
	for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
	await page.keyboard.press('Control+z');
	await expect(movements).toHaveCount(0);
	await page.keyboard.press('Control+Shift+z');
	await expect(movements).toHaveCount(3);
	await page.locator('[data-timing]').click();
	await expect(page.locator('[data-timing]')).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.getByRole('button', { name: 'Rounds: increase' }).click();
	await expect(summary).toContainText('4:15');
	await page.locator('[data-timing]').click();
	await page.getByRole('button', { name: 'Step 2 actions' }).click();
	await expect(page.getByRole('menuitem').locator('svg')).toHaveCount(5);
	await page.getByRole('menuitem', { name: 'Rest after this exercise' }).click();
	const slider = page.getByRole('slider');
	for (let i = 0; i < 30; i++) await slider.press('ArrowRight');
	await expect(summary).toContainText('5:15');
	await page.keyboard.press('Escape');
	await page.locator('[data-timing]').click();
	await page.getByRole('slider', { name: 'Rest between rounds' }).press('Home');
	await expect(summary).toContainText('5:00');
	await page.locator('[data-timing]').click();
});
Then('preview and browser Back preserve the changed circuit', async ({ page }) => {
	await page.getByTestId('trainer-preview').click();
	await expect(page.getByRole('dialog')).toContainText('5:00');
	await page.goBack();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-circuit-summary]')).toContainText('5:15');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
When('I stage two distinct random rules with a squat', async ({ page }) => {
	await page.locator('[data-exercise="squat"]').click();
	await page.getByText('Filter exercises', { exact: true }).click();
	await page.getByText('Low', { exact: true }).first().click();
	for (const key of ['filter-standing', 'filter-quiet']) await page.locator(`#${key}`).click();
	await page.locator('[data-batch-random]').click();
	await page.getByText('Reset', { exact: true }).click();
	if (!(await page.locator('#filter-easy').isVisible()))
		await page.getByText('Filter exercises', { exact: true }).click();
	for (const key of ['filter-easy', 'equipment-chair']) await page.locator(`#${key}`).click();
	await page.locator('[data-batch-random]').click();
	await page.locator('[data-batch-accept]').click();
	await expect(page.locator('[data-row]')).toHaveCount(3);
});
Then('both rules survive reload and link delivery', async ({ page, browser }) => {
	await page.reload();
	await page.locator('[data-movement]').nth(1).click();
	await expect(page.locator('#filter-standing')).toBeChecked();
	await expect(page.locator('#filter-quiet')).toBeChecked();
	await page.locator('#filter-quiet').click();
	await page.keyboard.press('Escape');
	await page.context().grantPermissions(['clipboard-write', 'clipboard-read']);
	await page.getByRole('button', { name: 'Your circuit', exact: true }).click();
	await page.locator('textarea').fill('Rustig aan! é');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Share workout' }).click();
	await expect(page.getByRole('menuitem')).toHaveCount(4);
	await expect(page.getByRole('menu').locator('input,textarea')).toHaveCount(0);
	await page.getByText('Copy workout link').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	const downloading = page.waitForEvent('download');
	await page.getByText('Download QR').click();
	const png = await readFile(await (await downloading).path(), 'base64');
	await page.addScriptTag({ path: createRequire(import.meta.url).resolve('jsqr') });
	const scanned = await page.evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d')!;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height);
		return (
			window as unknown as {
				jsQR: (bytes: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
			}
		).jsQR(pixels.data, image.width, image.height)?.data;
	}, png);
	expect(scanned).toBe(url);
	const plan = decodeWorkout(new URL(url).pathname.split('/').filter(Boolean).at(-1)!);
	expect(plan.trainer?.message).toBe('Rustig aan! é');
	expect(plan.steps.slice(1).map((s) => 'filter' in s && s.filter)).toEqual([
		normalizeFilter({ intensity: 'low', standing: true, quiet: true }),
		normalizeFilter({ easy: true, chair: true })
	]);
	const recipient = await browser.newPage();
	try {
		await recipient.goto(url);
		await expect(recipient.getByTestId('workout-preview')).toContainText('Rustig aan! é');
		await recipient.getByRole('link', { name: 'Back to setup' }).click();
		await recipient.locator('[data-movement]').nth(2).click();
		await expect(recipient.locator('#equipment-chair')).toBeChecked();
		await expect(recipient.locator('#filter-easy')).toBeChecked();
		await recipient.keyboard.press('Escape');
		await recipient.locator('[data-timing]').click();
		await recipient.getByRole('button', { name: 'Rounds: increase' }).click();
		await recipient.reload();
		await expect(recipient.locator('[data-timing]')).toContainText('2 rounds');
	} finally {
		await recipient.close();
	}
});
