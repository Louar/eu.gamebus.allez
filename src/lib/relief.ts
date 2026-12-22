import { metadata } from './exercise-categories.ts';
import type { ExerciseId } from './motion.ts';
import { alternatives, gentler } from './variations.ts';

export type Rescue = 'gentle' | 'break';
export type Signals = {
	gentle?: string;
	break?: string;
	latest?: Rescue;
	offered?: boolean;
};

export function signal(signals: Signals, kind: Rescue, key: string) {
	if (signals.offered || signals[kind] === key) return;
	if (signals[kind]) signals.latest = kind;
	signals[kind] = key;
}

export function offerRescue(signals: Signals, gentleAvailable: boolean) {
	if (signals.offered || !signals.latest || (signals.latest === 'gentle' && !gentleAvailable))
		return;
	signals.offered = true;
	return signals.latest;
}

export function variation(from: ExerciseId, to: ExerciseId) {
	return alternatives[from].variation.includes(to);
}

function distance(a: ExerciseId, b: ExerciseId) {
	const x = metadata(a),
		y = metadata(b);
	const axes = [
		'upper',
		'lower',
		'balance',
		'coordination',
		'jumping',
		'range',
		'start',
		'difficulty',
		'framing',
		'objective',
		'space'
	] as const;
	return axes.filter((axis) => x[axis] !== y[axis]).length;
}

/** Compatibility and effort are gates, not weights that diversity can overcome. */
export function reliefOptions(
	current: ExerciseId,
	eligible: ExerciseId[],
	rejected: ExerciseId[],
	recent: ExerciseId[],
	next: ExerciseId | null,
	diversify: boolean
) {
	const source = metadata(current);
	const links = gentler(current);
	const pool = eligible.filter((id) => {
		const m = metadata(id);
		return (
			id !== current &&
			!rejected.includes(id) &&
			m.difficulty <= source.difficulty &&
			(source.jumping || !m.jumping) &&
			(m.coordination === 'low' ||
				source.coordination === 'high' ||
				source.coordination === m.coordination)
		);
	});
	const fresh = pool.filter((id) => id !== next && !recent.includes(id));
	const options = fresh.length ? fresh : pool;
	const chosen: ExerciseId[] = [];
	const prior = [current, ...rejected];
	function score(id: ExerciseId) {
		const m = metadata(id);
		const variety = diversify
			? Math.min(...prior.map((other) => distance(id, other))) +
				(chosen.length ? Math.min(...chosen.map((other) => distance(id, other))) : 0)
			: 0;
		return (
			m.difficulty * 100 +
			Number(id === next) * 50 +
			Number(m.start !== 'standing') * 15 +
			Number(m.jumping) * 10 +
			Number(m.coordination !== 'low') * 5 +
			Number(m.space === 'stride' || m.framing === 'upright-angle') * 4 +
			Number(m.equipment !== 'none') * 4 +
			Number(m.range === 'large') * 3 -
			Number(m.framing === 'upright-front' && m.objective === 'cardio') * 3 -
			Number(m.range === 'small' && !m.balance) * 4 -
			variety -
			(!diversify && links.includes(id) ? 30 - links.indexOf(id) : 0)
		);
	}
	while (options.length && chosen.length < 3) {
		options.sort((a, b) => score(a) - score(b));
		chosen.push(options.shift()!);
	}
	return chosen;
}

export function reason(id: ExerciseId, nl: boolean) {
	if (id === 'march-in-place') return nl ? 'Houd je armen ontspannen' : 'Keep your arms relaxed';
	if (id === 'heel-raises')
		return nl ? 'Kleine beweging, weinig ruimte' : 'Minimal movement and space';
	if (id === 'wall-push-up') return nl ? 'Met steun van de muur' : 'With wall support';
	if (id === 'sit-to-stand' || id === 'seated-marching')
		return nl ? 'Met een stoel' : 'With a chair';
	return nl ? 'Een andere beweging' : 'A different movement';
}
