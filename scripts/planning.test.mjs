import assert from 'node:assert/strict';
import test from 'node:test';
import { localMinute, plannedSeconds, workoutTitle } from '../src/lib/calendar.ts';
import { localDay, nextPeriodBounds } from '../src/lib/goals.ts';
import { shortcuts, within } from '../src/lib/planning.ts';

process.env.TZ = 'Europe/Amsterdam';

function activity(...times) {
	return times.map((time) => ({ start: new Date(time), duration: 30 }));
}

function choices(time, workouts = [], period) {
	const now = new Date(time);
	const range = period
		? nextPeriodBounds({ start: '2026-12-09', period }, localDay(now))
		: { start: localDay(now) };
	return shortcuts(now, workouts, range).map(({ kind, start }) => [kind, localMinute(start)]);
}

test('workout titles use the prepared total with rest in both languages', () => {
	const total = plannedSeconds({
		rest: 10,
		steps: [
			{ exercise: 'squat', duration: 40 },
			{ exercise: 'plank', hold: 40 }
		]
	});
	assert.equal(workoutTitle(total, false), '90-second workout');
	assert.equal(workoutTitle(total, true), 'Training van 90 seconden');
	assert.equal(workoutTitle(900, false), '15-minute workout');
	assert.equal(workoutTitle(60, true), 'Training van 1 minuut');
});

test('generic suggestions cross midnight locally and require three different recent weeks within one hour', () => {
	const workouts = activity(
		'2026-12-15T19:00',
		'2026-12-15T19:05',
		'2026-12-08T19:30',
		'2026-12-01T20:06',
		'2026-11-03T19:15',
		'2026-12-22T19:30',
		'2026-12-02T19:00'
	);
	assert.deepEqual(choices('2026-12-21T23:30', workouts), [
		['hour', '2026-12-22T00:30'],
		['tomorrow', '2026-12-22T08:00']
	]);
});

const tuesdays = activity(
	'2026-12-15T19:00',
	'2026-12-08T19:28',
	'2026-12-01T20:00',
	'2026-11-24T11:30'
);

test('median quarter-hour suggestion replaces tomorrow, skips a passed time and deduplicates', () => {
	assert.deepEqual(choices('2026-12-21T10:00', tuesdays), [
		['hour', '2026-12-21T11:00'],
		['usual', '2026-12-22T19:30']
	]);
	assert.deepEqual(choices('2026-12-22T18:30', tuesdays), [['usual', '2026-12-22T19:30']]);
	assert.deepEqual(choices('2026-12-22T19:30', tuesdays)[1], ['usual', '2026-12-29T19:30']);
});

test('next week only, even before a usual occurrence this week or at a year boundary', () => {
	const next = choices('2026-12-21T08:00', tuesdays, 'weekly');
	assert.deepEqual(next[0], ['usual', '2026-12-29T19:30']);
	const range = { start: '2026-12-28', end: '2027-01-03' };
	for (const [, start] of [...next, ...choices('2026-12-27T23:45', [], 'weekly')]) {
		assert.ok(within(start.slice(0, 10), range));
	}
	assert.equal(within('2026-12-27', range), false);
	assert.equal(within('2027-01-04', range), false);
});

test('daily, biweekly and monthly shortcuts respect calendar bounds and goal anchor', () => {
	for (const [period, first] of [
		['daily', '2026-12-22'],
		['biweekly', '2026-12-23'],
		['monthly', '2027-01-09']
	]) {
		assert.deepEqual(
			choices('2026-12-21T12:00', [], period).map(([, start]) => start),
			[`${first}T08:00`, `${first}T18:00`]
		);
	}
});

test('an hour is elapsed time; a skipped usual local time waits until the next eligible Sunday', () => {
	const sundays = activity('2027-03-07T02:05', '2027-03-14T02:15', '2027-02-28T02:20');
	assert.deepEqual(choices('2027-03-28T01:30', sundays), [
		['hour', '2027-03-28T03:30'],
		['usual', '2027-04-04T02:15']
	]);
	assert.ok(choices('2027-03-20T10:30', sundays, 'weekly').every(([kind]) => kind !== 'usual'));
	const now = new Date('2027-10-31T00:15Z');
	const [hour] = shortcuts(now, [], { start: localDay(now) });
	assert.equal(hour.start.toISOString(), '2027-10-31T01:15:00.000Z');
});
