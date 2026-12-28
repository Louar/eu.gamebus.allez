import * as m from '#lib/paraglide/messages.js';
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
export type Outcome = 'return' | 'shortened' | 'partial' | 'complete';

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
	const adjusted = data.results.some((r) => r.adjusted);
	const outcome: Outcome | undefined =
		evidence.state !== 'participated' || simulated
			? undefined
			: returning
				? 'return'
				: adjusted ||
					  (data.shortened && data.isCompleted) ||
					  (complete && data.intent?.origin === 'shortened')
					? 'shortened'
					: complete
						? 'complete'
						: 'partial';
	return {
		...evidence,
		outcome,
		returning,
		simulated,
		complete,
		intervals,
		rest: Math.max(0, data.elapsed - intervals)
	};
}

function ordinal(n: number, locale: 'nl' | 'en') {
	const word = [m.ordinal_first, m.ordinal_second, m.ordinal_third][n - 1];
	if (word) return word({}, { locale });
	const suffix = new Intl.PluralRules(locale, { type: 'ordinal' }).select(n);
	const format =
		suffix === 'one'
			? m.ordinal_one
			: suffix === 'two'
				? m.ordinal_two
				: suffix === 'few'
					? m.ordinal_few
					: m.ordinal_other;
	return format({ n }, { locale });
}

export function recapHeadline(
	data: ActivitySnapshot,
	facts: ReturnType<typeof recapFacts>,
	credit: RecapGoal,
	nl: boolean,
	duration: string
) {
	const options = { locale: nl ? 'nl' : 'en' } as const;
	if (facts.simulated) return m.recap_simulated({}, options);
	if (facts.state !== 'participated') return m.recap_stopped({}, options);
	const intent = data.intent;
	const goal = credit
		? {
				daily: m.recap_daily,
				weekly: m.recap_weekly,
				biweekly: m.recap_biweekly,
				monthly: m.recap_monthly
			}[credit.goal.period]({}, options)
		: '';
	if (credit?.reached) return m.recap_reached({ goal }, options);
	if (facts.returning) return m.recap_returning({}, options);
	if (duration && !facts.complete) {
		return facts.outcome === 'shortened'
			? m.recap_adjusted({ duration }, options)
			: m.recap_partial({ duration }, options);
	}
	if (credit?.qualified && credit.after > credit.before) {
		return m.recap_progress({ ordinal: ordinal(credit.after, options.locale), goal }, options);
	}
	if (facts.complete) {
		switch (intent?.origin) {
			case 'intro':
				return m.recap_intro({}, options);
			case 'scheduled':
				return m.recap_scheduled({}, options);
			case 'repeat':
				return m.recap_repeat({}, options);
		}
	}
	if (duration && intent?.origin === 'shortened') return m.recap_shortened({ duration }, options);
	if (duration && intent?.origin === 'additional') return m.recap_additional({ duration }, options);
	return facts.complete ? m.studio_well_done({}, options) : m.recap_moving({}, options);
}
