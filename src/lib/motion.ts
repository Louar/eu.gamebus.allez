import {
	alternating,
	burpeeFlight,
	compoundCycles,
	compoundIds,
	compoundPosture,
	endOnBug,
	isCompound
} from './compound-motion.ts';
import { compoundShape } from './compound-demo.ts';
import { angle, dist } from './pose-geometry.ts';
import { GentleTracker, gentleIds, isGentle, gentlePosture } from './gentle-motion.ts';
import { gentleDemo } from './gentle-demo.ts';
export { gentleIds };

/** Source pixels: origin top left, +x right, +y down, square pixels. Names
 * refer to the subject's anatomy, never the mirrored preview. Optional z is
 * provider-specific (MediaPipe: hip-relative depth in image-width pixels).
 * Times are monotonic seconds. Detector confidence is not calibrated across models. */
export interface Keypoint {
	x: number;
	y: number;
	score: number;
	z?: number;
}
export interface PoseFrame {
	timestamp: number;
	width: number;
	height: number;
	provider: string;
	points: Record<string, Keypoint>;
	missing: boolean;
}
export interface LandmarkDetector {
	estimate(frame: ImageBitmap, timestamp: number): Promise<PoseFrame>;
	dispose(): Promise<void>;
}
export const exercises = [
	'push-up',
	'squat',
	'jumping-jack',
	'front-jack',
	'sit-up',
	'squat-hold',
	'burpee',
	'plank',
	...compoundIds,
	...gentleIds
] as const;
export type ExerciseId = (typeof exercises)[number];
export const staticExercise = (id: ExerciseId) => id === 'plank' || id === 'squat-hold';
export interface TrackingUpdate {
	phase: string;
	/** This frame supports a lateral bend, not direct observation of the far hand. */
	proxy?: 'lateral-bend';
	status: 'tracking' | 'waiting' | 'lost';
	rep: boolean;
	/** Increment since previous valid observation, not a cumulative counter. */
	held: number;
	continuous: number;
}
export interface ExerciseTracker {
	/** Mean form score (0-100) since reset, or null until a rep or hold interval is earned. */
	readonly roundQuality: number | null;
	/** Discard in-flight movement or hold continuity without starting a new round. */
	breakContinuity(): void;
	reset(id: ExerciseId): void;
	update(frame: PoseFrame): TrackingUpdate;
}

const sides = ['left', 'right'] as const;
const joints = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] as const;
const legAndTorsoJoints = joints.filter((j) => j !== 'elbow' && j !== 'wrist');
export const bones: [string, string][] = [
	['left_shoulder', 'right_shoulder'],
	['left_hip', 'right_hip']
];
for (const s of sides) bones.push([`${s}_ankle`, `${s}_heel`], [`${s}_heel`, `${s}_foot_index`]);
for (const s of sides)
	for (const [a, b] of [
		[0, 1],
		[1, 2],
		[0, 3],
		[3, 4],
		[4, 5]
	])
		bones.push([`${s}_${joints[a]}`, `${s}_${joints[b]}`]);

const cycles = {
	...compoundCycles,
	'push-up': ['support', 'lowered', 'support'],
	squat: ['standing', 'lowered', 'standing'],
	'jumping-jack': ['closed', 'open', 'closed'],
	'front-jack': ['closed', 'forward', 'closed'],
	'sit-up': ['lying', 'seated', 'lying'],
	'squat-hold': ['lowered'],
	plank: ['plank'],
	burpee: ['standing', 'support', 'lowered', 'support', 'tuck', 'jump', 'standing']
} as const;
type Phase = (typeof cycles)[keyof typeof cycles][number] | 'waiting' | 'lost';

const usable = (q?: Keypoint) =>
	q && Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.score) && q.score >= 0.25;

function trackedSide(id: ExerciseId, f: PoseFrame) {
	if (f.missing || !(f.width > 0 && f.height > 0)) return;
	const p = f.points;
	const jack = id === 'front-jack' || id === 'jumping-jack';
	if (id === 'bicycle-crunch') {
		if (sides.some((s) => legAndTorsoJoints.some((j) => !usable(p[`${s}_${j}`])))) return;
		// A visible hand at the head can maintain tracking between twists; only a
		// visible crossing elbow can establish an active side in compoundPosture.
		return sides.find((s) => usable(p[`${s}_wrist`]));
	}
	if (id === 'heel-tap') {
		if (sides.some((s) => legAndTorsoJoints.some((j) => !usable(p[`${s}_${j}`])))) return;
		const arms = sides.filter((s) => ['elbow', 'wrist'].every((j) => usable(p[`${s}_${j}`])));
		return arms.length === 2 && p.right_wrist.score > p.left_wrist.score ? 'right' : arms[0];
	}
	if (id === 'dead-bug') {
		if (
			!sides.every((s) => ['shoulder', 'hip', 'wrist', 'knee'].every((j) => usable(p[`${s}_${j}`])))
		)
			return;
		return endOnBug(f) || sides.every((s) => usable(p[`${s}_ankle`])) ? 'left' : undefined;
	}
	const needsArms = jack || id === 'push-up' || id === 'burpee' || id === 'plank';
	const needed = needsArms ? joints : legAndTorsoJoints;
	const visible = sides.filter((s) => needed.every((j) => usable(p[`${s}_${j}`])));
	if (
		f.provider === 'mediapipe' &&
		id === 'jumping-jack' &&
		visible.length === 1 &&
		sides.every((s) => legAndTorsoJoints.every((j) => usable(p[`${s}_${j}`]))) &&
		profileJack(f, visible[0])
	)
		return visible[0];
	// Overhead hands can leave the frame during the upright part of a burpee.
	if (id === 'burpee' && !visible.length)
		return sides.find((s) => {
			if (!legAndTorsoJoints.every((j) => usable(p[`${s}_${j}`]))) return false;
			const shoulder = p[`${s}_shoulder`],
				hip = p[`${s}_hip`];
			return hip.y - shoulder.y > 0.72 * dist(hip, shoulder);
		});
	if (
		!visible.length ||
		((jack || (isCompound(id) && id !== 'glute-bridge')) && visible.length !== 2)
	)
		return;
	const quality = (s: string) => Math.min(...needed.map((j) => p[`${s}_${j}`].score));
	return visible.length === 2 && quality('right') > quality('left') ? 'right' : visible[0];
}

function profileJack(f: PoseFrame, side: (typeof sides)[number]) {
	const p = f.points;
	return (
		Math.abs(p.left_shoulder.x - p.right_shoulder.x) <
		0.24 * dist(p[`${side}_shoulder`], p[`${side}_hip`])
	);
}

// Looking down the mat, the legs disappear behind the torso. Require both
// arms to agree and a descent over the same pair of planted hands.
function frontalPress(f: PoseFrame, anchor?: PoseFrame): Phase | undefined {
	if (f.missing || !(f.width > 0 && f.height > 0)) return;
	const p = f.points;
	if (
		!sides.every((s) => ['shoulder', 'elbow', 'wrist', 'hip'].every((j) => usable(p[`${s}_${j}`])))
	)
		return;
	const span = dist(p.left_shoulder, p.right_shoulder);
	if (
		span < 8 ||
		Math.abs(p.left_shoulder.y - p.right_shoulder.y) > 0.25 * span ||
		Math.abs(p.left_wrist.x - p.right_wrist.x) < 1.1 * span ||
		Math.abs(p.left_wrist.y - p.right_wrist.y) > 0.2 * span ||
		!sides.every(
			(s) =>
				p[`${s}_shoulder`].y - p[`${s}_hip`].y > 0.1 * span &&
				p[`${s}_wrist`].y > p[`${s}_shoulder`].y
		)
	)
		return;
	const arms = sides.map((s) => {
		const sh = p[`${s}_shoulder`],
			el = p[`${s}_elbow`],
			w = p[`${s}_wrist`];
		return { bend: angle(sh, el, w), height: (w.y - sh.y) / span };
	});
	if (
		anchor &&
		!sides.every(
			(s) =>
				usable(anchor.points[`${s}_wrist`]) &&
				dist(p[`${s}_wrist`], anchor.points[`${s}_wrist`]) < 0.2 * span
		)
	)
		return 'lost';
	if (arms.every((v) => v.height > 0.95 && v.bend > 140)) return 'support';
	if (
		anchor &&
		arms.every((v) => v.height < 0.5 && v.bend < 110) &&
		sides.every((s) => p[`${s}_shoulder`].y - anchor.points[`${s}_shoulder`].y > 0.5 * span)
	)
		return 'lowered';
	return 'waiting';
}

/** Single-frame evidence, exposed separately for scoring sparse archive stills. */
export function posture(id: ExerciseId, f: PoseFrame, ground?: number): Phase {
	if (isGentle(id)) return gentlePosture(id, f);
	const side = trackedSide(id, f);
	return isCompound(id) && side
		? compoundPosture(id, f, side).phase
		: classify(id, f, ground, side);
}

function classify(
	id: ExerciseId,
	f: PoseFrame,
	ground: number | undefined,
	side: ReturnType<typeof trackedSide>,
	enteringBurpee = false,
	anchor?: PoseFrame
): Phase {
	if (!side) return 'lost';
	const p = f.points;
	const [s, e, w, h, k, a] = joints.map((j) => p[`${side}_${j}`]);
	const scale = dist(s, h);
	if (scale < 2) return 'lost';
	const knee = angle(h, k, a);
	const upright = (h.y - s.y) / scale > 0.72,
		floor = Math.abs(h.y - s.y) / scale < 0.63;
	const stand = upright && knee > 153 && a.y - h.y > scale * 0.66;
	const squat = h.y - s.y > scale * 0.45 && knee < 132 && a.y > h.y + scale * 0.17;
	if (id === 'front-jack' || id === 'jumping-jack') {
		const l = p.left_shoulder,
			r = p.right_shoulder;
		const feet = Math.abs(p.left_ankle.x - p.right_ankle.x) / scale;
		const breadth = Math.abs(l.x - r.x) / scale;
		const both = (predicate: (arm: Keypoint, shoulder: Keypoint) => boolean) =>
			sides.every((v) => predicate(p[`${v}_wrist`], p[`${v}_shoulder`]));
		if (!upright || knee < 135) return 'waiting';
		if (id === 'jumping-jack' && f.provider === 'mediapipe' && profileJack(f, side)) {
			// Perspective separates the ankles vertically as the legs spread.
			const gap = dist(p.left_ankle, p.right_ankle) / scale;
			if (w.y > s.y + 0.65 * scale && gap < 0.16) return 'closed';
			if (w.y < s.y - 0.5 * scale && e.y < s.y && gap > 0.22) return 'open';
			return 'waiting';
		}
		// Overhead arms contradict a front reach, even if the feet are already closing.
		if (id === 'front-jack' && both((arm, sh) => arm.y < sh.y - 0.46 * scale)) return 'open';
		if (feet < Math.max(0.52, breadth * 1.15) && both((arm, sh) => arm.y > sh.y + 0.62 * scale))
			return 'closed';
		if (feet > Math.max(0.55, breadth * 1.35)) {
			if (id === 'jumping-jack') {
				if (both((arm, sh) => arm.y < sh.y - 0.46 * scale)) return 'open';
				// With bent arms the wrists peak lower. Require both elbows out to
				// the sides and both forearms angled up, not a forward reach.
				const bentSweep = sides.every((v) => {
					const sh = p[`${v}_shoulder`],
						el = p[`${v}_elbow`],
						wr = p[`${v}_wrist`];
					const outward = Math.sign(v === 'left' ? l.x - r.x : r.x - l.x);
					return (
						(el.x - sh.x) * outward > 0.3 * scale &&
						sh.y - wr.y > 0.22 * scale &&
						el.y - wr.y > 0.28 * scale
					);
				});
				if (bentSweep) return 'open';
			}
			if (id === 'front-jack' && both((arm, sh) => Math.abs(arm.y - sh.y) < 0.3 * scale)) {
				// A straight arm projects with its elbow near the shoulder-wrist midpoint,
				// including a head-on reach where a projected elbow angle is undefined.
				if (
					sides.some((v) => {
						const sh = p[`${v}_shoulder`];
						const el = p[`${v}_elbow`];
						const wr = p[`${v}_wrist`];
						return Math.hypot(el.x - (sh.x + wr.x) / 2, el.y - (sh.y + wr.y) / 2) > 0.25 * scale;
					})
				)
					return 'waiting';
				const dx = sides.map((v) => (p[`${v}_wrist`].x - p[`${v}_shoulder`].x) / scale);
				// Oblique reaches project to the same side; head-on reaches foreshorten both arms.
				const shorter = Math.min(...dx.map(Math.abs));
				const longer = Math.max(...dx.map(Math.abs));
				if (dx[0] * dx[1] > 0 && (shorter > 0.2 || (shorter > 0.1 && shorter > 0.3 * longer)))
					return 'forward';
				if (
					breadth > 0.35 &&
					dx.every((v) => Math.abs(v) < 0.35) &&
					sides.every((v) => dist(p[`${v}_elbow`], p[`${v}_shoulder`]) < scale * 0.4)
				)
					return 'forward';
			}
		}
		return 'waiting';
	}
	if (id === 'squat' || id === 'squat-hold') {
		// A flexed knee on a lifted leg is not a two-foot squat.
		if (
			usable(p.left_ankle) &&
			usable(p.right_ankle) &&
			Math.abs(p.left_ankle.y - p.right_ankle.y) > 0.5 * scale
		)
			return 'waiting';
		return squat ? 'lowered' : stand && id === 'squat' ? 'standing' : 'waiting';
	}
	if (id === 'sit-up') {
		// A seated hip stays near ankle height, with either bent or extended legs.
		if (Math.abs(h.y - a.y) < scale * 0.65 && Math.abs(a.x - h.x) > scale * 0.35) {
			const rise = (h.y - s.y) / scale;
			const start = anchor?.points[`${side}_shoulder`],
				hip = anchor?.points[`${side}_hip`];
			if (
				start &&
				hip &&
				usable(start) &&
				usable(hip) &&
				rise > 0.37 &&
				h.y - s.y - (hip.y - start.y) > 0.18 * scale
			)
				return 'seated';
			if (Math.abs(rise) < 0.35 && (s.x - h.x) * (a.x - h.x) < 0) return 'lying';
			if (rise > 0.55) return 'seated';
		}
		return 'waiting';
	}
	if (id === 'push-up' && floor && angle(s, h, a) > 145) {
		// Looking along the mat shortens the torso and places the hands well below
		// the feet in the image. Use the projected near arm as the scale here.
		const arm = dist(s, e) + dist(e, w);
		const far = side === 'left' ? 'right' : 'left';
		const farArm = ['shoulder', 'elbow', 'wrist'].map((j) => p[`${far}_${j}`]);
		const elbow = angle(s, e, w),
			hip = angle(s, h, a);
		const farElbow = farArm.every(usable) ? angle(farArm[0], farArm[1], farArm[2]) : 0;
		// In profile the two elbows can straddle the lockout threshold.
		if (
			farElbow > 149 &&
			elbow > 145 &&
			knee > 155 &&
			hip > 155 &&
			w.y - s.y > 0.9 * arm &&
			Math.abs(w.y - a.y) < 0.6 * scale &&
			farArm[2].y - farArm[0].y > 0.8 * scale &&
			Math.abs(farArm[0].x - s.x) < 0.3 * scale
		)
			return 'support';
		// In a foreshortened descent the near knee can overlap the other leg.
		// Require a real drop over the same planted hand, even if side labels swap.
		if (
			anchor &&
			scale < 0.5 * arm &&
			knee > 95 &&
			hip > 155 &&
			elbow < 95 &&
			w.y - e.y > 0.4 * arm &&
			w.y > s.y &&
			w.y - s.y < 0.6 * arm &&
			w.y - a.y > 0.7 * arm &&
			w.y - a.y < 1.15 * arm &&
			usable(p[`${far}_ankle`]) &&
			(p[`${far}_ankle`].x - s.x) * Math.sign(h.x - s.x) > arm &&
			sides.some((v) => {
				const hand = anchor.points[`${v}_wrist`],
					shoulder = anchor.points[`${v}_shoulder`];
				return (
					usable(hand) &&
					usable(shoulder) &&
					dist(hand, w) < 0.1 * arm &&
					s.y - shoulder.y > 0.3 * arm
				);
			})
		)
			return 'lowered';
		if (
			farArm.every(usable) &&
			scale < 0.7 * arm &&
			w.y - a.y > 0.55 * arm &&
			w.y - a.y < 1.15 * arm &&
			Math.abs(a.x - h.x) > 0.45 * arm &&
			w.y - e.y > 0.35 * arm
		) {
			const broadView = Math.abs(farArm[0].x - s.x) > 0.4 * arm;
			if (hip > 148 && broadView && knee > 135 && elbow < 105 && w.y > s.y && w.y - s.y < 0.7 * arm)
				return 'lowered';
			const aligned = (knee > 120 && hip > 148) || (knee > 100 && hip > 165);
			const straight = elbow > 149 && ((broadView && knee > 120) || (knee > 150 && hip > 148));
			if (
				((broadView && aligned && elbow > 128) || straight) &&
				w.y - s.y > 0.82 * arm &&
				farArm[2].y - farArm[0].y > 0.75 * dist(farArm[0], farArm[2]) &&
				farElbow > 155
			)
				return 'support';
		}
	}
	if (id === 'burpee') {
		if (stand && ground !== undefined && ground - a.y > 0.18 * scale) return 'jump';
		if (stand) return 'standing';
		if (squat || (!upright && knee < 115 && a.y > h.y && dist(w, a) < 1.15 * scale)) return 'tuck';
		// The feet can still be travelling back as the straight arms take weight.
		// Only use this as entry, never as the required push back up.
		if (
			enteringBurpee &&
			floor &&
			h.y < s.y &&
			knee > 145 &&
			angle(s, h, a) > 145 &&
			angle(s, e, w) > 135 &&
			w.y - s.y > 0.65 * scale &&
			Math.abs(w.y - a.y) < 1.1 * scale &&
			sides.every((v) => {
				const [sh, el, wr] = ['shoulder', 'elbow', 'wrist'].map((j) => p[`${v}_${j}`]);
				return (
					usable(sh) &&
					usable(el) &&
					usable(wr) &&
					angle(sh, el, wr) > 135 &&
					wr.y > el.y &&
					el.y > sh.y
				);
			})
		)
			return 'support';
		if (
			enteringBurpee &&
			floor &&
			h.y < s.y &&
			knee > 140 &&
			w.y > s.y + 0.65 * scale &&
			Math.abs(w.x - s.x) < 0.45 * scale &&
			Math.abs(w.y - a.y) < Math.max(0.6 * scale, 0.5 * Math.abs(w.x - a.x))
		) {
			const hip = angle(s, h, a),
				elbow = angle(s, e, w);
			if (hip > 120 && elbow > 149) return 'support';
			// With the legs already straight, the loaded arm may have begun to bend.
			if (knee > 150 && hip > 150 && elbow > 135 && w.y - s.y > 0.9 * (dist(s, e) + dist(e, w)))
				return 'support';
		}
	}
	const threshold = id === 'plank' ? 145 : 135;
	if (floor && knee > threshold && angle(s, h, a) > threshold) {
		const elbow = angle(s, e, w);
		if (
			id === 'burpee' &&
			elbow < 90 &&
			w.y >= s.y &&
			w.y - s.y < 0.14 * scale &&
			w.y >= e.y &&
			Math.abs(w.y - a.y) < 0.45 * scale
		)
			return 'lowered';
		if (id === 'plank')
			return elbow > 53 &&
				elbow < 128 &&
				e.y > s.y + 0.18 * scale &&
				Math.abs(w.y - e.y) < 0.22 * scale &&
				Math.abs(e.y - a.y) < 0.65 * scale
				? 'plank'
				: 'waiting';
		const floorTolerance = id === 'burpee' && elbow > 155 && knee > 150 ? 0.95 : 0.85;
		if (w.y > s.y + 0.14 * scale && Math.abs(w.y - a.y) < floorTolerance * scale) {
			if (elbow > 149) return 'support';
			if (elbow < 123 && w.y > e.y + 0.19 * scale) return 'lowered';
			// Chest-to-floor burpees can fold the forearm nearly level with the mat.
			if (id === 'burpee' && elbow < 100 && w.y > e.y && w.y - s.y < 0.3 * scale) return 'lowered';
		}
	}
	return 'waiting';
}

// Projected range-of-motion heuristics, not a clinical assessment. Saturate at the
// target so deeper bends and higher jumps are not rewarded without limit.
function phaseQuality(id: ExerciseId, phase: Phase, f: PoseFrame, side: (typeof sides)[number]) {
	const p = f.points;
	const [s, e, w, h, k, a] = joints.map((j) => p[`${side}_${j}`]);
	const scale = dist(s, h);
	const ramp = (value: number, edge: number, target: number) =>
		100 * Math.max(0, Math.min(1, (value - edge) / (target - edge)));
	switch (phase) {
		case 'standing':
			return ramp(angle(h, k, a), 153, 175);
		case 'tuck':
		case 'lowered':
			return phase === 'tuck' || id.startsWith('squat')
				? ramp(angle(h, k, a), 132, 90)
				: ramp(angle(s, e, w), 123, 90);
		case 'support':
			return ramp(angle(s, e, w), 149, 175);
		case 'plank':
			return Math.min(ramp(angle(s, h, a), 145, 175), ramp(angle(h, k, a), 145, 175));
		case 'lying':
			return ramp(Math.abs(h.y - s.y) / scale, 0.63, 0.1);
		case 'seated':
			return 5 + 0.95 * ramp((h.y - s.y) / scale, 0.45, 0.95);
		case 'open':
			if (id === 'jumping-jack' && f.provider === 'mediapipe' && profileJack(f, side))
				return ramp(dist(p.left_ankle, p.right_ankle) / scale, 0.22, 0.36);
			return ramp(Math.abs(p.left_ankle.x - p.right_ankle.x) / scale, 0.55, 2);
		case 'forward': {
			const spread = ramp(Math.abs(p.left_ankle.x - p.right_ankle.x) / scale, 0.55, 2);
			const heightError = Math.max(
				...sides.map((v) => Math.abs(p[`${v}_wrist`].y - p[`${v}_shoulder`].y) / scale)
			);
			return (spread + ramp(heightError, 0.3, 0.05)) / 2;
		}
		default:
			return 0;
	}
}

export class Tracker implements ExerciseTracker {
	private gentle = new GentleTracker();
	private id: ExerciseId;
	private index = 0;
	private last = NaN;
	private provider = '';
	private candidate: Phase = 'waiting';
	private samples = 0;
	private continuous = 0;
	private anchor?: PoseFrame;
	private initialCrouch?: PoseFrame;
	private heelReach?: { frame: PoseFrame; side: 'left' | 'right' };
	private firstSide?: 'left' | 'right';
	private bicycleTwistedStart = false;
	private lastTuck = -Infinity;
	private pogoTakeoff = -Infinity;
	private burpeeTakeoff = -Infinity;
	private phasePeaks: number[] = [];
	private qualitySum = 0;
	private qualityWeight = 0;
	get roundQuality() {
		return this.qualityWeight ? Math.round(this.qualitySum / this.qualityWeight) : null;
	}
	constructor(id: ExerciseId = 'squat') {
		this.id = id;
	}
	reset(id: ExerciseId) {
		this.id = id;
		this.qualitySum = this.qualityWeight = 0;
		this.breakContinuity();
	}
	breakContinuity() {
		this.phasePeaks = [];
		this.index = 0;
		this.last = NaN;
		this.provider = '';
		this.candidate = 'waiting';
		this.samples = 0;
		this.continuous = 0;
		this.anchor = undefined;
		this.initialCrouch = undefined;
		this.heelReach = undefined;
		this.firstSide = undefined;
		this.bicycleTwistedStart = false;
		this.lastTuck = -Infinity;
		this.pogoTakeoff = -Infinity;
		this.burpeeTakeoff = -Infinity;
		this.gentle = new GentleTracker();
	}
	update(f: PoseFrame): TrackingUpdate {
		let dt = f.timestamp - this.last;
		if (!Number.isFinite(f.timestamp) || dt <= 0)
			return {
				phase: 'waiting',
				status: 'waiting',
				held: 0,
				continuous: this.continuous,
				rep: false
			};
		if (f.provider !== this.provider || dt > 0.35) {
			this.breakContinuity();
			dt = 0;
		}
		if (isGentle(this.id)) {
			const { score, ...update } = this.gentle.update(this.id, f);
			if (update.status === 'lost') this.breakContinuity();
			this.last = f.timestamp;
			this.provider = f.provider;
			if (score !== undefined) {
				this.qualitySum += score;
				this.qualityWeight++;
			}
			return update;
		}
		const press =
			this.id === 'push-up' && f.provider === 'mediapipe'
				? frontalPress(f, this.anchor)
				: undefined;
		const side = press ? 'left' : trackedSide(this.id, f);
		const observation =
			side && isCompound(this.id)
				? compoundPosture(
						this.id,
						f,
						side,
						this.anchor ?? this.initialCrouch,
						this.index === 3,
						this.heelReach
					)
				: side && this.id === 'burpee' && this.anchor
					? burpeeFlight(f, side, this.anchor, this.index === cycles.burpee.length - 1)
					: undefined;
		const phase =
			press ??
			observation?.phase ??
			classify(this.id, f, undefined, side, this.index === 1, this.anchor);
		if (!side || phase === 'lost') {
			// Freeze one incomplete limb sample, not a missing pose. Keep the last
			// good timestamp so repeated losses cannot extend the grace period.
			if (
				!side &&
				!f.missing &&
				f.width > 0 &&
				f.height > 0 &&
				this.index > 0 &&
				(this.id.endsWith('lunge') ||
					this.id === 'dead-bug' ||
					this.id === 'burpee' ||
					(this.id === 'push-up' && this.index === 1)) &&
				dt <= 0.15 &&
				this.candidate !== 'lost' &&
				sides.every(
					(s) =>
						usable(f.points[`${s}_hip`]) &&
						(this.id === 'push-up'
							? usable(f.points[`${s}_wrist`]) && usable(f.points[`${s}_ankle`])
							: usable(f.points[`${s}_shoulder`]))
				)
			) {
				this.candidate = 'lost';
				this.samples = 0;
				return { phase: 'waiting', status: 'waiting', rep: false, held: 0, continuous: 0 };
			}
			this.breakContinuity();
			this.last = f.timestamp;
			return { phase, status: 'lost', rep: false, held: 0, continuous: 0 };
		}
		this.last = f.timestamp;
		this.provider = f.provider;
		this.samples = this.candidate === phase ? this.samples + 1 : 1;
		this.candidate = phase;
		if (
			this.id === 'heel-tap' &&
			this.anchor &&
			this.samples >= 2 &&
			!observation?.proxy &&
			(phase === 'left' || phase === 'right')
		)
			this.heelReach = { frame: f, side: phase };
		const quality = () => observation?.quality ?? phaseQuality(this.id, phase, f, side);
		let sequence: readonly string[] = cycles[this.id];
		if (
			observation?.invalidate ||
			(this.id === 'front-jack' && phase === 'open') ||
			(this.id === 'pogo-jump' && this.index === 2 && f.timestamp - this.pogoTakeoff > 0.6) ||
			(this.id === 'squat-jump' &&
				this.index === 2 &&
				f.timestamp - this.lastTuck > 0.8 &&
				phase !== 'lowered')
		) {
			this.index = 0;
			this.phasePeaks = [];
			if (this.id.endsWith('lunge') || this.id === 'heel-tap') this.anchor = undefined;
			if (this.id === 'heel-tap') this.heelReach = undefined;
			if (this.id === 'bicycle-crunch') {
				this.bicycleTwistedStart = false;
				this.anchor = undefined;
			}
		}
		if (this.id === 'squat-jump') {
			if (phase === 'lowered') {
				this.lastTuck = f.timestamp;
				if (this.index === 0) {
					// Confirm the second crouch against the first frame's floor, not itself.
					if (this.initialCrouch && this.samples >= 2) {
						this.anchor = this.initialCrouch;
						this.initialCrouch = undefined;
						this.index = 1;
					} else this.initialCrouch = f;
				}
			} else this.initialCrouch = undefined;
		}
		if (alternating(this.id)) {
			if (
				this.id === 'bicycle-crunch' &&
				this.index === 0 &&
				(phase === 'left' || phase === 'right')
			) {
				// No credit for the initial twist. Require the opposite side and a
				// confirmed return to this twist, not just a release to neutral.
				this.firstSide = phase;
				this.bicycleTwistedStart = true;
				this.anchor = f;
				this.index = 2;
				this.phasePeaks = [0, quality()];
			}
			if (this.index === 1 && this.samples >= 2 && (phase === 'left' || phase === 'right'))
				this.firstSide = phase;
			if (this.firstSide === 'right')
				sequence = sequence.map((p) => (p === 'left' ? 'right' : p === 'right' ? 'left' : p));
			if (this.bicycleTwistedStart && this.firstSide)
				sequence = [...sequence.slice(0, -1), this.firstSide];
		}
		if (this.id === 'burpee' && sequence[this.index] === 'jump') {
			if (phase === 'tuck') this.lastTuck = f.timestamp;
			if (f.timestamp - this.lastTuck > 0.75) {
				this.index = 1;
				this.phasePeaks = [];
			}
		}
		if (this.id === 'burpee') {
			// Neither an unfinished press nor an unobserved landing carries into the next attempt.
			const leftFloor =
				((this.index === 2 || this.index === 3) && phase === 'tuck' && this.samples >= 2) ||
				(this.index >= 2 && this.index <= 4 && (phase === 'jump' || phase === 'standing'));
			const missedLanding =
				this.index === sequence.length - 1 && f.timestamp - this.burpeeTakeoff > 1;
			if (leftFloor || missedLanding) {
				this.index = 1;
				this.phasePeaks = [];
			}
		}
		let rep = false,
			held = 0;
		// A cyclist or heel tapper can flow directly from the second side back to
		// the lead side; this ends one pair and also starts the next.
		const crouchLanding = this.id === 'squat-jump' && this.index === 3 && phase === 'lowered';
		const crossing =
			crouchLanding ||
			((this.id === 'bicycle-crunch' || this.id === 'heel-tap') &&
				this.index === sequence.length - 1 &&
				phase === this.firstSide);
		if (sequence.length === 1) {
			// One ambiguous posture freezes the streak; both adjacent intervals
			// are excluded. A second mismatch or any missing observation breaks it.
			if (phase === sequence[0] && this.samples >= 2) {
				held = dt;
				this.continuous += dt;
				this.qualitySum += dt * phaseQuality(this.id, phase, f, side);
				this.qualityWeight += dt;
			}
			if (phase !== sequence[0] && this.samples >= 2) this.continuous = 0;
		} else if (
			(this.samples >= 2 ||
				// A fast burpee can pass through arm extension or grounded landing in one sample.
				(this.id === 'burpee' &&
					(phase === 'support' ||
						phase === 'tuck' ||
						(phase === 'standing' && observation && this.index === sequence.length - 1))) ||
				(this.id === 'dead-bug' && this.index === 2 && phase === 'neutral') ||
				(this.id === 'front-jack' && phase === 'forward') ||
				(observation && (phase === 'hop' || phase === 'jump')) ||
				(this.id === 'pogo-jump' && this.index === 2 && phase === 'standing')) &&
			(phase === sequence[this.index] || crossing)
		) {
			this.phasePeaks[this.index] = quality();
			if (this.id === 'bicycle-crunch') this.anchor = phase === 'neutral' ? undefined : f;
			if (this.id === 'heel-tap' && this.index === 0) this.anchor = f;
			if (phase === 'hop') this.pogoTakeoff = f.timestamp;
			if (this.id === 'burpee' && phase === 'jump') this.burpeeTakeoff = f.timestamp;
			if (observation && phase === 'standing' && (this.index === 0 || this.id.endsWith('lunge')))
				this.anchor = f;
			if (phase === 'tuck') this.lastTuck = f.timestamp;
			if (this.id === 'burpee' && this.index === 0) this.anchor = f;
			if (this.id === 'push-up' && phase === 'support') this.anchor = f;
			if (this.id === 'sit-up' && phase === 'lying') this.anchor = f;
			if (++this.index === sequence.length) {
				rep = true;
				this.bicycleTwistedStart = false;
				// Depth and jump width come from the active phase, not the return to rest.
				const peaks = this.phasePeaks;
				let score = peaks[1];
				if (this.id === 'burpee')
					score = peaks.slice(1).reduce((sum, q) => sum + q, 0) / (sequence.length - 1);
				else if (alternating(this.id)) score = (peaks[1] + peaks[sequence.length - 2]) / 2;
				// A high jump or flat starting position cannot offset a shallow rep.
				else if (this.id === 'squat-jump') score = Math.min(peaks[1], (peaks[1] + peaks[2]) / 2);
				else if (this.id === 'sit-up') score = Math.min(peaks[1], (peaks[0] + peaks[1]) / 2);
				this.qualitySum += score;
				this.qualityWeight++;
				this.phasePeaks = crossing ? [0, quality()] : [peaks[this.index - 1]];
				this.index = crossing ? 2 : 1;
			}
		} else if (this.index > 0 && this.samples >= 2 && phase === sequence[this.index - 1]) {
			// The phase is recognized before the athlete reaches its deepest or widest point.
			const i = this.index - 1;
			this.phasePeaks[i] = Math.max(this.phasePeaks[i] ?? 0, quality());
		} else if (
			this.samples >= 2 &&
			phase === sequence[0] &&
			this.index > 1 &&
			sequence[this.index] !== 'jump' &&
			!alternating(this.id)
		) {
			this.index = 1;
			this.phasePeaks = [phaseQuality(this.id, phase, f, side)];
		}
		return {
			phase,
			...(observation?.proxy ? { proxy: observation.proxy } : {}),
			status:
				phase === 'waiting' ||
				(!rep && ((sequence.length > 1 && this.index <= 1) || this.samples < 2))
					? 'waiting'
					: 'tracking',
			rep,
			held,
			continuous: this.continuous
		};
	}
}

// Coordinates on a 200x200 demonstration canvas, near-side shoulder, elbow,
// wrist, hip, knee, ankle. The other side is offset for oblique/side views.
const shapes: Record<string, number[][]> = {
	standing: [
		[91, 49],
		[93, 70],
		[96, 89],
		[88, 93],
		[89, 125],
		[90, 159]
	],
	lowered: [
		[128, 120],
		[110, 138],
		[132, 154],
		[85, 130],
		[61, 142],
		[36, 154]
	],
	squat: [
		[100, 80],
		[118, 86],
		[130, 77],
		[78, 113],
		[109, 123],
		[87, 159]
	],
	support: [
		[132, 100],
		[133, 127],
		[134, 154],
		[90, 122],
		[63, 139],
		[36, 154]
	],
	plank: [
		[133, 126],
		[135, 154],
		[158, 154],
		[88, 137],
		[61, 145],
		[36, 154]
	],
	lying: [
		[49, 148],
		[57, 133],
		[52, 124],
		[93, 151],
		[111, 122],
		[141, 151]
	],
	seated: [
		[106, 110],
		[117, 121],
		[116, 112],
		[93, 151],
		[111, 122],
		[141, 151]
	],
	closed: [
		[110, 54],
		[114, 75],
		[112, 93],
		[108, 94],
		[108, 126],
		[107, 159]
	],
	open: [
		[110, 54],
		[124, 34],
		[120, 12],
		[108, 94],
		[122, 124],
		[137, 154]
	],
	forward: [
		[110, 54],
		[129, 54],
		[149, 54],
		[108, 94],
		[122, 124],
		[137, 154]
	]
};
export function demoFrames(id: ExerciseId): PoseFrame[] {
	if (isGentle(id)) return gentleDemo(id);
	const phases =
		id === 'heel-tap' || id === 'bicycle-crunch'
			? ['neutral', 'left', 'neutral', 'right', 'neutral']
			: cycles[id];
	return phases.map((phase, index) => {
		const jack = id.endsWith('jack');
		const name =
			(phase === 'lowered' && id.startsWith('squat')) || phase === 'tuck'
				? 'squat'
				: phase === 'jump'
					? 'standing'
					: phase;
		const points: PoseFrame['points'] = {};
		for (const side of sides) {
			const compound = isCompound(id) ? compoundShape(id, phase, side, shapes) : undefined;
			joints.forEach((joint, i) => {
				let [x, y] = (compound ?? shapes[name])[i];
				if (!compound && side === 'right') {
					if (phase === 'forward' && (i === 1 || i === 2)) x -= 20;
					else x = jack ? 200 - x : x - 5;
					if (!jack) y -= 2;
				}
				if (!compound && phase === 'jump') y -= 16;
				points[`${side}_${joint}`] = { x, y, score: 1 };
			});
		}
		const s = points.left_shoulder,
			h = points.left_hip;
		points.nose = {
			x: (s.x + points.right_shoulder.x) / 2 + (s.x - h.x) * 0.33,
			y: s.y + (s.y - h.y) * 0.33 - 3,
			score: 1
		};
		return {
			points,
			width: 200,
			height: 200,
			missing: false,
			provider: 'demo',
			timestamp: index * 0.1
		};
	});
}
