import assert from 'node:assert/strict';
import test from 'node:test';
import { dayOffset } from '../src/lib/goals.ts';
import {
	firstProgressVisit,
	progressIndex,
	progressScope,
	workoutArchive
} from '../src/lib/progress.ts';

process.env.TZ = 'Europe/Amsterdam';
const today = '2026-12-22';
const day = (offset: number) => dayOffset(today, offset);
const workout = (date: string, duration = 120) => ({
	start: new Date(`${date}T00:01`),
	duration,
	exercises: 1
});
const tracking = (date: string, enabled = true) => ({ at: Date.parse(`${date}T00:00`), enabled });
const goal = {
	start: day(-12),
	createdAt: new Date(),
	period: 'weekly' as const,
	minimumNrOfWorkouts: 1,
	minimumDuration: 600
};

test('December includes all nine distinct sessions, including the three recent ones', () => {
	const entries = [15, 10, 10, 18, 10, 10, 10, 10, 10].map((minutes, id) => ({
		...workout(day(-id), minutes * 60),
		id,
		sessionId: String(id)
	}));
	const { recent, months } = workoutArchive([
		...entries,
		{ ...entries[0], id: 12 },
		{ ...entries[1], sessionId: 'duplicate' },
		entries[2]
	]);
	assert.deepEqual(recent, entries.slice(0, 3));
	assert.deepEqual(months.get('2026-12'), { entries, seconds: 103 * 60 });
});

test('recent-only months, local midnight, precision before rounding and legacy fallback', () => {
	const december = { ...workout('2026-12-01', 29), preciseDuration: 29.7 };
	const entries = [{ ...december, id: 1 }, { ...december, id: 2 }, workout('2026-11-30', 31)];
	const { months, recent } = workoutArchive([workout(day(1)), ...entries], today);
	assert.deepEqual(recent, entries);
	assert.equal(months.get('2026-12')?.seconds, 59.4);
	assert.equal(months.get('2026-11')?.seconds, 31);
});

test('adjacent inclusive local boundaries, sparse activity, repeated dates and DST', () => {
	for (const end of ['2026-04-04', '2026-10-30']) {
		const at = (offset: number) => dayOffset(end, offset);
		const workouts = [-56, -55, -28, -27, -2, 0, 0, 1].map((n) => workout(at(n)));
		const index = progressIndex({ goals: [], workouts, coverage: [tracking(at(-55))] }, end);
		assert.deepEqual(index.summary, { weeks: 4, count: 3, more: 1 });
	}
});

test('choose the first positive covered pair, not the largest gain', () => {
	const workouts = [0, -1, -2, -3, -9, -10, -11, -22].map((n) => workout(day(n)));
	for (const [weeks, count, more] of [
		[4, 8, 8],
		[3, 7, 6],
		[2, 7, 6],
		[1, 4, 1]
	]) {
		const coverage = [tracking(day(1 - 14 * weeks))];
		assert.deepEqual(progressIndex({ goals: [], workouts, coverage }, today).summary, {
			weeks,
			count,
			more
		});
	}
	const smaller = [0, -1, -2, -3, -33, -34, -35].map((n) => workout(day(n)));
	assert.deepEqual(
		progressIndex({ goals: [], workouts: smaller, coverage: [tracking(day(-55))] }, today).summary,
		{ weeks: 4, count: 4, more: 1 }
	);
});

test('longer tie falls through, no positive pair retains 28 days, partial tracking never implies zero', () => {
	const summary = (offsets: number[], coverage = [tracking(day(-55))]) =>
		progressIndex({ goals: [], coverage, workouts: offsets.map((n) => workout(day(n))) }, today)
			.summary;
	assert.deepEqual(summary([0, -43]), { weeks: 3, count: 1, more: 1 });
	assert.deepEqual(summary([-27, -28, -29]), { weeks: 4, count: 1, more: undefined });
	for (const coverage of [
		[],
		[{ at: tracking(day(-13)).at + 1, enabled: true }],
		[
			tracking(day(-55)),
			tracking(day(-2), false),
			{ at: tracking(day(-2)).at + 1000, enabled: true }
		]
	]) {
		assert.deepEqual(summary([0, -27], coverage), { weeks: 4, count: 2, more: undefined });
	}
});

test('below-target activity counts, attempts do not signal a return or change formal credit', () => {
	const workouts = [
		workout(day(-8)),
		{ ...workout(today, 600), participation: 'attempted' as const }
	];
	const index = progressIndex({ goals: [goal], workouts, coverage: [tracking(day(-55))] }, today);
	assert.equal(index.returning, true);
	assert.equal(index.summary.count, 1);
	assert.equal(progressScope(index).activeDays, 1);
	assert.equal(progressScope(index).counted, 1);
});

test('first visit excludes enabled or previously enabled tracking, goals and saved history', () => {
	const data = { goals: [], workouts: [], coverage: [] };
	assert.equal(firstProgressVisit(data, false), true);
	assert.equal(firstProgressVisit(data, true), false);
	assert.equal(
		firstProgressVisit({ ...data, coverage: [tracking(day(-1)), tracking(today, false)] }, false),
		false
	);
	assert.equal(firstProgressVisit({ ...data, goals: [goal] }, false), false);
	assert.equal(firstProgressVisit({ ...data, workouts: [workout(today)] }, false), false);
});
