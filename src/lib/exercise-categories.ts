import { exercises, type ExerciseId } from './motion.ts';

export const intensities = ['low', 'medium', 'high', 'random'] as const;
export type Intensity = (typeof intensities)[number];
export const muscleGroups = ['upper', 'lower', 'core', 'full'] as const;
export type ExerciseFilter = {
	intensity?: Intensity;
	standing?: boolean;
	quiet?: boolean;
	easy?: boolean;
	wall?: boolean;
	chair?: boolean;
	excludedGroups?: (typeof muscleGroups)[number][];
	excludedExercises?: ExerciseId[];
};

/** A picker snapshot is independent of later edits and device preferences. */
export function normalizeFilter(filter: ExerciseFilter): Required<ExerciseFilter> {
	return {
		intensity: filter.intensity ?? 'random',
		standing: filter.standing ?? false,
		quiet: filter.quiet ?? false,
		easy: filter.easy ?? false,
		wall: filter.wall ?? false,
		chair: filter.chair ?? false,
		excludedGroups: [...(filter.excludedGroups ?? [])],
		excludedExercises: [...(filter.excludedExercises ?? [])]
	};
}

// Typical effort over a timed interval, independent of coordination and technique.
const intensity = {
	'march-in-place': 'low',
	'side-steps': 'low',
	'heel-raises': 'low',
	'step-touches': 'low',
	'standing-heel-curls': 'low',
	'shoulder-rolls': 'low',
	'arm-circles': 'low',
	'wall-push-up': 'low',
	'sit-to-stand': 'low',
	'seated-marching': 'low',
	'standing-reaches': 'low',
	'standing-side-bends': 'low',
	'alternating-toe-taps': 'low',
	'heel-tap': 'low',
	'glute-bridge': 'low',
	'alternating-knee-raises': 'low',
	'standing-side-leg-raises': 'medium',
	squat: 'medium',
	'squat-hold': 'medium',
	'reverse-lunge': 'medium',
	'forward-lunge': 'medium',
	plank: 'medium',
	'dead-bug': 'medium',
	'sit-up': 'medium',
	'squat-jump': 'high',
	'pogo-jump': 'high',
	'jumping-jack': 'high',
	'front-jack': 'high',
	burpee: 'high',
	'push-up': 'high',
	'bicycle-crunch': 'high'
} satisfies Record<ExerciseId, Exclude<Intensity, 'random'>>;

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
	upper: [
		'push-up',
		'plank',
		'burpee',
		'standing-reaches',
		'arm-circles',
		'shoulder-rolls',
		'wall-push-up'
	],
	lower: [
		'glute-bridge',
		'squat',
		'squat-hold',
		'reverse-lunge',
		'forward-lunge',
		'pogo-jump',
		'squat-jump',
		'march-in-place',
		'side-steps',
		'heel-raises',
		'alternating-knee-raises',
		'step-touches',
		'standing-heel-curls',
		'standing-side-leg-raises',
		'sit-to-stand',
		'seated-marching',
		'alternating-toe-taps'
	],
	core: [
		'dead-bug',
		'heel-tap',
		'glute-bridge',
		'plank',
		'sit-up',
		'bicycle-crunch',
		'standing-side-bends'
	],
	full: ['front-jack', 'jumping-jack', 'burpee'],
	cardio: [
		'front-jack',
		'jumping-jack',
		'pogo-jump',
		'squat-jump',
		'burpee',
		'march-in-place',
		'seated-marching',
		'side-steps',
		'step-touches',
		'alternating-knee-raises'
	],
	stability: [
		'glute-bridge',
		'dead-bug',
		'squat-hold',
		'plank',
		'reverse-lunge',
		'forward-lunge',
		'heel-raises',
		'standing-side-leg-raises',
		'alternating-toe-taps'
	],
	floor,
	standing: exercises.filter(
		(id) => !floor.includes(id) && id !== 'seated-marching' && id !== 'sit-to-stand'
	)
};
export const groups = [...muscleGroups, 'cardio', 'stability', 'floor', 'standing'] as const;
export type Group = (typeof groups)[number];
export function eligible(include: Group[], avoid: Group[]) {
	return exercises.filter(
		(id) =>
			(!include.length || include.some((g) => members[g].includes(id))) &&
			!avoid.some((g) => members[g].includes(id))
	);
}

export function filteredExercises(filter: ExerciseFilter): ExerciseId[] {
	return eligible(filter.standing ? ['standing'] : [], filter.excludedGroups ?? []).filter((id) => {
		const move = metadata(id);
		return (
			(!filter.intensity || filter.intensity === 'random' || move.intensity === filter.intensity) &&
			(!filter.quiet || !move.jumping) &&
			(!filter.easy || move.difficulty === 1) &&
			(move.equipment !== 'wall' || filter.wall) &&
			(move.equipment !== 'chair' || filter.chair) &&
			!filter.excludedExercises?.includes(id)
		);
	});
}

type Posture = 'standing' | 'prone' | 'supine' | 'seated';
function movement(
	posture: Posture,
	objective: 'legs' | 'core' | 'push' | 'cardio' | 'mobility',
	difficulty: 1 | 2 | 3 | 4,
	coordination: 'low' | 'medium' | 'high',
	familiar: boolean,
	space = posture === 'standing' ? 'compact' : 'mat',
	framing = posture === 'standing' ? 'upright-side' : 'ground-side',
	equipment: 'none' | 'wall' | 'chair' = 'none'
) {
	return {
		start: posture,
		end: posture,
		framing,
		equipment,
		space,
		objective,
		difficulty,
		coordination,
		familiar
	};
}

const movements = {
	'march-in-place': movement('standing', 'cardio', 1, 'low', true, 'compact', 'upright-front'),
	'side-steps': movement('standing', 'cardio', 1, 'low', true, 'wide', 'upright-front'),
	'heel-raises': movement('standing', 'legs', 1, 'low', true),
	'alternating-knee-raises': movement(
		'standing',
		'cardio',
		2,
		'medium',
		true,
		'compact',
		'upright-front'
	),
	'step-touches': movement('standing', 'cardio', 1, 'medium', true, 'wide', 'upright-front'),
	'standing-heel-curls': movement('standing', 'legs', 1, 'low', true),
	'standing-side-leg-raises': movement(
		'standing',
		'legs',
		2,
		'medium',
		true,
		'wide',
		'upright-front'
	),
	'shoulder-rolls': movement('standing', 'mobility', 1, 'low', true),
	'arm-circles': movement('standing', 'mobility', 1, 'medium', true, 'wide', 'upright-angle'),
	'wall-push-up': movement('standing', 'push', 1, 'low', true, 'compact', 'upright-side', 'wall'),
	'sit-to-stand': movement('seated', 'legs', 1, 'low', true, 'compact', 'upright-side', 'chair'),
	'seated-marching': movement(
		'seated',
		'cardio',
		1,
		'low',
		true,
		'compact',
		'upright-angle',
		'chair'
	),
	'standing-reaches': movement('standing', 'mobility', 1, 'low', true, 'compact', 'upright-front'),
	'standing-side-bends': movement('standing', 'core', 1, 'low', true, 'compact', 'upright-front'),
	'alternating-toe-taps': movement('standing', 'legs', 1, 'low', true, 'stride', 'upright-angle'),
	squat: movement('standing', 'legs', 1, 'low', true),
	'squat-hold': movement('standing', 'legs', 2, 'low', true),
	'reverse-lunge': movement('standing', 'legs', 2, 'medium', true, 'stride'),
	'forward-lunge': movement('standing', 'legs', 2, 'medium', true, 'stride'),
	'squat-jump': movement('standing', 'legs', 3, 'medium', true),
	'pogo-jump': movement('standing', 'cardio', 2, 'low', false),
	'jumping-jack': movement('standing', 'cardio', 2, 'medium', true, 'wide', 'upright-front'),
	'front-jack': movement('standing', 'cardio', 3, 'medium', false, 'wide', 'upright-angle'),
	burpee: movement('standing', 'cardio', 4, 'high', true, 'mat', 'full-range'),
	'push-up': movement('prone', 'push', 3, 'medium', true),
	plank: movement('prone', 'core', 2, 'low', true),
	'heel-tap': movement('supine', 'core', 1, 'low', false, 'mat', 'ground-angle'),
	'dead-bug': movement('supine', 'core', 1, 'high', false, 'mat', 'ground-angle'),
	'glute-bridge': movement('supine', 'legs', 1, 'low', true),
	'sit-up': movement('supine', 'core', 2, 'medium', true),
	'bicycle-crunch': movement('supine', 'core', 3, 'high', true, 'mat', 'ground-angle')
} satisfies Record<ExerciseId, ReturnType<typeof movement>>;

export function metadata(id: ExerciseId) {
	return {
		...movements[id],
		intensity: intensity[id],
		upper: members.upper.includes(id) || members.full.includes(id),
		lower: members.lower.includes(id) || members.full.includes(id),
		balance: [
			'march-in-place',
			'alternating-knee-raises',
			'standing-side-leg-raises',
			'standing-heel-curls',
			'reverse-lunge',
			'forward-lunge',
			'alternating-toe-taps'
		].includes(id),
		range: ['heel-raises', 'shoulder-rolls', 'alternating-toe-taps', 'pogo-jump'].includes(id)
			? 'small'
			: [
						'standing-reaches',
						'burpee',
						'squat-jump',
						'jumping-jack',
						'front-jack',
						'squat',
						'reverse-lunge',
						'forward-lunge'
				  ].includes(id)
				? 'large'
				: 'medium',
		jumping: ['front-jack', 'jumping-jack', 'pogo-jump', 'squat-jump', 'burpee'].includes(id)
	};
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
