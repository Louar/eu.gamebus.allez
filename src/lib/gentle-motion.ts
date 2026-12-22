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
export const needsFootLandmarks = (id: string) =>
	id === 'heel-raises' || id === 'alternating-toe-taps';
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
	const visible = (q: Keypoint, confidence = 0.35) =>
		q &&
		Number.isFinite(q.score) &&
		q.score >= confidence &&
		q.x >= 0 &&
		q.x <= f.width &&
		q.y >= 0 &&
		q.y <= f.height;
	const needs =
		id === 'shoulder-rolls' ? ['shoulder', 'hip', 'elbow'] : ['shoulder', 'hip', 'knee', 'ankle'];
	// Profile overlap obscures the far joint. Require a clear near joint as well.
	const rising = id === 'sit-to-stand';
	if (rising || id === 'seated-marching' || id === 'heel-raises' || id === 'standing-heel-curls') {
		for (const j of rising ? [...needs] : ['knee']) {
			const pair = sides.map((s) => p[`${s}_${j}`]);
			if (!pair.every((q) => visible(q, rising ? 0.18 : 0.2))) return;
			if (!pair.some((q) => visible(q, rising ? 0.28 : 0.35))) return;
			needs.splice(needs.indexOf(j), 1);
		}
	}
	if (id === 'arm-circles') needs.push('elbow', 'wrist');
	if (id === 'standing-reaches' || id === 'wall-push-up' || id === 'standing-side-bends') {
		// Overlapping profile limbs and overhead arms can have marginal scores.
		// Keep them in bounds; observe still needs confident evidence to change phase.
		const joints = id === 'standing-side-bends' ? ['knee', 'ankle'] : ['elbow', 'wrist'];
		if (id === 'wall-push-up') joints.push('knee');
		for (const j of joints) {
			const pair = sides.map((s) => p[`${s}_${j}`]);
			if (!pair.every((q) => visible(q, id === 'wall-push-up' ? 0.2 : 0.25))) return;
			if (id !== 'standing-reaches' && !pair.some((q) => visible(q))) return;
			if (needs.includes(j)) needs.splice(needs.indexOf(j), 1);
		}
	}
	if (needsFootLandmarks(id)) needs.push('heel', 'foot_index');
	if (id === 'shoulder-rolls' && !visible(p.nose)) return;
	// MoveNet confidence dips when the raised ankle overlaps the thigh head-on.
	const stepping =
		id === 'march-in-place' || id === 'alternating-knee-raises' || id === 'side-steps';
	if (
		!sides.every((s) =>
			needs.every((j) =>
				visible(
					p[`${s}_${j}`],
					stepping && f.provider === 'movenet' && (j === 'knee' || j === 'ankle')
						? id === 'march-in-place' && j === 'ankle'
							? 0.15
							: 0.18
						: 0.35
				)
			)
		)
	)
		return;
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
		return {
			shoulder,
			hip,
			knee,
			ankle,
			elbow,
			wrist,
			heel,
			toe,
			bend: knee && ankle ? angle(hip, knee, ankle) : 0
		};
	});
	const scale = (dist(l.shoulder, l.hip) + dist(r.shoulder, r.hip)) / 2;
	if (scale < 8) return;
	// During a deep lateral bend the shoulder line rotates almost to vertical.
	const width =
		(id === 'standing-side-bends'
			? dist(l.shoulder, r.shoulder)
			: abs(l.shoulder.x - r.shoulder.x)) / scale;
	const front = [
		'side-steps',
		'step-touches',
		'standing-side-leg-raises',
		'standing-side-bends',
		'standing-reaches',
		'march-in-place',
		'alternating-knee-raises'
	];
	if (front.includes(id) && width < (id === 'side-steps' || id === 'step-touches' ? 0.31 : 0.38))
		return;
	if (!front.includes(id) && !circular(id) && width > (id === 'sit-to-stand' ? 0.7 : 0.54)) return;
	if (needsFootLandmarks(id) && [l, r].some((v) => abs(v.toe.x - v.heel.x) < scale * 0.14)) return;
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
function observe(id: GentleId, b: Body, start?: Body, activeStep?: Evidence): Evidence {
	const lead = activeStep?.side;
	const a = start ?? b,
		t = a.scale;
	const dx = (b.x - a.x) / t;
	const tilt = (b.sx - b.x) / t;
	const both = [b.left, b.right];
	const tall = both.every((v) => v.bend > 145 && v.ankle.y - v.hip.y > t);
	const planted =
		id === 'shoulder-rolls'
			? sides.every((s) => dist(b[s].hip, a[s].hip) < 0.12 * t)
			: sides.every((s) => dist(b[s].ankle, a[s].ankle) < 0.12 * t);
	const rising = id === 'sit-to-stand';
	if (
		(b.y - b.sy) / t < (id === 'standing-side-bends' || rising ? 0.5 : 0.68) ||
		b.scale / t > (rising ? 1.45 : 1.28)
	)
		return invalid;
	if (id === 'sit-to-stand' || id === 'seated-marching') {
		const seated = both.every(
			(v) =>
				v.bend > 65 &&
				v.bend < (rising ? 125 : 120) &&
				abs(v.knee.y - v.hip.y) < t * (rising ? 0.5 : 0.18) &&
				abs(v.knee.x - v.hip.x) > t * 0.33 &&
				v.ankle.y - v.knee.y > 0.4 * t
		);
		if (id === 'sit-to-stand') {
			// An oblique view can swap left/right labels when the legs overlap.
			const fixed = (l: Side, r: Side) =>
				dist(b.left.ankle, a[l].ankle) < 0.22 * t && dist(b.right.ankle, a[r].ankle) < 0.22 * t;
			if (!fixed('left', 'right') && !fixed('right', 'left')) {
				const stable = both.some(
					(v) => v.ankle.score >= 0.35 && sides.some((s) => dist(v.ankle, a[s].ankle) < 0.12 * t)
				);
				// In profile, the far ankle can merge into the planted near ankle.
				// Preserve the anchor, but do not confirm either endpoint during overlap.
				const overlap = dist(b.left.ankle, b.right.ankle) < 0.2 * t;
				return stable && (overlap || both.some((v) => v.ankle.score < 0.35)) ? waiting : invalid;
			}
			if (seated && abs(tilt) < 0.45 && abs(dx) < 0.2 && abs(b.y - a.y) < 0.18 * t)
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
					dist(b[s].wrist, a[s].wrist) < 0.2 * t &&
					angle(b[s].shoulder, b[s].hip, b[s].ankle) > 148 &&
					(b[s].wrist.x - b[s].shoulder.x) * (b[s].shoulder.x - b[s].ankle.x) > 0 &&
					abs(b[s].wrist.y - b[s].shoulder.y) < 0.48 * t
			)
		)
			return invalid;
		// The far wrist can jitter in profile. Require a confidently planted near arm.
		if (
			!sides.some(
				(s) =>
					dist(b[s].wrist, a[s].wrist) < 0.1 * t &&
					b[s].wrist.score >= 0.35 &&
					b[s].elbow.score >= 0.35
			)
		)
			return waiting;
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
		if (id === 'standing-side-bends') {
			if (
				!tall ||
				abs(dx) > 0.3 ||
				sides.some((s) => dist(b[s].ankle, a[s].ankle) > 0.18 * t) ||
				sides.every((s) => dist(b[s].ankle, a[s].ankle) > 0.1 * t)
			)
				return invalid;
			if (both.some((v) => v.ankle.score < 0.35 || v.knee.score < 0.35)) return waiting;
			const span = a.left.shoulder.x - a.right.shoulder.x;
			if (abs(span) < 0.35 * t) return invalid;
			const slope = (b.left.shoulder.y - b.right.shoulder.y) / span;
			if (abs(tilt) < 0.13 && abs(slope) < 0.16 && planted && abs(dx) < 0.2) return neutral;
			return abs(tilt) > 0.29 && slope * Math.sign(tilt) > 0.16 && dx * Math.sign(tilt) < 0.2
				? { phase: 'open', quality: range(abs(tilt), 0.48) }
				: waiting;
		}
		if (!planted || (!tall && id !== 'shoulder-rolls') || abs(dx) > 0.2 || abs(tilt) > 0.25)
			return invalid;
		if (id === 'standing-reaches') {
			if (both.some((v) => v.elbow.score < 0.35 || v.wrist.score < 0.35)) return waiting;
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
		const drift = sides.map((s) => dist(b[s].toe, a[s].toe) / t);
		if (!tall || Math.min(...drift) > 0.08 || Math.max(...drift) > 0.15) return invalid;
		const rises = sides.map((s) => (b[s].toe.y - b[s].heel.y - a[s].toe.y + a[s].heel.y) / t);
		const rise = (a.y - b.y) / t;
		if (
			both.every((v) => abs(v.toe.y - v.heel.y) < t * 0.08) &&
			rise < 0.04 &&
			Math.max(...rises) < 0.05
		)
			return neutral;
		// One toe may track the far heel in profile. Both heels must still rise.
		return rise > 0.065 &&
			Math.max(...rises) > 0.03 &&
			sides.every((s) => a[s].heel.y - b[s].heel.y > 0.03 * t)
			? { phase: 'open', quality: range(rise, 0.17) }
			: waiting;
	} else if (id === 'side-steps' || id === 'step-touches') {
		const spread = abs(b.left.ankle.x - b.right.ankle.x) / t;
		const touch = id === 'step-touches';
		// A compact step can close near the starting spot. Require a weight
		// transfer during the opening and both knees and feet closing together.
		if (
			touch &&
			lead &&
			(activeStep?.quality ?? 0) >= 55 &&
			abs(a.left.ankle.x - a.right.ankle.x) < 0.38 * t &&
			spread < 0.52 &&
			abs(b.left.knee.x - b.right.knee.x) < 0.48 * t &&
			abs(dx) < 0.3 &&
			tall &&
			abs(b.left.ankle.y - b.right.ankle.y) < 0.16 * t
		)
			return { phase: 'neutral', quality: activeStep?.quality };
		// A return step closes at the original support foot. A touch closes at
		// the new position and the trailing ankle may still be off the ground.
		if (
			spread < (start ? 0.48 : 0.7) &&
			abs(dx) < 0.22 &&
			tall &&
			sides.every((s) => dist(b[s].ankle, a[s].ankle) < 0.27 * t)
		)
			return neutral;
		if (spread < 0.64 && abs(dx) > 0.42 && tall && (id === 'side-steps' || !lead)) return invalid;
		if (
			id === 'step-touches' &&
			lead &&
			(spread < 0.58 ||
				(spread < 0.82 && abs(dx) > 0.68 && abs(b.left.knee.x - b.right.knee.x) < 0.68 * t)) &&
			abs(dx) > 0.42 &&
			sides.every(
				(s) =>
					(b[s].ankle.x - a[s].ankle.x) * Math.sign(dx) > 0.27 * t &&
					abs(b[s].ankle.y - a[s].ankle.y) < 0.34 * t
			)
		)
			return { phase: 'neutral', quality: range(abs(dx), 0.72) };
		for (const s of sides) {
			const other = s === 'left' ? 'right' : 'left';
			const travel = (b[s].ankle.x - a[s].ankle.x) / t;
			if (
				spread > (touch ? 0.5 : 0.68) &&
				abs(travel) > (touch ? 0.23 : 0.43) &&
				(!touch || abs(b.left.ankle.y - b.right.ankle.y) < 0.32 * t) &&
				dx * Math.sign(travel) > 0.045 &&
				dist(b[other].ankle, a[other].ankle) < 0.26 * t &&
				abs(b[s].ankle.y - a[s].ankle.y) < abs(travel) * 0.8 * t
			)
				return {
					phase: 'open',
					side: s,
					quality: range(abs(dx), touch ? Math.min(0.52, abs(travel)) : 0.42)
				};
		}
		return waiting;
	} else {
		if (abs(dx) > 0.24 || abs(b.y - a.y) > 0.2 * t) return invalid;
		if (tall && planted && abs(b.left.ankle.y - b.right.ankle.y) < 0.19 * t) {
			if (id === 'march-in-place' && both.some((v) => v.ankle.score < 0.3)) return waiting;
			return neutral;
		}
	}
	if (!start) return waiting;
	for (const side of sides) {
		const other = side === 'left' ? 'right' : 'left';
		if (
			dist(b[other].ankle, a[other].ankle) > t * (id === 'seated-marching' ? 0.18 : 0.13) ||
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
				// A high knee is also a march, even when the thigh is foreshortened.
				if (foot > 0.1 && abs(stride) < 0.32 && (lift > 0.08 || foot > 0.5))
					return active(Math.max(lift, foot * 0.5), 0.32);
				break;
			case 'alternating-knee-raises':
				if (lift > 0.51 && v.knee.y < v.hip.y + 0.21 * t && foot > 0.4) return active(lift, 0.76);
				// Foreshortening can put the estimated knee below the lifted ankle.
				if (foot > 0.68 && abs(stride) < 0.26 && v.ankle.y < v.knee.y + 0.2 * t)
					return active(foot, 0.9);
				break;
			case 'seated-marching':
				if (
					lift > 0.13 &&
					foot > 0.13 &&
					v.bend < 126 &&
					b[other].bend < 120 &&
					foot - (a[other].ankle.y - b[other].ankle.y) / t > 0.08
				)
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
					ref.knee.y - v.knee.y > 0.4 * foot * t &&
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
					abs(v.toe.y - ref.toe.y) < 0.36 * t &&
					abs(foot) < 0.4 &&
					abs(dx) < 0.2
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

// Small oblique rolls may be clearer at the elbows than the shoulders.
// Require horizontal travel alongside a bilateral rise and return, not a shrug.
function smallRoll(path: Body[]) {
	const a = path[0],
		end = path[path.length - 1],
		t = a.scale;
	if (
		path.some((b) =>
			sides.some(
				(s) =>
					b[s].elbow.y - b[s].shoulder.y < 0.32 * t || abs(b[s].elbow.x - b[s].shoulder.x) > 0.3 * t
			)
		)
	)
		return;
	const excursion = path.map((b) => b.sy - b.nose.y);
	const rise = Math.max(...excursion) - Math.min(...excursion);
	if (rise < 0.075 * t || rise > 0.2 * t || abs(end.sy - end.nose.y - excursion[0]) > 0.035 * t)
		return;
	if (
		!sides.every((s) => {
			const height = path.map((b) => b[s].shoulder.y - b.nose.y);
			const travel = path.map((b) => b[s].elbow.x - b[s].hip.x);
			const sweep = Math.max(...travel) - Math.min(...travel);
			const area = travel.reduce((sum, x, i) => {
				const next = (i + 1) % travel.length;
				return sum + x * height[next] - travel[next] * height[i];
			}, 0);
			return (
				abs(area) > 0.001 * t * t &&
				Math.max(...height) - Math.min(...height) > 0.05 * t &&
				sweep > 0.035 * t &&
				sweep < 0.16 * t &&
				abs(travel[0] - travel[travel.length - 1]) < 0.03 * t
			);
		})
	)
		return;
	return range(rise / t, 0.12);
}

export class GentleTracker {
	private frontal = false;
	private raised = false;
	private crossed = false;
	private anchor?: Body;
	private candidate?: Phase;
	private samples = 0;
	private active?: Evidence;
	private first?: Evidence;
	private path: Body[] = [];
	private started = 0;

	update(id: GentleId, f: PoseFrame): TrackingUpdate & { score?: number } {
		const b = body(id, f);
		const e = b ? observe(id, b, this.anchor, this.active) : invalid;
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
		// A loop needs a closed path, not two consecutive samples of a start pose.
		if (circular(id)) {
			if (!this.anchor) {
				this.frontal =
					id === 'arm-circles' && abs(b.left.shoulder.x - b.right.shoulder.x) > 0.54 * b.scale;
				this.anchor = b;
				this.started = f.timestamp;
			}
			this.path.push(b);
			if (this.path.length > 360) return result('lost');
			// From the front the circle projects to a narrow vertical oscillation.
			// Count a return to the original extreme with both arms extended.
			if (this.frontal) {
				const rises = sides.map((s) => (b[s].shoulder.y - b[s].wrist.y) / b.scale);
				const rise = (rises[0] + rises[1]) / 2;
				if (
					abs(rises[0] - rises[1]) > 0.24 ||
					sides.some(
						(s) =>
							abs(b[s].wrist.x - b[s].shoulder.x) < 0.62 * b.scale ||
							abs(b[s].elbow.y - b[s].shoulder.y) > 0.26 * b.scale
					)
				)
					return result('lost');
				if (this.raised && rise < -0.07) this.crossed = true;
				if (rise > 0.055) {
					this.raised = true;
					if (this.crossed && f.timestamp - this.started >= 0.28) {
						this.crossed = false;
						this.anchor = b;
						this.started = f.timestamp;
						this.path = [b];
						return result('tracking', range(abs(rise), 0.22));
					}
				}
				return result('waiting');
			}
			const score =
				this.path.length >= 5
					? (loops(id, this.path) ??
						(id === 'shoulder-rolls' && this.path.length >= 8 ? smallRoll(this.path) : undefined))
					: undefined;
			if (score !== undefined) {
				this.anchor = b;
				this.path = [b];
				this.started = f.timestamp;
			}
			return result(score === undefined ? 'waiting' : 'tracking', score);
		}
		if (
			id === 'march-in-place' &&
			e.phase === 'waiting' &&
			this.samples === 1 &&
			(this.candidate === 'left' || this.candidate === 'right') &&
			b[this.candidate].ankle.score < 0.3
		)
			return result('waiting');
		this.samples = e.phase === this.candidate ? this.samples + 1 : 1;
		this.candidate = e.phase;
		const touch =
			id === 'step-touches' && this.active && e.phase === 'neutral' && e.quality !== undefined;
		if ((!touch && this.samples < 2) || e.phase === 'waiting') return result('waiting');
		if (e.phase !== 'neutral' && e.phase !== 'seated') {
			if (!this.anchor || e.quality === undefined) return result('waiting');
			if (this.active && this.active.side !== e.side) return result('lost');
			if (!this.active || e.quality > (this.active.quality ?? 0)) this.active = e;
			return result('tracking');
		}
		const peak = this.active;
		this.active = undefined;
		// Keep the narrowest resting stance as the baseline for the next step.
		const closer =
			id === 'step-touches' &&
			this.anchor &&
			abs(b.left.ankle.x - b.right.ankle.x) <
				abs(this.anchor.left.ankle.x - this.anchor.right.ankle.x);
		if (!this.anchor || peak || closer) {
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
