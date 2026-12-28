import assert from 'node:assert/strict';
import test from 'node:test';
import { acknowledge, activityToday, clearAcknowledgements } from '../src/lib/activity.ts';

test('Today uses the latest verified outcome and counts a saved extension once', (t) => {
	t.after(clearAcknowledgements);
	const today = '2030-01-02';
	const start = new Date(2030, 0, 2, 12);
	const next = new Date(+start + 60000);
	const attempt = { start: next, duration: 30, participation: 'attempted' };
	assert.deepEqual(activityToday([attempt], today), { seconds: 0, outcome: undefined });
	acknowledge('first', start, 14, 'shortened');
	assert.deepEqual(activityToday([attempt], today), { seconds: 14, outcome: 'shortened' });
	const saved = { sessionId: 'first', start, duration: 44, outcome: 'complete' as const };
	assert.deepEqual(activityToday([saved, attempt], today), { seconds: 44, outcome: 'complete' });
	acknowledge('next', next, 17, 'partial');
	assert.deepEqual(activityToday([saved], today), { seconds: 61, outcome: 'partial' });
	acknowledge('next', next, 30, 'return');
	assert.deepEqual(activityToday([saved], today), { seconds: 74, outcome: 'return' });
	assert.deepEqual(activityToday([saved], '2030-01-03'), { seconds: 0, outcome: undefined });
});
