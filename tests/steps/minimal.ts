import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { decodeWorkout, encodeWorkout } from '../../src/lib/workout';

const { Given, When, Then } = createBdd();
const paths = new WeakMap<Page, string>();
const preview = (page: Page) => page.getByTestId('workout-preview');
const enable = (page: Page) => preview(page).getByRole('button', { name: 'Start workout' });
const details = (page: Page) =>
	preview(page).locator('summary').filter({ hasText: 'Workout details' });
async function openDetails(page: Page) {
	await details(page).click();
	return preview(page).getByRole('listitem');
}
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
	await expect(page).toHaveURL(/\/workouts\/[\w-]+\/\?/);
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

Then('the workout clock and current round update', async ({ page }) => {
	const clock = page.getByTestId('workout-clock');
	const current = page.getByTestId('current-exercise');
	await expect(clock).toHaveText(/^0:00\s*\/\s*0:45$/);
	await expect(current).toContainText(/Squat/i);
	await expect(page.getByTestId('counter')).toHaveText('0:15');
	await expect(page.getByTestId('session-controls')).toBeInViewport({ ratio: 1 });
	await expect(current).not.toContainText('Round 2');
	await advance(page, 15);
	await expect(clock).toHaveText(/^0:15\s*\/\s*0:45$/);
	await expect(current).toContainText('Round 2');
});

When('I reload the shared workout path', async ({ page }) => {
	const response = await page.reload();
	expect(response).not.toBeNull();
	await expect(page).toHaveURL(paths.get(page)!);
});

Then('I can preview 17 squats before enabling the camera', async ({ page }) => {
	await expect((await openDetails(page)).first()).toHaveText(/squat.*17/is);
	await expect(enable(page)).toBeVisible();
	await expect(page.locator('video')).toHaveCount(0);
});

Then('I can preview the timed squat before enabling the camera', async ({ page }) => {
	await expect(await openDetails(page)).toHaveText(/squat.*15/is);
	await expect(enable(page)).toBeVisible();
	await expect(page.locator('video')).toHaveCount(0);
});

Given('I open minimal workouts without a prescription', async ({ page }) => {
	await page.goto('workouts/');
	paths.set(page, page.url());
});

Then('I get a preview with three exercises', async ({ page, baseURL }) => {
	await expect(enable(page)).toBeVisible();
	await expect(page).toHaveURL(new URL('workouts/', baseURL).href);
	const items = await openDetails(page);
	await expect(items).toHaveCount(3);
	const names = await items.locator('strong').allTextContents();
	expect(new Set(names).size).toBe(3);
});

Then('the generated circuit remains available', async ({ page }) => {
	await expect(await openDetails(page)).toHaveCount(3);
	await expect(enable(page)).toBeVisible();
});

Then('I can copy a canonical link to that circuit', async ({ page, baseURL }) => {
	await page.evaluate(() => {
		// Exercise the manual-copy fallback without relying on OS clipboard permissions.
		Object.defineProperty(navigator.clipboard, 'writeText', {
			value: () => Promise.reject(new Error('Clipboard permission denied'))
		});
	});
	const names = await preview(page).getByRole('listitem').locator('strong').allTextContents();
	await preview(page).getByRole('button', { name: 'Edit circuit' }).click();
	const editor = page.getByRole('dialog', { name: 'Edit circuit' });
	await editor.getByRole('button', { name: 'Copy workout link' }).click();
	const url = new URL(
		await editor.getByRole('textbox', { name: 'Copy workout link' }).inputValue()
	);
	expect(url.href).toMatch(/\/workouts\/[\w-]+\/\?/);
	expect(url.origin).toBe(new URL(baseURL!).origin);
	await page.goto(url.href);
	await expect((await openDetails(page)).locator('strong')).toHaveText(names);
});

Then('the temporary player route returns 404', async ({ request }) => {
	expect((await request.get('workouts2/')).status()).toBe(404);
});

Given('I visit a minimal workout path with invalid encoding', async ({ page }) => {
	expect((await page.goto('workouts/!bad!/'))?.status()).toBe(404);
});

Then('I can return from the link error to the minimal planner', async ({ page }) => {
	await expect(page.getByRole('alert')).toContainText(/workout|link/i);
	await expect(enable(page)).toHaveCount(0);
	await page.getByRole('link', { name: 'Back to setup' }).click();
	await expect(page).not.toHaveURL(/\/workouts\//);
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
	await expect(page.getByTestId('counter')).toHaveText('0:15');
	await expect(page.locator('.demonstration .poses svg.demo').nth(1)).toBeVisible();
	const viewport = page.viewportSize()!;
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		viewport.width
	);
	const controls = page.getByTestId('session-controls');
	await expect(controls.getByRole('link', { name: 'Alez' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start now' })).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: 'Change exercise' })).toBeInViewport({ ratio: 1 });
});

Then('the immersive timed workout HUD fits the viewport', async ({ page }) => {
	const stageElement = page.getByTestId('stage');
	await expect(stageElement).toHaveAttribute('data-stage', 'exercise');
	await expect(stageElement).toHaveAttribute('data-immersive', 'true');
	await expect(page.getByTestId('counter')).toHaveText('0:15');
	const viewport = page.viewportSize()!;
	const video = page.getByLabel('Mirrored camera preview');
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
	const toolbarItems = await page
		.getByTestId('session-controls')
		.locator('button:visible, [data-testid="workout-clock"]')
		.all();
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
	expect(
		exercise.y + exercise.height <= progress.y + 1 || exercise.x + exercise.width <= progress.x + 1
	).toBe(true);
});

Then('I can inspect the read-only circuit preview', async ({ page }) => {
	await expect(await openDetails(page)).toHaveText(/Squat.*15 s/s);
	const circuit = preview(page).locator('details.plan');
	await expect(circuit.locator('dl')).toContainText(/Rounds\s*1/);
	await expect(circuit.getByRole('list').locator('input, [role="combobox"], button')).toHaveCount(
		0
	);
	await details(page).click();
});

Then('I can pause without discarding workout progress', async ({ page }) => {
	const pause = page.getByRole('button', { name: 'Pause', exact: true });
	await advance(page, 5);
	await pause.click();
	await expect(page.getByTestId('current-exercise')).toContainText('Paused');
	await expect(page.getByTestId('counter')).toHaveText('0:10');
	await advance(page, 30);
	await expect(page.getByTestId('current-exercise')).toContainText('Paused');
	await expect(page.getByTestId('counter')).toHaveText('0:10');
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect(page.getByTestId('counter')).toHaveText('0:10');
	await advance(page, 10);
	await stage(page, 'summary');
});

Then(
	'I can toggle workout sound while paused and keep the setting for the next start',
	async ({ page }) => {
		await page.getByRole('button', { name: 'Pause', exact: true }).click();
		const audio = page.getByTestId('session-controls').getByRole('button', { name: /^Sound mode/ });
		await expect(audio).toHaveAccessibleName('Sound mode: Cues and spoken coaching');
		await audio.click();
		await expect(audio).toHaveAccessibleName('Sound mode: Silent');
		await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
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
