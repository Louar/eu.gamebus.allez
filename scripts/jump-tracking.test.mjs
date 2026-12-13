import assert from 'node:assert/strict';
import test from 'node:test';
import { Tracker } from '../src/lib/motion.ts';

// Frontal projection with a 50px standing torso. Compressing the legs can
// lower the hips without much change to the apparent knee angle in this view.
function pose({ lift = 0, drop = 0, kneeOffset = 0, toeLift = lift } = {}) {
	const points = {};
	for (const [side, x] of [
		['left', 90],
		['right', 120]
	]) {
		for (const [joint, dx, y] of [
			['shoulder', 0, 40 + drop - lift],
			['hip', 0, 90 + drop - lift],
			['knee', kneeOffset, 125 + drop / 2 - lift],
			['ankle', 0, 160 - lift],
			['foot_index', 0, 165 - toeLift]
		])
			points[`${side}_${joint}`] = { x: x + dx, y, score: 0.9 };
	}
	return { width: 220, height: 200, provider: 'fixture', missing: false, points };
}

function reps(id, frames, hz = 20) {
	const tracker = new Tracker(id);
	return frames.filter((frame, i) => tracker.update({ ...frame, timestamp: i / hz }).rep).length;
}

const stand = pose();
const squat = pose({ drop: 22 });
const hop = pose({ lift: 8 });

test('a modest jump after a front-view squat counts on the bent-knee landing', () => {
	const cycle = [stand, stand, squat, squat, hop, squat, squat];
	assert.equal(reps('squat-jump', cycle.slice(0, -1)), 0);
	assert.equal(reps('squat-jump', cycle), 1);
	assert.equal(reps('pogo-jump', cycle), 0);
});

test('a confirmed starting crouch and linked crouched landings support two squat jumps', () => {
	const low = pose({ drop: 23, kneeOffset: 23 });
	const cycle = [low, low, stand, hop, low, low, hop, low, low];
	assert.equal(reps('squat-jump', cycle, 10), 2);
	assert.equal(reps('squat-jump', cycle.slice(0, -1), 10), 1);
	assert.equal(reps('squat-jump', [low, hop, low, low], 10), 0);
	assert.equal(reps('squat-jump', [low, low, stand, stand, low, low], 10), 0);
	const planted = structuredClone(hop);
	planted.points.left_ankle.y = low.points.left_ankle.y;
	assert.equal(reps('squat-jump', [low, low, planted, low, low], 10), 0);
	const tracker = new Tracker('squat-jump');
	const updates = cycle.map((f, i) =>
		tracker.update({ ...f, timestamp: i / 10 + (i >= 4 ? 1 : 0) })
	);
	assert.equal(updates.filter((u) => u.rep).length, 1);
});

test('sub-threshold ankle lift needs substantial hip rise and both feet clear', () => {
	const hop = pose({ lift: 2.5, drop: -10 });
	const cycle = [stand, stand, hop, stand];
	assert.equal(reps('pogo-jump', cycle), 1);
	hop.points.right_foot_index.y = stand.points.right_foot_index.y;
	assert.equal(reps('pogo-jump', cycle), 0);
});

test('small pogo hops can start on soft knees and vary in height', () => {
	const contact = pose({ kneeOffset: 11 });
	assert.equal(
		reps('pogo-jump', [contact, contact, pose({ lift: 4 }), contact, pose({ lift: 17 }), contact]),
		2
	);
});

test('soft-kneed pogo contacts can separate two short hops', () => {
	const soft = pose({ drop: 4, kneeOffset: 10 });
	const cycle = [stand, stand, soft, soft, hop, soft, soft, hop, soft, soft];
	assert.equal(reps('pogo-jump', cycle), 2);
	assert.equal(reps('squat-jump', cycle), 0);
});

test('one contact at 10 Hz separates pogo hops only after startup and a brief flight', () => {
	assert.equal(reps('pogo-jump', [stand, stand, hop, stand, hop, stand], 10), 2);
	assert.equal(reps('pogo-jump', [stand, hop, stand], 10), 0);
	assert.equal(reps('pogo-jump', [stand, stand, ...Array(9).fill(hop), stand, stand], 10), 0);
	const jitter = pose({ lift: 3 });
	assert.equal(reps('pogo-jump', [stand, stand, jitter, stand, jitter, stand], 10), 0);
});

for (const id of ['squat-jump', 'pogo-jump']) {
	test(`${id} rejects heel raises with a visible planted toe`, () => {
		const heelRaise = pose({ lift: id === 'squat-jump' ? 18 : 8 });
		heelRaise.points.right_foot_index.y = stand.points.right_foot_index.y;
		const prep = id === 'squat-jump' ? [squat, squat] : [];
		assert.equal(reps(id, [stand, stand, ...prep, heelRaise, stand, stand]), 0);
		heelRaise.points.right_foot_index.score = 0.1;
		assert.equal(reps(id, [stand, stand, ...prep, heelRaise, stand, stand]), 1);
	});
}
