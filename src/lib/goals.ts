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

type Entry = { start: Date; duration: number; exercises: number; quality?: number };
export function progress(goal: Goal, workouts: Entry[], today: string) {
	const days = new Map<string, { workout: Entry; matches: boolean }[]>();
	for (const workout of workouts) {
		const day = localDay(workout.start);
		if (day < goal.start || day > today || (goal.end && day > goal.end)) continue;
		const matches =
			workout.duration >= (goal.minimumDuration ?? 0) &&
			workout.exercises >= (goal.minimumNrOfExercises ?? 0) &&
			(goal.minimumQuality === undefined || (workout.quality ?? -1) >= goal.minimumQuality);
		if (!days.has(day)) days.set(day, []);
		days.get(day)!.push({ workout, matches });
	}
	const rows = [];
	let start = goal.start;
	for (let i = 1; start <= today && (!goal.end || start <= goal.end); i++) {
		const next = boundary(goal, i);
		const end = goal.end && goal.end < next ? goal.end : dayOffset(next, -1);
		const entries = [];
		let count = 0;
		for (let day = start; day <= end; day = dayOffset(day, 1)) {
			const attempts = days.get(day) ?? [];
			const hits = attempts.filter((a) => a.matches).length;
			count += hits;
			entries.push({ day, attempts, hits });
		}
		rows.push({ start, end, count, entries, met: count >= goal.minimumNrOfWorkouts });
		start = next;
	}
	return rows.reverse();
}
