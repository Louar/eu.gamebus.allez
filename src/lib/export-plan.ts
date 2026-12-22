import { resolve } from '$app/paths';
import { markExported } from './history';
import { planEvent, type Scheduled } from './planning';
import { getLocale } from './paraglide/runtime.js';
import { name } from './words';

export async function exportPlan(plan: Scheduled) {
	const { workout } = plan.routine;
	const root = new URL(resolve('/'), location.origin);
	const moves = [
		...new Set(workout.steps.flatMap((step) => ('exercise' in step ? [name(step.exercise)] : [])))
	];
	const { uid, ics } = planEvent(root, plan, getLocale() === 'nl', moves);
	const a = document.createElement('a');
	a.download = 'Alez.ics';
	a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 30000);
	await markExported(plan, uid);
}
