import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, guidance } from '../src/lib/commitment.ts';
import { dayOffset, monday, progress } from '../src/lib/goals.ts';

const today = '2026-03-31';
const goal = (n = 3, min = 15) => ({
	start: today,
	period: 'weekly',
	minimumNrOfWorkouts: n,
	minimumDuration: min * 60
});
function fixture(weeks, day = today) {
	const first = dayOffset(monday(day), -28);
	return {
		coverage: [{ at: +new Date(`${first}T00:00`), enabled: true }],
		workouts: weeks.flatMap((week, i) =>
			week.map((min, j) => ({
				sessionId: `${i}-${j}`,
				status: 'completed',
				duration: min * 60,
				exercises: min,
				start: new Date(`${dayOffset(first, i * 7 + j)}T10:00`)
			}))
		)
	};
}
test('inclusive duration buckets, frequency-only count labels, period equivalents', () => {
	const keys = { S: 'commit_small', R: 'commit_steady', A: 'commit_ambitious', H: 'commit_high' };
	for (const [i, row] of [
		'SSSRA',
		'SSRRA',
		'SSRAH',
		'SRAAH',
		'RRAHH',
		'RAAHH',
		'AAHHH'
	].entries()) {
		for (const [j, min] of [2, 5, 10, 15, 30].entries()) {
			assert.equal(classify(goal(i + 1, min)).label, keys[row[j]]);
			if (j < 4) assert.equal(classify(goal(i + 1, min + 0.5)).label, keys[row[j + 1]]);
		}
		assert.equal(
			classify({ ...goal(i + 1), minimumDuration: undefined, minimumNrOfExercises: 99 }).label,
			keys['SSSRRAH'[i]]
		);
	}
	for (const [period, n, row] of [
		['daily', 1, 7],
		['biweekly', 5, 3],
		['monthly', 13, 3],
		['monthly', 14, 4],
		['weekly', 99, 7]
	])
		assert.equal(classify({ ...goal(n), period }).row, row);
});
test('general adjustments and short recap anchor require no history', () => {
	for (const [n, min, f, m] of [
		[7, 2, 3, 2],
		[2, 30, 2, 10],
		[3, 15, 3, 5],
		[5, 30, 3, 10]
	])
		assert.deepEqual(guidance(goal(n, min), fixture([]), today).suggestion, goal(f, m));
	assert.deepEqual(guidance(goal(), fixture([]), today, 121).suggestion, goal(3, 2));
	assert.equal(guidance(goal(3, 0.5), fixture([]), today).suggestion, undefined);
});
test('four complete weeks across DST, year change and a covered empty week', () => {
	const full = [5, 5, 5, 5];
	for (const day of [today, '2027-01-05', '2026-10-26']) {
		for (const second of [[5, 5, 4, 4], full, []]) {
			const data = fixture([full, second, full, full, [20, 20, 20]], day);
			const before = structuredClone(data);
			const result = guidance(goal(), data, day);
			assert.equal(result.met, 0);
			assert.deepEqual(result.suggestion, goal(3, 5));
			const fit = guidance(result.suggestion, data, day);
			assert.deepEqual(fit.results, [true, second === full, true, true]);
			assert.equal(fit.suggestion, undefined);
			assert.deepEqual(data, before);
		}
	}
});
test('frequency alone, both dimensions, and exact three before four', () => {
	const data = fixture([[15, 15], [15, 15], [15], [15, 15]]);
	assert.deepEqual(guidance(goal(4, 10), data, today).suggestion, goal(2, 10));
	assert.deepEqual(guidance(goal(4, 20), data, today).suggestion, goal(2, 15));
	const tier = fixture([
		[10, 5, 5],
		[10, 5, 5],
		[10, 5, 5],
		[10, 10, 10]
	]);
	assert.deepEqual(guidance(goal(3, 10), tier, today).suggestion, goal(3, 5));
	const exact = fixture([
		[10, 5, 5],
		[10, 5, 5],
		[10, 5, 5],
		[10, 4, 4]
	]);
	assert.deepEqual(guidance(goal(3, 10), exact, today).suggestion, goal(3, 5));
});
test('unknown, interrupted and sparse tracking are descriptive only', () => {
	const data = fixture([[1], [5], [2], [3]]);
	const at = data.coverage[0].at;
	for (const coverage of [
		[],
		[{ at: at + 1, enabled: true }],
		[...data.coverage, { at: at + 100, enabled: false }, { at: at + 101, enabled: true }]
	]) {
		const result = guidance(goal(), { ...data, coverage }, today);
		assert.equal(result.met, undefined);
		assert.equal(result.typical, 150);
	}
	assert.equal(guidance(goal(), fixture([[1], [5]]), today).met, undefined);
	assert.equal(guidance({ ...goal(), period: 'monthly' }, data, today).met, undefined);
});
test('replay matches real qualification: no pooling, duplicates, prepared or unfinalized records', () => {
	const data = fixture([[2, 2], [3], [3], [3]]);
	const first = data.workouts[0];
	data.workouts[2].status = 'aborted';
	data.workouts.push(
		{ ...data.workouts[2], extended: true },
		{ ...first, sessionId: 'empty', duration: 0, exercises: 0 },
		{ ...first, sessionId: 'prep', participation: 'prepared', duration: 900 },
		{ ...first, sessionId: undefined, status: 'aborted', duration: 900 }
	);
	const eligible = data.workouts.slice(0, 6);
	const expected = progress({ ...goal(1, 3), start: '2026-03-02' }, eligible, '2026-03-29')
		.reverse()
		.map((w) => w.met);
	assert.deepEqual(expected, [false, true, true, true]);
	assert.deepEqual(guidance(goal(1, 3), data, today).results, expected);
	assert.equal(guidance(goal(2, 3), data, today).met, 0);
	assert.equal(guidance({ ...goal(), minimumQuality: 90 }, data, today).suggestion, undefined);
});
test('exercise thresholds use steps, not time; increases require sustained excess', () => {
	const data = fixture([[5], [5], [5], [5]]);
	const count = { ...goal(1), minimumDuration: undefined, minimumNrOfExercises: 10 };
	assert.deepEqual(guidance(count, data, today).suggestion, { ...count, minimumNrOfExercises: 5 });
	assert.equal(guidance(goal(1, 5), data, today, undefined, true).suggestion, undefined);
	assert.deepEqual(guidance(goal(1, 4), data, today, undefined, true).suggestion, goal(1, 4.5));
});
