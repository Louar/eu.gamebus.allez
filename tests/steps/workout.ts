import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import type { ExerciseId, PoseFrame } from '../../src/lib/motion';

const { Given, When, Then, BeforeScenario, AfterScenario } = createBdd();
type Replay = {
	now(): number;
	epoch(): number;
	advance(seconds: number): void;
	frame(frame: PoseFrame, epoch?: number): void;
	visibility(hidden: boolean): void;
};
// This type belongs only to the test runner; production builds expose no replay API.
type ReplayWindow = typeof window & { __alez: Replay };
const violations = new WeakMap<Page, string[]>();
const oldRequest = new WeakMap<Page, number>();
const shared = new WeakMap<Page, string>();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stage = (page: Page, name: string) =>
	expect(page.getByTestId('stage')).toHaveAttribute('data-stage', name);

Then('the movement guide explains alternating pairs and camera placement', async ({ page }) => {
	await button(page, 'Exercise instructions').click();
	const guide = page.getByRole('dialog');
	await expect(guide).toContainText('both arms and legs are visible');
	await expect(guide).toContainText('One left-and-right pair counts as one rep');
	await page.keyboard.press('Escape');
	await expect(guide).toBeHidden();
});

BeforeScenario(async ({ page, baseURL }) => {
	const problems: string[] = [];
	violations.set(page, problems);
	await page.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = () => {
			document.documentElement.dataset.cameraRequested = 'true';
			return Promise.reject(new Error('Unexpected camera request during detector replay'));
		};
	});
	page.on('pageerror', (error) => problems.push(error.message));
	page.on('response', (response) => {
		if (response.status() >= 400 && response.request().resourceType() !== 'document') {
			problems.push(`${response.status()} ${response.url()}`);
		}
	});
	await page.route('**/*', async (route) => {
		const request = route.request();
		if (new URL(request.url()).pathname.includes('/models/')) {
			problems.push(`Unexpected model fetch in replay: ${request.url()}`);
		}
		if (!request.url().startsWith(baseURL!) || !['HEAD', 'GET'].includes(request.method())) {
			problems.push(`${request.method()} ${request.url()}`);
			await route.abort();
		} else await route.continue();
	});
});
AfterScenario(async ({ page }) => {
	await expect(page.locator('html')).not.toHaveAttribute('data-camera-requested', 'true');
	expect(violations.get(page), 'Only local static GET/HEAD requests; no browser errors').toEqual(
		[]
	);
});

async function openCircuit(page: Page, steps: unknown[], options: Record<string, unknown> = {}) {
	const link = Buffer.from(JSON.stringify({ v: 1, steps, ...options })).toString('base64url');
	await page.goto(`?workout=${link}`);
	await expect(page.getByTestId('planner-start').getByRole('button')).toBeVisible();
}
async function advance(page: Page, seconds: number) {
	await page.evaluate((seconds) => (window as ReplayWindow).__alez.advance(seconds), seconds);
}
// Planner entries click through the preview only when one is shown before the live stage.
async function enterLive(page: Page, dutch = false) {
	await button(page, dutch ? 'Start training' : 'Start workout').click();
	const previewStart = page
		.getByTestId('workout-preview')
		.getByRole('button', { name: dutch ? 'Workout starten' : 'Start workout', exact: true });
	const ready = page.locator('[data-testid="stage"][data-stage="ready"]');
	await expect(ready.or(previewStart)).toBeVisible();
	if (await previewStart.isVisible()) await previewStart.click();
	await stage(page, 'ready');
}
async function beginCountdown(page: Page, dutch = false) {
	await button(page, dutch ? 'Nu starten' : 'Start now').click();
	await stage(page, 'countdown');
	await button(page, dutch ? 'Aftellen overslaan' : 'Skip countdown').click();
	await stage(page, 'exercise');
}
async function start(page: Page, dutch = false) {
	await enterLive(page, dutch);
	await beginCountdown(page, dutch);
}
async function poses(exercise: string) {
	const { demoFrames } = await import('../../src/lib/motion');
	return demoFrames(exercise as ExerciseId);
}
async function replay(page: Page, poses: PoseFrame[], repetitions = 4, epoch?: number) {
	await page.evaluate(
		({ poses, repetitions, epoch }) => {
			const replay = (window as ReplayWindow).__alez;
			let now = replay.now();
			for (const pose of poses) {
				for (let i = 0; i < repetitions; i++) {
					now += 0.05;
					replay.frame({ ...pose, timestamp: now }, epoch);
				}
			}
		},
		{ poses, repetitions, epoch }
	);
}

Given(
	'my circuit prescribes {int} reps of {string}',
	async ({ page }, reps: number, exercise: string) => {
		await openCircuit(page, [{ exercise, reps }]);
	}
);
Given(
	'my circuit prescribes {int} seconds held in {string}',
	async ({ page }, hold: number, exercise: string) => {
		await openCircuit(page, [{ exercise, hold }]);
	}
);
Given(
	'my circuit prescribes {int} seconds of {string}',
	async ({ page }, duration: number, exercise: string) => {
		await openCircuit(page, [{ exercise, duration }]);
	}
);
Given(
	'a {int}-second circuit prescribing {int} reps of {string}',
	async ({ page }, duration: number, reps: number, exercise: string) => {
		await openCircuit(page, [{ exercise, reps }], { repeat: { duration } });
	}
);
Given(
	'two successive squat intervals of {int} and {int} seconds',
	async ({ page }, a: number, b: number) => {
		await openCircuit(
			page,
			[a, b].map((duration) => ({ exercise: 'squat', duration })),
			{ rest: 0 }
		);
	}
);
Given(
	'two rounds of one squat, one jumping-jack, a 4-second rest and one sit-up with 2 seconds between exercises',
	async ({ page }) => {
		await openCircuit(
			page,
			[
				{ exercise: 'squat', reps: 1 },
				{ exercise: 'jumping-jack', reps: 1 },
				{ rest: 4 },
				{ exercise: 'sit-up', reps: 1 }
			],
			{ repeat: { rounds: 2 }, rest: 2 }
		);
	}
);
When('I start the live workout', async ({ page }) => {
	await start(page);
});
When('I disable camera tracking', async ({ page }) => {
	await page
		.getByTestId('session-controls')
		.getByRole('button', { name: 'Camera tracking' })
		.click();
});
When('I perform {int} cycle(s) of {string}', async ({ page }, cycles: number, exercise: string) => {
	const frames = await poses(exercise);
	for (let i = 0; i < cycles; i++) await replay(page, frames);
});
When('I hold {string} for {int} seconds', async ({ page }, exercise: string, seconds: number) => {
	await replay(page, [(await poses(exercise))[0]], seconds * 20);
});
When('I do a burpee without the {string}', async ({ page }, phase: string) => {
	const frames = await poses('burpee');
	await replay(
		page,
		frames.filter((_, index) => index !== (phase === 'jump' ? 5 : 2))
	);
});
When('I start a squat without returning to standing', async ({ page }) => {
	await replay(page, (await poses('squat')).slice(0, -1));
});
When('I return to standing', async ({ page }) => {
	await replay(page, [(await poses('squat'))[0]]);
});
When('the camera loses my pose', async ({ page }) => {
	await replay(page, [{ ...(await poses('squat'))[0], missing: true, points: {} }], 6);
});
When('{int} seconds pass', async ({ page }, seconds: number) => {
	await advance(page, seconds);
});
Then('the counter reads {string}', async ({ page }, text: string) => {
	await expect(page.getByTestId('counter')).toHaveText(
		text.replace(' / ', '/').replace(/^00:/, '0:')
	);
});
Then('form quality has not been scored yet', async ({ page }) => {
	await expect(page.getByTestId('quality-score')).toHaveCount(0);
});
Then('the live form quality indicator shows a score out of 100', async ({ page }) => {
	const score = page.getByTestId('quality-score');
	await expect(score).toHaveAttribute('title', 'Form quality');
	await expect(score).toHaveText(/^(?:100|\d{1,2})\/100$/);
});
Then('the form quality indicator includes {string}', async ({ page }, text: string) => {
	await expect(page.getByTestId('quality-score')).toContainText(text);
});
Then('the interval repetition count reads {string}', async ({ page }, text: string) => {
	await expect(page.getByTestId('exercise-progress').locator('.tally.metric')).toHaveText(text);
});
Then('I see feedback {string}', async ({ page }, text: string) => {
	const feedback = text === 'Tracking lost' ? 'tracking-warning' : 'feedback';
	await expect(page.getByTestId(feedback)).toContainText(text);
});
Then('the lost tracking overlay is visible', async ({ page }) => {
	await expect(page.getByTestId('tracking-overlay')).toBeVisible();
	await expect(page.getByTestId('tracking-warning')).toBeVisible();
	await expect(page.getByTestId('tracking-warning')).toHaveText('Tracking lost');
	await expect(button(page, 'Pose overlay: Not tracking')).toBeVisible();
	const controls = (await page.getByTestId('session-controls').boundingBox())!;
	const warning = (await page.getByTestId('tracking-warning').boundingBox())!;
	expect(warning.y).toBeGreaterThanOrEqual(controls.y + controls.height);
});
Then('the lost tracking overlay is hidden', async ({ page }) => {
	await expect(page.getByTestId('tracking-overlay')).toHaveCount(0);
	await expect(page.getByTestId('tracking-warning')).toHaveCount(0);
});
Then('the circuit clock shows {string}', async ({ page }, text: string) => {
	await expect(page.getByTestId('workout-clock')).toContainText(text.replace(/^00:/, '0:'));
});
Then('a {int}-second rest precedes {string}', async ({ page }, seconds: number, next: string) => {
	await stage(page, 'rest');
	await expect(page.getByTestId('rest-clock')).toContainText(
		`0:${String(seconds).padStart(2, '0')}`
	);
	await expect(page.getByTestId('next')).toContainText(new RegExp(next, 'i'));
});
Then('I see the summary with {int} result(s)', async ({ page }, results: number) => {
	await stage(page, 'summary');
	// The recap first asks to finish; the breakdown appears once the workout is committed.
	const commit = page.getByRole('button', {
		name: /^(Finish workout|Training afronden)$/,
		exact: true
	});
	if (await commit.isVisible()) await commit.click();
	await expect(page.getByTestId('result')).toHaveCount(results);
});
Then('the result includes {string}', async ({ page }, text: string) => {
	await expect(page.getByTestId('result')).toContainText(text);
});
When('I background the page for {int} seconds', async ({ page }, seconds: number) => {
	await page.evaluate((seconds) => {
		const replay = (window as ReplayWindow).__alez;
		replay.visibility(true);
		replay.advance(seconds);
		replay.visibility(false);
	}, seconds);
	if (await button(page, 'Resume').isVisible()) await button(page, 'Resume').click();
});
When('I pause the workout for {int} seconds', async ({ page }, seconds: number) => {
	await button(page, 'Pause').click();
	await advance(page, seconds);
	await button(page, 'Resume').click();
});
When('I remember the current detector request', async ({ page }) => {
	oldRequest.set(page, await page.evaluate(() => (window as ReplayWindow).__alez.epoch()));
});
When('the old request delivers a complete squat', async ({ page }) => {
	await replay(page, await poses('squat'), 4, oldRequest.get(page));
});
Given('I open a malformed link', async ({ page }) => {
	await page.goto('?workout=!!!');
});
Given('I open setup without a workout link', async ({ page }) => {
	await page.goto('./');
});
Then('setup offers both local models', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await page.getByRole('button', { name: 'Advanced' }).click();
	const model = page.getByRole('combobox', { name: 'Classification model', exact: true });
	await expect(model).toBeVisible();
	await model.click();
	await expect(page.getByRole('option')).toHaveText([/MediaPipe/, /MoveNet/]);
	await page.keyboard.press('Escape');
	await expect(page.locator('html')).not.toHaveAttribute('data-camera-requested', 'true');
});
Then('the model and runtime files are served under the repository path', async ({ request }) => {
	const files = [
		'models/mediapipe/full.task',
		'models/mediapipe/wasm/vision_wasm_internal.wasm',
		'models/movenet/model.json',
		...Array.from({ length: 3 }, (_, i) => `models/movenet/group1-shard${i + 1}of3.bin`)
	];
	for (const file of files) {
		const response = await request.head(file);
		expect(response.status(), file).toBe(200);
		expect(Number(response.headers()['content-length']), file).toBeGreaterThan(1000);
		if (file.endsWith('.wasm')) expect(response.headers()['content-type']).toBe('application/wasm');
		await response.dispose();
	}
});
When('I enter the workout without starting the countdown', async ({ page }) => {
	await enterLive(page);
});
When('I start the countdown', async ({ page }) => {
	await beginCountdown(page);
});
Given(
	'my screen is {int} by {int} and I prefer reduced motion',
	async ({ page }, width: number, height: number) => {
		await page.setViewportSize({ width, height });
		await page.emulateMedia({ reducedMotion: 'reduce' });
	}
);
Then('I can see the squat demonstration without obscuring my counter', async ({ page }) => {
	const guide = page.locator('.demonstration');
	await expect(guide).toBeVisible();
	await expect(guide.locator('.athlete .linework > *').first()).toBeVisible();
	const counter = page.getByTestId('counter');
	await expect(counter).toBeVisible();
	const [a, b] = await Promise.all([guide.boundingBox(), counter.boundingBox()]);
	expect(
		a &&
			b &&
			(a.x + a.width <= b.x ||
				b.x + b.width <= a.x ||
				a.y + a.height <= b.y ||
				b.y + b.height <= a.y)
	).toBe(true);
});
Then('setup shows a link error and an edit action', async ({ page }) => {
	await expect(page.getByTestId('stage').getByRole('alert')).toContainText(/link|workout/i);
	await expect(button(page, 'Edit circuit')).toBeVisible();
});
When(
	'I change the first target to {int} and start the workout',
	async ({ page, baseURL }, target: number) => {
		await button(page, 'Edit circuit').click();
		await page.getByLabel('Target 1', { exact: true }).fill(String(target));
		await button(page, 'Done editing').click();
		await button(page, 'Start workout').click();
		await expect(page).toHaveURL(/\/workouts\/[\w-]+\/\?/);
		const url = new URL(page.url());
		expect(url.origin).toBe(new URL(baseURL!).origin);
		expect(url.pathname).toBe(
			`${new URL(baseURL!).pathname}workouts/${url.pathname.split('/').at(-2)}/`
		);
		expect(url.pathname.split('/').at(-2)).toMatch(/^[\w-]+$/);
		expect(url.searchParams.has('workout')).toBe(false);
		shared.set(page, url.href);
	}
);
When(
	'I open the address-bar link and return to setup without enabling the camera',
	async ({ page }) => {
		await page.goto(shared.get(page)!);
		await expect(
			page.getByTestId('workout-preview').getByRole('button', { name: 'Start workout' })
		).toBeVisible();
		await expect(page.locator('video')).toHaveCount(0);
		await page.getByRole('link', { name: 'Back to setup', exact: true }).click();
	}
);
Then(
	'the editable target is {int} reps of {string}',
	async ({ page }, target: number, exercise: string) => {
		if (await button(page, 'Edit circuit').isVisible()) await button(page, 'Edit circuit').click();
		const field = page.getByLabel('Target 1', { exact: true });
		if (await field.evaluate((element) => element instanceof HTMLInputElement)) {
			await expect(field).toHaveValue(String(target));
		} else {
			await expect(field.locator('.sr-only')).toHaveText(String(target));
		}
		const type = page.getByRole('combobox', { name: 'Target type 1', exact: true });
		await expect(type).toContainText(/repetitions|reps/i);
		await expect(button(page, 'Exercise 1')).toContainText(
			new RegExp(exercise.replace(/-/g, ' '), 'i')
		);
	}
);
When('I switch setup to Dutch', async ({ page }) => {
	await page.getByRole('radio', { name: 'Nederlands', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Trainingsschema', exact: true })).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
});
When('I enter the Dutch workout without starting the countdown', async ({ page }) => {
	await enterLive(page, true);
});
When('I start the Dutch countdown', async ({ page }) => {
	await beginCountdown(page, true);
});
Then('I can pause and resume in Dutch', async ({ page }) => {
	await button(page, 'Pauzeren').click();
	await expect(button(page, 'Afronden')).toBeVisible();
	await button(page, 'Hervatten').click();
	await expect(button(page, 'Pauzeren')).toBeVisible();
});
Then('the Dutch summary reports the squat result', async ({ page }) => {
	await expect(page.getByTestId('result')).toContainText(/2 (reps|herhalingen)/);
	await expect(page.getByTestId('stage')).toContainText(/ronde/i);
});
