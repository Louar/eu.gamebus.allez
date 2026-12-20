import assert from 'node:assert/strict';
import test from 'node:test';
import {
	calendarEvent,
	futureStart,
	localMinute,
	plannedSeconds,
	workoutLink
} from '../src/lib/calendar.ts';
import { decodeWorkout } from '../src/lib/workout.ts';

const root = new URL('https://example.org/eu.gamebus.allez/?token=private#hidden');

test('local dates reject past, invalid and skipped times and resolve the next repeated time', () => {
	const tz = process.env.TZ;
	process.env.TZ = 'Europe/Amsterdam';
	try {
		const now = new Date('2027-03-28T00:00Z');
		assert.equal(localMinute(now), '2027-03-28T01:00');
		for (const value of [
			'',
			'2027-03-27T23:59',
			'2027-03-28T01:00',
			'2027-03-28T02:15',
			'2027-04-31T12:00'
		]) {
			assert.equal(futureStart(value, now), undefined);
		}
		assert.equal(futureStart('2027-03-28T03:15', now).toISOString(), '2027-03-28T01:15:00.000Z');
		const repeated = '2027-10-31T02:15';
		assert.equal(futureStart(repeated, now).toISOString(), '2027-10-31T00:15:00.000Z');
		assert.equal(
			futureStart(repeated, new Date('2027-10-31T00:30Z')).toISOString(),
			'2027-10-31T01:15:00.000Z'
		);
	} finally {
		if (tz === undefined) delete process.env.TZ;
		else process.env.TZ = tz;
	}
});

test('rounds count rest between adjacent movements only, including across rounds', () => {
	const workout = {
		v: 1,
		rest: 5,
		steps: [
			{ exercise: 'squat', reps: 5 },
			{ exercise: 'plank', hold: 10 },
			{ rest: 2 },
			{ exercise: 'squat', duration: 30 }
		],
		repeat: { rounds: 2 }
	};
	assert.equal(plannedSeconds(workout), 2 * (15 + 5 + 10 + 2 + 30) + 5);
});

function importTime(value) {
	return Date.parse(
		value.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z')
	);
}

for (const seconds of [30, 60, 90, 120]) {
	test(`ICS preserves ${seconds}s through DST and links to the prepared circuit without launch credentials`, () => {
		const workout = {
			v: 1,
			rest: 10,
			steps: [{ exercise: 'squat', duration: 30 }],
			repeat: { duration: seconds }
		};
		const link = workoutLink(root, workout, { camera: false, sound: true });
		const start = new Date('2027-03-28T00:59:45Z');
		const title = 'Oefening, één; ' + 'é'.repeat(60) + '\r\nATTENDEE:bad';
		const ics = calendarEvent(start, plannedSeconds(workout), title, 'Squat', link);
		assert.doesNotMatch(ics, /private|hidden|\r\n(?:METHOD|ORGANIZER|ATTENDEE):/);
		assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
		for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
		const lines = ics.replaceAll('\r\n ', '').split('\r\n');
		const field = (key) => lines.find((line) => line.startsWith(key + ':')).slice(key.length + 1);
		assert.equal(field('SUMMARY'), 'Oefening\\, één\\; ' + 'é'.repeat(60) + '\\nATTENDEE:bad');
		assert.equal(importTime(field('DTSTART')), start.getTime());
		assert.equal(importTime(field('DTEND')) - start.getTime(), seconds * 1000);
		const url = new URL(field('URL'));
		assert.equal(field('DESCRIPTION'), 'Squat');
		assert.deepEqual(
			lines.filter((line) => line.includes('https://')),
			[`URL:${link}`]
		);
		assert.match(url.pathname, /^\/eu\.gamebus\.allez\/workouts\/[\w-]+\/$/);
		assert.equal(url.search, '?camera=0&sound=1');
		assert.deepEqual(decodeWorkout(url.pathname.split('/').at(-2)), workout);
	});
}

test('ICS includes exactly two display reminders 15 and 5 minutes before start', () => {
	const ics = calendarEvent(new Date(), 60, 'Alez, workout', 'Squat', root.origin);
	const event = ics.split('BEGIN:VEVENT\r\n')[1].split('END:VEVENT')[0];
	const alarms = event.split('BEGIN:VALARM\r\n').slice(1);
	assert.deepEqual(
		alarms.map((alarm) => alarm.split('END:VALARM\r\n')[0]),
		[15, 5].map(
			(minutes) => `TRIGGER:-PT${minutes}M\r\nACTION:DISPLAY\r\nDESCRIPTION:Alez\\, workout\r\n`
		)
	);
});
