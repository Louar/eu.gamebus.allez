import assert from 'node:assert/strict';
import test from 'node:test';
import {
	acknowledge,
	clearAcknowledgements,
	movedToday,
	suggestions
} from '../src/lib/activity.ts';

test('today includes short and unsaved activity without counting a later opt-in twice', () => {
	const start = new Date(2026, 9, 25, 0, 5);
	const session = { start, sessionId: 'one', duration: 30 };
	acknowledge('one', start, 11);
	assert.equal(movedToday([], '2026-10-25'), 11);
	assert.equal(movedToday([session, session], '2026-10-25'), 30);
	assert.equal(movedToday([session, { ...session, sessionId: 'two' }], '2026-10-25'), 60);
	assert.equal(movedToday([session], '2026-10-24'), 0);
	clearAcknowledgements();
	assert.equal(movedToday([], '2026-10-25'), 0);
});

test('suggestions require distinct sessions, bounded history and relevant evidence', () => {
	const entries = Array.from({ length: 6 }, (_, i) => ({
		sessionId: String(i),
		skipped: ['plank', 'plank', 'pogo-jump'],
		pauses: 3,
		shortened: true,
		refusedCamera: true,
		extended: true,
		status: 'completed',
		effort: 'just-right'
	}));
	assert.deepEqual(suggestions([]), []);
	assert.deepEqual(suggestions([entries[0], entries[0], entries[1]]), []);
	assert.deepEqual(suggestions(entries.slice(0, 3)), [
		'standing',
		'quiet',
		'morePrep',
		'shorter',
		'timer',
		'repeat',
		'extend'
	]);
	assert.deepEqual(
		suggestions(entries.map((e, i) => (i < 3 ? { sessionId: e.sessionId } : e))),
		[]
	);
	assert.deepEqual(suggestions(entries, 6), []);
});
