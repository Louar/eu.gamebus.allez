import { exactWorkout } from './calendar.ts';
import type { Scheduled } from './planning.ts';
import { currentChoices, rankedReplacements, replacementOptions } from './today.ts';
import { encodeWorkout, parseWorkout, type Workout, type Step } from './workout.ts';
import type { ExerciseId } from './motion.ts';

export function matchesPlan(plan: Scheduled, encoded: string) {
	return (
		plan.status === 'planned' &&
		plan.routine.version === 1 &&
		encodeWorkout(exactWorkout(plan.routine.workout)) === encoded
	);
}

export function reviewPlan(workout: Workout, choices = currentChoices()) {
	choices = { ...choices, intensity: workout.intensity };
	const allowed = replacementOptions(choices);
	const changes: { from: ExerciseId; to: ExerciseId }[] = [];
	const steps: Step[] = [];
	for (const step of workout.steps) {
		if (!('exercise' in step) || allowed.includes(step.exercise)) {
			steps.push(step);
			continue;
		}
		const candidates = rankedReplacements(step.exercise, undefined, [], choices, (id) => {
			const hold = id === 'plank' || id === 'squat-hold';
			return 'duration' in step || 'hold' in step === hold;
		});
		const to = candidates.easier ?? candidates.suggestions[0]?.id ?? candidates.more[0];
		if (!to) return;
		changes.push({ from: step.exercise, to });
		steps.push(
			'duration' in step ? { exercise: to, duration: step.duration } : { ...step, exercise: to }
		);
	}
	// The preview and any accepted substitutions belong to this launch only.
	return { workout: parseWorkout({ ...workout, steps }), changes };
}
