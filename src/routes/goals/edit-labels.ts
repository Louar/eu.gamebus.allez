import * as m from '#lib/paraglide/messages.js';
import type { Goal } from '#lib/goals.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { cadence, date as format, duration, exercises, frequency } from './labels.js';

export function commitment(goal: Goal, perWorkout = false) {
	const n = goal.minimumNrOfWorkouts;
	const amount = goal.minimumDuration ?? goal.minimumNrOfExercises!;
	const split = perWorkout || !Number.isSafeInteger(n * amount);
	const value = split ? amount : n * amount;
	return `${split ? `${n} × ` : ''}${goal.minimumDuration ? timeLabel(value) : exercises(value)} ${cadence(goal)}`;
}

export function timeLabel(seconds: number) {
	const nl = getLocale() === 'nl';
	if (seconds === 30) return nl ? '30 seconden' : '30 seconds';
	if (seconds % 60) return duration(seconds);
	if (seconds === 60) return nl ? '1 minuut' : '1 minute';
	return `${seconds / 60} ${nl ? 'minuten' : 'minutes'}`;
}

export function dateSummary(goal: Goal, today: string) {
	const nl = getLocale() === 'nl';
	const start =
		goal.start === today
			? nl
				? 'Begint vandaag'
				: 'Starts today'
			: `${nl ? 'Vanaf' : 'From'} ${date(goal.start)}`;
	const end = goal.end
		? `${nl ? 'Tot en met' : 'Through'} ${date(goal.end)}`
		: nl
			? 'Geen einddatum'
			: 'No end date';
	return `${start} · ${end}`;
}

export const labels = {
	daily: m.edit_day,
	weekly: m.edit_week,
	biweekly: m.edit_fortnight,
	monthly: m.edit_month
};
export function date(day: string) {
	return format(day, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function range(g: Goal) {
	return g.end ? `${date(g.start)} – ${date(g.end)}` : m.edit_open({ start: date(g.start) });
}
export function criteria(g: Goal) {
	return [
		frequency(g),
		g.minimumDuration
			? timeLabel(g.minimumDuration)
			: m.edit_exercises({ n: g.minimumNrOfExercises! }),
		g.minimumQuality === undefined ? m.edit_none() : m.edit_threshold({ n: g.minimumQuality })
	];
}
