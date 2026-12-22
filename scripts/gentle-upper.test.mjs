import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

function count(id, frames, repeats = 2) {
	const tracker = new Tracker(id);
	return frames
		.flatMap((f) => Array(repeats).fill(f))
		.filter((f, i) => tracker.update({ ...f, timestamp: i / 10 }).rep).length;
}

for (const id of ['arm-circles', 'shoulder-rolls']) {
	test(`${id}: a full loop needs no initial pause but must stay in view`, () => {
		const frames = demoFrames(id);
		assert.equal(count(id, frames, 1), 1);
		assert.equal(count(id, frames.slice(1), 1), 0);
		frames[2].points.left_elbow.y = frames[2].height + 1;
		assert.equal(count(id, frames), 0);
	});
}

test('a marginal overhead wrist preserves continuity but cannot confirm the reach', () => {
	const id = 'standing-reaches';
	const [down, up] = demoFrames(id);
	const uncertain = structuredClone(up);
	uncertain.points.right_wrist.score = 0.3;
	assert.equal(count(id, [down, uncertain, up, uncertain, down]), 1);
	assert.equal(count(id, [down, uncertain, down]), 0);
});

test('wall push-up needs a reliable planted arm even in profile', () => {
	const id = 'wall-push-up';
	const frames = demoFrames(id);
	for (const { points } of frames) {
		points.left_elbow.score = points.left_wrist.score = points.left_knee.score = 0.25;
	}
	assert.equal(count(id, frames), 1);
	frames[1].points.right_wrist.x += 8;
	assert.equal(count(id, frames), 0);
});

test('a deep bend rotates the shoulder line while the feet stay planted', () => {
	const id = 'standing-side-bends';
	const frames = demoFrames(id);
	const p = frames[1].points;
	Object.assign(p.left_shoulder, { x: 135, y: 82 });
	Object.assign(p.right_shoulder, { x: 129, y: 56 });
	assert.equal(count(id, frames), 1);
	p.right_ankle.x += 15;
	assert.equal(count(id, frames), 0);
});
