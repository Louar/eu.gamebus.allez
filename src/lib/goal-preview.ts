import { dayOffset, type Goal } from './goals.ts';
import type { HistoryData } from './history';

export function simulateHistory(today: string): HistoryData {
	const year = Number(today.slice(0, 4));
	const first = `${year - 1}-01-01`;
	const goals: Goal[] = [];
	function phase(
		start: string,
		period: Goal['period'],
		frequency: number,
		minimum: number,
		quality?: number,
		steps = false
	) {
		const previous = goals.at(-1);
		if (previous) previous.end = dayOffset(start, -1);
		goals.push({
			start,
			period,
			minimumNrOfWorkouts: frequency,
			minimumQuality: quality,
			...(steps ? { minimumNrOfExercises: minimum } : { minimumDuration: minimum * 60 }),
			createdAt: new Date(`${start}T06:00`)
		});
	}
	phase(first, 'weekly', 2, 8);
	phase(`${year - 1}-04-01`, 'biweekly', 5, 8, 68, true);
	phase(`${year - 1}-07-01`, 'monthly', 10, 12, 70);
	phase(`${year - 1}-10-01`, 'daily', 1, 5);
	phase(`${year - 1}-10-15`, 'weekly', 3, 10, 72);
	if (today >= `${year}-02-01`) phase(`${year}-02-01`, 'monthly', 12, 10, 74, true);
	if (today >= `${year}-06-01`) phase(`${year}-06-01`, 'biweekly', 6, 15, 76);
	if (today >= `${year}-09-01`) phase(`${year}-09-01`, 'weekly', 3, 15, 78);
	phase(dayOffset(today, 8), 'biweekly', 7, 12, 80, true);

	// Repeatable training history: preferred weekdays, recovery breaks and gradual gains.
	let seed = year;
	const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
	const workouts: HistoryData['workouts'] = [];
	let phaseIndex = 0;
	for (let day = first, i = 0; day < today; day = dayOffset(day, 1), i++) {
		if (day === goals[phaseIndex + 1]?.start) phaseIndex++;
		const goal = goals[phaseIndex];
		const weekday = new Date(day).getUTCDay();
		const usual = [1, 3, 6].includes(weekday);
		const holiday = ['07', '12'].includes(day.slice(5, 7)) && Number(day.slice(-2)) > 22;
		const chance =
			goal.period === 'daily'
				? 0.82
				: holiday
					? 0.08
					: usual
						? 0.72 + 0.12 * Math.sin(i / 23)
						: 0.15;
		if (random() > chance) continue;
		const morning = weekday === 6 || random() < 0.45;
		const start = new Date(`${day}T${morning ? '08' : '18'}:00`);
		start.setMinutes(Math.floor(random() * 55));
		const short = random() < 0.16;
		const duration = Math.round(
			(short
				? 4 + random() * 5
				: ((goal.minimumDuration ?? goal.minimumNrOfExercises! * 78) / 60) *
					(0.88 + random() * 0.65)) * 60
		);
		const exercises = Math.max(1, Math.round(duration / (63 + random() * 24)));
		const quality =
			random() < 0.04
				? undefined
				: Math.round(
						73 + 12 * (1 - Math.exp(-i / 300)) + 4 * Math.sin(i / 35) + 18 * (random() - 0.5)
					);
		workouts.push({
			id: workouts.length + 1,
			workoutTemplateId: phaseIndex + 1,
			status: 'completed',
			start,
			end: new Date(+start + duration * 1000),
			duration,
			exercises,
			quality,
			activeExerciseTime: duration - (exercises - 1) * 15
		});
	}
	return {
		goals: goals.reverse(),
		workouts: workouts.reverse(),
		plan: undefined,
		coverage: [{ at: +new Date(`${first}T00:00`), enabled: true }]
	};
}
