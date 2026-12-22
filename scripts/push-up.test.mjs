import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, posture, Tracker } from '../src/lib/motion.ts';

// Oblique floor projection: the nearer hand is well below the toes in image y.
function oblique(low = false) {
	const near = low
		? [
				[330, 200],
				[255, 205],
				[272, 282],
				[255, 188],
				[206, 171],
				[159, 133]
			]
		: [
				[325, 145],
				[269, 199],
				[272, 282],
				[261, 137],
				[208, 160],
				[153, 132]
			];
	const points = {};
	for (const [i, joint] of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].entries()) {
		const [x, y] = near[i];
		points[`left_${joint}`] = { x, y, score: 1 };
		points[`right_${joint}`] = { x: x + 90, y: y - 10, score: 0.75 };
	}
	points.right_elbow = { x: 417, y: 210, score: 0.75 };
	points.right_wrist = { x: 420, y: 265, score: 0.75 };
	return { points, width: 640, height: 360, provider: 'fixture', timestamp: 0, missing: false };
}

function run(...frames) {
	const tracker = new Tracker('push-up');
	let reps = 0;
	for (const [i, f] of frames.entries()) reps += +tracker.update({ ...f, timestamp: i / 10 }).rep;
	return reps;
}

test('a borderline profile lockout needs the opposite arm extended too', () => {
	const [up, down, finish] = demoFrames('push-up');
	up.points.left_elbow.x += 8;
	assert.equal(run(up, up, down, down, finish, finish), 1);
	up.points.right_elbow.x += 8;
	assert.equal(run(up, up, down, down, finish, finish), 0);
});

test('overlapping legs require a sustained shoulder drop over a planted hand', () => {
	const up = oblique(),
		down = oblique(true);
	for (const [j, x, y] of [
		['shoulder', 359, 198],
		['elbow', 262, 204],
		['wrist', 274, 280],
		['hip', 289, 175],
		['knee', 256, 182],
		['ankle', 213, 124]
	])
		Object.assign(down.points[`left_${j}`], { x, y });
	down.points.right_ankle.x = 156;
	const hidden = structuredClone(down);
	for (const side of ['left', 'right']) hidden.points[`${side}_shoulder`].score = 0.1;
	assert.equal(run(up, up, hidden, down, down, up, up), 1);
	assert.equal(run(up, up, hidden, hidden, down, down, up, up), 0);
	assert.equal(run(up, up, hidden, down, up, up), 0);
	assert.equal(run(up, up, { ...hidden, missing: true }, down, down, up, up), 0);
	up.points.left_wrist.x += 30;
	assert.equal(run(up, up, down, down, up, up), 0);
});

test('oblique push-ups need full supported excursions, not the last descent', () => {
	const up = oblique(),
		down = oblique(true);
	assert.equal(posture('push-up', up), 'support');
	assert.equal(posture('push-up', down), 'lowered');
	assert.equal(run(up, up, down, down, up, up, down, down, up, up, down, down), 2);
	assert.equal(run(up, up, down, up, up), 0);
	assert.equal(run(up, up, down, down, { ...down, missing: true }, up, up), 0);
});

test('shallow, tucked and forearm-supported oblique dips do not earn reps', () => {
	const up = oblique();
	for (const change of [
		{ left_elbow: { x: 276, y: 235 } },
		{ left_knee: { x: 244, y: 253 } },
		{ left_elbow: { x: 245, y: 278 } },
		{ left_hip: { x: 255, y: 130 } }
	]) {
		const bad = oblique(true);
		for (const [joint, xy] of Object.entries(change)) Object.assign(bad.points[joint], xy);
		assert.notEqual(posture('push-up', bad), 'lowered');
		assert.equal(run(up, up, bad, bad, up, up), 0);
	}
});

test('oblique partial extension needs visible opposite-arm corroboration', () => {
	const up = oblique(),
		down = oblique(true);
	for (const farElbow of [
		{ x: 365, y: 206, score: 1 },
		{ x: 417, y: 210, score: 0.1 }
	]) {
		const partial = oblique();
		partial.points.right_elbow = farElbow;
		assert.equal(run(up, up, down, down, partial, partial), 0);
	}
});
