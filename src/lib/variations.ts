import { members, metadata } from './exercise-categories.ts';
import { exercises, type ExerciseId } from './motion.ts';

// Only reverse a same-movement variation for progression. Alternatives are directional:
// tolerating a reach says nothing about readiness for a push-up or a burpee.
function links(variation: ExerciseId[], ...substitutions: ExerciseId[]) {
	return { variation, substitutions };
}

export const alternatives = {
	'push-up': links(['wall-push-up'], 'standing-reaches'),
	squat: links(['sit-to-stand'], 'side-steps', 'march-in-place'),
	'squat-hold': links(['squat', 'sit-to-stand'], 'side-steps'),
	'squat-jump': links(['squat', 'sit-to-stand'], 'side-steps'),
	'jumping-jack': links([], 'step-touches', 'standing-reaches'),
	'front-jack': links([], 'step-touches', 'standing-reaches'),
	'sit-up': links([], 'dead-bug', 'seated-marching'),
	'bicycle-crunch': links([], 'dead-bug', 'seated-marching'),
	plank: links([], 'heel-tap', 'dead-bug', 'standing-side-bends'),
	'dead-bug': links([], 'heel-tap', 'standing-side-bends'),
	'heel-tap': links([], 'standing-side-bends'),
	burpee: links([], 'march-in-place', 'standing-reaches'),
	'forward-lunge': links([], 'side-steps', 'alternating-toe-taps'),
	'reverse-lunge': links([], 'side-steps', 'alternating-toe-taps'),
	'glute-bridge': links([], 'standing-heel-curls', 'standing-side-leg-raises'),
	'pogo-jump': links([], 'heel-raises', 'march-in-place'),
	'march-in-place': links(['seated-marching']),
	'side-steps': links([], 'alternating-toe-taps'),
	'heel-raises': links([], 'seated-marching'),
	'alternating-knee-raises': links(['march-in-place'], 'seated-marching'),
	'step-touches': links(['side-steps'], 'march-in-place'),
	'standing-heel-curls': links([], 'alternating-toe-taps'),
	'standing-side-leg-raises': links([], 'side-steps'),
	'shoulder-rolls': links([]),
	'arm-circles': links([], 'shoulder-rolls'),
	'wall-push-up': links([], 'standing-reaches'),
	'sit-to-stand': links([], 'seated-marching'),
	'seated-marching': links([]),
	'standing-reaches': links([], 'shoulder-rolls'),
	'standing-side-bends': links([], 'shoulder-rolls'),
	'alternating-toe-taps': links([], 'seated-marching')
} satisfies Record<ExerciseId, ReturnType<typeof links>>;

export function gentler(id: ExerciseId) {
	const { variation, substitutions } = alternatives[id];
	return [...variation, ...substitutions];
}

export function progressions(id: ExerciseId) {
	return exercises.filter(
		(candidate) =>
			alternatives[candidate].variation[0] === id &&
			!metadata(candidate).jumping &&
			metadata(candidate).difficulty <= metadata(id).difficulty + 1
	);
}

export function approachability(id: ExerciseId) {
	const move = metadata(id);
	return (
		move.difficulty * 10 +
		Number(move.jumping) * 5 +
		Number(!members.standing.includes(id)) * 3 +
		Number(move.coordination === 'high') * 2 +
		Number(move.equipment !== 'none')
	);
}
