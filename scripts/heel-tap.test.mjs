import assert from 'node:assert/strict';
import test from 'node:test';
import { Tracker } from '../src/lib/motion.ts';

// Side-on projection: bent knees, planted heels, only the foreground arm resolved.
function pose(side = 'center') {
	const points = {};
	for (const s of ['left', 'right']) {
		const y = s === 'right' ? 14 : 0;
		const x = s === side ? 22 : 0;
		const hand = s === side ? 148 : side === 'left' ? 84 : 110;
		for (const [j, dx, dy] of [
			['shoulder', x, 0],
			['elbow', (x + hand) / 2, 8],
			['wrist', hand, 12],
			['hip', 100, 8],
			['knee', 145, -68],
			['ankle', 180, 8]
		])
			points[`${s}_${j}`] = { x: 80 + dx, y: 120 + y + dy, score: 1 };
	}
	delete points.left_wrist;
	delete points.left_elbow;
	return { points, provider: 'fixture', missing: false, width: 400, height: 240 };
}

function replay(sequence) {
	const t = new Tracker('heel-tap');
	let tick = 0;
	return sequence.flatMap((f) =>
		Array.from({ length: 2 }, () => t.update({ ...f, timestamp: tick++ / 10 }))
	);
}
const reps = (u) => u.filter((v) => v.rep).length;

test('alternating projected bends count with a hidden far hand, mirrored or unmirrored', () => {
	for (const mirror of [false, true]) {
		const sequence = ['center', 'right', 'left', 'center', 'right', 'left', 'center'].map(pose);
		if (mirror)
			for (const f of sequence) for (const p of Object.values(f.points)) p.x = f.width - p.x;
		const updates = replay(sequence);
		assert.equal(reps(updates), 2);
		assert.equal(updates[4].proxy, 'lateral-bend');
		assert.equal(updates[2].proxy, undefined);
	}
});

test('a smaller opposite bend needs a confirmed reversal beyond center', () => {
	const far = pose('left');
	far.points.left_shoulder.x = pose().points.left_shoulder.x + 7;
	assert.equal(reps(replay([pose(), pose('right'), far, pose()])), 1);
	assert.equal(reps(replay([pose(), far, pose('right'), pose()])), 0);
});

test('overlapping wrists must retract together for an opposite bend', () => {
	const frames = ['center', 'right', 'left', 'center'].map(pose);
	for (const { points: p } of frames) {
		p.left_wrist = { ...p.right_wrist };
		p.left_elbow = { ...p.right_elbow };
	}
	assert.equal(reps(replay(frames)), 1);
	frames[1].points.left_wrist = frames[2].points.left_wrist;
	assert.equal(reps(replay(frames)), 0);
});

test('single-arm reaches and retractions do not supply the opposite shoulder bend', () => {
	const far = pose('left');
	far.points.left_shoulder = pose().points.left_shoulder;
	assert.equal(reps(replay([pose(), pose('right'), far, pose(), pose('right'), far, pose()])), 0);
});

test('a confirmed reach establishes retraction even when the hand only returns to its starting x', () => {
	const far = pose('left');
	far.points.right_wrist = pose().points.right_wrist;
	const updates = replay([pose(), pose('right'), far, pose()]);
	assert.equal(updates[4].proxy, 'lateral-bend');
	assert.equal(reps(updates), 1);
	assert.equal(replay([pose(), far])[3].proxy, undefined);
});

test('visible non-reaching far wrist vetoes a side-bend proxy even with missing elbow', () => {
	const sequence = ['center', 'right', 'left', 'center'].map(pose);
	for (const f of sequence) f.points.left_wrist = { ...f.points.left_hip };
	assert.equal(reps(replay(sequence)), 0);
});

test('alternating heel and hip travel toward stationary arms does not count', () => {
	const sequence = ['center', 'right', 'left', 'center'].map((side) => {
		const f = pose();
		f.points.left_elbow = { ...f.points.right_elbow };
		f.points.left_wrist = { ...f.points.right_wrist };
		if (side !== 'center')
			for (const j of ['hip', 'knee', 'ankle']) f.points[`${side}_${j}`].x -= 28;
		return f;
	});
	assert.equal(reps(replay(sequence)), 0);
});

test('missing pose, second arm loss, or loss of either shoulder or planted ankle breaks the pair', () => {
	for (const joint of ['missing', 'right_wrist', 'right_elbow', 'left_shoulder', 'right_ankle']) {
		const loss = pose();
		if (joint === 'missing') loss.missing = true;
		else loss.points[joint].score = 0.24;
		const updates = replay([pose(), pose('right'), loss, pose('left'), pose()]);
		assert.equal(updates[4].status, 'lost', joint);
		assert.equal(reps(updates), 0, joint);
	}
});
