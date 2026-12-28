import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeWorkout, encodeWorkout, restBefore } from '../src/lib/workout.ts';

test('pre-editor v1 selector, custom rests and round boundary stay canonical', () => {
	const link =
		'eyJ2IjoxLCJyZXN0Ijo0LCJzdGVwcyI6W3sicmVzdCI6MX0seyJmaWx0ZXIiOnsicXVpZXQiOnRydWUsImNoYWlyIjpmYWxzZSwiZXhjbHVkZWRHcm91cHMiOltdfSwiZHVyYXRpb24iOjEwfSx7InJlc3QiOjJ9LHsicmVzdCI6M30seyJleGVyY2lzZSI6InNxdWF0IiwicmVwcyI6NX0seyJyZXN0Ijo0fV0sInJvdW5kUmVzdCI6NywicmVwZWF0Ijp7InJvdW5kcyI6Mn19';
	const plan = decodeWorkout(link);
	assert.equal(encodeWorkout(plan), link);
	assert.deepEqual(
		plan.steps.map((_, i) => restBefore(plan, i)),
		[7, 0, 0, 0, 0, 0]
	);
	assert.deepEqual(plan.steps[1], {
		exercise: 'exercise' in plan.steps[1] && plan.steps[1].exercise,
		filter: { quiet: true, chair: false, excludedGroups: [] },
		duration: 10
	});
});
