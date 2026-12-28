import { expect, type Locator, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { Given, When, Then } = createBdd();
const monday = new Date('2026-12-21T12:00:00');
const question = 'Would a different goal fit you better?';
const button = (root: Page | Locator, name: string) =>
	root.getByRole('button', { name, exact: true });
const editor = (page: Page) => page.getByRole('dialog');
const confirmation = (page: Page) =>
	page.getByRole('alertdialog', { name: 'Save this change?', exact: true });

async function fits(page: Page, ...controls: Locator[]) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	for (const control of controls) {
		await expect(control).toBeVisible();
		expect(
			await control.evaluate((el) => {
				const { left, right } = el.getBoundingClientRect();
				return left >= 0 && right <= innerWidth && el.scrollWidth <= el.clientWidth;
			})
		).toBe(true);
	}
}

Given(
	'a first visit in the goal sandbox at {int} pixels in {string} mode',
	async ({ page }, width: number, colorScheme: 'dark' | 'light') => {
		await page.clock.setFixedTime(monday);
		await page.setViewportSize({ width, height: 844 });
		await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
		await page.addInitScript(() => localStorage.setItem('alez.prototype', 'first:guidance'));
		await page.goto('./');
		await expect(button(page, 'Set a personal goal')).toBeEnabled();
		await expect(page.locator('html')).toHaveClass(
			colorScheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/
		);
	}
);

When('I draft three fifteen-minute workouts in {string}', async ({ page }, language: string) => {
	const nl = language === 'nl';
	if (nl) {
		await button(page, 'Settings').click();
		await page.getByRole('radio', { name: 'Nederlands', exact: true }).click();
	}
	await expect(page.locator('html')).toHaveAttribute('lang', language);
	await button(page, nl ? 'Persoonlijk doel instellen' : 'Set a personal goal').click();
	const dialog = editor(page);
	const duration = dialog.getByRole('slider', { name: nl ? 'Duur' : 'Duration', exact: true });
	await expect(duration).toHaveAttribute('aria-valuenow', '120');
	await duration.press('Home');
	await expect(duration).toHaveAttribute('aria-valuenow', '30');
	await expect(dialog).toContainText('1 min 30 sec per week');
	await duration.press('ArrowRight');
	for (let i = 0; i < 14; i++) await duration.press('PageUp');
	await expect(duration).toHaveAttribute('aria-valuenow', '900');
	if (!nl) {
		await expect(dialog).toContainText(
			'You’ll need 3 × 15 minutes per week. Consider starting smaller while you build a routine.'
		);
		await expect(dialog).not.toContainText('last 4 weeks');
	}
});

Then(
	'I can try and undo the smaller goal by keyboard in {string} without overflow',
	async ({ page }, language: string) => {
		const nl = language === 'nl';
		const dialog = editor(page);
		const duration = dialog.getByRole('slider');
		const apply = button(dialog, nl ? 'Probeer 3 × 5 minuten' : 'Try 3 × 5 minutes');
		const undo = button(dialog, nl ? 'Ongedaan maken' : 'Undo');
		const ambitious = nl
			? '45 minuten per week · Ambitieuze start'
			: '45 minutes per week · Ambitious start';
		await expect(dialog).toContainText(ambitious);
		await fits(page, dialog, apply);
		await apply.press('Enter');
		await expect(duration).toHaveAttribute('aria-valuenow', '300');
		await expect(dialog).toContainText(
			nl ? '15 minuten per week · Klein beginnen' : '15 minutes per week · Small start'
		);
		await expect(apply).toBeHidden();
		await expect(dialog.locator(':focus')).toHaveCount(1);
		await fits(page, dialog, undo);
		await undo.press('Space');
		await expect(duration).toHaveAttribute('aria-valuenow', '900');
		await expect(dialog).toContainText(ambitious);
		await expect(undo).toBeHidden();
		await expect(dialog.locator(':focus')).toHaveCount(1);
		await apply.click();
		await duration.press('ArrowRight');
		await expect(duration).toHaveAttribute('aria-valuenow', '330');
		await expect(undo).toBeHidden();
		if (!nl) {
			await button(dialog, 'Workouts per period: increase').click();
			await expect(dialog).toContainText('22 minutes per week');
		}
	}
);

Given('four complete weeks of short workouts under my fifteen-minute goal', async ({ page }) => {
	await page.evaluate(async () => {
		const prefix = 'alez.prototype.guidance.';
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(prefix + 'alez');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(new Error(request.error?.message));
		});
		const tx = db.transaction(['goals', 'coverage', 'workouts'], 'readwrite');
		// Both consent and the saved revision precede Monday Nov 23 through Sunday Dec 20.
		const createdAt = new Date(2026, 10, 16, 9);
		tx.objectStore('coverage').add({ at: +createdAt, enabled: true });
		tx.objectStore('goals').add({
			createdAt,
			start: '2026-11-16',
			period: 'weekly',
			minimumNrOfWorkouts: 3,
			minimumDuration: 900
		});
		const weeks = [
			[5, 5, 5, 5],
			[5, 5, 4, 4],
			[5, 5, 5, 5],
			[5, 5, 5, 5]
		];
		weeks.forEach((week, i) =>
			week.forEach((minutes, j) => {
				tx.objectStore('workouts').add({
					sessionId: `week-${i}-${j}`,
					start: new Date(2026, 10, 23 + i * 7 + j, 10),
					duration: minutes * 60,
					exercises: 5,
					status: 'completed'
				});
			})
		);
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onabort = () => reject(new Error(tx.error?.message));
		});
		db.close();
		localStorage.setItem(prefix + 'alez.saveWorkouts', 'on');
	});
	await page.reload();
	await expect(page.getByText(question, { exact: true })).toBeVisible();
	await fits(page, button(page, 'Review my goal'), button(page, 'Keep my current goal'));
});

When('I review my goal from Today and try the suggested five minutes', async ({ page }) => {
	await button(page, 'Review my goal').click();
	const dialog = editor(page);
	const duration = dialog.getByRole('slider', { name: 'Duration' });
	await expect(duration).toHaveAttribute('aria-valuenow', '900');
	await expect(dialog).toContainText('45 minutes per week · Ambitious start');
	await expect(dialog).toContainText('You would have reached this goal in 0 of the last 4 weeks.');
	await button(dialog, 'Try 3 × 5 minutes').click();
	await expect(duration).toHaveAttribute('aria-valuenow', '300');
	await expect(dialog).toContainText('15 minutes per week · Small start');
	await expect(dialog).toContainText('You would have reached this goal in 3 of the last 4 weeks.');
	await expect(dialog.getByRole('button', { name: /^Try / })).toHaveCount(0);
	await fits(page, dialog, button(dialog, 'Undo'));
	await button(dialog, 'Review change').click();
	await expect(confirmation(page)).toContainText('3 × 5 minutes per week');
});

When('I cancel the change and close the editor', async ({ page }) => {
	await button(confirmation(page), 'Cancel').click();
	await expect(editor(page).getByRole('slider')).toHaveAttribute('aria-valuenow', '300');
	await button(editor(page), 'Close').click();
	await expect(editor(page)).toBeHidden();
});

When('I confirm saving the suggested goal', async ({ page }) => {
	await button(confirmation(page), 'Save goal').click();
	await expect(editor(page)).toBeHidden();
});

Then(
	'after reload my weekly goal is still/now three workouts of {int} minutes',
	async ({ page }, minutes: number) => {
		await page.reload();
		await page.getByRole('tab', { name: 'Progress', exact: true }).click();
		await button(page, 'Edit goal').click();
		const dialog = editor(page);
		await expect(dialog.getByRole('slider')).toHaveAttribute('aria-valuenow', String(minutes * 60));
		await expect(dialog.getByRole('status', { name: 'Workouts per period' })).toContainText('3');
		await expect(dialog).toContainText(`${minutes * 3} minutes per week`);
		await expect(button(dialog, 'Undo')).toBeHidden();
	}
);

When('I keep my current goal on Today', async ({ page }) => {
	await button(page, 'Keep my current goal').click();
	await expect(page.getByText(question, { exact: true })).toBeHidden();
});

Then('the review stays dismissed after reload and in another tab', async ({ page, context }) => {
	await page.reload();
	const tab = await context.newPage();
	await tab.goto('./');
	for (const current of [page, tab]) {
		await expect(current.getByTestId('planner-start').getByRole('button').first()).toBeVisible();
		await expect(current.getByText(question, { exact: true })).toBeHidden();
		await expect(button(current, 'Review my goal')).toBeHidden();
	}
});
