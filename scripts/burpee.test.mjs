import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, Tracker } from '../src/lib/motion.ts';

function replay(frames, airborneSamples = 2) {
	const tracker = new Tracker('burpee');
	let tick = 0,
		reps = 0;
	for (const [i, frame] of frames.entries()) {
		for (let n = 0; n < (i === 5 ? airborneSamples : 2); n++)
			if (tracker.update({ ...frame, timestamp: tick++ / 20 }).rep) reps++;
	}
	return [reps, tracker.roundQuality];
}

test('one frame of bilateral takeoff suffices, but a landing is still required', () => {
	const frames = demoFrames('burpee');
	assert.deepEqual(replay(frames.slice(0, -1), 1), [0, null]);
	assert.equal(replay(frames, 1)[0], 1);
	for (const p of Object.values(frames.at(-1).points)) p.y -= 6;
	assert.deepEqual(replay(frames), [0, null], 'descending is not a landing');
});

test('takeoff requires both visible feet and the body to rise', () => {
	for (const stationary of [['right_ankle'], ['left_hip', 'right_hip']]) {
		const frames = demoFrames('burpee');
		for (const name of stationary) frames[5].points[name].y = frames[0].points[name].y;
		assert.deepEqual(replay(frames), [0, null]);
	}
});

test('jump quality uses the lower lift of the two visible feet', () => {
	const frames = demoFrames('burpee');
	const [, full] = replay(frames);
	frames[5].points.right_ankle.y += 6;
	const [reps, smaller] = replay(frames);
	assert.equal(reps, 1);
	assert.ok(smaller > 0 && smaller < full);
});

test('occluded far ankle cannot bias the side-view takeoff reference', () => {
	const frames = demoFrames('burpee');
	for (const f of frames) f.points.right_ankle = { x: 0, y: 190, score: 0.1 };
	const [reps, quality] = replay(frames);
	assert.equal(reps, 1);
	assert.ok(quality > 0 && quality <= 100);
});

test('a folded tuck with feet near the hands need not have an upright torso', () => {
	const frames = demoFrames('burpee');
	for (const side of ['left', 'right']) {
		const p = frames[4].points;
		p[`${side}_shoulder`].y = p[`${side}_hip`].y - 5;
		p[`${side}_wrist`] = { ...p[`${side}_ankle`], x: p[`${side}_ankle`].x + 12 };
	}
	assert.equal(replay(frames)[0], 1);
});

test('a fast chest-to-floor burpee still needs both arm extensions and sustained depth', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	for (const side of ['left', 'right']) {
		const p = low.points;
		const floor = p[`${side}_wrist`].y;
		p[`${side}_shoulder`].y = floor - 10;
		p[`${side}_hip`].y = floor - 9;
		p[`${side}_knee`].y = floor - 4;
		p[`${side}_elbow`].y = floor - 2;
	}
	function count(floorFrames) {
		const tracker = new Tracker('burpee');
		return [stand, stand, ...floorFrames, tuck, tuck, jump, land].filter(
			(f, i) => tracker.update({ ...f, timestamp: i / 10 }).rep
		).length;
	}
	assert.equal(count([entry, low, low, exit]), 1);
	assert.equal(count([low, low, exit]), 0, 'no entry support');
	assert.equal(count([entry, low, low]), 0, 'no push back up');
	assert.equal(count([entry, low, exit]), 0, 'isolated low observation');
});

function countAt10Hz(frames) {
	const tracker = new Tracker('burpee');
	return frames.filter((frame, i) => tracker.update({ ...frame, timestamp: i / 10 }).rep).length;
}

test('a press without a tuck cannot carry through standing or flight into a later jump', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	for (const upright of [stand, jump]) {
		assert.equal(countAt10Hz([stand, stand, entry, low, low, exit, upright, tuck, jump, land]), 0);
	}
});

test('piked entry and mat-level chest still need a separate push back up', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	for (const side of ['left', 'right']) {
		const p = entry.points;
		for (const [j, x, y] of [
			['shoulder', 45, 64],
			['elbow', 48, 90],
			['wrist', 49, 115],
			['hip', 80, 51],
			['knee', 115, 68],
			['ankle', 140, 93]
		])
			Object.assign(p[`${side}_${j}`], { x, y });
		const q = low.points;
		for (const j of ['shoulder', 'hip', 'knee']) q[`${side}_${j}`].y = 151;
		q[`${side}_elbow`].y = 149;
	}
	const start = [stand, stand, entry, low, low];
	const end = [tuck, tuck, jump, land];
	assert.equal(countAt10Hz([...start, exit, ...end]), 1);
	assert.equal(countAt10Hz([...start, entry, ...end]), 0, 'pike is not exit support');
	assert.equal(countAt10Hz([...start, tuck, tuck, exit, ...end]), 0, 'separate floor attempts');
	assert.equal(
		countAt10Hz([...start, exit, tuck, tuck, { ...jump, missing: true }, jump, land]),
		0
	);
});

test('one obscured wrist sample can interrupt a press, but cannot supply support', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	const hidden = structuredClone(exit);
	for (const s of ['left', 'right']) delete hidden.points[`${s}_wrist`];
	const start = [stand, stand, entry, low, low, hidden];
	const end = [tuck, tuck, jump, land];
	assert.equal(countAt10Hz([...start, exit, ...end]), 1);
	assert.equal(countAt10Hz([...start, ...end]), 0);
	assert.equal(countAt10Hz([...start, hidden, exit, ...end]), 0);
});

test('brief tuck and modest jump with overhead wrists out of view', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	for (const p of Object.values(jump.points)) p.y += 10;
	for (const side of ['left', 'right']) delete jump.points[`${side}_wrist`];
	assert.equal(countAt10Hz([stand, stand, entry, low, low, exit, tuck, jump, land]), 1);
});

test('impact may bend the knees; a much later stand cannot substitute for landing', () => {
	const [stand, entry, low, exit, tuck, jump, land] = demoFrames('burpee');
	const start = [stand, stand, entry, low, low, exit, tuck, tuck, jump];
	for (const side of ['left', 'right']) {
		const p = land.points;
		p[`${side}_hip`].y += 15;
		p[`${side}_shoulder`].y += 15;
		p[`${side}_knee`].x += 16;
		p[`${side}_ankle`].y -= side === 'left' ? 2 : 5;
	}
	assert.equal(countAt10Hz([...start, land]), 1);
	assert.equal(countAt10Hz([...start, ...Array(12).fill(jump), land, stand]), 0);
});
