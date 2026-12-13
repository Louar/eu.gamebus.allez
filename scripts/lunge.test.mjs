import assert from 'node:assert/strict';
import test from 'node:test';
import { Tracker } from '../src/lib/motion.ts';

// Rounded MediaPipe measurements from the 10 Hz StrengthLog recordings. Each row
// gives left then right shoulder, hip, knee and ankle coordinates (image pixels).
function pose(coords) {
	const points = {};
	for (const side of ['left', 'right'])
		for (const joint of ['shoulder', 'hip', 'knee', 'ankle']) {
			const [x, y] = coords.splice(0, 2);
			points[`${side}_${joint}`] = { x, y, score: 1 };
		}
	return { points, width: 640, height: 640, provider: 'mediapipe' };
}
const forward = [
	// frames 1, 6, 14, 34
	[327, 161, 308, 300, 309, 400, 304, 492, 224, 161, 254, 302, 262, 403, 263, 498],
	[326, 167, 314, 307, 342, 405, 356, 513, 219, 166, 256, 313, 262, 413, 265, 503],
	[413, 279, 379, 415, 424, 456, 400, 559, 297, 277, 313, 426, 299, 539, 280, 490],
	[328, 159, 314, 306, 317, 406, 305, 486, 222, 159, 257, 308, 262, 408, 263, 501]
].map(pose);
const reverse = [
	// frames 1, 5, 12, 30, 39, 44, 59 (alternating feet)
	[360, 133, 335, 307, 335, 443, 324, 566, 254, 145, 271, 304, 281, 442, 267, 558],
	[362, 156, 333, 317, 337, 439, 322, 564, 262, 163, 273, 312, 256, 418, 218, 470],
	[335, 279, 307, 421, 347, 450, 323, 565, 236, 285, 247, 426, 225, 552, 213, 496],
	[343, 137, 326, 305, 327, 440, 323, 563, 241, 142, 263, 303, 264, 443, 248, 570],
	[309, 173, 285, 335, 302, 442, 262, 480, 208, 173, 229, 334, 253, 455, 247, 571],
	[308, 275, 280, 416, 297, 536, 269, 503, 209, 275, 223, 409, 259, 452, 246, 570],
	[309, 130, 302, 303, 323, 430, 321, 562, 210, 132, 240, 308, 247, 444, 247, 572]
].map(pose);

function replay(direction, frames) {
	const tracker = new Tracker(`${direction}-lunge`);
	return frames.flatMap((f, i) =>
		[0, 1].map((n) => tracker.update({ ...f, timestamp: (2 * i + n) / 10 }))
	);
}

for (const [direction, opposite, frames] of [
	['forward', 'reverse', forward],
	['reverse', 'forward', reverse]
]) {
	test(`${direction} filmed step-outs count only on return, including in a mirror`, () => {
		const mirror = structuredClone(frames);
		for (const f of mirror) for (const p of Object.values(f.points)) p.x = f.width - p.x;
		for (const cycle of [frames, mirror]) {
			const result = replay(direction, cycle);
			assert.deepEqual(
				result.flatMap((r, i) => (r.rep ? [i] : [])),
				direction === 'forward' ? [7] : [7, 13]
			);
			assert.equal(result[0].phase, 'standing');
			assert.equal(result[4].phase, 'split');
			assert.ok(replay(opposite, cycle).every((r) => r.phase !== 'split' && !r.rep));
		}
	});
	test(`${direction} detects either stepping foot with little horizontal travel`, () => {
		const [start, , split] = structuredClone(frames);
		const foot = direction === 'forward' ? 'left_ankle' : 'right_ankle';
		split.points[foot].x = start.points[foot].x;
		split.points[foot].y = start.points[foot].y + (direction === 'forward' ? 75 : -75);
		const other = [start, split, start].map((frame) => structuredClone(frame));
		for (const { points } of other)
			for (const j of ['shoulder', 'hip', 'knee', 'ankle']) {
				const l = `left_${j}`,
					r = `right_${j}`;
				[points[l], points[r]] = [points[r], points[l]];
			}
		for (const cycle of [[start, split, start], other]) {
			assert.equal(replay(direction, cycle).filter((u) => u.rep).length, 1);
			assert.ok(replay(opposite, cycle).every((u) => !u.rep));
		}
	});
	test(`${direction} can recover after one obscured ankle`, () => {
		const [start, , split, finish] = frames;
		const hidden = structuredClone(split);
		delete hidden.points.left_ankle;
		const tracker = new Tracker(`${direction}-lunge`);
		const sequence = [start, start, split, split, hidden, finish, finish];
		assert.deepEqual(
			sequence.flatMap((f, i) => (tracker.update({ ...f, timestamp: i / 10 }).rep ? [i] : [])),
			[6]
		);
	});
	test(`${direction} rejects static split, walking through, and an occluded return`, () => {
		const [start, step, split, finish] = frames;
		const wrong = structuredClone(finish);
		for (const p of Object.values(wrong.points)) p.x += 110;
		const hidden = structuredClone(split);
		hidden.points.left_ankle.score = 0.1;
		for (const sequence of [
			[split, split, finish],
			[start, step, split, wrong, finish],
			[start, step, split, hidden, finish]
		])
			assert.ok(replay(direction, sequence).every((r) => !r.rep));
	});
}
