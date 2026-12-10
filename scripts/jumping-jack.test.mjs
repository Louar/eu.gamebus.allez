import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

const [closed, open] = demoFrames('jumping-jack');
const [, forward] = demoFrames('front-jack');

// Approximate the filmed high bent-arm sweep: wrists above shoulders but
// below the original straight-arm threshold, elbows lateral, forearms up.
function bentOpen() {
	const f = structuredClone(open);
	for (const side of ['left', 'right']) {
		const p = f.points;
		p[`${side}_elbow`].x = p[`${side}_shoulder`].x + (side === 'left' ? 17 : -17);
		p[`${side}_elbow`].y = p[`${side}_shoulder`].y + 3;
		p[`${side}_wrist`].y = p[`${side}_shoulder`].y - 12;
	}
	return f;
}

function repFrames(frames) {
	const tracker = new Tracker('jumping-jack');
	return frames.flatMap((f, i) => (tracker.update({ ...f, timestamp: i / 10 }).rep ? [i] : []));
}

function cycle(f) {
	return repFrames([closed, closed, f, f, closed, closed]);
}

test('confirmed bent-arm and straight-arm jacks count only on return', () => {
	const b = bentOpen();
	assert.deepEqual(
		repFrames([closed, closed, b, b, closed, closed, open, open, closed, closed]),
		[5, 9]
	);
});

test('no credit for front-jacks, arm-only or legs-only excursions', () => {
	const armsOnly = bentOpen(),
		legsOnly = bentOpen();
	for (const side of ['left', 'right']) {
		for (const j of ['knee', 'ankle'])
			armsOnly.points[`${side}_${j}`] = closed.points[`${side}_${j}`];
		for (const j of ['elbow', 'wrist'])
			legsOnly.points[`${side}_${j}`] = closed.points[`${side}_${j}`];
	}
	for (const frame of [forward, armsOnly, legsOnly]) assert.deepEqual(cycle(frame), []);
});

test('both bent arms must show an outward elbow and rising forearm', () => {
	for (const side of ['left', 'right']) {
		const tucked = bentOpen(),
			flat = bentOpen();
		tucked.points[`${side}_elbow`].x = tucked.points[`${side}_shoulder`].x;
		flat.points[`${side}_elbow`].y = flat.points[`${side}_wrist`].y;
		for (const frame of [tucked, flat]) assert.deepEqual(cycle(frame), []);
	}
});

test('clip boundaries, isolated open frames and occlusion do not complete reps', () => {
	const b = bentOpen(),
		occluded = bentOpen();
	occluded.points.right_wrist.score = 0;
	for (const frames of [
		[b, b, closed, closed],
		[closed, closed, b, b, closed],
		[closed, closed, b, closed, closed],
		[closed, closed, b, b, occluded, closed, closed]
	])
		assert.deepEqual(repFrames(frames), []);
});
