import {
	byDay,
	dayOffset,
	localDay,
	progress,
	type Goal,
	type Entry,
	type Period
} from './goals.ts';

export type Slot = { goal: Goal; row: Period; index: number };
export type Day = {
	day: string;
	slot?: Slot;
	workouts: Entry[];
	hits: number;
	coverage: 'known' | 'unknown' | 'disabled';
};
export type Scope = ReturnType<typeof progressScope>;
type SavedEntry = Entry & {
	participation?: 'prepared' | 'attempted' | 'participated';
	preciseDuration?: number;
};
type History = {
	goals: Goal[];
	workouts: SavedEntry[];
	coverage: { at: number; enabled: boolean }[];
};

function participated({ participation }: SavedEntry) {
	return participation === undefined || participation === 'participated';
}

export function firstProgressVisit(data: History, saving: boolean) {
	return (
		!saving && !data.goals.length && !data.workouts.length && !data.coverage.some((c) => c.enabled)
	);
}

// Coverage can predate the first workout or goal by weeks. A gap anywhere in
// either window rules out the pair, even if saving resumed on the same day.
function activitySummary(activity: string[], today: string, coverage: History['coverage']) {
	let since: number | undefined;
	const tomorrow = Date.parse(`${dayOffset(today, 1)}T00:00`);
	for (const { at, enabled } of coverage) {
		if (at >= tomorrow) break;
		since = enabled ? (since ?? at) : undefined;
	}
	for (const weeks of [4, 3, 2, 1] as const) {
		const start = dayOffset(today, 1 - 14 * weeks);
		if (since === undefined || since > Date.parse(`${start}T00:00`)) continue;
		const split = dayOffset(today, 1 - 7 * weeks);
		const current = activity.filter((day) => day >= split).length;
		const previous = activity.filter((day) => day >= start && day < split).length;
		if (current > previous) return { weeks, count: current, more: current - previous };
	}
	const start = dayOffset(today, -27);
	return {
		weeks: 4 as const,
		count: activity.filter((day) => day >= start).length,
		more: undefined
	};
}

// Rebuild only on a canonical data change or local date rollover, never on hover.
export function progressIndex(data: History, today: string) {
	const indexed = byDay(data.workouts);
	const reports = data.goals
		.filter((g) => g.start <= today)
		.sort((a, b) => b.start.localeCompare(a.start))
		.map((goal) => ({ goal, rows: progress(goal, indexed, today) }));
	const periods: Slot[] = [];
	const parent = new Map<string, Slot>();
	for (const { goal, rows } of reports.toReversed()) {
		for (const row of rows.toReversed()) {
			const slot = { goal, row, index: periods.length };
			periods.push(slot);
			for (const e of row.entries) parent.set(e.day, slot);
		}
	}
	const recorded = [...indexed.keys()].filter((d) => d <= today).sort();
	const activity = recorded.filter((day) => indexed.get(day)!.some(participated));
	const first = recorded[0];
	const start = [first, periods[0]?.row.start].filter(Boolean).sort()[0] ?? '';
	const last = periods.at(-1)?.row.end;
	const end = start ? (last && last > today ? last : today) : '';
	const days = new Map<string, Day>();
	const changes = data.coverage;
	let cursor = 0;
	// Local midnight boundaries can be 23 or 25 hours apart.
	for (let day = start; day && day <= end; day = dayOffset(day, 1)) {
		const midnight = Date.parse(`${day}T00:00`);
		const next = Date.parse(`${dayOffset(day, 1)}T00:00`);
		while (cursor < changes.length && changes[cursor].at <= midnight) cursor++;
		let disabled = changes[cursor - 1]?.enabled === false;
		const unknown = cursor === 0;
		while (cursor < changes.length && changes[cursor].at < next) {
			if (!changes[cursor++].enabled) disabled = true;
		}
		const slot = parent.get(day);
		const hits = slot?.row.entries.find((e) => e.day === day)?.hits ?? 0;
		days.set(day, {
			day,
			slot,
			hits,
			workouts: day > today ? [] : (indexed.get(day) ?? []),
			coverage: disabled ? 'disabled' : unknown ? 'unknown' : 'known'
		});
	}
	const lastActivity = activity.at(-1);
	const cutoff = dayOffset(today, -7);
	const returning =
		!!lastActivity &&
		lastActivity <= cutoff &&
		[...days.values()].every(
			({ day, coverage }) => day <= cutoff || day > today || coverage === 'known'
		);
	const since = dayOffset(today, -27);
	const activeDays = activity.filter((day) => day >= since).length;
	const summary = activitySummary(activity, today, changes);
	return { days, reports, periods, today, start, end, returning, activeDays, summary };
}
export type ProgressIndex = ReturnType<typeof progressIndex>;

// Both views use the same newest-first records and goal-accounting identities.
export function workoutArchive<T extends SavedEntry>(workouts: T[], today?: string) {
	const distinct = new Set([...byDay(workouts).values()].flat());
	const entries = workouts.filter(
		(entry) => distinct.delete(entry) && (!today || localDay(entry.start) <= today)
	);
	const months = new Map<string, { entries: T[]; seconds: number }>();
	for (const entry of entries) {
		const key = localDay(entry.start).slice(0, 7);
		const group = months.get(key) ?? { entries: new Array<T>(), seconds: 0 };
		group.entries.push(entry);
		group.seconds += entry.preciseDuration ?? entry.duration;
		months.set(key, group);
	}
	return { recent: entries.slice(0, 3), months };
}

export function goalHeading(goal: Goal, count: number, returning: boolean, nl: boolean) {
	const period = nl
		? { daily: 'vandaag', weekly: 'deze week', biweekly: 'deze twee weken', monthly: 'deze maand' }
		: { daily: 'today', weekly: 'this week', biweekly: 'this fortnight', monthly: 'this month' };
	const workouts = nl
		? count === 1
			? 'training'
			: 'trainingen'
		: count === 1
			? 'workout'
			: 'workouts';
	const completed = `${count} ${workouts} ${nl ? 'voltooid' : 'completed'}`;
	const left = goal.minimumNrOfWorkouts - count;
	if (left < 0) return { title: `${count} ${workouts} ${period[goal.period]}` };
	if (!left)
		return {
			title: nl ? 'Je hebt je doel bereikt!' : 'You’ve reached your goal!',
			detail: `${completed} ${period[goal.period]}.`
		};
	if (returning)
		return { title: nl ? 'Welkom terug. Begin rustig.' : 'Welcome back. Let’s start small.' };
	if (!count)
		return { title: nl ? 'Klaar voor je eerste training?' : 'Ready for your first workout?' };
	if (left === 1) return { title: nl ? 'Nog één training te gaan!' : 'One workout to go!' };
	return { title: completed };
}

export function progressScope(index: ProgressIndex, requested = '') {
	const { today } = index;
	const filter = index.reports.some((r) => r.goal.start === requested) ? requested : '';
	const periods = filter ? index.periods.filter((s) => s.goal.start === filter) : index.periods;
	const start = filter ? periods[0].row.effectiveStart : index.start;
	const end = filter ? periods.at(-1)!.row.effectiveEnd : index.end;
	const days = filter
		? new Map([...index.days].filter(([d]) => d >= start && d <= end))
		: index.days;
	const consistency = index.reports
		.filter((r) => !filter || r.goal.start === filter)
		.map(({ goal, rows }) => {
			const closed = rows.filter((row) => row.effectiveEnd < today);
			return { goal, closed: closed.length, met: closed.filter((r) => r.met).length };
		});
	const workouts: Entry[] = [];
	let counted = 0,
		activeDays = 0,
		incomplete = false;
	for (const entry of days.values()) {
		if (entry.day <= today && entry.coverage !== 'known') incomplete = true;
		if (!entry.workouts.length) continue;
		if (entry.workouts.some(participated)) activeDays++;
		counted += entry.hits;
		workouts.push(...entry.workouts);
	}
	workouts.sort((a, b) => +a.start - +b.start);
	const scores = workouts.filter(
		(w): w is Entry & { quality: number } =>
			typeof w.quality === 'number' && w.quality >= 0 && w.quality <= 100
	);
	const average = scores.length
		? scores.reduce((n, w) => n + w.quality, 0) / scores.length
		: undefined;
	return {
		filter,
		start,
		end,
		days,
		periods,
		consistency,
		workouts,
		scores,
		average,
		counted,
		activeDays,
		incomplete
	};
}
