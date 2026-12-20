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

function boundary(goal: Goal, index: number) {
	if (goal.period !== 'monthly')
		return dayOffset(goal.start, index * { daily: 1, weekly: 7, biweekly: 14 }[goal.period]);
	const date = new Date(goal.start);
	const anchor = date.getUTCDate();
	date.setUTCMonth(date.getUTCMonth() + index + 1, 0);
	date.setUTCDate(Math.min(anchor, date.getUTCDate()));
	return date.toISOString().slice(0, 10);
}

export type Entry = {
	id?: number;
	start: Date;
	duration: number;
	exercises: number;
	quality?: number;
};
export type Period = ReturnType<typeof progress>[number];
export type Plan = { goal: string; period: string; day: string; time: string; cue: string };

export function shortfalls(workout: Entry, goal: Goal) {
	return {
		seconds: Math.max(0, (goal.minimumDuration ?? 0) - workout.duration),
		exercises: Math.max(0, (goal.minimumNrOfExercises ?? 0) - workout.exercises),
		quality: goal.minimumQuality !== undefined && (workout.quality ?? -1) < goal.minimumQuality
	};
}

export function meets(workout: Entry, goal: Goal) {
	const misses = shortfalls(workout, goal);
	return !misses.seconds && !misses.exercises && !misses.quality;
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
	for (const workout of workouts) {
		if (workout.id !== undefined) {
			if (seen.has(workout.id)) continue;
			seen.add(workout.id);
		}
		const day = localDay(workout.start);
		if (!days.has(day)) days.set(day, []);
		days.get(day)!.push(workout);
	}
	return days;
}
export function progress(goal: Goal, workouts: Entry[] | Map<string, Entry[]>, today: string) {
	const days = Array.isArray(workouts) ? byDay(workouts) : workouts;
	const rows = [];
	let start = goal.start;
	for (let i = 1; start <= today && (!goal.end || start <= goal.end); i++) {
		const next = boundary(goal, i);
		const end = goal.end && goal.end < next ? goal.end : dayOffset(next, -1);
		const entries = [];
		let count = 0;
		for (let day = start; day <= end; day = dayOffset(day, 1)) {
			const attempts =
				day > today
					? []
					: (days.get(day) ?? []).map((workout) => ({ workout, matches: meets(workout, goal) }));
			const hits = attempts.filter((a) => a.matches).length;
			count += hits;
			entries.push({ day, attempts, hits });
		}
		rows.push({ start, end, count, entries, met: count >= goal.minimumNrOfWorkouts });
		start = next;
	}
	return rows.reverse();
}
