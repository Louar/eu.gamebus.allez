import { dayOffset, localDay, monday, type Goal } from './goals.ts';
import { storageKey } from './scenarios.ts';

const cooldownDays = { down: 28, up: 56 };
const key = storageKey('alez.goalReview');
export type Review = { revision: string; direction: keyof typeof cooldownDays; met: number };
type Suppression = { revision: string; down?: string; up?: string };

// Only established replay has a met count; guidance verifies the alternative too.
export function reviewPrompt(
	goal: Goal,
	today: string,
	context: { tracking: boolean; returning: boolean; moved: boolean },
	evaluate: () => { met?: number; suggestion?: Goal }
): Review | undefined {
	if (!context.tracking || context.returning || context.moved || goal.period !== 'weekly') return;
	const first = dayOffset(monday(today), -28);
	const saved = goal.updatedAt ?? goal.createdAt;
	if (goal.start > first || localDay(saved) > first || (goal.end && goal.end < today)) return;
	const { met, suggestion } = evaluate();
	if (!suggestion || (met !== 0 && met !== 1 && met !== 4)) return;
	return {
		revision: `${goal.start}:${saved.getTime()}`,
		direction: met === 4 ? 'up' : 'down',
		met
	};
}

function suppression(revision: string): Suppression {
	const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Suppression | null;
	return stored?.revision === revision ? stored : { revision };
}

export function declineReview({ revision, direction }: Review, today: string) {
	try {
		const record = suppression(revision);
		record[direction] = dayOffset(today, cooldownDays[direction]);
		localStorage.setItem(key, JSON.stringify(record));
	} catch {
		// The session marker still prevents another invitation in this tab.
	}
}

export function showReview(prompt: Review, today: string) {
	try {
		if (sessionStorage.getItem(key)) return false;
		const until = suppression(prompt.revision)[prompt.direction];
		if (until && today < until) return false;
		sessionStorage.setItem(key, 'seen');
		// Space upward invitations even if ignored.
		if (prompt.direction === 'up') declineReview(prompt, today);
		return true;
	} catch {
		return false;
	}
}

export function clearReviews() {
	localStorage.removeItem(key);
	sessionStorage.removeItem(key);
}
