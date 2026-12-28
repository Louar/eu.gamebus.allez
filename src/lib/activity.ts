import { localDay } from './goals.ts';
import { members, metadata } from './exercise-categories.ts';
import { exercises } from './motion.ts';

import type { Outcome } from './recap.ts';
type Activity = {
	sessionId?: string;
	start: Date;
	duration: number;
	participation?: string;
	outcome?: Outcome;
};
// Transient acknowledgements never enter history, qualification or learning.
const pending = new Map<string, Activity>();

export function acknowledge(sessionId: string, start: Date, duration: number, outcome?: Outcome) {
	if (duration > 0) pending.set(sessionId, { sessionId, start, duration, outcome });
}

export function clearAcknowledgements() {
	pending.clear();
}

export function activityToday(saved: Activity[], today: string) {
	const seen = new Set<string>();
	let seconds = 0;
	let latest: Activity | undefined;
	for (const entry of [...saved, ...pending.values()]) {
		if (entry.participation && entry.participation !== 'participated') continue;
		if (localDay(entry.start) !== today || !(entry.duration > 0)) continue;
		if (entry.sessionId) {
			if (seen.has(entry.sessionId)) continue;
			seen.add(entry.sessionId);
		}
		seconds += entry.duration;
		if (!latest || latest.start < entry.start) latest = entry;
	}
	return { seconds, outcome: latest?.outcome };
}

export function movedToday(saved: Activity[], today: string) {
	return activityToday(saved, today).seconds;
}

type Evidence = {
	participation?: string;
	sessionId?: string;
	skipped?: string[];
	pauses?: number;
	shortened?: boolean;
	refusedCamera?: boolean;
	extended?: boolean;
	status?: string;
	effort?: string;
};

const signals = ['standing', 'quiet', 'morePrep', 'shorter', 'timer', 'repeat', 'extend'] as const;
export type Suggestion = (typeof signals)[number];

// Input is newest first. A session can support each hypothesis at most once.
export function suggestions(history: Evidence[], threshold = 3, window = 5) {
	const seen = new Set<string>();
	const votes = new Map<Suggestion, number>();
	for (const entry of history) {
		if (entry.participation && entry.participation !== 'participated') continue;
		if (!entry.sessionId || seen.has(entry.sessionId)) continue;
		seen.add(entry.sessionId);
		const skipped = exercises.filter((id) => entry.skipped?.includes(id));
		const evidence = {
			standing: skipped.some((id) => members.floor.includes(id)),
			quiet: skipped.some((id) => metadata(id).jumping),
			morePrep: (entry.pauses ?? 0) > 0,
			shorter: entry.shortened,
			timer: entry.refusedCamera,
			repeat: entry.status === 'completed' && entry.effort === 'just-right',
			extend: entry.extended
		};
		for (const signal of signals) {
			if (evidence[signal]) votes.set(signal, (votes.get(signal) ?? 0) + 1);
		}
		if (seen.size >= window) break;
	}
	return signals.filter((signal) => (votes.get(signal) ?? 0) >= threshold);
}
