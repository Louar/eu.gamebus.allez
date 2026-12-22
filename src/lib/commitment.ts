import { byDay, dayOffset, monday, progress, type Goal } from './goals.ts';
import type { HistoryData } from './history';

export const limits = { frequency: 99, seconds: 1800, step: 30 };
const columns = [120, 300, 600, 900, Infinity];
const matrix = ['SSSRA', 'SSRRA', 'SSRAH', 'SRAAH', 'RRAHH', 'RAAHH', 'AAHHH'];
const levels = {
	S: 'commit_small',
	R: 'commit_steady',
	A: 'commit_ambitious',
	H: 'commit_high'
} as const;
const weekly = { daily: 7, weekly: 1, biweekly: 0.5, monthly: 12 / 52 };

export function classify(goal: Goal) {
	const row = Math.min(7, Math.ceil(goal.minimumNrOfWorkouts * weekly[goal.period]));
	const seconds = goal.minimumDuration;
	const scale = seconds
		? matrix[row - 1][columns.findIndex((max) => seconds <= max)]
		: 'SSSRRAH'[row - 1];
	return {
		label: levels[scale as keyof typeof levels],
		demanding: scale === 'A' || scale === 'H',
		row
	};
}

function median(values: number[]) {
	values.sort((a, b) => a - b);
	const i = Math.floor(values.length / 2);
	return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
}

type History = Pick<HistoryData, 'coverage' | 'workouts'>;
export function evidence(data: History, today: string) {
	const until = monday(today);
	const start = dayOffset(until, -28);
	const from = Date.parse(`${start}T00:00`);
	const to = Date.parse(`${until}T00:00`);
	// Coverage is an ordered change log, not a list of active dates.
	const covered =
		data.coverage.findLast((c) => c.at <= from)?.enabled &&
		!data.coverage.some((c) => !c.enabled && c.at > from && c.at < to);
	const eligible = data.workouts.filter(
		(w) =>
			(w.status === 'completed' || (w.status === 'aborted' && w.sessionId)) &&
			w.participation !== 'prepared' &&
			(w.duration > 0 || w.exercises > 0 || w.activeExerciseTime > 0)
	);
	const days = byDay(eligible);
	const recent = [...days].filter(([day]) => day <= today).flatMap(([, sessions]) => sessions);
	const weeks = Array.from({ length: 4 }, (_, i) =>
		Array.from({ length: 7 }, (_, j) => days.get(dayOffset(start, i * 7 + j)) ?? []).flat()
	);
	const established = covered && weeks.filter((w) => w.length).length >= 3;
	const single =
		recent.length === 1 && eligible.find((w) => w === recent[0])?.status === 'completed'
			? recent[0]
			: undefined;
	return {
		start,
		end: dayOffset(until, -1),
		days,
		recent,
		single,
		weeks: established ? weeks : undefined
	};
}

type Evidence = ReturnType<typeof evidence>;
function replay(goal: Goal, history: Evidence) {
	const { start, end, days } = history;
	return progress({ ...goal, start, end }, days, end).reverse();
}

function smaller(goal: Goal, history: Evidence, key: 'minimumDuration' | 'minimumNrOfExercises') {
	const n = goal.minimumNrOfWorkouts,
		amount = goal[key]!;
	// Between successive observed thresholds the same sessions qualify. Only
	// the largest legal value in each interval can win the distance tie-break.
	const step = key === 'minimumDuration' ? limits.step : 1;
	const thresholds = new Set([amount]);
	for (const w of history.weeks!.flat()) {
		const value = Math.floor((goal.minimumDuration ? w.duration : w.exercises) / step) * step;
		if (value > 0 && value < amount) thresholds.add(value);
	}
	const enoughStarts = history.weeks!.filter((w) => w.length >= n).length >= 3;
	const choices = [];
	for (const target of thresholds) {
		const candidate = { ...goal, [key]: target };
		const counts = replay(candidate, history).map((w) => w.count);
		for (let f = n; f >= 1; f--) {
			const met = counts.filter((c) => c >= f).length;
			if (met < 3) continue;
			choices.push({
				met,
				both: Number(f !== n && target !== amount),
				preserve: Number(enoughStarts ? f !== n : target !== amount),
				distance: (n - f) / n + (amount - target) / amount,
				f,
				goal: { ...candidate, minimumNrOfWorkouts: f }
			});
			// Lower frequencies only move farther away and cannot improve the tier.
			break;
		}
	}
	const best = choices.sort(
		(a, b) =>
			a.met - b.met ||
			a.both - b.both ||
			a.preserve - b.preserve ||
			a.distance - b.distance ||
			b.f - a.f
	)[0];
	if (best && replay(best.goal, history).filter((w) => w.met).length >= 3) return best.goal;
}

export function guidance(
	goal: Goal,
	data: History,
	today: string,
	recapSeconds?: number,
	upward = false,
	history = evidence(data, today)
) {
	const { label, demanding, row } = classify(goal);
	const key = goal.minimumDuration ? 'minimumDuration' : 'minimumNrOfExercises';
	const amount = goal[key]!;
	const n = goal.minimumNrOfWorkouts;
	const weeks = goal.period === 'weekly' ? history.weeks : undefined;
	const results = weeks && replay(goal, history).map((w) => w.met);
	const met = results?.filter(Boolean).length;
	const sessions = weeks?.flat() ?? history.recent;
	const values = sessions
		.map((w) => (goal.minimumDuration ? w.duration : w.exercises))
		.filter(Number.isFinite);
	const typical = values.length >= 3 ? median(values) : undefined;
	const starts = weeks && median(weeks.map((w) => w.length));
	const anchor =
		goal.minimumDuration && !weeks && typical === undefined
			? (recapSeconds ?? history.single?.duration)
			: undefined;
	let suggestion: Goal | undefined;
	if (met !== undefined) {
		if (met < 3) suggestion = smaller(goal, history, key);
		else if (upward && met === 4) {
			const step = goal.minimumDuration ? limits.step : 1;
			const candidates: Goal[] = [];
			if (n < limits.frequency) candidates.push({ ...goal, minimumNrOfWorkouts: n + 1 });
			if (amount + step <= (goal.minimumDuration ? limits.seconds : Number.MAX_SAFE_INTEGER))
				candidates.push({ ...goal, [key]: amount + step });
			suggestion = candidates.find((g) => replay(g, history).filter((w) => w.met).length >= 3);
		}
	} else {
		const frequent = demanding && row >= 5;
		const f = frequent ? Math.min(n, Math.max(1, Math.floor(3 / weekly[goal.period]))) : n;
		let target = amount;
		if (goal.minimumDuration) {
			if (demanding) target = Math.min(amount, row >= 3 && !frequent ? 300 : 600);
			if (anchor && anchor >= limits.step && anchor < amount) {
				const snapped = Math.floor(anchor / limits.step) * limits.step;
				if (
					!demanding ||
					!classify({ ...goal, minimumNrOfWorkouts: f, minimumDuration: snapped }).demanding
				)
					target = snapped;
			}
		}
		if (f < n || target < amount) suggestion = { ...goal, minimumNrOfWorkouts: f, [key]: target };
	}
	return { label, demanding, results, met, suggestion, typical, starts, anchor };
}
