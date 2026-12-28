import type { Result } from './workout.ts';

export type Participation = 'prepared' | 'attempted' | 'participated';

export function measuredReps(r: Result) {
	if (
		r.source === 'timer' ||
		r.source === 'manual' ||
		r.exercise === 'plank' ||
		r.exercise === 'squat-hold'
	)
		return;
	if (r.reps || r.coverage === 'measured') return r.reps;
}

export function unverified(r: Result) {
	// Legacy verified camera records predate segment coverage.
	if (r.source === 'camera' && !r.coverage) return false;
	return (
		!r.simulated &&
		r.elapsed > 0 &&
		r.source !== 'timer' &&
		r.source !== 'manual' &&
		!r.reps &&
		!r.held
	);
}

/** An explicit self-report confirms time only, never reps, form or a completed target. */
export function reportActivity(results: Result[]) {
	for (const r of results) {
		if (!unverified(r)) continue;
		r.source = 'manual';
		r.quality = null;
	}
}

/** A camera interval without a validated movement is an attempt, not a performance. */
export function performed(r: Result) {
	return (
		!r.simulated &&
		(r.reps > 0 ||
			r.held > 0 ||
			(r.source === 'timer' && r.elapsed > 0) ||
			(r.source === 'manual' && (!r.partial || (!!r.coverage && r.elapsed > 0))))
	);
}

// Presentation only. For unfinished timers require a third of a dynamic interval
// (up to 15s), or a quarter of a sustained hold (up to 10s). A whole short
// interval, reported completion or validated movement needs no time threshold.
function credible(r: Result) {
	if (!performed(r)) return false;
	if (r.source === 'manual' || r.reps > 0 || r.held > 0 || !r.partial || r.adjustmentFinished)
		return true;
	const hold = r.exercise === 'plank' || r.exercise === 'squat-hold';
	const intended = r.intended ?? Infinity;
	return r.elapsed >= (hold ? Math.min(10, intended / 4) : Math.min(15, intended / 3));
}

export function classify(results: readonly Result[]): Participation {
	if (results.some(credible)) return 'participated';
	return results.some((r) => !r.simulated && r.elapsed > 0) ? 'attempted' : 'prepared';
}

/** Results are disjoint work segments, never preparation, pause or recovery.
 * Count a split camera/timer interval once in exercise counts; retain both
 * segments for the breakdown. Camera seconds are interval time, not hold time. */
export function execution(results: readonly Result[]) {
	const segments = results.filter(performed);
	const unique = new Map<string, Result>();
	let timerSeconds = 0,
		cameraSeconds = 0,
		manualSeconds = 0;
	for (const r of segments) {
		unique.set(`${r.round}:${r.stepIndex}:${r.exercise}`, r);
		if (r.source === 'manual') manualSeconds += r.elapsed;
		else if (r.source === 'timer') timerSeconds += r.elapsed;
		else cameraSeconds += r.elapsed;
	}
	return {
		state: classify(results),
		segments,
		performed: [...unique.values()],
		completed: segments.filter((r) => !r.partial && !r.adjusted),
		seconds: timerSeconds + cameraSeconds + manualSeconds,
		timerSeconds,
		cameraSeconds,
		manualSeconds
	};
}
