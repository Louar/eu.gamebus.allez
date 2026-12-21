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

type Posture = 'standing' | 'prone' | 'supine';
function movement(
	posture: Posture,
	objective: 'legs' | 'core' | 'push' | 'cardio',
	difficulty: 1 | 2 | 3 | 4,
	coordination: 'low' | 'medium' | 'high',
	familiar: boolean,
	easier: ExerciseId[] = [],
	space = posture === 'standing' ? 'compact' : 'mat',
	framing = posture === 'standing' ? 'upright-side' : 'ground-side'
) {
	return {
		start: posture,
		end: posture,
		framing,
		equipment: 'none',
		space,
		objective,
		difficulty,
		coordination,
		familiar,
		easier
	};
}

const movements = {
	squat: movement('standing', 'legs', 1, 'low', true),
	'squat-hold': movement('standing', 'legs', 2, 'low', true, ['squat']),
	'reverse-lunge': movement('standing', 'legs', 2, 'medium', true, ['squat'], 'stride'),
	'forward-lunge': movement('standing', 'legs', 2, 'medium', true, ['squat'], 'stride'),
	'squat-jump': movement('standing', 'legs', 3, 'medium', true, ['squat', 'squat-hold']),
	'pogo-jump': movement('standing', 'cardio', 2, 'low', false, ['squat']),
	'jumping-jack': movement(
		'standing',
		'cardio',
		2,
		'medium',
		true,
		['squat'],
		'wide',
		'upright-front'
	),
	'front-jack': movement(
		'standing',
		'cardio',
		3,
		'medium',
		false,
		['jumping-jack', 'pogo-jump'],
		'wide',
		'upright-angle'
	),
	burpee: movement(
		'standing',
		'cardio',
		4,
		'high',
		true,
		['jumping-jack', 'squat-jump', 'squat'],
		'mat',
		'full-range'
	),
	'push-up': movement('prone', 'push', 3, 'medium', true, ['plank']),
	plank: movement('prone', 'core', 2, 'low', true, ['heel-tap', 'dead-bug']),
	'heel-tap': movement('supine', 'core', 1, 'low', false, [], 'mat', 'ground-angle'),
	'dead-bug': movement('supine', 'core', 1, 'high', false, [], 'mat', 'ground-angle'),
	'glute-bridge': movement('supine', 'legs', 1, 'low', true),
	'sit-up': movement('supine', 'core', 2, 'medium', true, ['heel-tap']),
	'bicycle-crunch': movement(
		'supine',
		'core',
		3,
		'high',
		true,
		['heel-tap', 'dead-bug'],
		'mat',
		'ground-angle'
	)
} satisfies Record<ExerciseId, ReturnType<typeof movement>>;

export function metadata(id: ExerciseId) {
	return { ...movements[id], jumping: members.cardio.includes(id) };
}

// Only reorder generated draws. Score the wraparound too, without trading variety for fewer setups.
export function setupOrder(draw: ExerciseId[]) {
	const ordered = [...draw].sort((a, b) => {
		const x = movements[a],
			y = movements[b];
		return (
			Number(y.start === 'standing') - Number(x.start === 'standing') ||
			x.start.localeCompare(y.start) ||
			y.framing.localeCompare(x.framing)
		);
	});
	function cost(list: ExerciseId[]) {
		return list.reduce((sum, id, i) => {
			const next = list[(i + 1) % list.length];
			return (
				sum +
				(id === next ? 100 : 0) +
				Number(movements[id].end !== movements[next].start) +
				Number(movements[id].framing !== movements[next].framing)
			);
		}, 0);
	}
	return cost(ordered) <= cost(draw) ? ordered : draw;
}
