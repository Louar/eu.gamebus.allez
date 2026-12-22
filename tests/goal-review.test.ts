import assert from 'node:assert/strict';
import test from 'node:test';
import { guidance } from '../src/lib/commitment.ts';
import { clearReviews, declineReview, reviewPrompt, showReview } from '../src/lib/goal-review.ts';
import { dayOffset, type Goal } from '../src/lib/goals.ts';
import type { HistoryData } from '../src/lib/history.ts';

const today = '2026-04-06';
const goal: Goal = {
	start: '2026-03-09',
	createdAt: new Date('2026-03-09T00:00'),
	period: 'weekly',
	minimumNrOfWorkouts: 1,
	minimumDuration: 300
};
const context = { tracking: true, returning: false, moved: false };
function prompt(seconds: number[], saved = goal, state = context, coverage = +goal.createdAt) {
	const workouts = seconds.flatMap((duration, i) =>
		duration
			? [
					{
						start: new Date(`${dayOffset(goal.start, 7 * i + 5)}T12:00`),
						duration,
						status: 'completed',
						exercises: 1,
						sessionId: String(i)
					}
				]
			: []
	) as HistoryData['workouts'];
	return reviewPrompt(saved, today, state, () =>
		guidance(
			saved,
			{
				workouts,
				coverage: [{ at: coverage, enabled: true }]
			},
			today,
			undefined,
			true
		)
	);
}

test('only repeated misses with an established, supported alternative invite review', () => {
	assert.equal(prompt([0, 120, 120, 120])?.met, 0);
	assert.equal(prompt([300, 120, 120, 120])?.direction, 'down');
	assert.equal(prompt([300, 300, 120, 120]), undefined);
	assert.equal(prompt([300, 300, 300, 120]), undefined);
	assert.equal(prompt([10, 10, 10, 10]), undefined);
	assert.equal(prompt([0, 0, 120, 120]), undefined);
});

test('upward review requires 4/4 with excess in at least three weeks', () => {
	assert.equal(prompt([300, 300, 300, 300]), undefined);
	assert.equal(prompt([330, 330, 329, 300]), undefined);
	assert.equal(prompt([330, 330, 330, 299]), undefined);
	assert.equal(prompt([330, 330, 330, 300])?.direction, 'up');
});

test('four complete weeks of the same weekly goal and tracking are required', () => {
	const weeks = [120, 120, 120, 120];
	assert.equal(prompt(weeks, { ...goal, start: '2026-03-10' }), undefined);
	assert.equal(prompt(weeks, { ...goal, updatedAt: new Date('2026-03-18T12:00') }), undefined);
	assert.equal(prompt(weeks, { ...goal, period: 'monthly' }), undefined);
	assert.equal(prompt(weeks, goal, context, Date.parse('2026-03-16T00:00')), undefined);
	for (const change of [{ tracking: false }, { returning: true }, { moved: true }]) {
		assert.equal(prompt(weeks, goal, { ...context, ...change }), undefined);
	}
});

test('session, independent calendar cooldowns, revision and cleanup', (t) => {
	for (const name of ['sessionStorage', 'localStorage'] as const) {
		const previous = Object.getOwnPropertyDescriptor(globalThis, name);
		const values = new Map<string, string>();
		Object.defineProperty(globalThis, name, {
			configurable: true,
			value: {
				getItem: (key: string) => values.get(key) ?? null,
				setItem: (key: string, value: string) => values.set(key, value),
				removeItem: (key: string) => values.delete(key),
				clear: () => values.clear()
			}
		});
		t.after(() => {
			if (previous) Object.defineProperty(globalThis, name, previous);
			else Reflect.deleteProperty(globalThis, name);
		});
	}
	const down = prompt([120, 120, 120, 120])!;
	const up = prompt([330, 330, 330, 330])!;
	assert.ok(showReview(down, today));
	assert.ok(!showReview(down, today));
	declineReview(down, today);
	sessionStorage.clear();
	assert.ok(!showReview(down, dayOffset(today, 27)));
	assert.ok(showReview(up, today));
	sessionStorage.clear();
	assert.ok(!showReview(up, dayOffset(today, 55)));
	assert.ok(!showReview(down, dayOffset(today, 27)));
	assert.ok(showReview(down, dayOffset(today, 28)));
	sessionStorage.clear();
	assert.ok(showReview({ ...down, revision: 'different' }, today));
	sessionStorage.clear();
	assert.ok(showReview(up, dayOffset(today, 56)));
	clearReviews();
	assert.ok(showReview(up, today));
});
