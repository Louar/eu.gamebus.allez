import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circuitSummary } from '../src/lib/circuit-summary.ts';
import type { Workout, Step } from '../src/lib/workout.ts';

const low = { exercise: 'heel-raises', duration: 10 } as const;
const high = { exercise: 'burpee', duration: 10 } as const;
const random = { exercise: 'squat', duration: 10, filter: { chair: true, wall: true } } as const;
function summary(steps: Step[], options: Partial<Workout> = {}) {
	return circuitSummary({ v: 1, rest: 0, steps, ...options });
}

test('effective breaks include explicit rests, overrides and only intervening round breaks', () => {
	const s = summary(
		[
			{ ...low, after: 0 },
			high,
			{ rest: 8 },
			{ exercise: 'plank', hold: 5 },
			{ ...low, after: 91 }
		],
		{ rest: 3, roundRest: 9, repeat: { rounds: 2 } }
	);
	assert.deepEqual(
		s.rows.map((row) => row.before),
		[0n, 0n, 0n, 0n, 3n]
	);
	assert.equal(s.total, 101n);
	assert.equal(s.hold, 10n);
	assert.equal(s.work, 70n);
	assert.equal(s.rest, 31n);
	assert.equal(s.count, 4);
	assert.equal(s.intervals, 8n);
});

test('strict majority uses active seconds, not steps, rest or the selected workout intensity', () => {
	assert.equal(summary([low, high], { intensity: 'high' }).intensity, 'mixed');
	assert.equal(summary([low, high, { exercise: 'plank', hold: 10 }]).intensity, 'mixed');
	const s = summary([low, high, { exercise: 'plank', hold: 21 }], { rest: 999 });
	assert.equal(s.intensity, 'medium');
	assert.equal(s.breakdown.find((item) => item.band === 'high')?.min, 10n);
});

test('a time cap clips work, counts only started exercises and excludes skipped traits', () => {
	const capped = (duration: number) =>
		summary([low, high], { rest: 5, roundRest: 8, repeat: { duration } });
	const mid = capped(21);
	assert.equal(mid.total, 21n);
	assert.equal(mid.work, 16n);
	assert.equal(mid.intensity, 'low');
	assert.equal(mid.cutoff, 'work');
	assert.equal(capped(12).cutoff, 'rest');
	assert.equal(capped(15).intervals, 1n);
	assert.equal(capped(10).skipped, 1);
	assert.equal(
		summary(
			[low, low, low].map((s) => ({ ...s, duration: 30 })),
			{ rest: 15, repeat: { duration: 30 } }
		).skipped,
		2
	);
	assert.equal(capped(15).possible.has('jumping'), false);
	assert.equal(capped(25).cutoff, null);
	assert.equal(capped(26).cutoff, 'rest');
	assert.equal(capped(33).intervals, 2n);
	assert.equal(capped(34).work, 21n);
	assert.equal(capped(34).rest, 13n);
	assert.equal(capped(34).intervals, 3n);
});

test('repetitions have no invented pace, including under a cap', () => {
	const step = { exercise: 'squat', reps: 8 } as const;
	const s = summary([step, low], { repeat: { rounds: 2 } });
	assert.equal(s.total, 20n);
	assert.equal(s.reps, 16n);
	assert.equal(s.intensity, 'varies');
	assert.equal(summary([step, { exercise: 'plank', hold: 8 }]).intensity, 'medium');
	const capped = summary([step, high], { repeat: { duration: 5 } });
	assert.equal(capped.uncertain, true);
	assert.equal(capped.total, 5n);
	assert.equal(capped.cutoff, null);
	assert.equal(capped.intensity, 'varies');
	assert.equal(summary([step], { repeat: { duration: 5 } }).intensity, 'medium');
});

test('random levels use guarantees over the restricted pool, not the current draw', () => {
	const s = summary([random]);
	assert.equal(s.intensity, 'varies');
	for (const trait of ['wall', 'chair', 'floor', 'jumping']) {
		assert.ok(s.possible.has(trait));
		assert.ok(!s.required.has(trait));
	}
	assert.equal(summary([random, low]).intensity, 'varies');
	assert.equal(summary([random, low, low]).intensity, 'low');
	assert.equal(summary([random, low, high, { exercise: 'plank', hold: 10 }]).intensity, 'mixed');
	const restricted = summary([random], {
		trainer: {
			work: 10,
			name: '',
			message: '',
			restrictions: { standing: true, intensity: 'high' }
		}
	});
	assert.equal(restricted.intensity, 'high');
	assert.ok(restricted.required.has('jumping'));
	assert.ok(!restricted.possible.has('floor'));
});

test('empty templates and conflicts cannot claim an intensity', () => {
	assert.equal(summary([]).intensity, 'unavailable');
	assert.equal(summary([{ rest: 10 }]).total, 0n);
	const s = summary([high, low], {
		trainer: { work: 10, name: '', message: '', restrictions: { quiet: true } }
	});
	assert.equal(s.conflict, true);
	assert.equal(s.intensity, 'unavailable');
});

test('large inputs stay exact without materializing repeated steps', () => {
	const n = Number.MAX_SAFE_INTEGER;
	const s = summary(
		[
			{ ...low, duration: n },
			{ ...high, duration: n - 1 }
		],
		{ repeat: { rounds: n } }
	);
	assert.equal(s.intensity, 'low');
	assert.equal(s.total, BigInt(n) * (2n * BigInt(n) - 1n));
	assert.equal(
		summary([{ ...low, duration: 1 }], { repeat: { duration: n } }).intervals,
		BigInt(n)
	);
});
