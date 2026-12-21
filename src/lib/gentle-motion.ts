import type { Keypoint, PoseFrame, TrackingUpdate } from './motion.ts';
import { angle, dist } from './pose-geometry.ts';

export const gentleIds = [
	'march-in-place',
	'side-steps',
	'heel-raises',
	'alternating-knee-raises',
	'step-touches',
	'standing-heel-curls',
	'standing-side-leg-raises',
	'shoulder-rolls',
	'arm-circles',
	'wall-push-up',
	'sit-to-stand',
	'seated-marching',
	'standing-reaches',
	'standing-side-bends',
	'alternating-toe-taps'
] as const;
export type GentleId = (typeof gentleIds)[number];
export const isGentle = (id: string): id is GentleId => gentleIds.some((v) => v === id);
const sides = ['left', 'right'] as const;
type Side = (typeof sides)[number];
const paired = (id: GentleId) =>
	id.startsWith('alternating-') || id === 'march-in-place' || id === 'seated-marching';
const circular = (id: GentleId) => id === 'shoulder-rolls' || id === 'arm-circles';
const abs = Math.abs;
const range = (v: number, target: number) => Math.min(100, (100 * v) / target);

function body(id: GentleId, f: PoseFrame) {
	if (f.missing || !(f.width > 0 && f.height > 0)) return;
	const p = f.points;
	const visible = (q: Keypoint) =>
		q &&
		Number.isFinite(q.score) &&
		q.score >= 0.35 &&
		q.x >= 0 &&
		q.x <= f.width &&
		q.y >= 0 &&
		q.y <= f.height;
	const needs = ['shoulder', 'hip', 'knee', 'ankle'];
	if (['arm-circles', 'standing-reaches', 'wall-push-up'].includes(id))
		needs.push('elbow', 'wrist');
	if (id === 'heel-raises' || id === 'alternating-toe-taps') needs.push('heel', 'foot_index');
	if (id === 'shoulder-rolls' && !visible(p.nose)) return;
	if (!sides.every((s) => needs.every((j) => visible(p[`${s}_${j}`])))) return;
	const [l, r] = sides.map((s) => {
		const [shoulder, hip, knee, ankle, elbow, wrist, heel, toe] = [
			'shoulder',
			'hip',
			'knee',
			'ankle',
			'elbow',
			'wrist',
			'heel',
			'foot_index'
		].map((j) => p[`${s}_${j}`]);
		return { shoulder, hip, knee, ankle, elbow, wrist, heel, toe, bend: angle(hip, knee, ankle) };
	});
	const scale = (dist(l.shoulder, l.hip) + dist(r.shoulder, r.hip)) / 2;
	if (scale < 8) return;
	const width = abs(l.shoulder.x - r.shoulder.x) / scale;
	const front = [
		'side-steps',
		'step-touches',
		'standing-side-leg-raises',
		'standing-side-bends',
		'standing-reaches',
		'march-in-place',
		'alternating-knee-raises'
	];
	if (front.includes(id) && width < 0.38) return;
	if (!front.includes(id) && width > 0.54) return;
	if (
		(id === 'heel-raises' || id === 'alternating-toe-taps') &&
		[l, r].some((v) => abs(v.toe.x - v.heel.x) < scale * 0.14)
	)
		return;
	return {
		left: l,
		right: r,
		scale,
		nose: p.nose,
		x: (l.hip.x + r.hip.x) / 2,
		y: (l.hip.y + r.hip.y) / 2,
		sx: (l.shoulder.x + r.shoulder.x) / 2,
		sy: (l.shoulder.y + r.shoulder.y) / 2
	};
}
type Body = NonNullable<ReturnType<typeof body>>;
type Phase =
	'neutral' | 'open' | 'left' | 'right' | 'standing' | 'seated' | 'lowered' | 'waiting' | 'lost';
type Evidence = { phase: Phase; quality?: number; side?: Side };
const waiting: Evidence = { phase: 'waiting' };
const neutral: Evidence = { phase: 'neutral' };
const invalid: Evidence = { phase: 'lost' };

// Positions in torso lengths relative to the last confirmed start. Hold a fixed
// reference through the excursion: small consecutive displacements must add up.
function observe(id: GentleId, b: Body, start?: Body, lead?: Side): Evidence {
	const a = start ?? b,
		t = a.scale;
	const dx = (b.x - a.x) / t;
	const tilt = (b.sx - b.x) / t;
	const both = [b.left, b.right];
	const tall = both.every((v) => v.bend > 145 && v.ankle.y - v.hip.y > t);
	const planted = sides.every((s) => dist(b[s].ankle, a[s].ankle) < 0.12 * t);
	if ((b.y - b.sy) / t < 0.68 || b.scale / t > 1.28) return invalid;
	if (id === 'sit-to-stand' || id === 'seated-marching') {
		const seated = both.every(
			(v) =>
				v.bend > 65 &&
				v.bend < 120 &&
				abs(v.knee.y - v.hip.y) < t * 0.18 &&
				abs(v.knee.x - v.hip.x) > t * 0.33 &&
				v.ankle.y - v.knee.y > 0.4 * t
		);
		if (id === 'sit-to-stand') {
			if (!planted) return invalid;
			if (seated && abs(tilt) < 0.24 && abs(dx) < 0.16 && abs(b.y - a.y) < 0.16 * t)
				return { phase: 'seated' };
			if (start && tall && a.y - b.y > 0.34 * t && abs(tilt) < 0.2)
				return {
					phase: 'standing',
					quality: range(Math.min(...both.map((v) => v.bend)) - 140, 35)
				};
			return waiting;
		}
		if (abs(dx) > 0.17 || abs(b.y - a.y) > 0.14 * t) return invalid;
		if (seated && planted) return neutral;
	} else if (id === 'wall-push-up') {
		if (
			!tall ||
			!planted ||
			!sides.every(
				(s) =>
					dist(b[s].wrist, a[s].wrist) < 0.12 * t &&
					angle(b[s].shoulder, b[s].hip, b[s].ankle) > 148 &&
					(b[s].wrist.x - b[s].shoulder.x) * (b[s].shoulder.x - b[s].ankle.x) > 0 &&
					abs(b[s].wrist.y - b[s].shoulder.y) < 0.48 * t
			)
		)
			return invalid;
		const elbows = both.map((v) => angle(v.shoulder, v.elbow, v.wrist));
		if (Math.min(...elbows) > 150 && abs(b.sx - b.left.ankle.x) > 0.22 * t) return neutral;
		if (
			Math.max(...elbows) < 125 &&
			abs(b.sx - a.sx) > 0.2 * t &&
			sides.every(
				(s) => dist(b[s].wrist, b[s].shoulder) < dist(a[s].wrist, a[s].shoulder) - 0.15 * t
			)
		)
			return { phase: 'lowered', quality: range(150 - Math.max(...elbows), 60) };
		return waiting;
	} else if (id === 'standing-reaches' || id === 'standing-side-bends' || circular(id)) {
		if (!planted || !tall || abs(dx) > 0.2) return invalid;
		if (id === 'standing-side-bends') {
			const slope =
				(b.left.shoulder.y - b.right.shoulder.y) / (b.left.shoulder.x - b.right.shoulder.x);
			if (abs(tilt) < 0.13 && abs(slope) < 0.16) return neutral;
			return abs(tilt) > 0.29 && slope * Math.sign(tilt) > 0.16
				? { phase: 'open', quality: range(abs(tilt), 0.48) }
				: waiting;
		}
		if (abs(tilt) > 0.25) return invalid;
		if (id === 'standing-reaches') {
			const height = both.map((v) => (v.shoulder.y - v.wrist.y) / t);
			if (Math.max(...height) < -0.5) return neutral;
			return Math.min(...height) > 0.68 && both.every((v) => v.elbow.y < v.shoulder.y - t * 0.18)
				? { phase: 'open', quality: range(Math.min(...height), 1.05) }
				: waiting;
		}
		if (
			id === 'arm-circles' &&
			both.some(
				(v) => abs(v.wrist.x - v.shoulder.x) < 0.24 * t || abs(v.wrist.y - v.shoulder.y) > 0.65 * t
			)
		)
			return invalid;
		if (
			id === 'shoulder-rolls' &&
			(abs(b.nose.x - a.nose.x) > 0.11 * t || abs(b.nose.y - a.nose.y) > 0.13 * t)
		)
			return invalid;
		return neutral;
	} else if (id === 'heel-raises') {
		if (!tall || sides.some((s) => dist(b[s].toe, a[s].toe) > t * 0.07)) return invalid;
		const rises = sides.map((s) => (b[s].toe.y - b[s].heel.y - a[s].toe.y + a[s].heel.y) / t);
		if (both.every((v) => abs(v.toe.y - v.heel.y) < t * 0.08) && Math.max(...rises) < 0.05)
			return neutral;
		return Math.min(...rises) > 0.085 && a.y - b.y > 0.045 * t
			? { phase: 'open', quality: range(Math.min(...rises), 0.17) }
			: waiting;
	} else if (id === 'side-steps' || id === 'step-touches') {
		const spread = abs(b.left.ankle.x - b.right.ankle.x) / t;
		if (spread < 0.64 && planted && abs(dx) < 0.14 && tall) return neutral;
		if (spread < 0.64 && abs(dx) > 0.42 && tall && (id === 'side-steps' || !lead)) return invalid;
		if (
			id === 'step-touches' &&
			lead &&
			spread < 0.48 &&
			abs(dx) > 0.42 &&
			sides.every(
				(s) =>
					(b[s].ankle.x - a[s].ankle.x) * Math.sign(dx) > 0.34 * t &&
					abs(b[s].ankle.y - a[s].ankle.y) < 0.1 * t
			) &&
			(b[lead].ankle.x - b.x) * dx > 0
		)
			return { phase: 'neutral', quality: range(abs(dx), 0.72) };
		for (const s of sides) {
			const other = s === 'left' ? 'right' : 'left';
			const travel = (b[s].ankle.x - a[s].ankle.x) / t;
			if (
				spread > 0.82 &&
				abs(travel) > 0.43 &&
				dx * Math.sign(travel) > 0.19 &&
				dist(b[other].ankle, a[other].ankle) < 0.16 * t &&
				abs(b[s].ankle.y - a[s].ankle.y) < 0.14 * t
			)
				return { phase: 'open', side: s, quality: range(abs(dx), 0.42) };
		}
		return waiting;
	} else {
		if (abs(dx) > 0.24 || abs(b.y - a.y) > 0.2 * t) return invalid;
		if (tall && planted && abs(b.left.ankle.y - b.right.ankle.y) < 0.19 * t) return neutral;
	}
	if (!start) return waiting;
	for (const side of sides) {
		const other = side === 'left' ? 'right' : 'left';
		if (
			dist(b[other].ankle, a[other].ankle) > t * 0.13 ||
			(id !== 'seated-marching' && b[other].bend < 142)
		)
			continue;
		const v = b[side],
			ref = a[side];
		const foot = (ref.ankle.y - v.ankle.y) / t;
		const lift = (ref.knee.y - ref.hip.y - v.knee.y + v.hip.y) / t;
		const stride = (v.ankle.x - ref.ankle.x) / t;
		const active = (value: number, target: number): Evidence => ({
			phase: side,
			side,
			quality: range(value, target)
		});
		switch (id) {
			case 'march-in-place':
				if (lift > 0.12 && lift < 0.46 && foot > 0.12 && abs(stride) < 0.32)
					return active(lift, 0.32);
				if (lift >= 0.46) return invalid;
				break;
			case 'alternating-knee-raises':
				if (lift > 0.51 && v.knee.y < v.hip.y + 0.21 * t && foot > 0.4) return active(lift, 0.76);
				break;
			case 'seated-marching':
				if (lift > 0.18 && foot > 0.1 && v.bend < 126 && b[other].bend < 120)
					return active(lift, 0.35);
				break;
			case 'standing-heel-curls':
				if (v.bend < 113 && abs(stride) > 0.34 && foot > 0.28 && abs(lift) < 0.23)
					return active(145 - v.bend, 65);
				break;
			case 'standing-side-leg-raises':
				if (
					abs(dx) < 0.17 &&
					foot > 0.12 &&
					v.bend > 145 &&
					(stride - dx) * Math.sign(v.hip.x - b.x) > 0.48
				)
					return active(abs(stride - dx), 0.85);
				break;
			case 'alternating-toe-taps': {
				// Use an oblique projection and the visible foot direction rather than guessing depth head-on.
				const forward = Math.sign(ref.toe.x - ref.heel.x);
				const reach = ((v.toe.x - ref.toe.x) * forward) / t;
				if (
					reach > 0.36 &&
					stride * forward > 0.28 &&
					abs(v.toe.y - ref.toe.y) < 0.16 * t &&
					abs(foot) < 0.22 &&
					abs(dx) < 0.16
				)
					return active(reach, 0.64);
			}
		}
	}
	return waiting;
}

export function gentlePosture(id: GentleId, f: PoseFrame): Phase {
	const b = body(id, f);
	return b ? observe(id, b).phase : 'lost';
}

// Signed area rejects a vertical shrug or a path retraced in reverse. Require
// closure and the same winding for both shoulders (or both elbows and wrists).
function loops(id: GentleId, path: Body[]) {
	const a = path[0],
		t = a.scale;
	const areas: number[] = [];
	for (const s of sides) {
		const joints = id === 'arm-circles' ? (['elbow', 'wrist'] as const) : (['shoulder'] as const);
		for (const j of joints) {
			const radius = j === 'shoulder' ? 0.045 : j === 'elbow' ? 0.075 : 0.15;
			let x = 0,
				y = 0,
				area = 0,
				length = 0;
			for (const b of path) {
				const base = j === 'shoulder' ? 'hip' : 'shoulder';
				const u = (b[s][j].x - b[s][base].x - a[s][j].x + a[s][base].x) / t;
				const v = (b[s][j].y - b[s][base].y - a[s][j].y + a[s][base].y) / t;
				area += x * v - y * u;
				length += Math.hypot(u - x, v - y);
				x = u;
				y = v;
			}
			if (
				Math.hypot(x, y) > radius * 0.65 ||
				abs(area) < 3 * radius ** 2 ||
				abs(area) < 0.065 * length ** 2
			)
				return;
			areas.push(area / radius ** 2);
		}
	}
	if (areas.every((v) => v * areas[0] > 0)) return range(Math.min(...areas.map(abs)), 11);
}

export class GentleTracker {
	private anchor?: Body;
	private candidate?: Phase;
	private samples = 0;
	private active?: Evidence;
	private first?: Evidence;
	private path: Body[] = [];
	private started = 0;

	update(id: GentleId, f: PoseFrame): TrackingUpdate & { score?: number } {
		const b = body(id, f);
		const e = b ? observe(id, b, this.anchor, this.active?.side) : invalid;
		const result = (status: TrackingUpdate['status'], score?: number) => ({
			phase: e.phase,
			status,
			score,
			rep: score !== undefined,
			held: 0,
			continuous: 0
		});
		if (!b || e.phase === 'lost' || (this.anchor && f.timestamp - this.started > 12))
			return result('lost');
		if (circular(id) && this.anchor) {
			this.path.push(b);
			if (this.path.length > 360) return result('lost');
			const score = this.path.length >= 5 ? loops(id, this.path) : undefined;
			if (score !== undefined) {
				this.anchor = b;
				this.path = [b];
				this.started = f.timestamp;
			}
			return result(score === undefined ? 'waiting' : 'tracking', score);
		}
		this.samples = e.phase === this.candidate ? this.samples + 1 : 1;
		this.candidate = e.phase;
		if (this.samples < 2 || e.phase === 'waiting') return result('waiting');
		if (e.phase !== 'neutral' && e.phase !== 'seated') {
			if (!this.anchor || e.quality === undefined) return result('waiting');
			if (this.active && this.active.side !== e.side) return result('lost');
			if (!this.active || e.quality > (this.active.quality ?? 0)) this.active = e;
			return result('tracking');
		}
		const peak = this.active;
		this.active = undefined;
		if (!this.anchor || peak) {
			this.anchor = b;
			this.started = f.timestamp;
			this.path = [b];
		}
		if (peak?.quality === undefined) return result('waiting');
		if (id === 'step-touches')
			return e.quality === undefined
				? result('waiting')
				: result('tracking', Math.min(peak.quality, e.quality));
		if (paired(id)) {
			if (this.first?.quality === undefined || this.first.side === peak.side) {
				this.first = peak;
				return result('waiting');
			}
			const score = (this.first.quality + peak.quality) / 2;
			this.first = undefined;
			return result('tracking', score);
		}
		return result('tracking', peak.quality);
	}
}
