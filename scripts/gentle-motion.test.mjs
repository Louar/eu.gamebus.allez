import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { demoFrames, exercises, gentleIds, Tracker } from '../src/lib/motion.ts';
import { members, metadata } from '../src/lib/exercise-categories.ts';
import { formatClip, isHold, parseClip } from '../src/lib/train/clips.ts';

function replay(id, frames, repeats = 3) {
	const tracker = new Tracker(id);
	let tick = 0;
	let reps = 0;
	for (const frame of frames) {
		for (let i = 0; i < repeats; i++) {
			const u = tracker.update({ ...frame, timestamp: tick++ / 20 });
			if (u.rep) reps++;
			assert.equal(u.held, 0);
		}
	}
	return { reps, quality: tracker.roundQuality };
}

const none = { reps: 0, quality: null };
test('new movements are dynamic, registered and localized in both languages', () => {
	const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
	assert.equal(new Set(gentleIds).size, 15);
	assert.equal(new Set(exercises).size, 31);
	assert.deepEqual(read('workoutDefinition.schema.json').$defs.exercise.enum, exercises);
	for (const id of gentleIds) {
		assert.equal(isHold(id), false);
		const clip = {
			exercise: id,
			value: 3,
			unit: 'x',
			males: 0,
			females: 1,
			quality: 'good',
			sourceId: 'source',
			start: 100,
			end: 7100
		};
		assert.deepEqual(parseClip(formatClip(clip)), clip);
		assert.equal(metadata(id).jumping, false);
		assert.equal(members.standing.includes(id), metadata(id).equipment !== 'chair');
		for (const locale of ['en', 'nl']) {
			const words = read(`messages/${locale}.json`);
			for (const prefix of ['exercise_', 'wait_'])
				assert.ok(words[prefix + id.replaceAll('-', '_')]);
		}
	}
});

for (const id of gentleIds) {
	test(`${id}: mirror, scale, jitter and tempo do not change the counting unit`, () => {
		const frames = demoFrames(id);
		for (const [i, f] of frames.entries()) {
			f.width *= 3;
			f.height *= 3;
			for (const point of Object.values(f.points)) {
				point.x = f.width - point.x * 3 + (i % 2);
				point.y *= 3;
			}
		}
		for (const n of [2, 6]) assert.equal(replay(id, frames, n).reps, 1);
	});
	test(`${id}: no credit for incomplete, still or interrupted paths; reacquisition starts fresh`, () => {
		const frames = demoFrames(id);
		assert.deepEqual(replay(id, frames.slice(0, -1)), none);
		assert.deepEqual(replay(id, Array(20).fill(frames[0])), none);
		const lost = structuredClone(frames.at(-1));
		lost.points.right_hip.score = 0.1;
		const broken = [...frames.slice(0, -1), lost, frames.at(-1)];
		assert.deepEqual(replay(id, broken), none);
		assert.equal(replay(id, [...broken, { ...lost, missing: true }, ...frames]).reps, 1);
	});
}

test('alternating lifts and taps cannot count repeated same-side actions', () => {
	for (const id of [
		'march-in-place',
		'alternating-knee-raises',
		'seated-marching',
		'alternating-toe-taps'
	]) {
		const [home, lift] = demoFrames(id);
		assert.deepEqual(replay(id, [home, lift, home, lift, home]), none);
	}
});

test('foot-dependent moves reject cropped feet, backward taps and whole-foot jumps', () => {
	for (const id of ['heel-raises', 'alternating-toe-taps']) {
		const frames = demoFrames(id);
		for (const f of frames) delete f.points.left_heel;
		assert.deepEqual(replay(id, frames), none);
	}
	const taps = demoFrames('alternating-toe-taps');
	for (const [i, side] of [
		[1, 'left'],
		[3, 'right']
	])
		for (const joint of ['ankle', 'heel', 'foot_index']) taps[i].points[`${side}_${joint}`].x -= 54;
	assert.deepEqual(replay('alternating-toe-taps', taps), none);
	const jump = demoFrames('heel-raises');
	for (const s of ['left', 'right']) jump[1].points[`${s}_foot_index`].y -= 6;
	assert.deepEqual(replay('heel-raises', jump), none);
});

test('circular trajectories count either winding, never shrugs or retraced arcs', () => {
	for (const id of ['arm-circles', 'shoulder-rolls']) {
		const frames = demoFrames(id);
		assert.equal(replay(id, frames.reverse()).reps, 1);
		frames[3] = frames[1];
		assert.deepEqual(replay(id, frames), none);
		for (const frame of frames)
			for (const [key, point] of Object.entries(frame.points)) point.x = frames[0].points[key].x;
		assert.deepEqual(replay(id, frames), none);
	}
});

test('weight transfer is not sway, and the trailing foot distinguishes a touch', () => {
	const steps = demoFrames('side-steps');
	assert.deepEqual(replay('step-touches', steps), none);
	assert.deepEqual(replay('side-steps', [...demoFrames('step-touches'), steps[0]]), none);
	steps[1].points.left_ankle = steps[0].points.left_ankle;
	for (const id of ['side-steps', 'march-in-place']) assert.deepEqual(replay(id, steps), none);
});

test('sit-to-stand tolerates temporary profile overlap, not a step away from the chair', () => {
	const [seat, stand] = demoFrames('sit-to-stand');
	const overlap = structuredClone(stand);
	overlap.points.left_ankle = { ...overlap.points.right_ankle };
	const sequence = [seat, stand, overlap, seat];
	assert.equal(replay('sit-to-stand', sequence).reps, 1);
	for (const side of ['left', 'right']) overlap.points[`${side}_ankle`].x += 30;
	assert.deepEqual(replay('sit-to-stand', sequence), none);
});

test('toe taps accept a low target without crediting a knee lift', () => {
	const frames = demoFrames('alternating-toe-taps');
	for (const [i, side] of [
		[1, 'left'],
		[3, 'right']
	]) {
		for (const joint of ['ankle', 'heel', 'foot_index'])
			frames[i].points[`${side}_${joint}`].y -= 9;
	}
	assert.equal(replay('alternating-toe-taps', frames).reps, 1);
	frames[1].points.left_ankle.y -= 20;
	assert.deepEqual(replay('alternating-toe-taps', frames), none);
});

test('reach quality measures bilateral wrist height, and airborne reaches are excluded', () => {
	const frames = demoFrames('standing-reaches');
	const full = replay('standing-reaches', frames);
	frames[1].points.right_wrist.y += 10;
	const lower = replay('standing-reaches', frames);
	assert.equal(lower.reps, 1);
	assert.ok(lower.quality < full.quality);
	frames[1].points.right_ankle.y -= 12;
	assert.deepEqual(replay('standing-reaches', frames), none);
});
