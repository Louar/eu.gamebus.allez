import { exercises, type ExerciseId } from '../motion.ts';

export const models = { mediapipe: 'MediaPipe', movenet: 'MoveNet' };
export type Model = keyof typeof models;
export const qualities = ['good', 'mediocre', 'bad'] as const;
export type Clip = {
	sourceId?: string;
	start?: number;
	end?: number;
	exercise: ExerciseId;
	value: number;
	unit: 'x' | 's' | 'ms';
	males: number;
	females: number;
	quality?: (typeof qualities)[number];
};
export type Interval = Clip & { start: number; end: number };
export type Annotation = Omit<Interval, 'males' | 'females'> & {
	id: string;
	status: 'verified' | 'proposed' | 'exported';
	males?: number;
	females?: number;
	model?: Model;
	confidence?: number;
	form?: number;
};

export { staticExercise as isHold } from '../motion.ts';

export function sourceName(file: string) {
	const name = file.replace(/\.[^.]+$/, '');
	return (
		name.match(/\[([\w-]{11})\](?:[. _-].*)?$/)?.[1] ?? name.match(/[- ]([\w-]{11})$/)?.[1] ?? name
	);
}

const ids = [...exercises].sort((a, b) => b.length - a.length);
function validCounts(males: number, females: number) {
	return (
		Number.isSafeInteger(males) &&
		Number.isSafeInteger(females) &&
		males >= 0 &&
		females >= 0 &&
		males + females > 0
	);
}
export function parseClip(filename: string): Clip | null {
	const tail =
		/-(\d+(?:\.\d+)?)(x|ms|s)(?:-(\d+)m)?(?:-(\d+)f)?(?:-(good|mediocre|bad))?\.mp4$/i.exec(
			filename
		);
	if (!tail) return null;
	const unit = tail[2].toLowerCase() as Clip['unit'];
	const value = Number(tail[1]),
		males = Number(tail[3] ?? 0),
		females = Number(tail[4] ?? 0);
	if (
		!validCounts(males, females) ||
		!Number.isSafeInteger(unit === 's' ? Math.round(value * 1000) : value) ||
		(unit === 's' && (tail[1].split('.')[1]?.length ?? 0) > 3)
	)
		return null;
	const prefix = filename.slice(0, tail.index);
	for (const exercise of ids) {
		const clip: Clip = {
			exercise,
			value,
			unit,
			males,
			females,
			quality: tail[5]?.toLowerCase() as Clip['quality']
		};
		if (prefix === exercise) return clip;
		if (!prefix.endsWith('-' + exercise)) continue;
		const match = /^(.+)-(\d+)-(\d+)$/.exec(prefix.slice(0, -exercise.length - 1));
		if (!match) continue;
		const start = Number(match[2]),
			end = Number(match[3]);
		if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && end > start)
			return { ...clip, sourceId: match[1], start, end };
	}
	return null;
}

export function formatClip(
	c: Omit<Clip, 'males' | 'females'> & { males?: number; females?: number }
) {
	const males = c.males ?? 0;
	const females = c.females ?? 0;
	if (!validCounts(males, females)) return '';
	const prefix = c.sourceId === undefined ? '' : `${c.sourceId}-${c.start}-${c.end}-`;
	const people = `${males ? `-${males}m` : ''}${females ? `-${females}f` : ''}`;
	return `${prefix}${c.exercise}-${c.value}${c.unit}${people}${c.quality ? '-' + c.quality : ''}.mp4`;
}
