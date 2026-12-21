import { dayOffset, monday, type Goal } from './goals.ts';
import type { HistoryData } from './history';
import type { Scenario } from './scenarios';

export function simulateHistory(today: string, scenario: Scenario): HistoryData {
	const data: HistoryData = { goals: [], workouts: [], coverage: [], plans: [] };
	if (scenario === 'first') return data;
	const week = monday(today);
	const first = scenario === 'sample' ? dayOffset(today, -730) : dayOffset(week, -56);
	const goal: Goal = {
		start: first,
		period: 'weekly',
		minimumDuration: 600,
		minimumNrOfWorkouts: 3,
		createdAt: new Date(`${first}T00:00`)
	};
	data.goals.push(goal);
	data.coverage.push({ at: +goal.createdAt, enabled: true });
	function add(day: string, minutes: number, hour: string) {
		const start = new Date(`${day}T${hour}:00`);
		const id = data.workouts.length + 1;
		const moves = ['squat', 'reverse-lunge', 'squat-hold', 'plank', 'glute-bridge'];
		const completedRounds = minutes % 5 === 0 ? minutes / 5 : 1;
		const quality = id % 4 ? 65 + (id % 31) : undefined;
		data.workouts.push({
			id,
			workoutTemplateId: 0,
			status: 'completed',
			start,
			end: new Date(+start + minutes * 60000),
			duration: minutes * 60,
			exercises: minutes,
			completedRounds,
			completedSteps: Array.from({ length: minutes }, (_, i) => ({
				exercise: moves[(id + i) % moves.length],
				duration: 50,
				round: Math.floor((i * completedRounds) / minutes) + 1,
				quality
			})),
			activeExerciseTime: minutes * 50,
			quality
		});
	}
	const stop = scenario === 'returning' ? dayOffset(today, -7) : week;
	for (let day = first, i = 0; day < stop; day = dayOffset(day, 1), i++) {
		if ([0, 2, 4].includes(i % 7) && i % 35 !== 4) {
			add(day, i % 9 === 0 ? 2 : 10 + (i % 8), i % 3 ? '08' : '18');
		}
	}
	if (scenario === 'returning') add(stop, 12, '08');
	// Monday can have multiple sessions. Never populate a later calendar day.
	const count = scenario === 'reached' ? 3 : scenario === 'sample' ? 1 : 0;
	for (let i = 0; i < count; i++) {
		const day = dayOffset(week, i * 2);
		add(day > today ? today : day, 10, ['00', '01', '02'][i]);
	}
	data.workouts.reverse();
	return data;
}
