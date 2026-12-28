import * as m from '#lib/paraglide/messages.js';
import {
	calendarEvent,
	futureStart,
	localMinute,
	plannedSeconds,
	workoutLink,
	workoutTitle
} from './calendar.ts';
import { routineKey, type WorkoutIntent } from './intent.ts';
import { dayOffset, localDay, type Entry } from './goals.ts';
import { parseWorkout, type Workout } from './workout.ts';
import { randomId } from './scenarios.ts';
import type { Choices } from './today.ts';

type Settings = { sound: boolean; camera: boolean; speech: boolean };
export type Scheduled = {
	id: string;
	scheduledAt: Date;
	timeZone: string;
	status: 'planned' | 'completed' | 'cancelled';
	createdAt: Date;
	updatedAt: Date;
	goal?: string;
	cue: string;
	calendarUid?: string;
	exportedAt?: Date;
	workoutId?: number;
	readonly routine: {
		version: 1;
		workout: Workout;
		intent?: WorkoutIntent;
		timerOnly?: boolean;
		preferences: Settings &
			Pick<
				Choices,
				| 'standing'
				| 'quiet'
				| 'easy'
				| 'wall'
				| 'chair'
				| 'morePrep'
				| 'excludedExercises'
				| 'excludedGroups'
			>;
	};
};
export type Plan = Scheduled & { day: string; time: string };

// Old missed plans remain available without displacing today's offer.
export function duePlan(plans: Plan[], today: string, now: number) {
	return plans.find(
		(plan) => plan.status === 'planned' && plan.day === today && +plan.scheduledAt <= now
	);
}

export function localPlan(plan: Scheduled): Plan {
	const [day, time] = localMinute(plan.scheduledAt).split('T');
	return { ...plan, day, time };
}

export function schedule(
	scheduledAt: Date,
	workout: Workout,
	settings: Settings,
	choices: Choices,
	goal?: string,
	cue = '',
	intent?: WorkoutIntent,
	timerOnly = false
): Scheduled {
	const now = new Date();
	const copy = parseWorkout(workout);
	const seconds = plannedSeconds(copy);
	for (const step of copy.steps) {
		if ('filter' in step && step.filter) {
			Object.freeze(step.filter.excludedGroups);
			Object.freeze(step.filter.excludedExercises);
			Object.freeze(step.filter);
		}
		Object.freeze(step);
	}
	Object.freeze(copy.steps);
	if (copy.repeat) Object.freeze(copy.repeat);
	const { standing, quiet, easy, wall, chair, excludedExercises, excludedGroups } = choices;
	return {
		id: randomId(),
		scheduledAt: new Date(scheduledAt),
		status: 'planned',
		goal: goal ?? intent?.goalId,
		cue,
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		createdAt: now,
		updatedAt: now,
		routine: Object.freeze({
			version: 1,
			workout: Object.freeze(copy),
			intent: Object.freeze({
				origin: 'unknown' as const,
				...intent,
				seconds,
				routine: routineKey(copy)
			}),
			timerOnly,
			preferences: Object.freeze({
				camera: settings.camera && !timerOnly,
				sound: settings.sound,
				speech: settings.speech,
				standing,
				quiet,
				easy,
				wall,
				chair,
				morePrep: choices.morePrep,
				excludedExercises: frozenCopy(excludedExercises),
				excludedGroups: frozenCopy(excludedGroups)
			})
		})
	};
}

function frozenCopy<T>(items: T[] = []) {
	const copy = [...items];
	Object.freeze(copy);
	return copy;
}

export function scheduledIntent({ id, routine, goal }: Scheduled): WorkoutIntent {
	const source = routine.intent;
	return {
		...source,
		origin: 'scheduled',
		planId: id,
		goalId: source?.goalId ?? goal,
		returning: source?.returning || source?.origin === 'return',
		repeat: source?.repeat || source?.origin === 'repeat',
		shortened: source?.shortened || source?.origin === 'shortened',
		seconds: source?.seconds ?? plannedSeconds(routine.workout)
	};
}

export function planTitle({ routine }: Scheduled, nl: boolean) {
	const estimated = routine.workout.steps.some((step) => 'reps' in step);
	const title = workoutTitle(routine.intent?.seconds ?? plannedSeconds(routine.workout), nl);
	return estimated ? m.calendar_estimated({ title }, { locale: nl ? 'nl' : 'en' }) : title;
}

export function planEvent(root: URL, plan: Scheduled, nl: boolean, moves: string[]) {
	const { workout, preferences, timerOnly } = plan.routine;
	const link = workoutLink(
		root,
		workout,
		{ sound: preferences.sound, camera: preferences.camera && !timerOnly },
		plan.id
	);
	const title = planTitle(plan, nl);
	const uid = plan.calendarUid ?? `${plan.id}@allez.gamebus.eu`;
	const ics = calendarEvent(
		plan.scheduledAt,
		scheduledIntent(plan).seconds,
		`Alez · ${title}`,
		`${title} · ${moves.join(', ')}`,
		link,
		uid
	);
	return { uid, ics };
}

export function pendingPlans(plans: Scheduled[], now: Date) {
	const today = localDay(now);
	// Prioritize today's appointments, then upcoming dates, then the most recent missed date.
	const rank = (p: Plan) => (p.day === today ? 0 : p.day > today ? 1 : 2);
	return plans
		.filter((p) => p.status === 'planned')
		.map(localPlan)
		.sort(
			(a, b) =>
				rank(a) - rank(b) ||
				(a.scheduledAt.getTime() - b.scheduledAt.getTime()) * (rank(a) === 2 ? -1 : 1)
		);
}

export type Bounds = { start: string; end?: string };
export type Activity = Pick<Entry, 'start' | 'duration'>;
export type Shortcut = { kind: 'hour' | 'tomorrow' | 'usual' | 'date'; start: Date };

export function within(day: string, range: Bounds) {
	return day >= range.start && (!range.end || day <= range.end);
}

function usualStart(workouts: readonly Activity[], now: Date, range: Bounds) {
	const cutoff = new Date(now);
	cutoff.setDate(now.getDate() - 42);
	const weekdays = Array.from({ length: 7 }, () => [] as { day: string; minutes: number }[]);
	for (const { start, duration } of workouts) {
		if (!(duration > 0 && start >= cutoff && start < now)) continue;
		weekdays[start.getDay()].push({
			day: localDay(start),
			minutes: start.getHours() * 60 + start.getMinutes() + start.getSeconds() / 60
		});
	}

	let best: Date | undefined;
	let support = 2;
	for (const [weekday, starts] of weekdays.entries()) {
		starts.sort((a, b) => a.minutes - b.minutes);
		let left = 0;
		const counts = new Map<string, number>();
		for (const [right, { day, minutes }] of starts.entries()) {
			// Within one weekday, distinct local dates are distinct weeks.
			counts.set(day, (counts.get(day) ?? 0) + 1);
			while (minutes - starts[left].minutes > 60) {
				const old = starts[left++].day;
				const remaining = counts.get(old)! - 1;
				if (remaining) counts.set(old, remaining);
				else counts.delete(old);
			}
			if (counts.size < 3 || counts.size < support) continue;
			if (starts[right + 1]?.minutes - starts[left].minutes <= 60) continue;
			const mid = (left + right) / 2;
			const median = (starts[Math.floor(mid)].minutes + starts[Math.ceil(mid)].minutes) / 2;
			const rounded = Math.round(median / 15) * 15;
			const time = `${String(Math.floor(rounded / 60) % 24).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`;
			const offset =
				(weekday + Number(rounded === 1440) + 7 - new Date(range.start).getUTCDay()) % 7;
			// A passed time today or a DST gap can move the next valid occurrence a week later.
			for (let i = offset; i <= 14; i += 7) {
				const date = dayOffset(range.start, i);
				if (!within(date, range)) break;
				const candidate = futureStart(`${date}T${time}`, now);
				if (!candidate) continue;
				if (counts.size > support || !best || candidate < best) {
					best = candidate;
					support = counts.size;
				}
				break;
			}
		}
	}
	return best;
}

export function shortcuts(now: Date, workouts: readonly Activity[], range: Bounds): Shortcut[] {
	const usual = usualStart(workouts, now, range);
	const result: Shortcut[] = [];
	function add(kind: Shortcut['kind'], start?: Date) {
		if (!start || !within(localDay(start), range)) return;
		if (result.some((item) => localMinute(item.start) === localMinute(start))) return;
		result.push({ kind, start });
	}
	const hour = new Date(now.getTime() + 3600000);
	// Absolute arithmetic keeps the second occurrence of a repeated hour intact.
	hour.setTime(Math.floor(hour.getTime() / 60000) * 60000);
	if (!usual || localMinute(hour) !== localMinute(usual)) add('hour', hour);
	if (usual) add('usual', usual);
	else {
		const tomorrow = dayOffset(localDay(now), 1);
		if (within(tomorrow, range)) add('tomorrow', futureStart(`${tomorrow}T08:00`, now));
	}
	if (range.end) {
		for (const time of ['08:00', '18:00']) {
			if (result.length < 2) add('date', futureStart(`${range.start}T${time}`, now));
		}
	}
	return result;
}
