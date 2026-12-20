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
		await expect(start(page)).toContainText('00:30');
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
	await advance(page, 30);
	await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'summary');
	await fits(page);
	await page.getByRole('button', { name: /^(Done|Klaar)$/ }).click();
	await expect(start(page)).toBeVisible();
	expect(
		await page.evaluate(async () => {
			const request = indexedDB.open('alez');
			return new Promise<number>((resolve, reject) => {
				request.onerror = () => reject(new Error(request.error?.message));
				request.onsuccess = () => {
					const count = request.result.transaction('workouts').objectStore('workouts').count();
					count.onsuccess = () => resolve(count.result);
					request.result.close();
				};
			});
		})
	).toBe(0);
});

Then('sound and camera opt-outs survive reload and player navigation', async ({ page }) => {
	const settings = page.getByRole('button', { name: 'Settings' });
	await settings.click();
	for (const name of ['Camera assistance', 'Sound cues']) {
		const box = page.getByRole('checkbox', { name });
		await expect(box).toBeChecked();
		await box.click();
	}
	await page.keyboard.press('Escape');
	await expect(settings).toBeFocused();
	await page.reload();
	await settings.click();
	await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await start(page).click();
	await expect(page.getByTestId('session-controls')).toBeVisible();
	await page.reload();
	await expect(page.getByTestId('workout-preview')).toContainText('Timer only');
	expect(await page.evaluate(() => sessionStorage.getItem('requested'))).toBeNull();
});
