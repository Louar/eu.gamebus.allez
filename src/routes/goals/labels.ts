import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { localDay, meets, type Goal, type Entry, type Period } from '#lib/goals.ts';

import type { Slot } from '#lib/progress.js';

export function axisLabel({ goal, row }: Slot, today: string) {
	if (goal.period === 'weekly' && row.effectiveStart <= today && today <= row.effectiveEnd)
		return m.dash_week();
	return date(row.effectiveStart);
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
			seconds >= 60 ? m.hero_minutes({ n: Math.floor(seconds / 60) }) : '',
			seconds % 60 ? m.setup_s({ n: seconds % 60 }) : ''
		]
			.filter(Boolean)
			.join(' ') || m.setup_s({ n: 0 })
	);
}
export function exercises(n: number) {
	return n === 1 ? m.hero_one_exercise() : m.hero_exercises({ n });
}
export function workouts(n: number) {
	return `${n} ${n === 1 ? m.hero_workout() : m.hero_workouts()}`;
}
export function goalHeading(goal: Goal, count: number, returning: boolean) {
	const period = {
		daily: m.dashboard_today,
		weekly: m.dashboard_this_week,
		biweekly: m.dashboard_this_fortnight,
		monthly: m.dashboard_this_month
	}[goal.period]();
	const left = goal.minimumNrOfWorkouts - count;
	if (left < 0) return { title: `${workouts(count)} ${period}` };
	if (!left)
		return {
			title: m.dashboard_reached(),
			detail: m.dashboard_goal_detail({ workouts: workouts(count), period })
		};
	if (returning) return { title: m.dashboard_returning() };
	if (!count) return { title: m.dashboard_first() };
	if (left === 1) return { title: m.dashboard_one_left() };
	return { title: m.dashboard_workouts_completed({ workouts: workouts(count) }) };
}
export function requirement(goal: Goal) {
	return goal.minimumDuration
		? duration(goal.minimumDuration)
		: exercises(goal.minimumNrOfExercises!);
}
export function form(goal: Goal) {
	return goal.minimumQuality === undefined
		? m.dash_no_form()
		: m.dashboard_form({ n: goal.minimumQuality });
}
export function cadence(goal: Goal) {
	return {
		daily: m.dashboard_per_day,
		weekly: m.dashboard_per_week,
		biweekly: m.dashboard_per_fortnight,
		monthly: m.dashboard_per_month
	}[goal.period]();
}
export function frequency(goal: Goal) {
	return `${workouts(goal.minimumNrOfWorkouts)} ${cadence(goal)}`;
}
export function closed({ goal, rows }: Report, today: string) {
	const finished = rows.filter((r) => r.effectiveEnd < today);
	const total = finished.length;
	const units = {
		daily: [m.edit_day, m.dashboard_days],
		weekly: [m.edit_week, m.dashboard_weeks],
		biweekly: [m.dashboard_period, m.dashboard_periods],
		monthly: [m.edit_month, m.dashboard_months]
	};
	return total
		? m.dash_closed({
				n: finished.filter((r) => r.met).length,
				total,
				unit: units[goal.period][total === 1 ? 0 : 1]()
			})
		: m.dash_open();
}
export function elapsed(seconds: number) {
	const amount = (n: number, unit: string) =>
		new Intl.NumberFormat(getLocale(), { style: 'unit', unit, unitDisplay: 'long' }).format(n);
	const minutes = Math.floor(seconds / 60);
	return [
		minutes && amount(minutes, 'minute'),
		(!minutes || seconds % 60) && amount(seconds % 60, 'second')
	]
		.filter(Boolean)
		.join(' ');
}
export function recap(w: Entry) {
	return `${elapsed(w.duration)} · ${exercises(w.exercises)}`;
}
export function reason(w: Entry, goal: Goal, today = localDay(new Date())) {
	const past = goal.end && goal.end < today;
	const target = [
		goal.minimumDuration && elapsed(goal.minimumDuration),
		goal.minimumNrOfExercises && exercises(goal.minimumNrOfExercises),
		goal.minimumQuality !== undefined && form(goal)
	]
		.filter(Boolean)
		.join(' · ');
	const qualified = meets(w, goal);
	const short = w.duration < (goal.minimumDuration ?? 0);
	const result = qualified
		? m.dashboard_counted()
		: short
			? m.dashboard_short()
			: m.dashboard_missed();
	return `${result} ${past ? m.dashboard_past_target({ target }) : m.dashboard_current_target({ target })}`;
}
