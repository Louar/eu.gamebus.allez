import { exercises, type ExerciseId } from './motion.ts';

const floor: ExerciseId[] = [
	'push-up',
	'plank',
	'burpee',
	'dead-bug',
	'heel-tap',
	'glute-bridge',
	'sit-up',
	'bicycle-crunch'
];
export const members: Record<Group, ExerciseId[]> = {
	upper: ['push-up', 'plank', 'burpee'],
	lower: [
		'glute-bridge',
		'squat',
		'squat-hold',
		'reverse-lunge',
		'forward-lunge',
		'pogo-jump',
		'squat-jump'
	],
	core: ['dead-bug', 'heel-tap', 'glute-bridge', 'plank', 'sit-up', 'bicycle-crunch'],
	full: ['front-jack', 'jumping-jack', 'burpee'],
	cardio: ['front-jack', 'jumping-jack', 'pogo-jump', 'squat-jump', 'burpee'],
	stability: ['glute-bridge', 'dead-bug', 'squat-hold', 'plank', 'reverse-lunge', 'forward-lunge'],
	floor,
	standing: exercises.filter((id) => !floor.includes(id))
};
export const groups = [
	'upper',
	'lower',
	'core',
	'full',
	'cardio',
	'stability',
	'floor',
	'standing'
] as const;
export type Group = (typeof groups)[number];
export function eligible(include: Group[], avoid: Group[]) {
	return exercises.filter(
		(id) =>
			(!include.length || include.some((g) => members[g].includes(id))) &&
			!avoid.some((g) => members[g].includes(id))
	);
}
