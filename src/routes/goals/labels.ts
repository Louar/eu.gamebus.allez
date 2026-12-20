import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { shortfalls, type Goal, type Entry, type Period } from '#lib/goals.js';

import type { Slot } from '#lib/progress.js';

export function axisLabel({ goal, row }: Slot) {
	if (goal.period === 'daily' || goal.period === 'monthly') {
		return new Date(row.end).toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'nl-NL', {
			day: goal.period === 'daily' ? 'numeric' : undefined,
			month: 'short',
			timeZone: 'UTC'
		});
	}
	// The Thursday determines the ISO week-year, even across New Year.
	const end = new Date(row.end);
	const thursday = end.getTime() + (4 - (end.getUTCDay() || 7)) * 86400000;
	const january = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
	return `W${1 + Math.floor((thursday - january) / 604800000)}`;
}

export type Report = { goal: Goal; rows: Period[] };
export const date = (
	day: string,
	options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
) => new Date(day).toLocaleDateString(getLocale(), { ...options, timeZone: 'UTC' });
export const full = (day: string) =>
	date(day, { weekday: 'short', month: 'short', day: 'numeric' });
export function range(start: string, end?: string) {
	if (!end) return m.dash_from({ date: date(start) });
	if (start === end) return date(start);
	const year = start.slice(0, 4) !== end.slice(0, 4) ? 'numeric' : undefined;
	return new Intl.DateTimeFormat(getLocale(), {
		day: 'numeric',
		month: 'short',
		year,
		timeZone: 'UTC'
	}).formatRange(new Date(start), new Date(end));
}
export function duration(seconds: number) {
	return (
		[
			seconds >= 60 ? `${Math.floor(seconds / 60)} min` : '',
			seconds % 60 ? `${seconds % 60} s` : ''
		]
			.filter(Boolean)
			.join(' ') || '0 s'
	);
}
export function exercises(n: number) {
	const word = getLocale() === 'nl' ? 'oefening' : 'exercise';
	return `${n} ${word}${n === 1 ? '' : getLocale() === 'nl' ? 'en' : 's'}`;
}
export function requirement(goal: Goal) {
	return goal.minimumDuration
		? duration(goal.minimumDuration)
		: exercises(goal.minimumNrOfExercises!);
}
export function form(goal: Goal) {
	return goal.minimumQuality === undefined
		? m.dash_no_form()
		: `${goal.minimumQuality}% ${getLocale() === 'nl' ? 'kwaliteit' : 'form'}`;
}
export function frequency(goal: Goal) {
	const n = goal.minimumNrOfWorkouts;
	const unit =
		getLocale() === 'nl'
			? { daily: 'per dag', weekly: 'per week', biweekly: 'per 2 weken', monthly: 'per maand' }
			: { daily: 'per day', weekly: 'per week', biweekly: 'every 2 weeks', monthly: 'per month' };
	return `${n} workout${n === 1 ? '' : 's'} ${unit[goal.period]}`;
}
export function closed({ goal, rows }: Report, today: string) {
	const finished = rows.filter((r) => r.end < today);
	const total = finished.length;
	const units =
		getLocale() === 'nl'
			? {
					daily: ['dag', 'dagen'],
					weekly: ['week', 'weken'],
					biweekly: ['periode', 'periodes'],
					monthly: ['maand', 'maanden']
				}
			: {
					daily: ['day', 'days'],
					weekly: ['week', 'weeks'],
					biweekly: ['period', 'periods'],
					monthly: ['month', 'months']
				};
	return total
		? m.dash_closed({
				n: finished.filter((r) => r.met).length,
				total,
				unit: units[goal.period][total === 1 ? 0 : 1]
			})
		: m.dash_open();
}
export function recap(w: Entry) {
	return `${duration(w.duration)} · ${exercises(w.exercises)} · ${w.quality === undefined ? m.dash_missing() : w.quality + '%'}`;
}
export function reason(w: Entry, goal: Goal) {
	const misses = shortfalls(w, goal);
	return (
		[
			misses.seconds ? m.dash_short({ amount: duration(misses.seconds) }) : '',
			misses.exercises ? m.dash_short({ amount: exercises(misses.exercises) }) : '',
			misses.quality
				? w.quality === undefined
					? m.dash_missing()
					: m.dash_form({ n: goal.minimumQuality! })
				: ''
		]
			.filter(Boolean)
			.join(' · ') || m.goal_hit()
	);
}
