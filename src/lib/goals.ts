export const periods = ['daily', 'weekly', 'biweekly', 'monthly'] as const;
export type Goal = {
	minimumNrOfWorkouts: number;
	minimumDuration?: number;
	minimumNrOfExercises?: number;
	minimumActiveExerciseTime?: number;
	minimumNrOfRepetitions?: number;
	minimumQuality?: number;
	period: (typeof periods)[number];
	start: string;
	end?: string;
	createdAt: Date;
	updatedAt?: Date;
};

export function localDay(date: Date) {
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Do arithmetic on date-only values, independent of local daylight saving transitions.
export function dayOffset(day: string, days: number) {
	const date = new Date(day);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

export function monday(day: string) {
	return dayOffset(day, -((new Date(day).getUTCDay() + 6) % 7));
}

function boundary(goal: Goal, index: number) {
	if (goal.period === 'weekly') return dayOffset(monday(goal.start), index * 7);
	if (goal.period !== 'monthly')
		return dayOffset(goal.start, index * { daily: 1, biweekly: 14 }[goal.period]);
	const date = new Date(goal.start);
	const anchor = date.getUTCDate();
	date.setUTCMonth(date.getUTCMonth() + index + 1, 0);
	date.setUTCDate(Math.min(anchor, date.getUTCDate()));
	return date.toISOString().slice(0, 10);
}

export function nextPeriodBounds(goal: Goal, today: string) {
	let index = 1;
	while (boundary(goal, index) <= today) index++;
	return { start: boundary(goal, index), end: dayOffset(boundary(goal, index + 1), -1) };
}

export type Entry = {
	id?: number;
	sessionId?: string;
	start: Date;
	duration: number;
	exercises: number;
	quality?: number;
};
export type Period = ReturnType<typeof progress>[number];
export type { Plan } from './planning.ts';

export function shortfalls(workout: Entry, goal: Goal) {
	return {
		seconds: Math.max(0, (goal.minimumDuration ?? 0) - workout.duration),
		exercises: Math.max(0, (goal.minimumNrOfExercises ?? 0) - workout.exercises),
		quality:
			goal.minimumQuality !== undefined &&
			(workout.quality === undefined ||
				!Number.isFinite(workout.quality) ||
				workout.quality < goal.minimumQuality ||
				workout.quality > 100)
	};
}

export function meets(workout: Entry, goal: Goal) {
	const misses = shortfalls(workout, goal);
	return (
		(goal.minimumDuration === undefined ||
			(Number.isFinite(workout.duration) && misses.seconds === 0)) &&
		(goal.minimumNrOfExercises === undefined ||
			(Number.isFinite(workout.exercises) && misses.exercises === 0)) &&
		!misses.quality
	);
}

export function validMoment(day: string, time: string, now: Date, end: string) {
	const date = new Date(`${day}T${time}`);
	// Nonexistent wall times in the spring DST gap are normalized by Date.
	return (
		day <= end && date > now && localDay(date) === day && date.toTimeString().slice(0, 5) === time
	);
}
export function byDay(workouts: Entry[]) {
	const days = new Map<string, Entry[]>();
	const seen = new Set<number>();
	const sessions = new Set<string>();
	for (const workout of workouts) {
		if (!(workout.start instanceof Date) || !Number.isFinite(+workout.start)) continue;
		if (workout.sessionId && sessions.has(workout.sessionId)) continue;
		if (workout.id !== undefined) {
			if (seen.has(workout.id)) continue;
			seen.add(workout.id);
		}
		if (workout.sessionId) sessions.add(workout.sessionId);
		const day = localDay(workout.start);
		if (!days.has(day)) days.set(day, []);
		days.get(day)!.push(workout);
	}
	return days;
}
export function progress(goal: Goal, workouts: Entry[] | Map<string, Entry[]>, today: string) {
	const days = Array.isArray(workouts) ? byDay(workouts) : workouts;
	const rows = [];
	// Legacy rolling weeks are regrouped, not migrated. A Sunday and Monday
	// previously credited together may now belong to two different weeks.
	let effectiveStart = goal.start;
	for (let i = 1; effectiveStart <= today && (!goal.end || effectiveStart <= goal.end); i++) {
		const next = boundary(goal, i);
		const effectiveEnd = goal.end && goal.end < next ? goal.end : dayOffset(next, -1);
		const start = goal.period === 'weekly' ? dayOffset(next, -7) : effectiveStart;
		const end = goal.period === 'weekly' ? dayOffset(next, -1) : effectiveEnd;
		const entries = [];
		let count = 0;
		for (let day = effectiveStart; day <= effectiveEnd; day = dayOffset(day, 1)) {
			const attempts =
				day > today
					? []
					: (days.get(day) ?? []).map((workout) => ({ workout, matches: meets(workout, goal) }));
			const hits = attempts.filter((a) => a.matches).length;
			count += hits;
			entries.push({ day, attempts, hits });
		}
		rows.push({
			start,
			end,
			effectiveStart,
			effectiveEnd,
			count,
			entries,
			met: count >= goal.minimumNrOfWorkouts
		});
		effectiveStart = next;
	}
	return rows.reverse();
}
