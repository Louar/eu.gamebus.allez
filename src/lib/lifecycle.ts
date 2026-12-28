import type { Result, Session, Workout } from './workout';
import type { Goal, Entry } from './goals.ts';
import { extensionSeconds } from './today.ts';
import { isGentle } from './gentle-motion.ts';
import type { WorkoutIntent } from './intent.ts';
import { unverified } from './evidence.ts';

/** An extension buys time, not guaranteed reps or a measured technique score. */
export function continuation(entry: Entry, goal?: Goal, original = entry.duration) {
	const target =
		goal &&
		!goal.minimumNrOfExercises &&
		goal.minimumQuality === undefined &&
		!goal.minimumNrOfRepetitions &&
		!goal.minimumActiveExerciseTime
			? goal.minimumDuration
			: undefined;
	const seconds = extensionSeconds(original, entry.duration, target);
	return { seconds, goal: entry.duration + seconds === target };
}

export type ActivitySnapshot = {
	intent?: WorkoutIntent;
	pauses?: number;
	refusedCamera?: boolean;
	extended?: boolean;
	shortened?: boolean;
	sessionId?: string;
	verificationEligible?: boolean;
	workout: Workout;
	elapsed: number;
	completedRounds: number;
	isCompleted: boolean;
	results: Result[];
};

export function activeSeconds({ results }: ActivitySnapshot) {
	return Math.floor(results.reduce((sum, r) => sum + (unverified(r) ? 0 : r.elapsed), 0) + 1e-8);
}

export function hasEffort(snapshot: ActivitySnapshot) {
	return activeSeconds(snapshot) > 0 || snapshot.results.some((r) => r.reps > 0 || r.held > 0);
}

export function verificationEligible(snapshot: ActivitySnapshot) {
	return (
		snapshot.verificationEligible === true &&
		snapshot.results.length > 0 &&
		snapshot.results.every((r) => r.source === 'camera' && !unverified(r) && !isGentle(r.exercise))
	);
}

/** Use the same measurements for recap projections and committed goal history. */
export function activityEntry(snapshot: ActivitySnapshot, start: Date) {
	const scores = snapshot.results.flatMap((r) =>
		r.source && r.source !== 'camera' ? [] : (r.quality ?? [])
	);
	const missing = snapshot.results.filter(unverified).reduce((sum, r) => sum + r.elapsed, 0);
	return {
		start,
		duration: Math.max(0, Math.floor(snapshot.elapsed - missing + 1e-8)),
		exercises: snapshot.results.filter((r) => !r.partial && !unverified(r)).length,
		quality: scores.length
			? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
			: undefined
	};
}

export type ActivityListener = (
	event: 'start' | 'step' | 'finish',
	snapshot: ActivitySnapshot
) => void;

/** Detach queued host updates from the running session; never include camera or pose data. */
export function activitySnapshot(session: Session): ActivitySnapshot {
	const goal = session.workout.repeat;
	return {
		workout: structuredClone(session.workout),
		elapsed: session.elapsed,
		completedRounds: session.completedRounds,
		isCompleted:
			session.state === 'finished' &&
			(goal && 'duration' in goal
				? session.elapsed >= goal.duration
				: session.completedRounds >= (goal?.rounds ?? 1)),
		results: session.results.map((result) => ({ ...result }))
	};
}
