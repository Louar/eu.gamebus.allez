import { resolve } from '$app/paths';
import { calendarEvent, plannedSeconds, workoutLink, workoutTitle } from './calendar';
import { markExported } from './history';
import type { Scheduled } from './planning';
import { getLocale } from './paraglide/runtime.js';
import { name } from './words';

export async function exportPlan(plan: Scheduled, persisted = true) {
	const { workout, preferences } = plan.routine;
	const root = new URL(resolve('/'), location.origin);
	const link = workoutLink(root, workout, preferences, plan.id);
	const seconds = plannedSeconds(workout);
	const nl = getLocale() === 'nl';
	const estimated = workout.steps.some((step) => 'reps' in step);
	const title = (estimated ? (nl ? 'Schatting: ' : 'Estimated: ') : '') + workoutTitle(seconds, nl);
	const moves = [
		...new Set(workout.steps.flatMap((step) => ('exercise' in step ? [name(step.exercise)] : [])))
	];
	const uid = plan.calendarUid ?? `${plan.id}@allez.gamebus.eu`;
	const ics = calendarEvent(
		plan.scheduledAt,
		seconds,
		`Alez · ${title}`,
		`${title} · ${moves.join(', ')}`,
		link,
		uid
	);
	const a = document.createElement('a');
	a.download = 'Alez.ics';
	a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 30000);
	if (persisted) await markExported(plan, uid);
	return { calendarUid: uid, exportedAt: new Date() };
}
