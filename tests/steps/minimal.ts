import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { decodeWorkout, encodeWorkout } from '../../src/lib/workout';

const { Given, When, Then } = createBdd();
const paths = new WeakMap<Page, string>();
const preview = (page: Page) => page.getByTestId('workout-preview');
const enable = (page: Page) => preview(page).getByRole('button', { name: 'Start workout' });
const previewStart = (page: Page) => page.getByTestId('planner-start').getByRole('button');
const advance = (page: Page, seconds: number) =>
	page.evaluate(
		(s) => (window as typeof window & { __alez: { advance(s: number): void } }).__alez.advance(s),
		seconds
	);
const segment = (url: URL) => url.pathname.split('/').at(-2)!;
async function enterLive(page: Page) {
	await enable(page).click();
	await expect(page.getByRole('button', { name: 'Start now' })).toBeVisible();
	await stage(page, 'ready');
}
const stage = (page: Page, name: string) =>
	expect(page.getByTestId('stage')).toHaveAttribute('data-stage', name);
async function beginCountdown(page: Page) {
	await page.getByRole('button', { name: 'Start now' }).click();
	await stage(page, 'countdown');
	await page.getByRole('button', { name: 'Skip countdown' }).click();
	await stage(page, 'exercise');
}

Given('I edit the minimal planner to prescribe 17 squats', async ({ page }) => {
	const link = encodeWorkout({ v: 1, steps: [{ exercise: 'squat', reps: 3 }] });
	expect((await page.goto(`?workout=${link}`))?.status()).toBe(200);
	await page.getByRole('button', { name: 'Edit circuit' }).click();
	await page.getByLabel('Target 1', { exact: true }).fill('17');
	await page.getByRole('combobox', { name: 'Model', exact: true }).click();
	await page.getByRole('option', { name: /MoveNet.*Thunder/i }).click();
	await page.getByRole('button', { name: 'Done editing' }).click();
});

When('I start from the planner and share the address-bar link', async ({ page }) => {
	await previewStart(page).click();
	await expect(page).toHaveURL(/workouts\/[\w-]+\/\?/);
	paths.set(page, page.url());
});

Then('the workout URL contains the edited prescription and settings', async ({ page }) => {
	const url = new URL(paths.get(page)!);
	await expect(page).toHaveURL(url.href);
	expect(url.pathname.endsWith(`/workouts/${segment(url)}/`)).toBe(true);
	expect(decodeWorkout(segment(url)).steps[0]).toEqual({ exercise: 'squat', reps: 17 });
	expect(url.searchParams.get('model')).toBe('movenet');
	expect(url.searchParams.has('workout')).toBe(false);
});

Given('I open a minimal timed squat link as a new visitor', async ({ page, baseURL }) => {
	const encoded = encodeWorkout({ v: 1, steps: [{ exercise: 'squat', duration: 15 }] });
	const url = `${baseURL}workouts/${encoded}/`;
	paths.set(page, url);
	expect((await page.goto(url))?.status()).toBe(404);
	await expect(page).toHaveURL(url);
});

Given('I open a minimal squat link with a 45-second workout limit', async ({ page, baseURL }) => {
	const encoded = encodeWorkout({
		v: 1,
		steps: [{ exercise: 'squat', duration: 15 }],
		rest: 0,
		repeat: { duration: 45 }
	});
	await page.goto(`${baseURL}workouts/${encoded}/`);
});

Then('the workout status shows only the countdown and current round', async ({ page }) => {
	const clock = page.getByTestId('workout-clock');
	await expect(clock).toHaveText('00:00/00:45');
	await expect(page.getByTestId('current-exercise')).toContainText(/Squat/i);
	await expect(page.getByTestId('counter')).toContainText('00:15');
	await expect(page.getByTestId('session-controls')).toBeInViewport({ ratio: 1 });
	const circuit = page.locator('details.pane.circuit');
	await expect(circuit.locator('summary')).toContainText(/round 1/i);
	await advance(page, 15);
	await expect(clock).toHaveText('00:15/00:45');
	await expect(circuit.locator('summary')).toContainText(/round [12]/i);
});

When('I reload the shared workout path', async ({ page }) => {
	const response = await page.reload();
	expect(response).not.toBeNull();
	await expect(page).toHaveURL(paths.get(page)!);
});

Then('I can preview 17 squats before enabling the camera', async ({ page }) => {
	await expect(preview(page).getByRole('listitem').first()).toHaveText(/squat.*17/is);
	await expect(enable(page)).toBeVisible();
	await expect(page.locator('video')).toHaveCount(0);
});

Then('I can preview the timed squat before enabling the camera', async ({ page }) => {
	await expect(preview(page).getByRole('listitem')).toHaveText(/squat.*15/is);
	await expect(enable(page)).toBeVisible();
	await expect(page.locator('video')).toHaveCount(0);
});

Given('I open minimal workouts without a prescription', async ({ page }) => {
	await page.goto('workouts/');
	paths.set(page, page.url());
});

Then('the bare workout path offers the standing recommendation', async ({ page }) => {
	await page.goto('workouts/');
	await expect(enable(page)).toBeVisible();
	await expect(preview(page).getByRole('listitem')).toHaveCount(3);
});

Then('I get a preview with three exercises', async ({ page, baseURL }) => {
	await expect(enable(page)).toBeVisible();
	const url = new URL(page.url());
	expect(url.href.startsWith(`${baseURL}workouts/`)).toBe(true);
	const items = preview(page).getByRole('listitem');
	await expect(items).toHaveCount(3);
	const names = await items.allTextContents();
	expect(new Set(names).size).toBe(3);
});

Then('the generated circuit remains available', async ({ page }) => {
	await expect(preview(page).getByRole('listitem')).toHaveCount(3);
	await expect(enable(page)).toBeVisible();
});

Given('I visit a minimal workout path with invalid encoding', async ({ page }) => {
	expect((await page.goto('workouts/!bad!/'))?.status()).toBe(404);
});

Then('I can return from the link error to the minimal planner', async ({ page }) => {
	await expect(page.getByRole('alert')).toContainText(/workout|link/i);
	await expect(enable(page)).toHaveCount(0);
	await page.getByRole('link', { name: 'Back to setup' }).click();
	await expect(page).not.toHaveURL(/workouts/);
	await expect(
		page.getByTestId('planner-start').getByRole('button', { name: 'Start workout' })
	).toBeVisible();
});

When('I enable the workout camera and start the countdown', async ({ page }) => {
	await enterLive(page);
	await beginCountdown(page);
});

Then('the ready stage cards and controls fit the viewport', async ({ page }) => {
	await expect(page.getByTestId('session-controls')).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId('current-exercise')).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId('exercise-progress')).toHaveCount(0);
	await expect(page.getByRole('figure', { name: 'Movement guide' })).toBeVisible();
	const viewport = page.viewportSize()!;
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		viewport.width
	);
	const controls = page.getByTestId('session-controls');
	await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start now' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Change exercise' })).toBeVisible();
});

Then('the immersive timed workout HUD fits the viewport', async ({ page }) => {
	const stageElement = page.getByTestId('stage');
	await expect(stageElement).toHaveAttribute('data-stage', 'exercise');
	await expect(stageElement).toHaveAttribute('data-immersive', 'true');
	await expect(page.getByTestId('counter')).toContainText('00:15');
	const viewport = page.viewportSize()!;
	const video = page.locator('video');
	await expect(video).toHaveCSS('object-fit', 'contain');
	await expect(video).toHaveCSS('position', 'absolute');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		viewport.width
	);
	for (const item of [
		page.getByTestId('counter'),
		page.getByTestId('current-exercise'),
		page.getByTestId('exercise-progress'),
		page.getByRole('button', { name: 'Pause', exact: true })
	]) {
		await expect(item).toBeInViewport({ ratio: 1 });
	}
	await expect(page.getByTestId('current-exercise')).toContainText('Squat');
	await expect(page.getByTestId('tracking-warning')).toHaveCount(0);
	const toolbarItems = await page.getByTestId('session-controls').locator('button, .elapsed').all();
	const toolbar = (await page.getByTestId('session-controls').boundingBox())!;
	for (const item of toolbarItems) {
		const bounds = (await item.boundingBox())!;
		expect(bounds.x).toBeGreaterThanOrEqual(toolbar.x);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(toolbar.x + toolbar.width + 1);
		expect(bounds.y).toBeGreaterThanOrEqual(toolbar.y);
		expect(bounds.y + bounds.height).toBeLessThanOrEqual(toolbar.y + toolbar.height + 1);
	}
	const exercise = (await page.getByTestId('current-exercise').boundingBox())!;
	const progress = (await page.getByTestId('exercise-progress').boundingBox())!;
	const equal = (await stageElement.getAttribute('data-view')) === 'equal';
	if (equal && viewport.width >= 630)
		expect(exercise.x + exercise.width).toBeLessThanOrEqual(progress.x + 1);
	else expect(exercise.y + exercise.height).toBeLessThanOrEqual(progress.y + 1);
	if (!equal && viewport.width > 900 && viewport.width > viewport.height)
		expect(exercise.x).toBeGreaterThan(viewport.width / 2);
});

Then('rounds are read-only and I can inspect the circuit while paused', async ({ page }) => {
	const pause = page.getByRole('button', { name: 'Pause', exact: true });
	const circuit = page.locator('details.pane.circuit');
	await expect(circuit.locator('summary')).toContainText(/round 1/i);
	await circuit.locator('summary').click();
	await expect(circuit.getByRole('listitem')).toHaveCount(0);
	await expect(circuit.locator('p')).toHaveCount(1);
	await expect(circuit.locator('p')).toContainText('Squat');
	await expect(circuit.locator('[aria-current="step"]')).toHaveCount(1);
	await expect(circuit.locator('input, [role="combobox"], button')).toHaveCount(0);
	await pause.click();
	await expect(page.getByTestId('current-exercise')).toContainText('Paused');
	await expect(page.getByTestId('counter')).toHaveText('00:15');
	await advance(page, 30);
	await expect(page.getByTestId('current-exercise')).toContainText('Paused');
	await expect(page.getByTestId('counter')).toHaveText('00:15');
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect(page.getByTestId('counter')).toContainText('00:15');
	await advance(page, 15);
	await stage(page, 'summary');
});

Then(
	'I can toggle workout sound while paused and keep the setting for the next start',
	async ({ page }) => {
		const audio = page.getByTestId('session-controls').getByRole('button', { name: /^Sound mode/ });
		await expect(audio).toHaveAccessibleName(/^Sound mode: /);
		for (let click = 0; click < 3; click++) {
			const before = (await audio.getAttribute('aria-label'))!;
			await audio.click();
			await expect(audio).not.toHaveAccessibleName(before);
			if ((await audio.getAttribute('aria-label')) === 'Sound mode: Silent') break;
		}
		await expect(audio).toHaveAccessibleName('Sound mode: Silent');
		await stage(page, 'exercise');
		await page.reload();
		await expect(preview(page)).toBeVisible();
		await page.getByRole('button', { name: 'Settings', exact: true }).click();
		await expect(page.getByRole('combobox', { name: 'Sound mode' })).toContainText('Silent');
	}
);

Then('a missing static asset returns the Pages 404 document', async ({ request }) => {
	const shell = await request.get('404.html');
	expect(shell.status()).toBe(200);
	const missing = await request.get('missing-script.js');
	expect(missing.status()).toBe(404);
	expect(missing.headers()['content-type']).toContain('text/html');
	expect(await missing.text()).toBe(await shell.text());
});
