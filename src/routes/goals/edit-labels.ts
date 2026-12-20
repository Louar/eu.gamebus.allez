import * as m from '#lib/paraglide/messages.js';
import type { Goal } from '#lib/goals.js';
import { date as format, frequency } from './labels.js';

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
			? m.edit_time({ n: g.minimumDuration / 60 })
			: m.edit_exercises({ n: g.minimumNrOfExercises! }),
		g.minimumQuality === undefined ? m.edit_none() : m.edit_threshold({ n: g.minimumQuality })
	];
}
