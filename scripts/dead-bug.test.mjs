import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

function reps(frames) {
	const tracker = new Tracker('dead-bug');
	let tick = 0;
	return frames
		.flatMap((f) => [f, f])
		.filter((f) => tracker.update({ ...f, timestamp: tick++ / 10 }).rep).length;
}

test('oblique dead bug needs both the opposite knee and ankle to lower', () => {
	const frames = demoFrames('dead-bug');
	for (const { points: p } of frames) p.left_shoulder.x += 6;
	const p = frames[1].points;
	Object.assign(p.right_knee, { x: 122, y: 128 });
	Object.assign(p.right_ankle, { x: 140, y: 140 });
	assert.equal(reps(frames), 1);
	for (const f of frames) for (const point of Object.values(f.points)) point.x = f.width - point.x;
	assert.equal(reps(frames), 1);
	for (const joint of ['right_knee', 'right_ankle']) {
		const partial = structuredClone(frames);
		partial[1].points[joint] = partial[0].points[joint];
		assert.equal(reps(partial), 0);
	}
});
