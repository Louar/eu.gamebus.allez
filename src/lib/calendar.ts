import * as m from '#lib/paraglide/messages.js';
import { encodeWorkout, type Workout } from './workout.ts';
import { workoutDefaults } from './minimal-workout.ts';
import { randomId } from './scenarios.ts';

// Ordinary share links redraw group exercises. Calendar appointments must not.
export function exactWorkout(workout: Workout): Workout {
	return {
		...workout,
		steps: workout.steps.map((s) =>
			'group' in s ? { exercise: s.exercise, duration: s.duration } : s
		)
	};
}

export function workoutTitle(seconds: number, nl: boolean) {
	const locale = nl ? 'nl' : 'en';
	if (seconds % 60 === 0) {
		return seconds === 60
			? m.calendar_minute({}, { locale })
			: m.calendar_minutes({ n: seconds / 60 }, { locale });
	}
	return seconds === 1
		? m.calendar_second({}, { locale })
		: m.calendar_seconds({ n: seconds }, { locale });
}

export function plannedSeconds({ steps, repeat, rest = workoutDefaults.rest }: Workout) {
	if (repeat && 'duration' in repeat) return repeat.duration;
	const rounds = repeat?.rounds ?? 1;
	let seconds = 0;
	for (const [i, step] of steps.entries()) {
		if ('rest' in step) seconds += step.rest;
		else {
			if (i && 'exercise' in steps[i - 1]) seconds += rest;
			seconds += 'duration' in step ? step.duration : 'hold' in step ? step.hold : 3 * step.reps;
		}
	}
	const betweenRounds = 'exercise' in steps[0] && 'exercise' in steps[steps.length - 1] ? rest : 0;
	return seconds * rounds + betweenRounds * (rounds - 1);
}

export function localMinute(date: Date) {
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function futureStart(local: string, now: Date) {
	const start = new Date(local);
	// Round-trip to reject nonexistent spring-forward times and invalid calendar days.
	if (!Number.isFinite(start.getTime()) || localMinute(start) !== local) return;
	if (start > now) return start;
	// During a repeated hour the second occurrence may still be in the future.
	const tomorrow = new Date(start);
	tomorrow.setDate(start.getDate() + 1);
	const offset = tomorrow.getTimezoneOffset() - start.getTimezoneOffset();
	const later = new Date(start.getTime() + offset * 60000);
	if (later > now && localMinute(later) === local) return later;
}

export function workoutLink(
	root: URL,
	workout: Workout,
	preferences: { camera: boolean; sound: boolean },
	planId?: string
) {
	const link = new URL(`workouts/${encodeWorkout(exactWorkout(workout))}/`, root);
	link.searchParams.set('camera', preferences.camera ? '1' : '0');
	link.searchParams.set('sound', preferences.sound ? '1' : '0');
	if (planId) link.searchParams.set('plan', planId);
	return link.href;
}

function utc(date: Date) {
	return date.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
}

function text(value: string) {
	return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

// RFC 5545 limits physical lines to 75 octets, including continuation whitespace.
function fold(line: string) {
	let bytes = 0;
	let result = '';
	for (const char of line) {
		const code = char.codePointAt(0)!;
		const size = code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
		if (bytes + size > 75) {
			result += '\r\n ';
			bytes = 1;
		}
		result += char;
		bytes += size;
	}
	return result;
}

export function calendarEvent(
	start: Date,
	seconds: number,
	title: string,
	details: string,
	link: string,
	uid = `${randomId()}@allez.gamebus.eu`
) {
	const end = new Date(start.getTime() + seconds * 1000);
	if (!(end > start) || end.getUTCFullYear() > 9999) throw new RangeError('Invalid event duration');
	return [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//GameBus//Alez//EN',
		'BEGIN:VEVENT',
		`UID:${text(uid)}`,
		`DTSTAMP:${utc(new Date())}`,
		`DTSTART:${utc(start)}`,
		`DTEND:${utc(end)}`,
		`SUMMARY:${text(title)}`,
		`DESCRIPTION:${text(details)}`,
		`URL:${link}`,
		...[15, 5].flatMap((minutes) => [
			'BEGIN:VALARM',
			`TRIGGER:-PT${minutes}M`,
			'ACTION:DISPLAY',
			`DESCRIPTION:${text(title)}`,
			'END:VALARM'
		]),
		'END:VEVENT',
		'END:VCALENDAR',
		''
	]
		.map(fold)
		.join('\r\n');
}
