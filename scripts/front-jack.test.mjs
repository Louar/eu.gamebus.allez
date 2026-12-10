import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

function replay(frames) {
	const tracker = new Tracker('front-jack');
	const reps = frames.filter(
		(frame, i) => tracker.update({ ...frame, timestamp: i / 10 }).rep
	).length;
	return { reps, quality: tracker.roundQuality };
}

function cycle(adjust) {
	const [closed, forward] = demoFrames('front-jack');
	adjust(forward.points);
	return replay([closed, closed, forward, forward, closed, closed]);
}

test('one forward observation at 10 Hz counts only between confirmed closed stances', () => {
	const [c, f] = demoFrames('front-jack');
	assert.equal(replay([c, c, f, c, c]).reps, 1);
	assert.equal(replay([c, f, c, c]).reps, 0);
	assert.equal(replay([c, c, f, c]).reps, 0);
});

test('an overhead observation invalidates shoulder-height transitions in either direction', () => {
	const [c, f] = demoFrames('front-jack');
	const [, overhead] = demoFrames('jumping-jack');
	assert.deepEqual(replay([c, c, f, overhead, f, c, c]), { reps: 0, quality: null });
	assert.equal(replay([c, c, f, overhead, f, c, c, f, c, c]).reps, 1);
});

test('moderate asymmetric oblique reaches count in either camera direction', () => {
	for (const direction of [-1, 1]) {
		const result = cycle((p) => {
			for (const [side, length] of [
				['left', 18],
				['right', 7]
			]) {
				const x = p[`${side}_shoulder`].x;
				p[`${side}_elbow`].x = x + (direction * length) / 2;
				p[`${side}_wrist`].x = x + direction * length;
			}
		});
		assert.equal(result.reps, 1);
	}
});

test('one bent arm with a low elbow is not a bilateral forward reach', () => {
	for (const side of ['left', 'right']) {
		const result = cycle((p) => {
			p[`${side}_elbow`].x = p[`${side}_shoulder`].x;
			p[`${side}_elbow`].y += 21;
			p[`${side}_wrist`].x = p[`${side}_shoulder`].x + 14;
		});
		assert.deepEqual(result, { reps: 0, quality: null });
	}
});

test('at equal foot spread, a shoulder-height reach outscores a low reach', () => {
	const score = (drop) =>
		cycle((p) => {
			p.right_elbow.y += drop / 2;
			p.right_wrist.y += drop;
		});
	const level = score(0);
	const low = score(10);
	assert.equal(level.reps, 1);
	assert.equal(low.reps, 1);
	assert.ok(level.quality > low.quality);
});
