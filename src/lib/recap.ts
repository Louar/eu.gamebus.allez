import { dayOffset, localDay, meets, progress, type Entry, type Goal } from './goals.ts';
import type { ActivitySnapshot } from './lifecycle.ts';
import { execution, type Participation } from './evidence.ts';

/** History can resolve before or after the automatic write. Always compare the same two sets. */
export function recapGoal(goal: Goal, workouts: Entry[], entry: Entry) {
	const day = localDay(entry.start);
	if (day < goal.start || (goal.end && day > goal.end)) return;
	const others = workouts.filter((w) => !entry.sessionId || w.sessionId !== entry.sessionId);
	const before = progress(goal, others, day)[0];
	const after = progress(goal, [...others, entry], day)[0];
	return {
		goal,
		start: after.effectiveStart,
		end: after.effectiveEnd,
		before: before.count,
		after: after.count,
		qualified: meets(entry, goal),
		reached: !before.met && after.met
	};
}

export type RecapGoal = ReturnType<typeof recapGoal>;

export function recapFacts(
	data: ActivitySnapshot,
	history: (Entry & { participation?: Participation })[] = [],
	start?: Date
) {
	const evidence = execution(data.results);
	const simulated = data.results.some((r) => r.simulated);
	// A scheduled return may be launched after another workout has already broken the gap.
	const cutoff = start && dayOffset(localDay(start), -7);
	const returning =
		(data.intent?.returning || data.intent?.origin === 'return') &&
		!history.some(
			(w) =>
				start &&
				cutoff &&
				(!data.sessionId || w.sessionId !== data.sessionId) &&
				(!w.participation || w.participation === 'participated') &&
				(w.duration > 0 || w.exercises > 0) &&
				w.start <= start &&
				localDay(w.start) > cutoff
		);
	const complete =
		data.isCompleted &&
		!data.shortened &&
		!data.results.some((r) => r.skipped || r.adjusted) &&
		!data.results.some((r) => !r.partial && !evidence.segments.includes(r)) &&
		evidence.performed.length === evidence.completed.length &&
		evidence.state === 'participated' &&
		!simulated;
	const intervals = data.results.reduce((total, result) => total + result.elapsed, 0);
	return {
		...evidence,
		returning,
		simulated,
		complete,
		intervals,
		rest: Math.max(0, data.elapsed - intervals)
	};
}

function ordinal(n: number, nl: boolean) {
	if (nl) return ['', 'eerste', 'tweede', 'derde'][n] ?? `${n}e`;
	const suffix = new Intl.PluralRules('en', { type: 'ordinal' }).select(n);
	return (
		['', 'first', 'second', 'third'][n] ??
		`${n}${suffix === 'one' ? 'st' : suffix === 'two' ? 'nd' : suffix === 'few' ? 'rd' : 'th'}`
	);
}

export function recapHeadline(
	data: ActivitySnapshot,
	facts: ReturnType<typeof recapFacts>,
	credit: RecapGoal,
	nl: boolean,
	duration: string
) {
	if (facts.simulated) return nl ? 'Training gesimuleerd' : 'Simulated workout';
	if (facts.state !== 'participated') return nl ? 'Training gestopt' : 'Workout stopped';
	const intent = data.intent;
	const period =
		credit &&
		{
			daily: nl ? 'dagdoel' : 'daily goal',
			weekly: nl ? 'weekdoel' : 'weekly goal',
			biweekly: nl ? 'tweewekelijkse doel' : 'two-week goal',
			monthly: nl ? 'maanddoel' : 'monthly goal'
		}[credit.goal.period];
	if (credit?.reached) return nl ? `Je hebt je ${period} gehaald!` : `You reached your ${period}!`;
	if (facts.returning) return nl ? 'Je bent terug!' : 'You’re back!';
	if (credit?.qualified && credit.after > credit.before) {
		const nth = ordinal(credit.after, nl);
		return nl
			? `Je ${nth} training voor je ${period}!`
			: `Your ${nth} workout towards your ${period}!`;
	}
	if (facts.complete) {
		switch (intent?.origin) {
			case 'intro':
				return nl ? 'Je hebt je eerste training voltooid!' : 'You completed your first workout!';
			case 'scheduled':
				return nl
					? 'Je hebt je geplande training voltooid!'
					: 'You completed your planned workout!';
			case 'repeat':
				return nl ? 'Het is je weer gelukt!' : 'You did it again!';
		}
	}
	if (duration && intent?.origin === 'shortened')
		return nl ? `${duration} aan je activiteit toegevoegd.` : `${duration} added to your activity.`;
	if (duration && intent?.origin === 'additional')
		return nl ? `Nog eens ${duration} erbij!` : `You added another ${duration}!`;
	return facts.complete
		? nl
			? 'Goed bezig!'
			: 'Nicely done!'
		: nl
			? 'Je bent in beweging gekomen!'
			: 'You got moving!';
}
