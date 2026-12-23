import * as m from '#lib/paraglide/messages.js';
import type { Goal } from '#lib/goals.js';
import { cadence, date as format, duration, elapsed, exercises, frequency } from './labels.js';

export function commitment(goal: Goal, perWorkout = false) {
	const n = goal.minimumNrOfWorkouts;
	const amount = goal.minimumDuration ?? goal.minimumNrOfExercises!;
	const split = perWorkout || !Number.isSafeInteger(n * amount);
	const value = split ? amount : n * amount;
	return `${split ? `${n} × ` : ''}${goal.minimumDuration ? timeLabel(value) : exercises(value)} ${cadence(goal)}`;
}

export function timeLabel(seconds: number) {
	return seconds === 30 || (seconds > 0 && seconds % 60 === 0)
		? elapsed(seconds)
		: duration(seconds);
}

export function dateSummary(goal: Goal, today: string) {
	const start =
		goal.start === today ? m.dashboard_starts_today() : m.dash_from({ date: date(goal.start) });
	const end = goal.end ? m.dashboard_through({ date: date(goal.end) }) : m.edit_open_end();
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
