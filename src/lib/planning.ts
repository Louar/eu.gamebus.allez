import { futureStart, localMinute } from './calendar.ts';
import { dayOffset, localDay, type Entry } from './goals.ts';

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
