import { expect, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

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
		await expect(start(page)).toHaveText(
			language === 'nl' ? 'Start training van 2 min' : 'Start 2-min workout'
		);
		await expect(start(page)).toBeInViewport();
		await fits(page);
		expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
	}
);

Then('I can decline the camera and complete the introduction privately', async ({ page }) => {
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	await page.getByRole('button', { name: /without camera|zonder camera/i }).click();
	await advance(page, 3);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'exercise');
	await fits(page);
	await advance(page, 120);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'summary');
	await fits(page);
	await page.getByRole('button', { name: /^(Just right|Precies goed)$/ }).click();
	await page.getByRole('button', { name: /^(Done|Klaar)$/ }).click();
	await expect(start(page)).toBeVisible();
	expect(await savedWorkouts(page)).toHaveLength(0);
});

async function savedWorkouts(page: Page) {
	return page.evaluate(async () => {
		const request = indexedDB.open('alez');
		return new Promise<{ effort?: string; duration: number }[]>((resolve, reject) => {
			request.onerror = () => reject(new Error(request.error?.message));
			request.onsuccess = () => {
				const rows = request.result.transaction('workouts').objectStore('workouts').getAll();
				rows.onsuccess = () => resolve(rows.result);
				request.result.close();
			};
		});
	});
}

Then('I can cancel or confirm deletion while keeping my preferences', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
	const remove = page.getByRole('button', { name: 'Delete all local data' });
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
	await expect(start(page)).toContainText('Start 2-min workout');
	await page.reload();
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('switch', { name: 'Save workouts locally' })).toBeChecked();
});

Then('I can revise my effort response before saving', async ({ page }) => {
	await page.getByRole('button', { name: 'Settings' }).click();
	await page.getByRole('switch', { name: 'Save workouts locally' }).click();
	await expect(page.getByRole('switch', { name: 'Save workouts locally' })).toBeChecked();
	await page.keyboard.press('Escape');
	await start(page).click();
	await page.getByRole('button', { name: 'Continue without camera' }).click();
	await advance(page, 3);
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
	await fits(page);
	await page.getByRole('tab', { name: 'Today' }).click();
	await expect(start(page)).toBeVisible();
});

Then('I can customize a workout or set a goal on either tab', async ({ page }) => {
	await page.getByRole('button', { name: 'Customize' }).click();
	const modal = page.getByRole('dialog');
	await expect(modal.getByRole('switch')).toHaveCount(3);
	for (const n of [1, 2, 5, 7])
		await modal.getByRole('radio', { name: `${n} min`, exact: true }).click();
	await modal.getByRole('button', { name: 'Update workout' }).click();
	await expect(start(page)).toContainText('Start 7-min workout');
	await expect(page.getByRole('button', { name: 'Plan for later' })).toHaveCount(0);
	const setGoal = page.getByRole('button', { name: 'Set a personal goal' });
	const home = page.url();
	await setGoal.click();
	await expect(modal).toHaveAccessibleName('New goal');
	await expect(modal.getByText('Try it on recent workouts')).toHaveCount(0);
	await modal.getByRole('button', { name: 'Cancel' }).click();
	await expect(setGoal).toBeFocused();
	await expect(start(page)).toContainText('Start 7-min workout');
	await page.getByRole('tab', { name: 'Progress' }).click();
	await expect(setGoal).toBeVisible();
	await expect(page.getByRole('button', { name: 'Go to Today' })).toHaveCount(0);
	await setGoal.click();
	await modal.getByRole('button', { name: 'Save goal' }).click();
	await expect(modal).toBeHidden();
	await expect(page).toHaveURL(home);
	await page.getByRole('tab', { name: 'Today' }).click();
	await expect(start(page)).toContainText('Start 10-min workout');
	const actions = page.getByTestId('planner-start');
	const schedule = actions.getByRole('button', { name: 'Plan for later' });
	await expect(schedule).toBeVisible();
	expect((await start(page).boundingBox())!.y).toBe((await schedule.boundingBox())!.y);
	await expect(page.getByRole('button', { name: 'Customize' })).toHaveCount(0);
	await fits(page);
	await page.locator('.week button[aria-current="date"]').click();
	const launch = modal.getByRole('button', { name: 'Start 10-min workout' });
	const plan = modal.getByRole('button', { name: 'Plan a workout' });
	await expect(launch).toBeVisible();
	await expect(plan).toBeVisible();
	expect((await launch.boundingBox())!.y).toBeLessThan((await plan.boundingBox())!.y);
	await plan.click();
	const planner = page.getByRole('dialog', { name: 'Plan for later' });
	await expect(planner).toBeVisible();
	await expect(planner).toHaveAccessibleDescription('10:00');
	const download = page.waitForEvent('download');
	await planner.getByRole('button', { name: 'Download calendar event' }).click();
	expect((await download).suggestedFilename()).toBe('Alez.ics');
	await expect(page).toHaveURL(home);
	await page.keyboard.press('Escape');
	await expect(planner).toBeHidden();
	await expect(plan).toBeFocused();
	await launch.click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	await fits(page);
});

Then('I can open the planner from Today', async ({ page }) => {
	await page.goto('./');
	const modal = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Plan for later' }).click();
	await modal.locator('button[id$="-date"]').click();
	await expect(page.getByRole('grid')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('grid')).toBeHidden();
	await fits(page);
	await page.keyboard.press('Escape');
	await expect(start(page)).toBeVisible();
});

Then('I can simulate a workout without changing my history', async ({ page }) => {
	const toggle = async () => {
		await page.getByRole('button', { name: 'Settings' }).click();
		await page.getByRole('switch', { name: 'Simulate 2 years' }).click();
		await page.keyboard.press('Escape');
	};
	await toggle();
	const score = page.locator('.compact .readout strong');
	await expect(page.getByRole('button', { name: 'Plan for later' })).toBeVisible();
	const before = await score.innerText();
	await page.getByRole('button', { name: /^Start .* · / }).click();
	await page.getByRole('button', { name: 'Meet target' }).click();
	await expect(score).not.toHaveText(before);
	await page.getByRole('tab', { name: 'Progress' }).click();
	const timeline = page.getByRole('region', { name: 'Goal timeline' });
	const chart = timeline.locator('.plot');
	const older = timeline.getByRole('button', { name: 'Previous page of periods' });
	const newer = timeline.getByRole('button', { name: 'Next page of periods' });
	await expect(older).toBeEnabled();
	await expect(newer).toBeDisabled();
	await expect(chart.locator('button')).toHaveCount(0);
	const latest = await chart.innerText();
	await older.click();
	await expect(chart).not.toHaveText(latest, { useInnerText: true });
	await newer.click();
	await expect(chart).toHaveText(latest, { useInnerText: true });
	await fits(page);
	await page.getByRole('tab', { name: 'Today' }).click();
	await toggle();
	await expect(start(page)).toHaveText('Start 2-min workout');
	expect(await savedWorkouts(page)).toHaveLength(0);
	expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
});

Then('sound and camera opt-outs survive reload and player navigation', async ({ page }) => {
	const settings = page.getByRole('button', { name: 'Settings' });
	await settings.click();
	await expect(page.getByRole('switch', { name: /Camera assistance|Sound cues/ })).toHaveCount(0);
	await page.getByRole('switch', { name: 'Dark mode' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.keyboard.press('Escape');
	await expect(settings).toBeFocused();
	await page.reload();
	await settings.click();
	const theme = page.getByRole('switch', { name: 'Dark mode' });
	await expect(theme).toBeChecked();
	await theme.click();
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await page.keyboard.press('Escape');
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	const camera = page.getByRole('button', { name: 'Camera assistance' });
	const sound = page.getByRole('button', { name: 'Sound cues' });
	await advance(page, 5);
	for (const toggle of [camera, sound, camera, camera]) {
		const pressed = await toggle.getAttribute('aria-pressed');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', String(pressed !== 'true'));
	}
	await expect(page.getByTestId('workout-clock')).toContainText('00:02');
	await page.reload();
	await expect(page.getByTestId('workout-preview')).toContainText('Timer only');
	await settings.click();
	await expect(page.getByRole('switch', { name: 'Sound cues' })).not.toBeChecked();
	expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
});
