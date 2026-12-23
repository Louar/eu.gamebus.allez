import { expect, type Frame, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { demoFrames, type ExerciseId, type PoseFrame } from '../../src/lib/motion';

const { When, Then } = createBdd();
type Player = typeof window & {
	__alez: { advance(seconds: number): void; now(): number; frame(frame: PoseFrame): void };
	cues: string[];
	playing: Set<HTMLAudioElement>;
};
const advance = (frame: Frame, seconds: number) =>
	frame.evaluate((s) => (window as Player).__alez.advance(s), seconds);
const stage = (frame: Frame, name: string) =>
	expect(frame.getByTestId('stage')).toHaveAttribute('data-stage', name);
const click = (frame: Frame, name: string) =>
	frame.getByRole('button', { name, exact: true }).click();

Then(
	'the studio logo opens home and progress stays visible at {int} by {int}',
	async ({ page, baseURL }, width: number, height: number) => {
		await page.setViewportSize({ width, height });
		const workout = {
			v: 1,
			steps: [{ exercise: 'squat', duration: 30 }, { rest: 5 }],
			repeat: { duration: 60 }
		};
		const path = `workouts2/${Buffer.from(JSON.stringify(workout)).toString('base64url')}/`;
		const frame = page.mainFrame();
		const home = page.getByRole('link', { name: 'Alez', exact: true });
		await page.goto(path);
		await expect(page.getByTestId('workout-preview').locator('.segments')).toBeVisible();
		await home.click();
		await expect(page).toHaveURL(baseURL!);

		await page.goto(path);
		await click(frame, 'Start workout');
		await stage(frame, 'ready');
		const meter = page.getByTestId('session-controls').locator('.mini-meter');
		await expect(meter).toBeVisible();
		await click(frame, 'Camera tracking');
		await click(frame, 'Start now');
		await advance(frame, 5);
		await stage(frame, 'exercise');
		await advance(frame, 5);
		await expect(meter).toBeVisible();
		await expect(meter.locator('i').first()).not.toHaveCSS('--part', '0');
		await home.click();
		await expect(page).toHaveURL(baseURL!);
	}
);

Then(
	'the circuit editor title and close button stay visible at {int} by {int}',
	async ({ page }, width: number, height: number) => {
		await page.setViewportSize({ width, height });
		await page.goto('workouts2/');
		await page.locator('summary').filter({ hasText: 'Workout details' }).click();
		const edit = page.getByRole('button', { name: 'Edit circuit', exact: true });
		await edit.click();
		const dialog = page.getByRole('dialog', { name: 'Edit circuit' });
		const title = dialog.getByRole('heading', { name: 'Edit circuit' });
		const close = dialog.getByRole('button', { name: 'Close', exact: true });
		await expect(title).toBeInViewport({ ratio: 1 });
		await expect(close).toBeInViewport({ ratio: 1 });

		const done = dialog.getByRole('button', { name: 'Done editing', exact: true });
		await done.scrollIntoViewIfNeeded();
		await expect(done).toBeInViewport({ ratio: 1 });
		await expect(title).toBeInViewport({ ratio: 1 });
		await expect(close).toBeInViewport({ ratio: 1 });
		await close.click();
		await expect(dialog).toBeHidden();
		await expect(edit).toBeFocused();
	}
);

async function cycle(frame: Frame) {
	for (const view of ['mirror', 'guide', 'equal', 'mirror']) {
		await frame.locator(`[data-layout=${view}]`).click();
		await expect(frame.locator('.immersive')).toHaveAttribute('data-view', view);
	}
}

function perform(frame: Frame, exercise: ExerciseId, seconds?: number) {
	return frame.evaluate(
		({ poses, seconds }) => {
			const replay = (window as Player).__alez;
			const start = replay.now();
			const count = seconds ? seconds * 20 - 1 : poses.length * 4;
			for (let i = 0; i < count; i++) {
				replay.frame({
					...poses[Math.floor(i / 4) % poses.length],
					timestamp: start + (i + 1) / 20
				});
			}
			if (seconds) replay.advance(start + seconds - replay.now());
		},
		{ poses: demoFrames(exercise), seconds }
	);
}

async function records(page: Page) {
	return page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open('alez');
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(new Error(open.error?.message));
		});
		const read = (store: string) =>
			new Promise<unknown[]>((resolve, reject) => {
				const request = db.transaction(store).objectStore(store).getAll();
				request.onsuccess = () =>
					resolve(
						request.result.map((row: Record<string, unknown>) =>
							Object.fromEntries(
								Object.entries(row).filter(
									([key, value]) => key !== 'sessionId' && !(value instanceof Date)
								)
							)
						)
					);
				request.onerror = () => reject(new Error(request.error?.message));
			});
		try {
			return {
				workouts: await read('workouts'),
				steps: await read('workoutSteps'),
				drafts: await read('drafts')
			};
		} finally {
			db.close();
		}
	});
}

async function run(page: Page, routine: string, switching: boolean, studio = false) {
	const frame = page.mainFrame();
	const rounds = routine === 'two rounds';
	const workout = rounds
		? {
				v: 1,
				steps: [
					{ exercise: 'squat', reps: 1 },
					{ exercise: 'plank', hold: 2 }
				],
				repeat: { rounds: 2 },
				rest: 2
			}
		: { v: 1, steps: [{ exercise: 'squat', duration: 30 }] };
	const encoded = Buffer.from(JSON.stringify(workout)).toString('base64url');
	await page.goto(studio ? `workouts2/${encoded}/?sound=1` : `?sound=1&workout=${encoded}`);
	await click(frame, 'Start workout');
	await stage(frame, 'ready');
	if (studio) expect(new URL(page.url()).pathname).toContain('/workouts2/');
	const checkpoints: unknown[] = [];
	async function checkpoint() {
		if (switching) await cycle(frame);
		checkpoints.push(
			await frame.evaluate(() => ({
				now: (window as Player).__alez.now(),
				stage: document.querySelector('[data-stage]')?.getAttribute('data-stage'),
				// The two designs use different phase labels, units and leading zeros.
				exercise: document
					.querySelector(
						'[data-stage=rest] [data-testid=next] :is(b,.truncate), [data-stage]:not([data-stage=rest]) [data-testid=current-exercise] h1'
					)
					?.textContent?.trim(),
				values: ['workout-clock', 'counter', 'rest-clock'].map((id) =>
					document
						.querySelector(
							id === 'counter'
								? '[data-testid=counter], [data-stage=ready] .telemetry .digits'
								: `[data-testid=${id}]`
						)
						?.textContent?.match(/\d+/g)
						?.map(Number)
				),
				next:
					document
						.querySelector('[data-stage=exercise] [data-testid=next] :is(b,.truncate)')
						?.textContent?.trim()
						.replace(/^Finish workout$/, '') || null
			}))
		);
	}
	await checkpoint();
	if (routine === 'timer only') await click(frame, 'Camera tracking');
	if (routine === 'substitution') {
		await click(frame, 'Change exercise');
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /Side steps/i })
			.click();
	}
	await click(frame, 'Start now');
	await advance(frame, 5);
	await stage(frame, 'exercise');
	if (routine === 'timer only') {
		await expect(frame.locator('[data-layout]')).toHaveCount(0);
		await advance(frame, 30);
	} else if (rounds) {
		for (let round = 1; round <= 2; round++) {
			await checkpoint();
			await perform(frame, 'squat');
			await stage(frame, 'rest');
			await checkpoint();
			await advance(frame, 2);
			await stage(frame, 'exercise');
			await checkpoint();
			await perform(frame, 'plank', 3);
			if (round === 1) await advance(frame, 2);
		}
	} else {
		const exercise = routine === 'substitution' ? 'side-steps' : 'squat';
		await perform(frame, exercise, 12);
		await checkpoint();
		if (routine === 'early finish') {
			await click(frame, 'Finish');
			await click(frame, 'Finish workout');
		} else {
			await perform(frame, exercise, 18);
		}
	}
	await stage(frame, 'summary');
	if (routine === 'continuation') {
		await click(frame, 'Continue for 30 more seconds');
		await checkpoint();
		await advance(frame, 10);
		await checkpoint();
		await click(frame, 'Camera tracking');
		await advance(frame, 30);
		await stage(frame, 'summary');
	}
	if (routine !== 'early finish') await click(frame, 'Finish workout');
	await expect(page.getByTestId('result')).toHaveCount(
		rounds ? 4 : routine === 'continuation' ? 2 : 1
	);
	await expect(page.getByTestId('stage')).toContainText('Workout saved.');
	const recap = await page.getByTestId('stage').innerText();
	await click(frame, 'Done');
	await expect(page.locator('video')).toHaveCount(0);
	const cues = await page.evaluate(() => ({
		played: (window as Player).cues,
		active: (window as Player).playing.size
	}));
	expect(cues.played.length).toBeGreaterThan(0);
	expect(cues.active).toBe(0);
	const saved = await records(page);
	expect(saved.drafts).toEqual([]);
	expect(saved.workouts).toHaveLength(1);
	if (routine === 'continuation') {
		expect(saved.steps).toMatchObject([
			{ duration: 30, source: 'camera' },
			{ duration: 5, status: 'aborted' },
			{ duration: 25, source: 'timer' }
		]);
	} else if (rounds) {
		expect(saved.steps).toMatchObject(
			[1, 2].flatMap((round) => [
				{ round, exercise: 'squat', repetitions: 1 },
				{ round, exercise: 'plank', duration: 2 }
			])
		);
	} else {
		expect(saved.steps).toMatchObject([
			{
				exercise: routine === 'substitution' ? 'side-steps' : 'squat',
				duration: routine === 'early finish' ? 12 : 30,
				source: routine === 'timer only' ? 'timer' : 'camera'
			}
		]);
	}
	return { checkpoints, recap, saved, cues };
}

Then(
	'repeated layout changes preserve the {string} workout and recap',
	async ({ page }, routine: string) => {
		await page.addInitScript(() => {
			localStorage.setItem('alez.saveWorkouts', 'on');
			const player = window as Player;
			player.cues = [];
			player.playing = new Set();
			HTMLAudioElement.prototype.play = function () {
				player.cues.push(this.src);
				player.playing.add(this);
				return Promise.resolve();
			};
			HTMLAudioElement.prototype.pause = function () {
				player.playing.delete(this);
			};
		});
		const baseline = await run(page, routine, false);
		await page.goto('manifest.webmanifest');
		await page.context().setStorageState({ cookies: [], origins: [] });
		expect(await run(page, routine, true)).toEqual(baseline);
		await page.goto('manifest.webmanifest');
		await page.context().setStorageState({ cookies: [], origins: [] });
		expect(await run(page, routine, true, true)).toEqual(baseline);
	}
);

const embedded = (page: Page) => page.frames().find((frame) => frame.parentFrame())!;
When('I cycle the embedded layouts', async ({ page }) => cycle(embedded(page)));
When(
	/^I replay the campaign retry (with|without) layout changes$/,
	async ({ page }, mode: string) => {
		const frame = embedded(page);
		await advance(frame, 5);
		if (mode === 'with') await cycle(frame);
		await perform(frame, 'squat', 2);
		await stage(frame, 'rest');
		if (mode === 'with') await cycle(frame);
		await advance(frame, 15);
		if (mode === 'with') await cycle(frame);
		await perform(frame, 'jumping-jack', 3);
		await stage(frame, 'summary');
		await click(frame, 'Close task');
	}
);

const submissions = (page: Page) =>
	page.evaluate(() =>
		(window as typeof window & { writes: { data: { properties: unknown[] } }[] }).writes.map(
			(write) => write.data.properties
		)
	);
const baseline = new WeakMap<Page, unknown>();
Then('I record the baseline submission', async ({ page }) => {
	baseline.set(page, await submissions(page));
});
Then('the submission matches the baseline', async ({ page }) => {
	expect(await submissions(page)).toEqual(baseline.get(page));
});
