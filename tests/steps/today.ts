import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { decodeWorkout } from '../../src/lib/workout';
import { feasibility } from '../../src/lib/today';

const { Given, Then } = createBdd();
const advance = (page: Page, seconds: number) =>
	page.evaluate(
		(s) => (window as Window & { __alez: { advance: (s: number) => void } }).__alez.advance(s),
		seconds
	);
const start = (page: Page) => page.getByTestId('planner-start').getByRole('button').first();
async function fits(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

Given(
	'Today is open in {string} at {int} pixels',
	async ({ page }, language: string, width: number) => {
		await page.setViewportSize({ width, height: 844 });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.addInitScript(() => {
			navigator.mediaDevices.getUserMedia = () => {
				sessionStorage.setItem('requested', 'yes');
				return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
			};
		});
		await page.goto('./');
		if (language === 'nl') {
			await page.getByRole('button', { name: 'Settings' }).click();
			await page.getByRole('radio', { name: 'Nederlands' }).click();
		}
		await expect(page.locator('html')).toHaveAttribute('lang', language);
		await expect(start(page)).toHaveText(language === 'nl' ? 'Training starten' : 'Start workout');
		await expect(page.getByText('2 min', { exact: true })).toBeVisible();
		await expect(
			page.getByText(
				language === 'nl'
					? /3 oefeningen · Alleen staand · Zonder springen/
					: /3 exercises · Standing only · No jumping/
			)
		).toBeVisible();
		await expect(start(page)).toBeInViewport();
		await fits(page);
		expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
	}
);

Then('I can repeat a two-minute return three times without changing my goal', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await page.evaluate(async () => {
		localStorage.setItem('alez.saveWorkouts', 'on');
		localStorage.setItem('alez.camera', '0');
		localStorage.setItem('alez.sound', '0');
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open('alez');
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(new Error(open.error?.message));
		});
		const tx = db.transaction(['goals', 'workouts', 'coverage'], 'readwrite');
		const createdAt = new Date();
		createdAt.setDate(createdAt.getDate() - 60);
		const last = new Date();
		last.setDate(last.getDate() - 14);
		tx.objectStore('coverage').put({ at: +createdAt, enabled: true });
		tx.objectStore('goals').put({
			createdAt,
			start: createdAt.toISOString().slice(0, 10),
			period: 'weekly',
			minimumNrOfWorkouts: 3,
			minimumDuration: 600
		});
		tx.objectStore('workouts').add({
			start: last,
			duration: 600,
			status: 'completed',
			exercises: 5
		});
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(new Error(tx.error?.message));
		});
		db.close();
	});
	await page.reload();
	await expect(start(page)).toContainText('Start a gentle workout');
	await expect(page.getByText('Changed for this workout')).toHaveCount(0);
	let recipe = '';
	for (let i = 0; i < 3; i++) {
		await start(page).click();
		await page.getByRole('button', { name: 'Start now' }).click();
		const path = new URL(page.url()).pathname;
		if (i) expect(path).toBe(recipe);
		recipe = path;
		await page.getByRole('button', { name: 'Skip countdown' }).click();
		await advance(page, 120);
		if (!i) await expect(page.getByRole('heading', { name: 'You’re back!' })).toBeVisible();
		await page.getByRole('button', { name: 'Just right' }).click();
		await page.getByRole('button', { name: 'Done', exact: true }).click();
		await expect(start(page)).toHaveText('Do it again');
		await expect(page.getByRole('button', { name: '2 min', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Start goal workout · 10 min' })).toBeVisible();
		await fits(page);
	}
	await expect(page.getByRole('button', { name: 'Try 3 min' })).toBeVisible();
	await page.getByRole('button', { name: 'Keep it at 2 min' }).click();
	await page.reload();
	await expect(start(page)).toHaveText('Do it again');
	await expect(page.getByRole('button', { name: 'Try 3 min' })).toHaveCount(0);
	await expect(page.locator('.compact .readout')).toContainText(/0\s*\/\s*3/);
	await page.getByRole('button', { name: 'Start goal workout · 10 min' }).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	await expect(page).toHaveURL(/\/workouts\/[\w-]+\//);
	expect(decodeWorkout(new URL(page.url()).pathname.split('/').at(-2)!).repeat).toEqual({
		duration: 600
	});
});

Then('setup exits directly and two seconds offers a different exercise', async ({ page }) => {
	const finish = page.getByRole('button', { name: 'Finish', exact: true });
	const confirm = page.getByRole('button', { name: 'Finish workout', exact: true });
	await start(page).click();
	await finish.click();
	await confirm.click();
	await expect(start(page)).toHaveText('Start workout');
	await start(page).click();
	await page.getByRole('button', { name: 'Camera tracking' }).click();
	await page.getByRole('button', { name: 'Start now' }).click();
	await page.getByRole('button', { name: 'Skip countdown' }).click();
	await advance(page, 2);
	await finish.click();
	await confirm.click();
	await expect(page.getByRole('heading', { name: 'Workout stopped' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Try an easier exercise' })).toBeVisible();
	await page.getByRole('button', { name: 'Back to Today' }).click();
	await expect(start(page)).toHaveText('Start workout');
	await expect(page.getByText('You exercised today!')).toHaveCount(0);
	expect(await savedWorkouts(page)).toHaveLength(0);
});

Then('I can manage multiple plans without enabling tracking', async ({ page }) => {
	await page.getByRole('button', { name: 'Set a personal goal' }).click();
	await confirmTracking(page);
	const settings = page.getByRole('button', { name: 'Settings', exact: true });
	await settings.click();
	await page.getByRole('switch', { name: 'Workout history' }).click();
	await page.keyboard.press('Escape');
	for (let i = 0; i < 3; i++) {
		await page.getByRole('button', { name: 'Plan for later' }).click();
		await page.getByRole('radio', { name: 'In an hour' }).click();
		await page.getByRole('button', { name: 'Save plan' }).click();
		await page.getByRole('button', { name: 'Done', exact: true }).click();
		await expect(page.getByRole('tab')).toHaveCount(2);
	}
	await page.reload();
	await page.getByRole('button', { name: /3 upcoming workouts/i }).press('Enter');
	await expect(page.getByTestId('scheduled-workout')).toHaveCount(3);
	await fits(page);
	await page.keyboard.press('Escape');
	expect(await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'))).not.toBe('on');
});

Then('I can cancel and apply the Today duration picker', async ({ page }) => {
	const trigger = page.getByRole('button', { name: '2 min', exact: true });
	const picker = page.getByRole('dialog', { name: 'Time per workout' });
	await trigger.click();
	await expect(picker.getByText('Time per workout')).toHaveCount(0);
	await expect(page.getByTestId('duration-backdrop')).toHaveCSS('backdrop-filter', /blur/);
	await expect(picker.getByRole('button', { name: 'Apply' })).not.toHaveClass(/start-workout/);
	await picker.getByRole('radio', { name: '30 sec', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	await trigger.click();
	await expect(picker.getByRole('slider')).toHaveAttribute('aria-valuenow', '120');
	await picker.getByRole('radio', { name: '30 sec', exact: true }).click();
	await picker.getByRole('button', { name: 'Apply' }).click();
	await expect(page.getByRole('button', { name: '30 sec', exact: true })).toBeVisible();
	await expect(page.getByText(/1 exercise · Standing only/)).toBeVisible();
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	const workout = decodeWorkout(new URL(page.url()).pathname.split('/').at(-2)!);
	expect(workout.steps).toEqual([{ exercise: 'march-in-place', duration: 30 }]);
});

Then('I can decline the camera and complete the introduction privately', async ({ page }) => {
	const dutch = (await page.locator('html').getAttribute('lang')) === 'nl';
	const settings = page.getByRole('button', { name: dutch ? 'Instellingen' : 'Settings' });
	await settings.click();
	await page.getByRole('button', { name: dutch ? 'Sluiten' : 'Close', exact: true }).click();
	await expect(settings).toBeFocused();
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	const workout = decodeWorkout(new URL(page.url()).pathname.split('/').at(-2)!);
	expect(workout.repeat).toEqual({ duration: 120 });
	expect(workout.rest).toBe(10);
	expect(workout.steps).toEqual([
		{ exercise: 'march-in-place', duration: 30 },
		{ exercise: 'standing-reaches', duration: 30 },
		{ exercise: 'side-steps', duration: 40 }
	]);
	expect(feasibility(workout)).toMatchObject({ standing: true, quiet: true });
	await expect(page.getByRole('button', { name: /without camera|zonder camera/i })).toHaveCount(0);
	await page.getByRole('button', { name: dutch ? 'Cameratracking' : 'Camera tracking' }).click();
	const info = page.getByRole('button', {
		name: dutch ? 'Oefeninstructies' : 'Exercise instructions'
	});
	await expect(page.getByTestId('feedback')).toHaveCount(0);
	const card = page.getByTestId('current-exercise');
	const begin = page.getByRole('button', { name: dutch ? 'Nu starten' : 'Start now' });
	const change = page.getByRole('button', {
		name: dutch ? 'Oefening wijzigen' : 'Change exercise'
	});
	await expect(begin.locator('svg')).toBeVisible();
	await expect(begin).toBeInViewport({ ratio: 1 });
	await expect(change).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: /Show me how|Laat zien hoe/ })).toHaveCount(0);
	await info.click();
	await expect(page.getByRole('dialog').getByRole('figure')).toBeVisible();
	await advance(page, 45);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'ready');
	await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(3);
	await page.keyboard.press('Escape');
	await expect(info).toBeFocused();
	await begin.click();
	await advance(page, 4);
	await expect(page.getByTestId('workout-clock')).toContainText('0:00');
	await advance(page, 1);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'exercise');
	await expect(
		card.getByText(dutch ? 'Oefening 1 van 3' : 'Exercise 1 of 3', { exact: true })
	).toBeVisible();
	const header = page.getByTestId('session-controls');
	const bar = header.locator('.mini-meter');
	await expect(bar).toBeInViewport({ ratio: 1 });
	expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
	await fits(page);
	await advance(page, 120);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'summary');
	await fits(page);
	await expect(page.getByRole('button', { name: /^(Done|Klaar)$/ })).toBeVisible();
	await page.getByRole('button', { name: /^(Just right|Precies goed)$/ }).click();
	await page.getByRole('button', { name: /^(Done|Klaar)$/ }).click();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(start(page)).toHaveText(dutch ? 'Nog een keer' : 'Do it again');
	const activity = page.locator('.hero .compact');
	await expect(activity.getByRole('heading')).toHaveText(
		dutch ? 'Training afgerond!' : 'Workout complete!'
	);
	await expect(activity).toContainText('2 min');
	await fits(page);
	expect(await savedWorkouts(page)).toHaveLength(0);
});

async function confirmTracking(page: Page) {
	await page.getByRole('dialog').getByRole('button', { name: 'Set goal', exact: true }).click();
	const consent = page.getByRole('alertdialog', {
		name: 'Turn on workout history on this device?'
	});
	await expect(consent).toContainText('Camera video is never saved.');
	await consent.getByRole('button', { name: 'Turn on workout history and save goal' }).click();
}

async function completePrivateWorkout(page: Page, seconds: number) {
	await start(page).click();
	await page.getByRole('button', { name: 'Camera tracking' }).click();
	await page.getByRole('button', { name: 'Start now' }).click();
	const markComplete = page.getByRole('button', { name: 'Mark complete', exact: true });
	await expect(markComplete).toBeHidden();
	await page.getByRole('button', { name: 'Skip countdown' }).click();
	await expect(markComplete).toBeHidden();
	await advance(page, seconds);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'summary');
}

Then('I can try the duration from my private recap without saving', async ({ page }) => {
	await completePrivateWorkout(page, 120);
	await page.getByRole('button', { name: 'Workout details' }).click();
	await page.getByRole('button', { name: 'Set a personal goal' }).click();
	const modal = page.getByRole('dialog', { name: 'Set a personal goal' });
	await expect(modal).toContainText('You just completed 2 minutes.');
	await modal.getByRole('radio', { name: '10 min' }).click();
	await modal.getByRole('button', { name: 'Try 3 × 2 minutes' }).click();
	await expect(modal.getByRole('slider')).toHaveAttribute('aria-valuenow', '120');
	await modal.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(modal).toBeHidden();
	expect(await savedWorkouts(page)).toHaveLength(0);
	expect(await savedWorkouts(page, 'goals')).toHaveLength(0);
	expect(await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'))).not.toBe('on');
});

Then('I can change the classification model and keep it after reloading', async ({ page }) => {
	const settings = page.getByRole('button', { name: 'Settings', exact: true });
	const advanced = page.getByRole('button', { name: 'Advanced' });
	const model = page.getByRole('combobox', { name: 'Classification model' });
	await settings.click();
	await expect(model).toBeHidden();
	await advanced.click();
	await expect(page.getByRole('heading', { name: 'Exercise recognition' })).toBeVisible();
	await expect(model).toHaveText('MediaPipe');
	await model.click();
	await page.getByRole('option', { name: /MoveNet/ }).click();
	await expect(model).toHaveText('MoveNet');
	await fits(page);
	await page.reload();
	await settings.click();
	await advanced.click();
	await expect(model).toHaveText('MoveNet');
});

Then('I can enable local saving from empty workout history', async ({ page }) => {
	await page.getByRole('tab', { name: 'Progress' }).click();
	await expect(page.getByRole('heading', { name: 'Follow your progress' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Recent workouts' })).toHaveCount(0);
	const toggle = page.getByRole('button', { name: 'Turn on workout history' });
	await toggle.click();
	await expect(toggle).toHaveCount(0);
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('switch', { name: 'Workout history' })).toBeChecked();
});

Then(
	'I can choose whether to enable tracking and save {int} session records',
	async ({ page }, records: number) => {
		await completePrivateWorkout(page, 120);
		await expect(page.getByRole('button', { name: 'Set a personal goal' })).toHaveCount(0);
		const done = page.getByRole('button', { name: 'Done', exact: true });
		const modal = page.getByRole('alertdialog', { name: 'Turn on workout history?' });
		const save = page.getByRole('button', { name: 'Turn on workout history', exact: true });
		await save.click();
		await expect(modal).toBeVisible();
		await expect(modal).toHaveAccessibleDescription(
			/This workout and future workouts will be saved/
		);
		await expect(modal.getByRole('button')).toHaveCount(2);
		await page.keyboard.press('Escape');
		await expect(modal).toBeHidden();
		expect(await savedWorkouts(page)).toHaveLength(0);
		expect(await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'))).not.toBe('on');
		if (records) {
			await save.click();
			await modal.getByRole('button', { name: 'Turn on history and include this workout' }).click();
		} else await done.click();
		await expect(start(page)).toBeVisible();
		const saving = await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'));
		expect(saving === 'on').toBe(Boolean(records));
		expect(await savedWorkouts(page)).toHaveLength(records);
		if (records) {
			await page.getByRole('button', { name: 'Settings' }).click();
			const camera = page.getByRole('switch', { name: 'Camera tracking' });
			const before = await camera.isChecked();
			const history = page.getByRole('switch', { name: 'Workout history' });
			await history.click();
			await expect(history).not.toBeChecked();
			await expect(camera).toBeChecked({ checked: before });
			expect(await savedWorkouts(page)).toHaveLength(records);
		}
	}
);

Then('I can continue the same session for another thirty seconds', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await page.getByRole('switch', { name: 'Workout history' }).click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Customize' }).click();
	await page.getByRole('radio', { name: '30 sec', exact: true }).click();
	await page.getByRole('button', { name: 'Update workout' }).click();
	await completePrivateWorkout(page, 30);
	const done = page.getByRole('button', { name: 'Done', exact: true });
	await expect(done).toBeVisible();
	await expect(page.getByRole('button', { name: 'Finish workout' })).toHaveCount(0);
	await advance(page, 15);
	for (let i = 0; i < 2; i++) {
		await page.getByRole('button', { name: 'Continue for 30 sec' }).click();
		await advance(page, 10);
		await advance(page, 30);
	}
	await done.dblclick();
	await expect(start(page)).toBeVisible();
	expect(await savedWorkouts(page)).toMatchObject([{ duration: 90 }]);
});

Then('I can extend twelve minutes to meet a fifteen minute goal', async ({ page }) => {
	await page.getByRole('button', { name: 'Set a personal goal' }).click();
	const goalDuration = page.getByRole('slider', { name: 'Duration' });
	for (let i = 0; i < 13; i++) await goalDuration.press('PageUp');
	await expect(goalDuration).toHaveAttribute('aria-valuenow', '900');
	await confirmTracking(page);
	await expect(page.getByRole('button', { name: '15 min', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Customize' }).click();
	await page.getByRole('radio', { name: '10 min', exact: true }).click();
	const ruler = page.getByRole('slider', { name: 'Workout duration' });
	await ruler.press('PageUp');
	await ruler.press('PageUp');
	await page.getByRole('button', { name: 'Update workout' }).click();
	await expect(page.getByRole('button', { name: '12 min', exact: true })).toBeVisible();
	await completePrivateWorkout(page, 720);
	await page.getByRole('button', { name: 'Continue for 2 min' }).click();
	await advance(page, 10);
	await advance(page, 120);
	await page.getByRole('button', { name: 'Continue for 1 min to reach your goal' }).click();
	await advance(page, 10);
	await advance(page, 60);
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(page.locator('.compact .readout')).toContainText(/1\s*\/\s*3/);
	expect(await savedWorkouts(page)).toMatchObject([{ duration: 900 }]);
});

Then(
	'I can inspect my exercises and retry tracking without losing the workout',
	async ({ page }) => {
		await completePrivateWorkout(page, 120);
		const details = page.getByRole('button', { name: 'Workout details' });
		await details.click();
		await expect(details).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByTestId('result')).toHaveCount(3);
		await fits(page);
		await details.click();
		await page.evaluate(() => {
			const write = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!
				.value as Storage['setItem'];
			Storage.prototype.setItem = function (key, value) {
				if (key === 'alez.saveWorkouts') {
					Storage.prototype.setItem = write;
					throw new DOMException('Write blocked', 'QuotaExceededError');
				}
				return write.call(this, key, value);
			};
		});
		await page.getByRole('button', { name: 'Turn on workout history', exact: true }).click();
		await page.getByRole('button', { name: 'Turn on history and include this workout' }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		expect(await savedWorkouts(page)).toHaveLength(0);
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.poll(() => savedWorkouts(page)).toMatchObject([{ duration: 120 }]);
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(start(page)).toBeVisible();
		expect(await savedWorkouts(page)).toHaveLength(1);
	}
);

async function savedWorkouts(page: Page, store = 'workouts') {
	return page.evaluate(async (table) => {
		const request = indexedDB.open('alez');
		return new Promise<{ id: number; effort?: string; duration: number }[]>((resolve, reject) => {
			request.onerror = () => reject(new Error(request.error?.message));
			request.onsuccess = () => {
				const rows = request.result.transaction(table).objectStore(table).getAll();
				rows.onsuccess = () => resolve(rows.result);
				request.result.close();
			};
		});
	}, store);
}

Then('I can cancel or confirm deletion while keeping my preferences', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
	const remove = page.getByRole('button', { name: 'Delete all local data' });
	await expect(remove).toBeHidden();
	await page.getByRole('button', { name: 'Advanced' }).click();
	const confirmation = page.getByRole('alertdialog', { name: 'Delete all local data?' });
	await remove.click();
	const cancel = confirmation.getByRole('button', { name: 'Cancel' });
	await expect(cancel).toBeFocused();
	await cancel.click();
	await expect(remove).toBeFocused();
	expect(await savedWorkouts(page)).toHaveLength(1);
	await remove.click();
	await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(confirmation).toBeHidden();
	await expect(page.getByText('Local data deleted.')).toBeVisible();
	const empty = await page.evaluate(
		() =>
			new Promise<boolean>((resolve, reject) => {
				const request = indexedDB.open('alez');
				request.onerror = () => reject(new Error(request.error?.message));
				request.onsuccess = () => {
					const db = request.result;
					const stores = Array.from(db.objectStoreNames);
					const tx = db.transaction(stores);
					const counts = stores.map((name) => tx.objectStore(name).count());
					tx.oncomplete = () => resolve(counts.every((count) => count.result === 0));
					tx.onabort = () => reject(new Error(tx.error?.message));
					db.close();
				};
			})
	);
	expect(empty).toBe(true);
	await page.keyboard.press('Escape');
	await expect(start(page)).toHaveText('Start workout');
	await page.reload();
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('switch', { name: 'Workout history' })).toBeChecked();
});

Then('I can revise my effort response before saving', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await page.getByRole('switch', { name: 'Workout history' }).click();
	await expect(page.getByRole('switch', { name: 'Workout history' })).toBeChecked();
	await page.keyboard.press('Escape');
	await start(page).click();
	await page.getByRole('button', { name: 'Camera tracking' }).click();
	await page.getByRole('button', { name: 'Start now' }).click();
	await advance(page, 5);
	const card = page.getByTestId('current-exercise');
	await expect(page.getByRole('button', { name: 'Make it easier' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Replace' })).toHaveCount(0);
	await expect(card.getByText('Exercise 1 of 3', { exact: true })).toBeVisible();
	await expect(card.getByRole('heading')).not.toContainText('Now:');
	await expect(page.getByTestId('next')).toContainText('Up next');
	await page.getByRole('button', { name: 'Make it easier' }).click();
	const options = page.getByRole('dialog', { name: 'What would work better?' });
	await expect(options).toBeVisible();
	await expect(options.getByRole('button')).toHaveCount(4);
	await expect(options.getByRole('button', { name: 'Rest 30 sec' })).toBeVisible();
	await expect(options.getByRole('button', { name: 'Finish this move in 10 sec' })).toContainText(
		'New workout duration: 1 min 40 sec'
	);
	await options.getByRole('button', { name: 'Switch movement' }).click();
	await expect(options.getByRole('button', { name: 'Slower pace' })).toBeVisible();
	await options.getByRole('button', { name: 'Avoid this exercise in future' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
	await options.getByRole('button', { name: 'Choose from all exercises' }).click();
	const search = options.getByPlaceholder('Search exercises');
	await expect(search).toBeFocused();
	await search.fill('zzzzzz');
	await expect(options.getByText('No matching exercises')).toBeVisible();
	await search.clear();
	await options.getByRole('combobox', { name: 'Tag or muscle group' }).click();
	await page.getByRole('option', { name: 'Standing', exact: true }).click();
	await expect(options.getByRole('option').first()).toContainText(/standing/i);
	await expect(page.getByTestId('exercise-progress')).toBeVisible();
	await expect(page.locator('.demonstration')).toBeVisible();
	await advance(page, 30);
	await options.getByRole('button', { name: 'Resume original exercise' }).click();
	await expect(page.getByRole('button', { name: 'Make it easier' })).toBeVisible();
	await expect(page.getByTestId('workout-clock')).toContainText('0:00');
	await advance(page, 120);
	await page.getByRole('button', { name: 'Too hard' }).click();
	await page.getByRole('button', { name: 'Just right' }).click();
	await expect(page.getByRole('button', { name: 'Too hard' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(start(page)).toBeVisible();
	expect(await savedWorkouts(page)).toMatchObject([{ duration: 120, effort: 'just-right' }]);
});

Then('I can inspect my recent workout without leaving Today', async ({ page }) => {
	const path = new URL(page.url()).pathname;
	await page.getByRole('tab', { name: 'Progress' }).click();
	await expect(page.getByRole('heading', { name: 'Recent workouts' })).toBeVisible();
	expect(new URL(page.url()).pathname).toBe(path);
	await page.getByRole('button', { name: /2 minutes · 3 exercises/ }).click();
	const remove = page.getByRole('tabpanel').getByRole('button', { name: 'Delete workout' });
	const alert = page.getByRole('alertdialog', { name: 'Delete workout?' });
	await remove.click();
	await alert.getByRole('button', { name: 'Cancel' }).click();
	await expect(remove).toBeFocused();
	expect(await savedWorkouts(page)).toHaveLength(1);
	expect(await savedWorkouts(page, 'workoutSteps')).toHaveLength(3);
	await remove.click();
	await alert.getByRole('button', { name: 'Delete workout' }).click();
	await expect(page.getByText('Saved workouts will appear here.')).toBeVisible();
	expect(await savedWorkouts(page)).toHaveLength(0);
	expect(await savedWorkouts(page, 'workoutSteps')).toHaveLength(0);
	await fits(page);
	await page.getByRole('tab', { name: 'Today' }).click();
	await expect(start(page)).toBeVisible();
});

Then('I can customize a workout or set a goal from Today', async ({ page }) => {
	await page.clock.setFixedTime(await page.evaluate(() => new Date().setHours(10, 0, 0, 0)));
	const scheduled = page.getByRole('tab', { name: 'Scheduled' });
	await expect(scheduled).toHaveCount(0);
	await page.getByRole('button', { name: 'Customize' }).click();
	const modal = page.getByRole('dialog');
	await expect(
		modal.getByRole('switch', { name: 'Use these preferences for future workouts' })
	).not.toBeChecked();
	const ruler = modal.getByRole('slider', { name: 'Workout duration' });
	await expect(ruler).toHaveAttribute('aria-valuemax', '1800');
	await ruler.press('End');
	await ruler.press('ArrowRight');
	await expect(ruler).toHaveAttribute('aria-valuenow', '1800');
	await modal.getByRole('radio', { name: '2 min', exact: true }).click();
	const footer = modal.locator('[data-slot="dialog-footer"]');
	const preview = modal.getByTestId('customize-preview');
	const options = modal.getByRole('button', { name: 'More options' });
	const included = modal.getByRole('combobox', { name: 'Included exercises' });
	await modal.getByText('Random', { exact: true }).click();
	await options.click();
	await included.fill('plan');
	await expect(modal.getByRole('option', { name: 'Plank', exact: true })).toBeVisible();
	await included.press('Enter');
	await expect(modal.getByRole('button', { name: 'Remove Plank', exact: true })).toBeVisible();
	await expect(preview).toContainText('Plank');
	const plank = modal.getByRole('option', { name: 'Plank', exact: true });
	await expect(plank).toHaveAttribute('aria-selected', 'true');
	await expect(plank.locator('svg')).toBeVisible();
	await plank.click();
	await expect(plank).toHaveAttribute('aria-selected', 'false');
	await expect(preview).not.toContainText('Plank');
	await options.click();
	const original = await preview.innerText();
	const shuffle = footer.getByRole('button', { name: 'Shuffle' });
	await shuffle.click();
	await expect(preview).not.toHaveText(original);
	for (const name of ['Standing only', 'No jumping', 'Easier exercises']) {
		const preference = modal.getByRole('switch', { name });
		await preference.press('Space');
		await expect(preference).toBeChecked();
	}
	await options.click();
	await expect(options).toHaveAttribute('aria-expanded', 'true');
	await expect(included).toBeVisible();
	await expect(modal.locator('#group-upper')).toBeEnabled();
	await expect(modal.locator('#group-full')).not.toBeChecked();
	await included.fill('Standing reaches');
	const reach = modal.getByRole('option', { name: 'Standing reaches', exact: true });
	await expect(reach).toBeEnabled();
	if ((await reach.getAttribute('aria-selected')) !== 'true') await reach.click();
	const removeReach = modal.getByRole('button', { name: 'Remove Standing reaches', exact: true });
	await removeReach.click();
	await expect(removeReach).toHaveCount(0);
	await included.fill('Plank');
	await expect(plank).toBeDisabled();
	await included.press('Enter');
	await expect(plank).toHaveAttribute('aria-selected', 'false');
	await expect(footer.getByRole('button', { name: 'Update workout' })).toBeEnabled();
	await included.fill('Standing reaches');
	await reach.click();
	await expect(removeReach).toBeVisible();
	await expect(modal.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
	await expect(shuffle).toBeEnabled();
	await options.click();
	for (const name of ['30 sec', '2 min', '5 min', '10 min'])
		await modal.getByRole('radio', { name, exact: true }).click();
	await modal.getByRole('button', { name: 'Update workout' }).click();
	await expect(page.getByTestId('stage').getByText('10 min', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Plan for later' })).toHaveCount(0);
	const setGoal = page.getByRole('button', { name: 'Set a personal goal' });
	const home = page.url();
	await setGoal.click();
	await expect(modal).toHaveAccessibleName('Set a personal goal');
	await expect(modal).toHaveAccessibleDescription('You can always change your goal later.');
	await expect(modal).not.toContainText('Camera video is never saved.');
	const goalFooter = modal.locator('[data-slot="dialog-footer"]');
	await expect(goalFooter).toContainText('Starts today · No end date');
	const duration = modal.getByRole('slider', { name: 'Duration' });
	for (const seconds of [30, 120, 300, 600]) {
		const name = seconds === 30 ? '30 sec' : `${seconds / 60} min`;
		const preset = modal.getByRole('radio', { name, exact: true });
		await preset.click();
		await expect(preset).toBeChecked();
		await expect(duration).toHaveAttribute('aria-valuenow', String(seconds));
		if (seconds === 30) await expect(modal).toContainText('1 min 30 sec per week');
		if (seconds === 120) await expect(goalFooter).toContainText('6 minutes per week');
	}
	await duration.press('ArrowLeft');
	await expect(modal.getByRole('radio', { name: '10 min' })).not.toBeChecked();
	await expect(modal.getByText('Try it on recent workouts')).toHaveCount(0);
	await modal.getByRole('button', { name: 'More options' }).click();
	await expect(modal.getByText('Start date', { exact: true })).toBeVisible();
	await expect(modal.getByText('End date', { exact: true })).toBeVisible();
	await expect(modal.getByRole('combobox', { name: 'Repeat' })).toContainText('Weekly');
	const exercises = modal.getByRole('radio', { name: 'Exercises' });
	await exercises.click();
	await exercises.click();
	await expect(exercises).toBeChecked();
	await expect(modal).toContainText('15 exercises per week');
	await expect(modal.getByRole('radio', { name: '30 sec' })).toHaveCount(0);
	await expect(modal.getByRole('slider', { name: 'Duration' })).toHaveCount(0);
	await modal.getByRole('radio', { name: 'Duration' }).click();
	await modal.getByRole('radio', { name: 'Duration' }).press('Space');
	await expect(modal.getByRole('radio', { name: 'Duration' })).toBeChecked();
	const submit = goalFooter.getByRole('button', { name: 'Set goal', exact: true });
	await expect(submit.locator('svg')).toBeInViewport();
	const draftSummary = await goalFooter.innerText();
	await submit.click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
	await expect(goalFooter).toHaveText(draftSummary, { useInnerText: true });
	expect(await page.evaluate(() => localStorage.getItem('alez.saveWorkouts'))).not.toBe('on');
	await modal.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(setGoal).toBeFocused();
	await expect(page.getByTestId('stage').getByText('10 min', { exact: true })).toBeVisible();
	await page.getByRole('tab', { name: 'Progress' }).click();
	await expect(setGoal).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Go to Today' })).toHaveCount(0);
	await page.getByRole('tab', { name: 'Today' }).click();
	await expect(setGoal).toBeVisible();
	await setGoal.click();
	await confirmTracking(page);
	await expect(modal).toBeHidden();
	await expect(page).toHaveURL(home);
	await expect(start(page)).toHaveText('Start workout');
	const actions = page.getByTestId('planner-start');
	const schedule = actions.getByRole('button', { name: 'Plan for later' });
	await expect(schedule).toBeVisible();
	await expect(page.getByRole('button', { name: 'Customize' })).toBeVisible();
	await fits(page);
	await page.locator('.week button[aria-current="date"]').click();
	const launch = modal.getByRole('button', { name: 'Start workout', exact: true });
	const plan = modal.getByRole('button', { name: 'Plan a workout' });
	await expect(launch).toBeVisible();
	await expect(plan).toBeVisible();
	expect((await launch.boundingBox())!.y).toBeLessThan((await plan.boundingBox())!.y);
	await plan.click();
	const planner = page.getByRole('dialog', { name: 'When will you exercise?' });
	await expect(planner).toBeVisible();
	await expect(planner).toHaveAccessibleDescription(/2-minute workout/);
	const before = await savedWorkouts(page, 'scheduled');
	await planner.getByRole('button', { name: 'Save plan' }).click();
	const saved = page.getByRole('dialog', { name: 'Workout planned' });
	await expect(saved).toContainText('2 min');
	expect(await savedWorkouts(page, 'scheduled')).toHaveLength(before.length + 1);
	const download = page.waitForEvent('download');
	const downloadButton = saved.getByRole('button', { name: 'Add to calendar' });
	await downloadButton.click();
	expect((await download).suggestedFilename()).toBe('Alez.ics');
	expect(await savedWorkouts(page, 'scheduled')).toHaveLength(before.length + 1);
	await expect(page).toHaveURL(home);
	const done = saved.getByRole('button', { name: 'Done' });
	await done.click();
	await expect(planner).toBeHidden();
	await expect(plan).toBeFocused();
	await page.keyboard.press('Escape');
	const card = page.getByTestId('scheduled-workout');
	await expect(scheduled).toHaveCount(0);
	await expect(card.getByRole('button', { name: 'Start now' })).toBeVisible();
	await fits(page);
	await card.getByRole('button', { name: 'Plan details' }).click();
	await fits(page);
	const repeatDownload = page.waitForEvent('download');
	await card.getByRole('button', { name: 'Download calendar event' }).click();
	expect((await repeatDownload).suggestedFilename()).toBe('Alez.ics');
	expect(await savedWorkouts(page, 'scheduled')).toHaveLength(before.length + 1);
	const remove = card.getByRole('button', { name: 'Remove plan' });
	const confirmation = page.getByRole('alertdialog');
	await remove.click();
	await confirmation.getByRole('button', { name: 'Keep plan' }).click();
	await expect(card).toBeVisible();
	await remove.click();
	await confirmation.getByRole('button', { name: 'Remove plan' }).click();
	await expect(card).toHaveCount(0);
	await expect(scheduled).toHaveCount(0);
	await expect(page.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByRole('tab')).toHaveCount(2);
	await page.locator('.week button[aria-current="date"]').click();
	await launch.click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	await fits(page);
});

Then('I can open the planner from Today', async ({ page }) => {
	await page.goto('./');
	const modal = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Plan next week' }).click();
	await expect(modal.getByRole('radio', { name: 'In an hour' })).toHaveCount(0);
	await modal.getByRole('radio', { name: 'Choose another time' }).click();
	await modal.locator('button[id$="-date"]').click();
	await expect(page.getByRole('grid')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('grid')).toBeHidden();
	await fits(page);
	await page.keyboard.press('Escape');
	await expect(start(page)).toBeVisible();
});

Then("I can schedule tomorrow without changing today's workout", async ({ page }) => {
	await page.getByRole('button', { name: 'Set a personal goal' }).click();
	await confirmTracking(page);
	await page.getByRole('button', { name: 'Plan for later' }).click();
	const modal = page.getByRole('dialog', { name: 'When will you exercise?' });
	await modal.getByRole('radio').nth(1).click();
	await modal.getByRole('button', { name: 'Save plan' }).click();
	await page
		.getByRole('dialog', { name: 'Workout planned' })
		.getByRole('button', { name: 'Done' })
		.click();
	const scheduled = page.getByRole('tab', { name: 'Scheduled' });
	await expect(scheduled).toHaveCount(0);
	await expect(start(page)).toBeVisible();
	await expect(page.getByTestId('scheduled-workout').first()).toBeVisible();
});

Then(
	'a quick alternative leaves the plan intact until I start it early and extend it',
	async ({ page }) => {
		const button = (name: string) => page.getByRole('button', { name, exact: true });
		const plans = await savedWorkouts(page, 'scheduled');
		await button('2 min').click();
		await page.getByRole('radio', { name: '30 sec', exact: true }).click();
		await button('Apply').click();
		await completePrivateWorkout(page, 30);
		await button('Done').click();
		const scheduled = page.getByTestId('scheduled-workout');
		await expect(scheduled).toBeVisible();
		expect(await savedWorkouts(page, 'scheduled')).toEqual(plans);
		await expect(page.locator('.compact .readout')).toContainText(/0\s*\/\s*3/);
		await scheduled.getByRole('button', { name: 'Start now' }).click();
		await expect(button('Start now')).toBeVisible();
		const camera = button('Camera tracking');
		if ((await camera.getAttribute('aria-pressed')) === 'false') await camera.click();
		await page.locator('.layout-picker').click();
		await page.locator('[data-layout=mirror]').click();
		await button('Start now').click();
		await advance(page, 5);
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.locator('.layout-picker').click();
		await page.locator('[data-layout=equal]').click();
		await camera.click();
		await advance(page, 120);
		await button('Continue for 2 min').click();
		await advance(page, 10);
		await advance(page, 120);
		await button('Done').click();
		await expect(page.locator('.compact .readout')).toContainText(/1\s*\/\s*3/);
		await expect(scheduled).toHaveCount(0);
		const records = await savedWorkouts(page);
		expect(records).toMatchObject([{ duration: 30 }, { duration: 240 }]);
		expect(await savedWorkouts(page, 'scheduled')).toMatchObject([
			{ status: 'completed', workoutId: records[1].id }
		]);
	}
);

Then('I can simulate a workout without changing my history', async ({ page }) => {
	const settings = page.getByRole('button', { name: 'Settings', exact: true });
	const toggle = page.getByRole('switch', { name: 'Prototyping' });
	const advanced = page.getByRole('button', { name: 'Advanced' });
	await settings.click();
	await expect(toggle).toBeHidden();
	await advanced.click();
	await expect(toggle).not.toBeChecked();
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'locks', {
			value: { request: () => Promise.reject(new DOMException('Denied', 'SecurityError')) }
		});
	});
	await toggle.click();
	await expect(page.getByRole('radio', { name: 'First visit' })).toBeChecked();
	await expect(page.getByRole('switch', { name: 'Workout history' })).not.toBeChecked();
	await page.getByRole('combobox', { name: 'Sound mode' }).click();
	await page.getByRole('option', { name: 'Silent' }).click();
	await page.getByRole('radio', { name: 'Sample history (2 years)' }).click();
	const score = page.locator('.compact .readout strong');
	await expect(page.getByRole('button', { name: 'Plan for later' })).toBeVisible();
	await expect(score).toHaveText(/1\s*\/\s*3/);
	await page.getByRole('tab', { name: 'Progress' }).click();
	const timeline = page.getByRole('region', { name: 'Goal timeline' });
	const chart = timeline.locator('.plot');
	const older = timeline.getByRole('button', { name: 'Previous page of periods' });
	const newer = timeline.getByRole('button', { name: 'Next page of periods' });
	await expect(older).toBeEnabled();
	await expect(newer).toBeDisabled();
	await expect(chart.locator('button')).toHaveCount(0);
	await expect(chart).toContainText('This week');
	await expect(chart).not.toContainText(/W\d+/);
	await expect(page.getByText(/\d+\s+active days?/)).toBeVisible();
	const month = page.getByRole('button', { name: /\w+ 20\d\d\s*\d+ workouts? ·/ }).first();
	await expect(month).toHaveAttribute('aria-expanded', 'false');
	const rows = page.getByRole('button', { name: /minutes · \d+ exercises/ });
	await expect(rows).toHaveCount(3);
	await month.click();
	await expect.poll(() => rows.count()).toBeGreaterThan(3);
	await month.click();
	await expect(rows).toHaveCount(3);
	const latest = await chart.innerText();
	await older.click();
	await expect(chart).not.toHaveText(latest, { useInnerText: true });
	await newer.click();
	await expect(chart).toHaveText(latest, { useInnerText: true });
	const recent = page.getByRole('button', { name: /10 minutes · 10 exercises · 2 rounds/ }).first();
	await recent.press('Enter');
	await expect(recent).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Round 2', exact: true })).toBeVisible();
	await expect(page.getByRole('listitem').filter({ hasText: '50 seconds' })).toHaveCount(10);
	await fits(page);
	await recent.press('Space');
	await expect(recent).toHaveAttribute('aria-expanded', 'false');
	await page.getByRole('button', { name: 'Edit goal' }).click();
	const editor = page.getByRole('dialog', { name: 'Manage goal' });
	await expect(editor).toContainText('Starts today');
	await expect(editor.getByText(/From .* onwards/)).toHaveCount(0);
	const duration = editor.getByRole('slider', { name: 'Duration' });
	await duration.press('End');
	await duration.press('ArrowRight');
	await expect(duration).toHaveAttribute('aria-valuenow', '1800');
	const increase = editor.getByRole('button', { name: 'Workouts per period: increase' });
	await increase.evaluate((button) => {
		for (let i = 0; i < 100; i++) (button as HTMLButtonElement).click();
	});
	await expect(increase).toBeDisabled();
	await expect(editor.getByRole('status', { name: 'Workouts per period' })).toContainText('99');
	await editor.getByRole('button', { name: 'Close', exact: true }).click();
	await page.getByRole('button', { name: 'Edit goal' }).click();
	await expect(editor.getByRole('slider', { name: 'Duration' })).toHaveAttribute(
		'aria-valuenow',
		'600'
	);
	await editor.getByRole('radio', { name: '5 min', exact: true }).click();
	const review = editor.getByRole('button', { name: 'Review change' });
	await review.click();
	const confirmation = page.getByRole('alertdialog', { name: 'Save this change?' });
	await expect(confirmation).toContainText('3 × 5 minutes per week');
	await expect(confirmation).toContainText('Your previous results will be kept.');
	await expect(confirmation.getByText(/will now end/)).toBeHidden();
	await confirmation.getByRole('button', { name: 'How this works' }).click();
	await expect(confirmation).toContainText('Today’s workouts will be checked against this goal.');
	await expect(confirmation).toContainText('will now end');
	await confirmation.getByRole('button', { name: 'Cancel' }).click();
	await expect(duration).toHaveAttribute('aria-valuenow', '300');
	await review.click();
	await confirmation.getByRole('button', { name: 'Save goal' }).click();
	await expect(editor).toBeHidden();
	await expect(page.getByRole('tab', { name: 'Progress' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	const versions = await page.evaluate(async () => {
		const id = localStorage.getItem('alez.prototype')!.split(':')[1];
		const request = indexedDB.open(`alez.prototype.${id}.alez`);
		return new Promise<{ start: string; end?: string; minimumDuration: number }[]>(
			(resolve, reject) => {
				request.onerror = () => reject(new Error(request.error?.message));
				request.onsuccess = () => {
					const db = request.result;
					const all = db.transaction('goals').objectStore('goals').getAll();
					all.onsuccess = () => resolve(all.result);
					all.onerror = () => reject(new Error(all.error?.message));
					db.close();
				};
			}
		);
	});
	expect(versions.map((g) => g.minimumDuration)).toEqual([600, 300]);
	expect(Date.parse(versions[1].start) - Date.parse(versions[0].end!)).toBe(86400000);
	await fits(page);
	await page.getByRole('tab', { name: 'Today' }).click();
	await settings.click();
	await advanced.click();
	await page.getByRole('radio', { name: 'Returning after a break' }).click();
	await expect(page.getByText(/Welcome back/)).toBeVisible();
	await settings.click();
	await advanced.click();
	await page.getByRole('radio', { name: 'Goal reached' }).click();
	await expect(start(page)).toHaveText('Do another workout');
	await expect(score).toHaveText(/3\s*\/\s*3/);
	await settings.click();
	await advanced.click();
	await toggle.click();
	await expect(start(page)).toHaveText('Start workout');
	expect(await page.evaluate(() => localStorage.getItem('alez.sound'))).toBeNull();
	expect(await savedWorkouts(page)).toHaveLength(0);
	expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
});

Then('sound and camera opt-outs survive reload and player navigation', async ({ page }) => {
	await page.evaluate(() => {
		localStorage.setItem('alez.sound', '1');
		localStorage.setItem('alez.speech', '0');
	});
	await page.reload();
	await page.evaluate(() => {
		Object.defineProperty(speechSynthesis, 'getVoices', {
			configurable: true,
			value: () => [{ lang: 'nl-NL' }]
		});
	});
	const settings = page.getByRole('button', { name: 'Settings' });
	const sound = page.getByRole('button', { name: /^Sound mode:/ });
	await expect(sound).toHaveCount(0);
	await settings.click();
	await expect(page.getByRole('switch', { name: 'Camera tracking' })).toBeVisible();
	const selector = page.getByRole('combobox', { name: 'Sound mode' });
	await expect(selector).toHaveText('Cues and spoken coaching');
	await selector.click();
	await expect(page.getByRole('option')).toHaveText(['Silent', 'Cues and spoken coaching']);
	await expect(page.getByRole('option', { name: 'Cues and spoken coaching' })).toBeEnabled();
	for (const option of await page.getByRole('option').all())
		await expect(option.locator('svg').first()).toBeVisible();
	await page.getByRole('option', { name: 'Silent' }).click();
	await expect(selector).toHaveText('Silent');
	const system = page.getByRole('radio', { name: 'System' });
	await expect(system).toBeChecked();
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	const dark = page.getByRole('radio', { name: 'Dark', exact: true });
	await dark.click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.keyboard.press('Escape');
	await expect(settings).toBeFocused();
	await page.reload();
	await settings.click();
	await expect(selector).toHaveText('Silent');
	await expect(dark).toBeChecked();
	await page.getByRole('radio', { name: 'Light', exact: true }).click();
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await page.keyboard.press('Escape');
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	const camera = page.getByRole('button', { name: 'Camera tracking' });
	await expect(sound).toHaveAccessibleName('Sound mode: Silent');
	await expect(sound).toHaveText('');
	await expect(sound.locator('svg')).toBeVisible();
	await page.getByRole('button', { name: 'Start now' }).click();
	await advance(page, 7);
	for (const mode of ['Cues and spoken coaching', 'Silent']) {
		await sound.click();
		await expect(sound).toHaveAccessibleName(`Sound mode: ${mode}`);
		await expect(page.getByTestId('session-controls')).not.toContainText(
			'This change applies only to this session.'
		);
	}
	for (const toggle of [camera, camera, camera]) {
		const pressed = await toggle.getAttribute('aria-pressed');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', String(pressed !== 'true'));
	}
	await expect(page.getByTestId('workout-clock')).toContainText('0:02');
	await page.reload();
	await expect(page.getByTestId('workout-preview')).toContainText('Timer only');
	await settings.click();
	await expect(selector).toHaveText('Silent');
	expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
});
