import type { ExerciseId, PoseFrame } from './motion';
import { angle as bend, dist as distance } from './pose-geometry.ts';

export const compoundCycles = {
	'bicycle-crunch': ['neutral', 'left', 'right', 'neutral'],
	'heel-tap': ['neutral', 'left', 'right', 'neutral'],
	'forward-lunge': ['standing', 'split', 'standing'],
	'reverse-lunge': ['standing', 'split', 'standing'],
	'glute-bridge': ['lying', 'bridge', 'lying'],
	'pogo-jump': ['standing', 'hop', 'standing'],
	'squat-jump': ['standing', 'lowered', 'jump', 'standing'],
	'dead-bug': ['neutral', 'left', 'neutral', 'right', 'neutral']
} as const;
export type CompoundId = keyof typeof compoundCycles;
export const compoundIds = Object.keys(compoundCycles) as CompoundId[];
export const isCompound = (id: ExerciseId): id is CompoundId => id in compoundCycles;
export const alternating = (id: ExerciseId) =>
	id === 'bicycle-crunch' || id === 'heel-tap' || id === 'dead-bug';

const sides = ['left', 'right'] as const;
type Side = (typeof sides)[number];
type Phase = (typeof compoundCycles)[CompoundId][number] | 'waiting' | 'lost';
const observation = (
	phase: Phase,
	fraction = 0,
	invalidate = false
): {
	phase: Phase;
	quality: number;
	invalidate: boolean;
	proxy?: 'lateral-bend';
} => ({
	phase,
	quality: 100 * Math.min(1, Math.max(0, fraction)),
	invalidate
});

/** Use the standing footprint, not the opposite ankle or the preceding tuck, as ground. */
export function burpeeFlight(f: PoseFrame, side: Side, anchor: PoseFrame, landing: boolean) {
	const p = f.points;
	const [s, h, k, a] = ['shoulder', 'hip', 'knee', 'ankle'].map((j) => p[`${side}_${j}`]);
	const scale = distance(s, h);
	const knee = bend(h, k, a);
	if (scale < 2 || (h.y - s.y) / scale < 0.72 || knee < (landing ? 100 : 125) || a.y <= h.y) return;
	const lifts = sides.flatMap((v) => {
		const now = p[`${v}_ankle`],
			start = anchor.points[`${v}_ankle`];
		return now?.score >= 0.25 && start?.score >= 0.25 ? [(start.y - now.y) / scale] : [];
	});
	const hip = anchor.points[`${side}_hip`];
	if (!lifts.length) return observation('waiting');
	const lift = Math.min(...lifts);
	if (lift > 0.12 && hip?.score >= 0.25 && hip.y - h.y > 0.08 * scale)
		return observation('jump', (lift - 0.12) / 0.23);
	// An athlete absorbing impact can already be crouching. One ankle must
	// regain its ground height, the other close behind, and the hips sink.
	if (
		landing &&
		knee < 125 &&
		hip?.score >= 0.25 &&
		h.y - hip.y > 0.12 * scale &&
		lifts.every((v) => Math.abs(v) < 0.16) &&
		lifts.some((v) => Math.abs(v) < 0.12)
	)
		return observation('standing', 1);
	if (lifts.some((v) => !(Math.abs(v) < 0.09))) return observation('waiting');
	if (landing) return observation('standing', 1);
}

// Looking down the mat from the head, feet disappear behind knees. Use shoulder
// width as the scale and require the opposite thigh to lower with the arm.
export function endOnBug(f: PoseFrame) {
	const p = f.points;
	const width = Math.abs(p.left_shoulder.x - p.right_shoulder.x);
	return (
		width > 2 &&
		sides.every((s) => {
			const dy = p[`${s}_shoulder`].y - p[`${s}_hip`].y;
			return dy > 0.22 * width && distance(p[`${s}_shoulder`], p[`${s}_hip`]) < width;
		})
	);
}

function endOnPosture(f: PoseFrame) {
	const p = f.points;
	const width = Math.abs(p.left_shoulder.x - p.right_shoulder.x);
	const limbs = sides.map((s) => {
		const hip = p[`${s}_hip`],
			knee = p[`${s}_knee`],
			wrist = p[`${s}_wrist`];
		return { thigh: (hip.y - knee.y) / width, hand: (hip.y - wrist.y) / width };
	});
	if (limbs.every((v) => v.hand > 0.65 && v.thigh > 0.55)) return observation('neutral', 1);
	for (const [i, v] of limbs.entries()) {
		const other = limbs[1 - i];
		if (
			v.hand < 0.43 &&
			other.hand > 0.65 &&
			v.thigh > 0.6 &&
			other.thigh > 0 &&
			v.thigh - other.thigh > 0.09
		)
			return observation(sides[i], Math.min(0.75, 0.65 - v.hand));
	}
	return observation('waiting');
}

/** Input joints have passed the tracker's confidence gate. Distances below are in torso lengths. */
export function compoundPosture(
	id: CompoundId,
	f: PoseFrame,
	side: Side,
	anchor?: PoseFrame,
	landing = false,
	heelReach?: { frame: PoseFrame; side: Side }
) {
	const p = f.points;
	if (id === 'dead-bug' && endOnBug(f)) return endOnPosture(f);
	const limb = (side: Side) => {
		const [s, e, w, h, k, a] = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].map(
			(j) => p[`${side}_${j}`]
		);
		const scale = distance(s, h);
		return {
			s,
			e,
			w,
			h,
			k,
			a,
			scale,
			knee: bend(h, k, a),
			up: (h.y - s.y) / scale,
			direction: Math.sign(h.x - s.x)
		};
	};
	const l = limb(side),
		{ s, h, k, a, scale } = l;
	if (scale < 2) return observation('lost');
	const waiting = observation('waiting');
	if (id === 'glute-bridge') {
		if (
			l.knee > 128 ||
			k.y > h.y - 0.12 * scale ||
			Math.abs(s.y - a.y) > 0.48 * scale ||
			(s.x - h.x) * (a.x - h.x) >= 0
		)
			return waiting;
		const lift = (Math.min(s.y, a.y) - h.y) / scale;
		if (lift > 0.26 && bend(s, h, k) > 146)
			return observation('bridge', (bend(s, h, k) - 130) / 40);
		return Math.abs(h.y - a.y) < 0.23 * scale && Math.abs(l.up) < 0.32
			? observation('lying', 1)
			: waiting;
	}
	const legs = sides.map(limb);
	if (legs.some((v) => v.scale < 2)) return observation('lost');
	if (id === 'heel-tap') {
		if (
			legs.some(
				(v) =>
					Math.abs(v.up) > 0.58 ||
					v.knee >= 133 ||
					v.h.y - v.k.y < 0.24 * v.scale ||
					Math.abs(v.a.y - v.h.y) > 0.38 * v.scale
			)
		)
			return observation('waiting', 0, true);
		const usable = (v: typeof l.w) =>
			v?.score >= 0.25 && Number.isFinite(v.score) && Number.isFinite(v.x) && Number.isFinite(v.y);
		const seen = legs.map((v) => usable(v.w) && usable(v.e));
		// Use the centered torso length: the reaching side shortens in projection.
		const gaps = legs.map((v, i) =>
			seen[i]
				? distance(v.w, v.a) /
					(anchor
						? distance(anchor.points[`${sides[i]}_shoulder`], anchor.points[`${sides[i]}_hip`])
						: v.scale)
				: Infinity
		);
		const centered =
			gaps.every((g) => g > 0.6) &&
			legs.some((v, i) => seen[i] && distance(v.w, v.h) < 0.35 * v.scale);
		if (!anchor) {
			// A still can show one isolated near-heel wrist, but not a side-bend proxy.
			const close = gaps.findIndex((g, i) => g < 0.48 && gaps[1 - i] > 0.53);
			return close >= 0
				? observation(sides[close], 1 - gaps[close])
				: centered
					? observation('neutral', 1)
					: waiting;
		}
		const ref = anchor.points;
		const axis = Math.sign(ref.left_hip.x - ref.left_shoulder.x);
		const unit = distance(ref.left_hip, ref.left_shoulder);
		// Signed travel relative to a second landmark cancels camera translation.
		const travel = (joint: string, base: string, start = ref) =>
			(axis * (p[joint].x - p[base].x - (start[joint].x - start[base].x))) / unit;
		for (const [i, s] of sides.entries()) {
			const wrist = `${s}_wrist`,
				hip = `${s}_hip`,
				foot = `${s}_ankle`,
				shoulder = `${s}_shoulder`;
			if (!seen[i] || !usable(ref[wrist])) continue;
			const other = sides[1 - i];
			const isolated = gaps[1 - i] > 0.53;
			// Overlapping wrists: corroborate the foreground reach with its own
			// shoulder, or the far reach with differential shoulder travel.
			const bending =
				travel(shoulder, hip) > 0.07 &&
				(ref[shoulder].y > ref[`${other}_shoulder`].y ||
					travel(shoulder, `${other}_shoulder`) > 0.06);
			if (
				gaps[i] < 0.53 &&
				(isolated || bending) &&
				travel(wrist, hip) > 0.14 &&
				travel(wrist, foot) > 0.14 &&
				travel(wrist, `${other}_shoulder`) > 0.08
			)
				return observation(s, 1 - gaps[i]);
			// Side-on proxy, not hand contact: the visible hand retracts
			// as the occluded side's shoulder independently advances over its hip.
			// A visible stationary opposite hand vetoes the proxy.
			const far = `${other}_shoulder`;
			const recent =
				heelReach?.side === s && f.timestamp - heelReach.frame.timestamp < 1.5
					? heelReach.frame.points
					: undefined;
			const reversed =
				recent && travel(wrist, foot, recent) < -0.2 && travel(wrist, hip, recent) < -0.14;
			// With the arms superimposed, both estimates can follow the same hand.
			// Require a confirmed reversal and a shoulder switch beyond center.
			const advance = travel(far, `${other}_hip`);
			const shift = travel(far, shoulder);
			const overlap =
				reversed &&
				seen[1 - i] &&
				distance(legs[i].w, legs[1 - i].w) < 0.15 * unit &&
				advance > 0.15 &&
				travel(far, shoulder, recent) > 0.08 &&
				usable(recent[`${other}_wrist`]) &&
				travel(`${other}_wrist`, foot, recent) < -0.15;
			const retracted =
				travel(wrist, foot) < -0.15 &&
				(travel(wrist, hip) < -0.1 || (advance > 0.2 && travel(wrist, shoulder) < -0.2));
			if (
				(!usable(legs[1 - i].w) || overlap) &&
				distance(legs[i].a, legs[1 - i].a) < 0.3 * unit &&
				(reversed || retracted) &&
				travel(far, foot) > 0.06 &&
				((advance > 0.08 && shift > 0.11) ||
					(reversed && advance > 0.05 && shift > 0.05 && travel(far, shoulder, recent) > 0.25))
			)
				return { ...observation(other, 0.5), proxy: 'lateral-bend' as const };
		}
		return centered ? observation('neutral', 1) : waiting;
	}
	if (alternating(id)) {
		if (legs.some((v) => Math.abs(v.up) > 0.58))
			return observation('waiting', 0, id === 'bicycle-crunch');
		const tabletop = (v: typeof l) =>
			v.k.y < v.h.y - 0.35 * v.scale && v.knee < 125 && v.a.y < v.h.y - 0.18 * v.scale;
		const armsUp = (v: typeof l) =>
			v.s.y - v.w.y > 0.48 * v.scale && Math.abs(v.s.x - v.w.x) < 0.6 * v.scale;
		if (id === 'bicycle-crunch') {
			const handAtHead = (v: typeof l) =>
				v.w?.score >= 0.25 && distance(v.w, v.s) < Math.min(0.9 * v.scale, distance(v.w, v.h));
			if (!legs.some(handAtHead)) return observation('waiting', 0, true);
			for (const [i, v] of legs.entries()) {
				const other = legs[1 - i];
				if (
					!tabletop(v) ||
					other.knee < 125 ||
					other.knee - v.knee < 45 ||
					(other.a.x - other.h.x) * other.direction < 0.8 * other.scale ||
					other.a.y > other.h.y + 0.15 * other.scale ||
					!handAtHead(other) ||
					!(other.e?.score >= 0.25) ||
					!((other.e.x - other.s.x) * other.direction > 0.15 * other.scale)
				)
					continue;
				const reach = 1 - distance(other.e, v.k) / v.scale;
				if (reach <= 0.38 || !Number.isFinite(reach)) continue;
				if (
					anchor &&
					bend(
						anchor.points[`${sides[i]}_hip`],
						anchor.points[`${sides[i]}_knee`],
						anchor.points[`${sides[i]}_ankle`]
					) >= 125
				) {
					// Knees can pedal under two stationary elbows. When an arm is
					// visible at both extremes, check its travel relative to the hip.
					const travel = legs.flatMap((leg, j) => {
						const start = anchor.points;
						const e = start[`${sides[j]}_elbow`],
							h = start[`${sides[j]}_hip`];
						if (!(leg.e?.score >= 0.25 && e?.score >= 0.25)) return [];
						const unit = distance(start[`${sides[j]}_shoulder`], h);
						const delta = (leg.e.x - leg.h.x) / leg.scale - (e.x - h.x) / unit;
						return [delta * leg.direction * (i === j ? -1 : 1)];
					});
					// If the idle arms are occluded at both ends, corroborate the
					// switch with the crossing shoulder moving past the tucked side.
					const twist = (frame: PoseFrame) => {
						const sh = sides.map((s) => frame.points[`${s}_shoulder`]);
						const hip = frame.points[`${sides[i]}_hip`];
						return ((sh[1 - i].x - sh[i].x) * v.direction) / distance(sh[i], hip);
					};
					if (travel.length ? !travel.some((x) => x > 0.1) : twist(f) - twist(anchor) < 0.1)
						continue;
				}
				return observation(sides[i], reach);
			}
			// The far hand can disappear behind the head at center. A visible
			// lowered hand still vetoes neutral, and twists require the crossing arm.
			return legs.every((v) => tabletop(v) && (!(v.w?.score >= 0.25) || handAtHead(v)))
				? observation('neutral', 1)
				: waiting;
		}
		const evidence = legs.map((v, i) => {
			const other = legs[1 - i];
			// In an oblique view the far leg can look bent even at extension.
			// Require both joints to drop and separate from the tabletop leg.
			const projected =
				Math.abs(v.s.x - other.s.x) > 0.15 * v.scale &&
				other.a.y > other.h.y - 0.35 * other.scale &&
				other.a.y - v.a.y > 0.2 * v.scale &&
				other.k.y - v.k.y > 0.15 * v.scale &&
				(other.k.x - other.h.x - (v.k.x - v.h.x)) * other.direction > 0.4 * v.scale;
			return tabletop(v) &&
				(other.knee > 135 || projected) &&
				(other.a.x - other.h.x) * other.direction > 0.72 * other.scale &&
				other.a.y < other.h.y + 0.25 * other.scale &&
				armsUp(other) &&
				Math.abs(v.s.y - v.w.y) < 0.7 * v.scale
				? ((v.s.x - v.w.x) * v.direction) / v.scale
				: 0;
		});
		const threshold = 0.55;
		for (const [i, value] of evidence.entries())
			if (value > threshold && evidence[1 - i] < threshold) return observation(sides[i], value);
		if (legs.every((v) => tabletop(v) && armsUp(v))) return observation('neutral', 1);
		return waiting;
	}
	if (legs.some((v) => v.up < 0.58)) return waiting;
	const tall = legs.every((v) => v.knee > 151 && v.a.y > v.h.y + 0.65 * v.scale);
	const feet = Math.abs(legs[0].a.x - legs[1].a.x) / scale;
	if (id === 'forward-lunge' || id === 'reverse-lunge') {
		const steps = legs.map((v, i) => {
			const start = anchor?.points[`${sides[i]}_ankle`] ?? v.a;
			return { x: (v.a.x - start.x) / scale, y: (v.a.y - start.y) / scale };
		});
		const travel = steps.map((step) => Math.hypot(step.x, step.y));
		if (tall && feet < 0.75) {
			// One foot can already be stepping away in depth while both legs are straight.
			if (Math.max(...travel) > 0.2)
				return observation('waiting', 0, Math.min(...travel) > 0.2 && Math.max(...travel) > 0.42);
			return observation('standing', 1);
		}
		if (!anchor) return waiting;
		// The rear shin angles toward the front foot. Infer facing from both shins
		// rather than assuming the athlete faces image-right (or using optional depth).
		const shins = legs.reduce((sum, v) => sum + (v.k.x - v.a.x) / v.scale, 0);
		const i = travel[0] > travel[1] ? 0 : 1;
		const step = steps[i];
		const stepsForward = step.x * shins > 0;
		const sideView =
			feet >= 0.78 &&
			legs.every((v) => v.knee <= 139 && v.knee >= 55) &&
			Math.abs(step.x) >= 0.6 &&
			Math.abs(steps[1 - i].x) <= 0.4 &&
			Math.abs(shins) >= 0.32;
		// A step toward the camera lands lower, even when the far leg crosses
		// behind the near one and horizontal shin travel is ambiguous.
		// Overlapping feet can flatten the vertical step. The rear knee then
		// projects near the ankle, well below the stationary leg's knee.
		const rearKnee =
			step.y < 0 &&
			!stepsForward &&
			Math.abs(step.x) > 0.32 &&
			Math.abs(legs[i].k.y - legs[i].a.y) < 0.15 * scale &&
			legs[i].k.y - legs[1 - i].k.y > 0.4 * scale &&
			legs[i].knee < 110;
		const oblique =
			((Math.abs(step.y) > 0.3 && travel[i] > 0.4) || rearKnee) &&
			travel[1 - i] < 0.2 &&
			legs.every(
				(v, j) => v.knee < 155 && v.h.y - anchor.points[`${sides[j]}_hip`].y > 0.4 * scale
			) &&
			Math.min(...legs.map((v) => v.knee)) < 110;
		if (!sideView && !oblique) return waiting;
		if ((oblique ? step.y > 0 : stepsForward) !== (id === 'forward-lunge')) return waiting;
		return observation('split', 1 - Math.abs(legs[i].knee - 90) / 75);
	}
	const bent = legs.every((v) => v.knee < 145 && v.a.y > v.h.y + 0.17 * v.scale);
	const kneeDepth = Math.min(...legs.map((v) => 1 - Math.abs(v.knee - 90) / 75));
	const soft = legs.every((v) => v.knee > 133 && v.a.y > v.h.y + 0.65 * v.scale);
	if (!anchor) {
		if (id === 'squat-jump' && bent) return observation('lowered', kneeDepth);
		return (id === 'pogo-jump' ? soft : tall) ? observation('standing', 1) : waiting;
	}
	const reference = anchor.points;
	const travel = legs.map((v, i) => {
		const side = sides[i];
		const hip = reference[`${side}_hip`];
		const unit = distance(hip, reference[`${side}_shoulder`]);
		const ankle = (reference[`${side}_ankle`].y - v.a.y) / unit;
		const toe0 = reference[`${side}_foot_index`];
		const toe = p[`${side}_foot_index`];
		// A grounded toe rules out a heel raise; ankle-only detectors lack this cue.
		const toeLift =
			toe0?.score >= 0.25 && toe?.score >= 0.25 && Number.isFinite(toe0.y - toe.y)
				? (toe0.y - toe.y) / unit
				: ankle;
		return { ankle, clearance: Math.min(ankle, toeLift), hip: (hip.y - v.h.y) / unit };
	});
	const altitude = Math.min(...travel.map((t) => t.clearance));
	const grounded = travel.every((t) => Math.abs(t.ankle) < 0.075);
	const hipRise = travel.every((t) => t.hip > t.ankle * 0.4);
	const depth = Math.min(...travel.map((t) => -t.hip));
	if (id === 'pogo-jump') {
		if (!soft || depth > 0.25 || travel.some((t) => t.ankle > 0.45))
			return observation('waiting', 0, true);
		// Ankle estimates can lag behind the pelvis on short hops. Require
		// corroborating body rise and both feet clear for the lower threshold.
		const smallHop = altitude > 0.035 && travel.every((t) => t.hip > 0.18);
		if ((altitude > 0.07 && hipRise) || smallHop) return observation('hop', altitude / 0.2);
		return travel.every((t) => Math.abs(t.ankle) < 0.055) ? observation('standing', 1) : waiting;
	} else {
		const crouchReference = sides.every(
			(s) => bend(reference[`${s}_hip`], reference[`${s}_knee`], reference[`${s}_ankle`]) < 145
		);
		// From a crouch, the hips rise both with takeoff and with leg extension.
		const extended = !crouchReference || travel.every((t) => t.hip > t.ankle + 0.12);
		if (altitude > 0.1 && hipRise && extended && legs.every((v) => v.knee > 133))
			return observation('jump', altitude / 0.52);
		// From the front, knees may travel toward the camera without a visible 2D bend.
		if (grounded && (depth > 0.23 || (bent && (crouchReference || depth > 0.11))))
			return observation('lowered', crouchReference ? kneeDepth : (depth - 0.1) / 0.4);
		if (grounded && landing) return observation('standing', 1);
	}
	return grounded && tall ? observation('standing', 1) : waiting;
}
