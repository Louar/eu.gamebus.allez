import assert from 'node:assert/strict';
import test from 'node:test';
import { nextPeriodBounds, progress } from '../src/lib/goals.ts';
import { goalHeading, progressIndex, progressScope } from '../src/lib/progress.ts';

process.env.TZ = 'Europe/Amsterdam';
const sunday = '2026-12-20';
const goal = Object.freeze({
	start: '2026-12-09',
	createdAt: new Date('2026-12-09T12:00'),
	period: 'weekly',
	minimumNrOfWorkouts: 3,
	minimumDuration: 120
});
const workout = (day, duration = 120) => ({
	start: new Date(`${day}T12:00`),
	duration,
	exercises: 1
});

test('Sunday shows Monday to Sunday; dated activity outside the goal stays visible without credit', () => {
	const workouts = [workout('2026-12-14'), workout('2026-12-15')];
	const [row] = progress(goal, workouts, sunday);
	assert.deepEqual([row.start, row.end, row.count], ['2026-12-14', sunday, 2]);
	const later = { ...goal, start: '2026-12-15' };
	const index = progressIndex({ goals: [later], workouts, coverage: [] }, sunday);
	assert.equal(index.days.get('2026-12-14').slot, undefined);
	assert.equal(index.days.get('2026-12-14').workouts.length, 1);
	assert.equal(index.days.get('2026-12-15').hits, 1);
	assert.equal(index.days.get(sunday).slot.row.count, 1);
	assert.equal(index.days.get(sunday).slot.row.start, '2026-12-14');
	assert.equal(progress(later, workouts, '2026-12-14').length, 0);
	assert.equal(progress(goal, workouts, '2026-12-21')[0].count, 0);
	assert.deepEqual(nextPeriodBounds(goal, sunday), { start: '2026-12-21', end: '2026-12-27' });
});

test('legacy Wednesday anchor: Sunday and Monday change from one two-hit period to two one-hit periods', () => {
	const workouts = [workout(sunday), workout('2026-12-21'), workout('2026-12-22'), { count: 5 }];
	const before = structuredClone({ goal, workouts });
	const rows = progress(goal, workouts, '2026-12-21');
	assert.deepEqual(
		rows.slice(0, 2).map((r) => [r.start, r.count]),
		[
			['2026-12-21', 1],
			['2026-12-14', 1]
		]
	);
	assert.deepEqual({ goal, workouts }, before);
});

test('two versions sharing a calendar week only own their effective dates, with no duplicate credit', () => {
	const older = { ...goal, end: '2026-12-15', minimumQuality: 80 };
	const newer = { ...goal, start: '2026-12-16', end: '2026-12-18' };
	const hit = { ...workout('2026-12-16'), id: 1 };
	const workouts = [
		workout('2026-12-15'),
		{ ...workout('2026-12-15'), quality: 80 },
		hit,
		hit,
		{ ...workout('2026-12-16'), quality: 10 },
		workout('2026-12-16', 119),
		workout('2026-12-19')
	];
	const index = progressIndex({ goals: [older, newer], workouts, coverage: [] }, sunday);
	assert.equal(index.days.get('2026-12-15').slot.goal, older);
	assert.equal(index.days.get('2026-12-16').slot.goal, newer);
	assert.equal(index.days.get('2026-12-19').slot, undefined);
	assert.equal(progressScope(index, older.start).counted, 1);
	assert.equal(progressScope(index, newer.start).counted, 2);
	assert.equal(progressScope(index).workouts.length, 6);
	assert.equal(progressScope(index).consistency[0].closed, 1);
});

test('Monday midnight is exclusive in 167, 169 and 168 hour weeks, including New Year', () => {
	for (const [start, next, hours] of [
		['2026-03-23', '2026-03-30', 167],
		['2026-10-19', '2026-10-26', 169],
		['2026-12-28', '2027-01-04', 168]
	]) {
		const midnight = +new Date(`${next}T00:00`);
		assert.equal(midnight - Date.parse(`${start}T00:00`), hours * 3600000);
		const entries = [-1, 0].map((offset) => ({
			...workout(start),
			start: new Date(midnight + offset)
		}));
		const rows = progress({ ...goal, start }, entries, next);
		assert.deepEqual(
			rows.map((r) => [r.start, r.count]),
			[
				[next, 1],
				[start, 1]
			]
		);
	}
});

test('nonweekly periods retain original anchors, month-end clamping and inclusive end dates', () => {
	for (const [period, start, end] of [
		['daily', sunday, sunday],
		['biweekly', '2026-12-09', '2026-12-22'],
		['monthly', '2026-11-30', '2026-12-29']
	]) {
		const [row] = progress({ ...goal, period, start }, [], sunday);
		assert.deepEqual([row.start, row.end], [start, end]);
	}
	assert.deepEqual(
		nextPeriodBounds({ ...goal, period: 'monthly', start: '2024-01-31' }, '2024-02-28'),
		{ start: '2024-02-29', end: '2024-03-30' }
	);
});

test('headings prioritize achievements, greeting, first workout and remaining count', () => {
	assert.deepEqual(
		[0, 1, 2, 3, 4].map((n) => goalHeading(goal, n, false, false).title),
		[
			'Ready for your first workout?',
			'1 workout completed',
			'One workout to go!',
			'You’ve reached your goal!',
			'4 workouts this week'
		]
	);
	assert.equal(goalHeading(goal, 3, true, false).detail, '3 workouts completed this week.');
	assert.equal(
		goalHeading({ ...goal, minimumNrOfWorkouts: 1 }, 0, false, false).title,
		'Ready for your first workout?'
	);
	assert.equal(
		goalHeading({ ...goal, period: 'daily' }, 4, true, true).title,
		'4 trainingen vandaag'
	);
});

test('return requires prior activity and tracking coverage; even short activity dismisses it', () => {
	const old = workout('2026-12-06');
	const enabled = { at: +old.start, enabled: true };
	const returning = (workouts, coverage = [enabled]) =>
		progressIndex({ goals: [goal], workouts, coverage }, sunday).returning;
	assert.equal(returning([old]), true);
	assert.equal(goalHeading(goal, 0, true, false).title, 'Welcome back. Let’s start small.');
	assert.equal(returning([]), false);
	assert.equal(returning([old], []), false);
	assert.equal(
		returning([old], [enabled, { at: +workout('2026-12-10').start, enabled: false }]),
		false
	);
	assert.equal(returning([old, workout(sunday, 30)]), false);
});
