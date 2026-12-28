import * as m from '#lib/paraglide/messages.js';
import { duration, liveClock } from './duration';
import type { Choices, Preference } from './today';
import type { ExerciseId } from './motion';
import { isGentle, type GentleId } from './gentle-motion';
import type { Group } from './exercise-categories';
import type { Scenario } from './scenarios';

export function scenarioLabel(scenario: Scenario) {
	return {
		first: m.prototype_first,
		sample: m.prototype_sample,
		returning: m.prototype_returning,
		reached: m.prototype_reached
	}[scenario]();
}

const headings = {
	upper: m.picker_upper_body,
	lower: m.picker_lower_body,
	core: m.picker_core,
	full: m.picker_full_body,
	cardio: m.picker_cardio,
	stability: m.picker_stability,
	floor: m.picker_floor,
	standing: m.picker_standing
};
export const groupName = (group: Group) => headings[group]();

export const intensityName = {
	low: m.intensity_low,
	medium: m.intensity_medium,
	high: m.intensity_high,
	random: m.intensity_random
};

const preferenceName = {
	intensity: m.home_intensity,
	standing: m.home_standing,
	quiet: m.home_quiet,
	easy: m.home_easy,
	wall: m.home_wall_available,
	chair: m.home_chair_available,
	seconds: m.home_workout_duration,
	rest: m.setup_auto,
	excludedGroups: m.home_included_groups,
	excludedExercises: m.saved_exclusions
};

export function preferenceSummary(keys: Preference[], values: Partial<Choices>) {
	return keys
		.map((key) => {
			const label = preferenceName[key]();
			const value = values[key];
			if (typeof value === 'string') return `${label}: ${intensityName[value]()}`;
			if (typeof value === 'number') return `${label}: ${duration(value)}`;
			if (value === false) return m.preference_off({ label });
			return label;
		})
		.join(', ');
}

const names = {
	'march-in-place': m.exercise_march_in_place,
	'side-steps': m.exercise_side_steps,
	'heel-raises': m.exercise_heel_raises,
	'alternating-knee-raises': m.exercise_alternating_knee_raises,
	'step-touches': m.exercise_step_touches,
	'standing-heel-curls': m.exercise_standing_heel_curls,
	'standing-side-leg-raises': m.exercise_standing_side_leg_raises,
	'shoulder-rolls': m.exercise_shoulder_rolls,
	'arm-circles': m.exercise_arm_circles,
	'wall-push-up': m.exercise_wall_push_up,
	'sit-to-stand': m.exercise_sit_to_stand,
	'seated-marching': m.exercise_seated_marching,
	'standing-reaches': m.exercise_standing_reaches,
	'standing-side-bends': m.exercise_standing_side_bends,
	'alternating-toe-taps': m.exercise_alternating_toe_taps,
	'bicycle-crunch': m.exercise_bicycle_crunch,
	'heel-tap': m.exercise_heel_tap,
	'forward-lunge': m.exercise_forward_lunge,
	'reverse-lunge': m.exercise_reverse_lunge,
	'glute-bridge': m.exercise_glute_bridge,
	'pogo-jump': m.exercise_pogo_jump,
	'squat-jump': m.exercise_squat_jump,
	'dead-bug': m.exercise_dead_bug,
	'push-up': m.exercise_push_up,
	squat: m.exercise_squat,
	'jumping-jack': m.exercise_jumping_jack,
	'front-jack': m.exercise_front_jack,
	'sit-up': m.exercise_sit_up,
	'squat-hold': m.exercise_squat_hold,
	burpee: m.exercise_burpee,
	plank: m.exercise_plank
};
const waits = {
	'march-in-place': m.wait_march_in_place,
	'side-steps': m.wait_side_steps,
	'heel-raises': m.wait_heel_raises,
	'alternating-knee-raises': m.wait_alternating_knee_raises,
	'step-touches': m.wait_step_touches,
	'standing-heel-curls': m.wait_standing_heel_curls,
	'standing-side-leg-raises': m.wait_standing_side_leg_raises,
	'shoulder-rolls': m.wait_shoulder_rolls,
	'arm-circles': m.wait_arm_circles,
	'wall-push-up': m.wait_wall_push_up,
	'sit-to-stand': m.wait_sit_to_stand,
	'seated-marching': m.wait_seated_marching,
	'standing-reaches': m.wait_standing_reaches,
	'standing-side-bends': m.wait_standing_side_bends,
	'alternating-toe-taps': m.wait_alternating_toe_taps,
	'bicycle-crunch': m.wait_bicycle_crunch,
	'heel-tap': m.wait_heel_tap,
	'forward-lunge': m.wait_forward_lunge,
	'reverse-lunge': m.wait_reverse_lunge,
	'glute-bridge': m.wait_glute_bridge,
	'pogo-jump': m.wait_pogo_jump,
	'squat-jump': m.wait_squat_jump,
	'dead-bug': m.wait_dead_bug,
	'push-up': m.wait_push_up,
	squat: m.wait_squat,
	'jumping-jack': m.wait_jumping_jack,
	'front-jack': m.wait_front_jack,
	'sit-up': m.wait_sit_up,
	'squat-hold': m.wait_squat_hold,
	burpee: m.wait_burpee,
	plank: m.wait_plank
};
const phases: Record<string, () => string> = {
	neutral: m.phase_neutral,
	left: m.phase_left,
	right: m.phase_right,
	split: m.phase_split,
	bridge: m.phase_bridge,
	hop: m.phase_hop,
	standing: m.phase_standing,
	lowered: m.phase_lowered,
	closed: m.phase_closed,
	open: m.phase_open,
	forward: m.phase_forward,
	support: m.phase_support,
	lying: m.phase_lying,
	seated: m.phase_seated,
	tuck: m.phase_tuck,
	jump: m.phase_jump,
	plank: m.phase_plank
};
export const name = (id: ExerciseId) => names[id]();
export const movementCue: Record<ExerciseId, () => string> = {
	'march-in-place': m.cue_march,
	'side-steps': m.cue_side_steps,
	'heel-raises': m.cue_heel_raises,
	'alternating-knee-raises': m.cue_knees,
	'step-touches': m.cue_touches,
	'standing-heel-curls': m.cue_curls,
	'standing-side-leg-raises': m.cue_side_leg,
	'shoulder-rolls': m.cue_shoulders,
	'arm-circles': m.cue_circles,
	'wall-push-up': m.cue_wall,
	'sit-to-stand': m.cue_chair,
	'seated-marching': m.cue_seated,
	'standing-reaches': m.cue_reaches,
	'standing-side-bends': m.cue_bends,
	'alternating-toe-taps': m.cue_taps,
	'bicycle-crunch': m.cue_bicycle,
	'heel-tap': m.cue_heel_tap,
	'forward-lunge': m.cue_lunge,
	'reverse-lunge': m.cue_reverse,
	'glute-bridge': m.cue_bridge,
	'pogo-jump': m.cue_pogo,
	'squat-jump': m.cue_squat_jump,
	'dead-bug': m.cue_dead_bug,
	'push-up': m.cue_push_up,
	squat: m.cue_squat,
	'jumping-jack': m.cue_jumping_jack,
	'front-jack': m.cue_front_jack,
	'sit-up': m.cue_sit_up,
	'squat-hold': m.cue_squat_hold,
	burpee: m.cue_burpee,
	plank: m.cue_plank
};
const framing: Record<GentleId, () => string> = {
	'march-in-place': m.tip_gentle_front,
	'side-steps': m.tip_gentle_front,
	'heel-raises': m.tip_gentle_feet,
	'alternating-knee-raises': m.tip_gentle_front,
	'step-touches': m.tip_gentle_front,
	'standing-heel-curls': m.tip_gentle_side,
	'standing-side-leg-raises': m.tip_gentle_front,
	'shoulder-rolls': m.tip_gentle_roll,
	'arm-circles': m.tip_gentle_angle,
	'wall-push-up': m.tip_gentle_side,
	'sit-to-stand': m.tip_gentle_side,
	'seated-marching': m.tip_gentle_angle,
	'standing-reaches': m.tip_gentle_reach,
	'standing-side-bends': m.tip_gentle_front,
	'alternating-toe-taps': m.tip_gentle_feet
};
const guides: Record<Exclude<ExerciseId, GentleId>, [() => string, () => string]> = {
	'bicycle-crunch': [m.wait_bicycle_crunch, m.tip_bicycle_crunch],
	'heel-tap': [m.wait_heel_tap, m.tip_heel_tap],
	'dead-bug': [m.wait_dead_bug, m.tip_alternating],
	'forward-lunge': [m.wait_forward_lunge, m.tip_lunge],
	'reverse-lunge': [m.wait_reverse_lunge, m.tip_lunge],
	'glute-bridge': [m.wait_glute_bridge, m.tip_bridge],
	'pogo-jump': [m.wait_pogo_jump, m.tip_jump],
	'squat-jump': [m.wait_squat_jump, m.tip_jump],
	'push-up': [m.guide_push_up, m.tip_floor_side],
	plank: [m.guide_plank, m.tip_floor_side],
	squat: [m.guide_squat, m.tip_squat_side],
	'squat-hold': [m.guide_squat_hold, m.tip_squat_side],
	'sit-up': [m.guide_sit_up, m.tip_floor_side],
	'jumping-jack': [m.guide_jumping_jack, m.tip_jumping_jack],
	'front-jack': [m.guide_front_jack, m.tip_front_jack],
	burpee: [m.guide_burpee, m.tip_burpee]
};
export function movementGuide(id: ExerciseId) {
	if (isGentle(id))
		return { movement: waits[id](), camera: `${framing[id]()} ${m.tip_gentle_trial()}` };
	const [movement, camera] = guides[id];
	return { movement: movement(), camera: camera() };
}
export const feedback = (id: ExerciseId, u?: { status: string; phase: string } | null) =>
	u?.status === 'lost'
		? isGentle(id)
			? framing[id]()
			: m.lost()
		: u?.status === 'tracking' && phases[u.phase]
			? phases[u.phase]()
			: waits[id]();
export const reps = (n: number) => (n === 1 ? m.rep_one() : m.rep_many({ n }));
export { staticExercise } from './motion';
export function clock(seconds: number) {
	return liveClock(seconds).padStart(5, '0');
}
