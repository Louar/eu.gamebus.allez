import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { demoFrames, type PoseFrame } from '../../src/lib/motion';

const { Given, When, Then } = createBdd();
const embed = (page: Page) => page.frameLocator('iframe');
const activityId = 'b5345f54-f3b3-4a25-90b5-6ab9081d789a';
const timed = {
	v: 1,
	steps: [
		{ exercise: 'squat', duration: 2 },
		{ exercise: 'jumping-jack', duration: 3 }
	]
};
type Write = {
	type: string;
	requestId: string;
	data: { id?: string; template: string; properties: { template: string; obj: unknown }[] };
};
type Host = Window & { writes: Write[]; ready: boolean };
const writes = (page: Page) => page.evaluate(() => (window as Host).writes);
const stepsOf = (write: Write) =>
	write.data.properties.filter((p) => p.template === 'workoutStep').map((p) => p.obj);
const generated = new WeakMap<Page, string[]>();

async function launch(
	page: Page,
	baseURL: string,
	mode: 'page' | 'explicit' | 'random' | 'null' | 'bare'
) {
	const url = new URL(mode === 'bare' ? 'workouts/' : './', baseURL);
	if (mode !== 'bare') {
		url.searchParams.set(
			'workout',
			Buffer.from(JSON.stringify({ v: 1, steps: [{ exercise: 'plank', hold: 99 }] })).toString(
				'base64url'
			)
		);
		url.searchParams.set('model', 'mediapipe');
		url.searchParams.set('sound', '1');
	}
	// Use a real second loopback origin, without bootstrapping a second Allez application.
	const host = new URL('manifest.webmanifest', baseURL);
	host.port = String(Number(url.port) + 3);
	await page.route(host.href, (route) => route.continue());
	await page.goto(host.href);
	await page.setContent('<!doctype html><title>GameBus host</title>');
	await page.evaluate(
		({ src, mode, settings, timed }) => {
			const host = window as Host;
			host.writes = [];
			const child = document.createElement('iframe');
			child.width = '1024';
			child.height = '720';
			const origin = new URL(src).origin;
			window.addEventListener(
				'message',
				({ data, source, origin: sender }: MessageEvent<Write>) => {
					if (source !== child.contentWindow || sender !== origin) return;
					if (data.type === 'IFRAME_READY') {
						host.ready = true;
						if (mode === 'bare') return;
						if (mode !== 'page')
							child.contentWindow!.postMessage(
								{
									type: 'TASK',
									data: {
										id: 'exercise',
										type: 'userTriggeredEmbedded',
										configuration:
											mode === 'null'
												? null
												: {
														workoutDefinition: mode === 'explicit' ? timed : { rounds: 2 }
													},
										activityTemplates: [{ slug: 'executeHomeWorkout', name: 'Workout' }]
									}
								},
								origin
							);
						if (mode !== 'random')
							child.contentWindow!.postMessage(
								{ type: 'INPUT_COLLECTIONS', data: { allez: { settings } } },
								origin
							);
					} else if (['ACTIVITY', 'SILENT_ACTIVITY'].includes(data.type)) host.writes.push(data);
				}
			);
			child.src = src;
			document.body.append(child);
		},
		{
			src: url.href,
			mode,
			timed,
			settings: { steps: 3, rounds: 2, rest: 0, model: 'movenet', sound: false }
		}
	);
	await expect.poll(() => page.evaluate(() => (window as Host).ready)).toBe(true);
}

Given(/^GameBus opens \/workouts\/ without an encoded circuit$/, async ({ page, baseURL }) => {
	await launch(page, baseURL!, 'bare');
});

Then('I cannot start a workout before the task arrives', async ({ page, baseURL }) => {
	const child = page.frames().find((frame) => frame.parentFrame())!;
	const checkWaiting = async () => {
		expect(child.url()).toBe(new URL('workouts/', baseURL).href);
		await expect(child.getByTestId('workout-preview')).toHaveCount(0);
		await expect(child.getByRole('button', { name: /Enable camera|Start workout/ })).toHaveCount(0);
	};
	await checkWaiting();
	// Wait for delivery and a render before checking that collections alone did not start a circuit.
	await child.evaluate(() => {
		window.addEventListener('message', function received(event: MessageEvent<{ type?: string }>) {
			if (event.source !== parent || event.data?.type !== 'INPUT_COLLECTIONS') return;
			window.removeEventListener('message', received);
			requestAnimationFrame(() => {
				document.documentElement.dataset.collectionsReceived = 'true';
			});
		});
	});
	await page.evaluate(() => {
		const frame = document.querySelector('iframe')!;
		frame.contentWindow!.postMessage(
			{
				type: 'INPUT_COLLECTIONS',
				data: { allez: { settings: { steps: 3, rounds: 1, rest: 15 } } }
			},
			new URL(frame.src).origin
		);
	});
	await expect(child.locator('html')).toHaveAttribute('data-collections-received', 'true');
	await checkWaiting();
});

When(
	'GameBus prescribes 5 random exercises for 2 rounds with 0 seconds of rest',
	async ({ page }) => {
		await page.evaluate(() => {
			const frame = document.querySelector('iframe')!;
			frame.contentWindow!.postMessage(
				{
					type: 'TASK',
					data: {
						id: 'exercise',
						type: 'userTriggeredEmbedded',
						configuration: { workoutDefinition: { steps: 5, rounds: 2, rest: 0 } },
						activityTemplates: [{ slug: 'executeHomeWorkout', name: 'Workout' }]
					}
				},
				new URL(frame.src).origin
			);
		});
	}
);

Then(
	'I can enable the camera from the prescribed workout preview without visiting the planner',
	async ({ page }) => {
		const child = page.frames().find((frame) => frame.parentFrame())!;
		const preview = child.getByTestId('workout-preview');
		await preview.locator('summary').filter({ hasText: 'Workout details' }).click();
		const exercises = preview.getByRole('listitem');
		await expect(exercises).toHaveCount(5);
		expect(new Set(await exercises.locator('strong').allTextContents()).size).toBe(5);
		await expect(preview).toContainText('Rounds: 2');
		await expect(preview.locator('dl')).toContainText(/Rest between exercises\s*0 s/);
		await expect(child.getByRole('button', { name: 'Edit circuit' })).toHaveCount(0);
		await child.getByRole('button', { name: 'Enable camera to start', exact: true }).click();
		await expect(child.getByTestId('stage')).toHaveAttribute('data-stage', 'ready');
		await expect(child.getByRole('link', { name: 'Alez', exact: true })).toBeVisible();
	}
);

Given(
	'a GameBus page opens a conflicting Allez link with random workout settings',
	async ({ page, baseURL }) => launch(page, baseURL!, 'page')
);
Given(
	'a GameBus task specifies only the round count without input collections',
	async ({ page, baseURL }) => launch(page, baseURL!, 'random')
);
Given(
	'a GameBus task has null configuration and supplies collection settings',
	async ({ page, baseURL }) => launch(page, baseURL!, 'null')
);
Given(
	'a GameBus task opens a conflicting Allez link with two timed exercises',
	async ({ page, baseURL }) => {
		await launch(page, baseURL!, 'explicit');
		await expect(embed(page).locator('li[data-row]')).toHaveCount(2);
	}
);
Then(
	'setup offers 3 distinct exercises for 2 rounds with {int} seconds of rest',
	async ({ page }, rest: number) => {
		const setup = embed(page);
		const rows = setup.locator('li[data-row]');
		await expect(rows).toHaveCount(3);
		const labels = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')!));
		expect(new Set(labels).size).toBe(3);
		await setup.getByRole('button', { name: 'Edit circuit' }).click();
		await expect(setup.getByLabel('Rounds', { exact: true })).toHaveValue('2');
		await expect(setup.getByLabel('Rest between exercises', { exact: true })).toHaveValue(
			String(rest)
		);
		const slugs: string[] = [];
		for (let i = 1; i <= 3; i++) {
			slugs.push(
				(await setup
					.getByRole('button', { name: `Exercise ${i}`, exact: true })
					.getAttribute('data-exercise'))!
			);
		}
		generated.set(page, slugs);
		await setup.getByRole('button', { name: 'Done editing' }).click();
	}
);
When('I preview the first exercise in the embed', async ({ page }) => {
	await embed(page).getByRole('button', { name: 'Start workout', exact: true }).click();
	await expect(embed(page).getByTestId('stage')).toHaveAttribute('data-stage', 'ready');
	await expect(embed(page).getByRole('link', { name: 'Alez', exact: true })).toBeVisible();
});
Then(
	'the workout link preserves the generated circuit and GameBus preferences',
	async ({ page }) => {
		const url = new URL(
			await embed(page)
				.locator('body')
				.evaluate(() => location.href)
		);
		const match = url.pathname.match(/\/workouts\/([\w-]+)\/?$/);
		expect(match).toBeTruthy();
		const plan = JSON.parse(Buffer.from(match![1], 'base64url').toString()) as typeof timed;
		expect(plan.steps.map((s: { exercise: string }) => s.exercise)).toEqual(generated.get(page));
		expect(plan).toMatchObject({ repeat: { rounds: 2 }, rest: 0 });
		expect(url.searchParams.get('model')).toBe('movenet');
		expect(url.searchParams.get('sound')).toBe('0');
	}
);
Then('GameBus has received no workout activity', async ({ page }) =>
	expect(await writes(page)).toEqual([])
);
When('I start the embedded workout', async ({ page }) => {
	await embed(page).getByRole('button', { name: 'Start now', exact: true }).click();
	await expect(embed(page).getByTestId('stage')).toHaveAttribute('data-stage', 'countdown');
});
When('I complete both timed exercises', async ({ page }) => {
	const frame = page.frames().find((f) => f.parentFrame())!;
	const advance = (seconds: number) =>
		frame.evaluate(
			(s) => (window as Window & { __alez: { advance(seconds: number): void } }).__alez.advance(s),
			seconds
		);
	const perform = (exercise: 'squat' | 'jumping-jack', seconds: number) =>
		frame.evaluate(
			({ poses, seconds }) => {
				const replay = (
					window as Window & {
						__alez: { now(): number; frame(f: PoseFrame): void; advance(s: number): void };
					}
				).__alez;
				const start = replay.now();
				for (let i = 1; i < seconds * 20; i++)
					replay.frame({ ...poses[Math.floor(i / 4) % poses.length], timestamp: start + i / 20 });
				replay.advance(start + seconds - replay.now());
			},
			{ poses: demoFrames(exercise), seconds }
		);
	await advance(5);
	await perform('squat', 2);
	await expect(embed(page).getByTestId('rest-clock')).toHaveText('0:15');
	expect(await writes(page)).toEqual([]);
	await advance(15);
	await perform('jumping-jack', 3);
	await expect(embed(page).getByTestId('stage')).toHaveAttribute('data-stage', 'summary');
	expect(await writes(page)).toEqual([]);
	await embed(page).getByRole('button', { name: 'Close task', exact: true }).click();
});
When('I finish the campaign using the timer instead', async ({ page }) => {
	const child = embed(page);
	await child.getByRole('button', { name: 'Camera tracking' }).click();
	await child.locator('body').evaluate(() => {
		const replay = (window as Window & { __alez: { advance(s: number): void } }).__alez;
		replay.advance(5);
		replay.advance(20);
	});
	await expect(child.getByText('No verified GameBus result.')).toBeVisible();
	await child.getByRole('button', { name: 'Close task' }).click();
	await expect(child.getByRole('button', { name: 'Close task' })).toBeDisabled();
});
async function acknowledge(page: Page, write: Write) {
	await page.evaluate(
		({ write, id }) => {
			const child = document.querySelector('iframe')!;
			child.contentWindow!.postMessage(
				{
					type: 'ACTIVITY_RESULT',
					requestId: write.requestId,
					data: { operation: write.data.id ? 'update' : 'create', success: true, id }
				},
				new URL(child.src).origin
			);
		},
		{ write, id: activityId }
	);
}
Then(
	'GameBus receives a single final activity with both steps and the completed round',
	async ({ page }) => {
		await expect.poll(() => writes(page)).toHaveLength(1);
		const [final] = await writes(page);
		expect(final).toMatchObject({
			type: 'SILENT_ACTIVITY',
			data: { template: 'executeHomeWorkout' }
		});
		expect(final.data).not.toHaveProperty('id');
		expect(final.requestId).toMatch(/^.{1,100}$/);
		const steps = stepsOf(final);
		expect(steps).toHaveLength(timed.steps.length);
		for (const [i, expected] of timed.steps.entries()) {
			expect(steps[i]).toMatchObject({
				round: 1,
				step: i + 1,
				exercise: expected.exercise,
				duration: { value: expected.duration, unit: 'seconds' }
			});
		}
		await acknowledge(page, final);
		expect(await writes(page)).toHaveLength(1);
		expect(final.data.properties).toContainEqual({
			template: 'workoutDefinition',
			obj: { ...timed, rest: 15 }
		});
		expect(final.data.properties).toContainEqual({ template: 'isCompleted', obj: { value: true } });
		expect(final.data.properties).toContainEqual({ template: 'workoutRounds', obj: { value: 1 } });
		expect(final.data.properties).toContainEqual({
			template: 'duration',
			obj: { value: 20, unit: 'seconds' }
		});
		expect(final.data.properties).toContainEqual({
			template: 'workoutQuality',
			obj: { value: expect.any(Number) }
		});
	}
);
