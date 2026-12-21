import type { PoseFrame } from './motion.ts';
import type { GentleId } from './gentle-motion.ts';

/** Key poses for one counting unit, in the same 200px space as the base demos. */
export function gentleDemo(id: GentleId): PoseFrame[] {
	const pair = [
		'march-in-place',
		'seated-marching',
		'alternating-knee-raises',
		'alternating-toe-taps'
	].includes(id);
	const rotate = id === 'arm-circles' || id === 'shoulder-rolls';
	const profile =
		[
			'heel-raises',
			'standing-heel-curls',
			'wall-push-up',
			'sit-to-stand',
			'seated-marching',
			'alternating-toe-taps'
		].includes(id) || rotate;
	return Array.from({ length: pair || rotate ? 5 : 3 }, (_, i) => {
		const points: PoseFrame['points'] = {};
		const active = i % 2 === 1;
		const put = (key: string, x: number, y: number) => {
			points[key] = { x, y, score: 1 };
		};
		for (const side of ['left', 'right'] as const) {
			const d = side === 'left' ? 1 : -1;
			const moving = side === 'left' ? i === 1 : i === 3;
			const shift = id === 'step-touches' ? 16 * i : id === 'side-steps' && active ? 16 : 0;
			const rise = id === 'heel-raises' && active ? 6 : 0;
			const x = 100 + (profile ? 5 : 9) * d;
			let sx = 100 + (profile ? 8 : 15) * d + shift,
				sy = 53 - rise;
			let hx = x + shift,
				hy = 95 - rise,
				kx = x,
				ky = 128 - rise,
				ax = x,
				ay = 161 - rise;
			let ex = sx + 4 * d,
				ey = sy + 22,
				wx = ex + 2 * d,
				wy = ey + 21;
			if (id === 'side-steps' || id === 'step-touches') {
				if ((active && d === 1) || (i === 2 && id === 'step-touches')) ax += 32;
				kx = (hx + ax) / 2;
			} else if (id === 'standing-side-leg-raises' && moving) {
				kx += 18;
				ax += 36;
				ky -= 5;
				ay -= 10;
			} else if (id === 'standing-heel-curls' && moving) {
				ax -= 33;
				ay -= 38;
			} else if (id === 'alternating-toe-taps' && moving) {
				kx += 14;
				ax += 27;
				ay -= 3;
			} else if (id === 'march-in-place' || id === 'alternating-knee-raises') {
				if (moving) {
					const lift = id === 'march-in-place' ? 13 : 32;
					ky -= lift;
					ay -= lift;
					kx += d * 6;
					ax += d * 4;
				} else if (active) {
					ex += 6 * d;
					wx += 10 * d;
					wy -= 29;
				}
			} else if (id === 'sit-to-stand' || id === 'seated-marching') {
				if (!active || id === 'seated-marching') {
					hx -= 29;
					hy = 126;
					sx -= 28;
					sy = 84;
					if (moving) {
						ky -= 15;
						ay -= 13;
					}
				}
				ex = sx + 19;
				ey = sy + 10;
				wx = ex + 18;
				wy = ey - 8;
			} else if (id === 'wall-push-up') {
				ax -= 15;
				kx -= active ? 5 : 10;
				hx += active ? 6 : -5;
				sx = x + (active ? 22 : 5);
				sy = active ? 59 : 53;
				ex = x + (active ? 33 : 26);
				ey = active ? 75 : 55;
				wx = x + 47;
				wy = 54;
			} else if (id === 'standing-reaches' && active) {
				ex = sx + 7 * d;
				wx = sx + 11 * d;
				ey = 32;
				wy = 11;
			} else if (id === 'standing-side-bends' && active) {
				sx += 18;
				sy += 5 + d * 6;
				ex += 15;
				wx += 12;
				ey += d * 6;
				wy += d * 6;
			} else if (rotate) {
				const u = Math.sin((i * Math.PI) / 2),
					v = Math.cos((i * Math.PI) / 2);
				if (id === 'shoulder-rolls') {
					sx += 4 * u;
					sy += 3 * v;
					ex += 4 * u;
					ey += 3 * v;
					wx += 4 * u;
					wy += 3 * v;
				} else {
					ex = sx + d * 15 + u * 5;
					ey = sy + v * 6;
					wx = sx + d * 30 + u * 10;
					wy = sy + v * 12;
				}
			}
			put(`${side}_shoulder`, sx, sy);
			put(`${side}_elbow`, ex, ey);
			put(`${side}_wrist`, wx, wy);
			put(`${side}_hip`, hx, hy);
			put(`${side}_knee`, kx, ky);
			put(`${side}_ankle`, ax, ay);
			if (profile) {
				put(`${side}_heel`, ax - 3, ay + 4);
				put(`${side}_foot_index`, ax + 11, ay + 4 + rise);
			}
		}
		const l = points.left_shoulder,
			r = points.right_shoulder;
		if (id === 'shoulder-rolls') put('nose', 104, 35);
		else put('nose', (l.x + r.x) / 2 + (profile ? 4 : 0), (l.y + r.y) / 2 - 18);
		return { points, width: 200, height: 200, timestamp: i / 10, provider: 'demo', missing: false };
	});
}
