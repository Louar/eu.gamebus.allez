import type { PoseFrame } from './motion';

// One box for the entire cycle keeps the ground and scale fixed during interpolation.
export function guideViewBox(frames: PoseFrame[]) {
	const points = frames.flatMap((frame) => Object.values(frame.points));
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const padding = frames[0].width * 0.06;
	const left = Math.min(...xs) - padding;
	const top = Math.min(...ys) - padding;
	return `${left} ${top} ${Math.max(...xs) + padding - left} ${Math.max(...ys) + padding - top}`;
}
