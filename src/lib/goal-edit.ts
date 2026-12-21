import {
	dayOffset,
	localDay,
	meets,
	monday,
	periods,
	shortfalls,
	type Entry,
	type Goal
} from './goals.ts';

const days = { daily: 1, weekly: 7, biweekly: 14 };

export function suggestedDuration(
	workouts: { start: Date; duration: number; status: string }[],
	today: string,
	maxSeconds: number,
	recapSeconds?: number
) {
	const valid = (seconds: number | undefined): seconds is number =>
		seconds !== undefined && Number.isFinite(seconds) && seconds > 0;
	const since = dayOffset(today, -29);
	// History is newest first. Don't turn a partial attempt into the next target.
	const seconds = valid(recapSeconds)
		? recapSeconds
		: (workouts.find((w) => {
				if (w.status !== 'completed' || !valid(w.duration)) return false;
				const day = localDay(w.start);
				return day >= since && day <= today;
			})?.duration ?? 120);
	return Math.max(30, Math.floor(Math.min(seconds, maxSeconds) / 30) * 30);
}

export function samePace(a: Goal, b: Goal) {
	return (
		a.period !== 'monthly' &&
		b.period !== 'monthly' &&
		a.minimumNrOfWorkouts * days[b.period] === b.minimumNrOfWorkouts * days[a.period]
	);
}

export function suggestedStart(goals: Goal[], today: string) {
	const last = goals.toSorted((a, b) => b.start.localeCompare(a.start))[0];
	if (!last || (last.end && last.end < today)) return today;
	if (last.end) return last.end === '9999-12-31' ? today : dayOffset(last.end, 1);
	if (last.start < today) return today;
	if (last.period === 'weekly') return dayOffset(monday(last.start), 7);
	if (last.period !== 'monthly') return dayOffset(last.start, days[last.period]);
	const date = new Date(last.start);
	const anchor = date.getUTCDate();
	date.setUTCMonth(date.getUTCMonth() + 2, 0);
	date.setUTCDate(Math.min(anchor, date.getUTCDate()));
	return date.toISOString().slice(0, 10);
}

export function validDate(day: string) {
	return (
		/^\d{4}-\d\d-\d\d$/.test(day) &&
		day >= '1900-01-01' &&
		Number.isFinite(Date.parse(day)) &&
		dayOffset(day, 0) === day
	);
}

// Compute both the preview and the transaction's writes from the same rules.
export function goalChange(goals: Goal[], draft: Goal, editing?: Goal) {
	const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
	const {
		start,
		end,
		minimumQuality: q,
		minimumDuration: seconds,
		minimumNrOfExercises: count
	} = draft;
	if (
		!validDate(start) ||
		(end !== undefined && (!validDate(end) || end < start)) ||
		!periods.includes(draft.period) ||
		!positive(draft.minimumNrOfWorkouts) ||
		(q !== undefined && (!Number.isInteger(q) || q < 0 || q > 100)) ||
		(seconds === undefined
			? !positive(count ?? 0)
			: count !== undefined || !positive(seconds) || seconds % 30 !== 0)
	)
		return;
	const original = goals.find((g) => g.start === editing?.start);
	if (editing && JSON.stringify(original) !== JSON.stringify(editing)) return;
	const others = goals.filter((g) => g !== original).sort((a, b) => a.start.localeCompare(b.start));
	const previous = others.findLast((g) => g.start < start);
	const replace = others.find((g) => g.start === start);
	const next = others.find((g) => g.start > start);
	const shorten = previous && (!previous.end || previous.end >= start) ? previous : undefined;
	const capped = next && (!end || end >= next.start) ? dayOffset(next.start, -1) : undefined;
	const goal = { ...draft, end: capped ?? end };
	const review = !!(
		replace ||
		shorten ||
		capped ||
		(original &&
			(start > original.start || (goal.end && (!original.end || goal.end < original.end))))
	);
	const token = JSON.stringify([goal, original, replace, shorten, next?.start]);
	return { goal, replace, shorten, capped, review, token };
}

export function simulate(
	goal: Goal,
	today: string,
	workouts: Entry[],
	coverage: { at: number; enabled: boolean }[]
) {
	const monthly = goal.period === 'monthly';
	const until = monthly
		? `${today.slice(0, 7)}-01`
		: goal.period === 'weekly'
			? monday(today)
			: today;
	const end = dayOffset(until, -1);
	const start =
		goal.period === 'monthly' ? `${end.slice(0, 7)}-01` : dayOffset(until, -days[goal.period]);
	const from = Date.parse(`${start}T00:00:00`);
	const to = Date.parse(`${until}T00:00:00`);
	const unknown = !coverage.length || coverage[0].at > from;
	const disabled = coverage.flatMap(({ at, enabled }, i) => {
		const a = Math.max(at, from),
			b = Math.min(coverage[i + 1]?.at ?? to, to);
		return !enabled && a < b ? [{ start: new Date(a), end: new Date(b) }] : [];
	});
	const sessions = workouts
		.filter((w) => {
			const date = localDay(w.start);
			return date >= start && date <= end;
		})
		.sort((a, b) => +b.start - +a.start)
		.map((workout) => {
			const missing =
				(goal.minimumQuality !== undefined && !Number.isFinite(workout.quality)) ||
				(goal.minimumDuration !== undefined && !Number.isFinite(workout.duration)) ||
				(goal.minimumNrOfExercises !== undefined && !Number.isFinite(workout.exercises));
			return {
				workout,
				missing,
				matches: !missing && meets(workout, goal),
				gaps: shortfalls(workout, goal)
			};
		});
	const count = sessions.filter((s) => s.matches).length;
	const missing = sessions.some((s) => s.missing);
	return {
		start,
		end,
		unknown,
		disabled,
		missing,
		sessions,
		count,
		complete: !unknown && !disabled.length && !missing
	};
}
