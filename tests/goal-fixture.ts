import type { Goal } from '../src/lib/goals.ts';

export const today = '2026-12-20';
const createdAt = new Date(2026, 8, 23);
export const goals: Goal[] = [
	{
		start: '2026-09-23',
		end: '2026-10-22',
		period: 'monthly',
		minimumNrOfWorkouts: 8,
		minimumDuration: 600,
		minimumQuality: 65,
		createdAt
	},
	{
		start: '2026-10-23',
		end: '2026-11-19',
		period: 'biweekly',
		minimumNrOfWorkouts: 5,
		minimumNrOfExercises: 8,
		minimumQuality: 75,
		createdAt
	},
	{
		start: '2026-11-20',
		end: '2026-11-25',
		period: 'daily',
		minimumNrOfWorkouts: 1,
		minimumDuration: 360,
		minimumQuality: 70,
		createdAt
	},
	{
		start: '2026-11-26',
		end: '2026-12-23',
		period: 'weekly',
		minimumNrOfWorkouts: 3,
		minimumDuration: 600,
		minimumQuality: 75,
		createdAt
	},
	{
		start: '2026-12-24',
		end: '2027-01-06',
		period: 'biweekly',
		minimumNrOfWorkouts: 6,
		minimumNrOfExercises: 10,
		minimumQuality: 80,
		createdAt
	}
];
// Test-only measurements from the December reference: month, day, minutes, steps, form.
export const workouts = [
	[9, 23, 17, 13, 88],
	[9, 26, 5, 6, 73],
	[9, 29, 17, 14, 80],
	[10, 2, 14, 12, 81],
	[10, 3, 15, 13, 82],
	[10, 7, 13, 12, 86],
	[10, 11, 5, 6, 73],
	[10, 14, 14, 14, 79],
	[10, 17, 17, 12, 82],
	[10, 20, 14, 10, 85],
	[10, 22, 16, 12, 87],
	[10, 23, 15, 13, 88],
	[10, 25, 5, 6, 73],
	[10, 27, 13, 12, 92],
	[10, 30, 10, 10, 81],
	[11, 1, 11, 11, 80],
	[11, 4, 14, 14, 83],
	[11, 8, 5, 6, 73],
	[11, 10, 14, 10, 89],
	[11, 13, 11, 13, 92],
	[11, 16, 14, 11, 81],
	[11, 20, 10, 10, 85],
	[11, 21, 5, 6, 73],
	[11, 23, 13, 13, 88],
	[11, 24, 8, 14, 89],
	[11, 25, 9, 10, 90],
	[11, 26, 14, 11, 91],
	[11, 28, 5, 6, 73],
	[11, 30, 12, 10, 81],
	[12, 2, 14, 12, 81],
	[12, 4, 16, 14, 83],
	[12, 8, 12, 11, 81],
	[12, 10, 8, 8, 86],
	[12, 11, 15, 13, 89],
	[12, 13, 11, 9, 83],
	[12, 15, 12, 10, 78],
	[12, 17, 12, 11, 86],
	[12, 18, 8, 8, 82],
	[12, 19, 14, 12, 84]
].map(([month, day, minutes, exercises, quality], i) => ({
	id: i + 1,
	start: new Date(2026, month - 1, day, 10),
	duration: minutes * 60,
	exercises,
	quality
}));
