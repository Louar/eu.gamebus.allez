import { byDay, dayOffset, progress, type Goal, type Entry, type Period } from './goals.ts';

export type Slot = { goal: Goal; row: Period; index: number };
export type Day = {
	day: string;
	slot?: Slot;
	workouts: Entry[];
	hits: number;
	coverage: 'known' | 'unknown' | 'disabled';
};
export type Scope = ReturnType<typeof progressScope>;
type History = { goals: Goal[]; workouts: Entry[]; coverage: { at: number; enabled: boolean }[] };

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
	const first = [...indexed.keys()].filter((d) => d <= today).sort()[0];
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
	return { days, reports, periods, today, start, end };
}
export type ProgressIndex = ReturnType<typeof progressIndex>;

export function progressScope(index: ProgressIndex, requested = '') {
	const { today } = index;
	const filter = index.reports.some((r) => r.goal.start === requested) ? requested : '';
	const periods = filter ? index.periods.filter((s) => s.goal.start === filter) : index.periods;
	const start = filter ? periods[0].row.start : index.start;
	const end = filter ? periods.at(-1)!.row.end : index.end;
	const days = filter
		? new Map([...index.days].filter(([d]) => d >= start && d <= end))
		: index.days;
	const consistency = index.reports
		.filter((r) => !filter || r.goal.start === filter)
		.map(({ goal, rows }) => {
			const closed = rows.filter((row) => row.end < today);
			return { goal, closed: closed.length, met: closed.filter((r) => r.met).length };
		});
	const workouts: Entry[] = [];
	let counted = 0,
		activeDays = 0,
		incomplete = false;
	for (const entry of days.values()) {
		if (entry.day <= today && entry.coverage !== 'known') incomplete = true;
		if (!entry.workouts.length) continue;
		activeDays++;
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
