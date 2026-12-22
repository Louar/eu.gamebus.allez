import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

const id = 'bicycle-crunch';
function replay(frames) {
	const tracker = new Tracker(id);
	return frames.flatMap((f, index) =>
		tracker.update({ ...f, timestamp: index / 10 }).rep ? [index] : []
	);
}

test('one hidden hand at center is allowed but a visible lowered hand is not', () => {
	const [center, a, , b] = demoFrames(id);
	const frames = [center, center, a, a, b, b, center, center];
	delete center.points.right_wrist;
	assert.deepEqual(replay(frames), [7]);
	center.points.right_wrist = center.points.right_hip;
	assert.deepEqual(replay(frames), []);
});

test('a twisted start needs the observed opposite twist and a confirmed return', () => {
	const [neutral, left, , right] = demoFrames(id);
	for (const [a, b] of [
		[left, right],
		[right, left]
	]) {
		assert.deepEqual(replay([a, b, b, neutral, neutral, a]), []);
		assert.deepEqual(replay([a, b, b, neutral, neutral, a, a, b, b, a, a]), [6, 10]);
		assert.deepEqual(replay([a, b, a, a]), [], 'one noisy opposite sample');
		assert.deepEqual(replay([a, neutral, neutral, a, a]), [], 'same side twice');
	}
});

test('idle arm occlusion does not hide a twist; a hidden reaching elbow cannot establish one', () => {
	const [, a, , b] = demoFrames(id);
	delete a.points.left_elbow;
	delete a.points.left_wrist;
	assert.deepEqual(replay([a, b, b, a, a]), [4]);
	delete b.points.left_elbow;
	assert.deepEqual(replay([a, b, b, a, a]), []);
});

test('loss, missing leg evidence or leaving the exercise breaks a partial cycle', () => {
	const [, a, , b] = demoFrames(id);
	const incomplete = structuredClone(b);
	incomplete.points.left_knee.score = 0.1;
	for (const gap of [
		{ ...b, missing: true },
		incomplete,
		demoFrames('squat')[0],
		demoFrames('heel-tap')[0]
	]) {
		assert.deepEqual(replay([a, b, b, gap, a, a]), []);
	}
});

test('alternating knees under stationary forward elbows is not a bicycle crunch', () => {
	const [neutral, a, , b] = demoFrames(id);
	for (const f of [a, b]) {
		for (const s of ['left', 'right']) {
			const shoulder = f.points[`${s}_shoulder`];
			f.points[`${s}_elbow`] = { x: shoulder.x + 23, y: shoulder.y - 23, score: 1 };
		}
	}
	assert.deepEqual(replay([a, a, b, b, a, a]), []);
	assert.deepEqual(replay([neutral, neutral, a, a, b, b, neutral, neutral]), []);
});
