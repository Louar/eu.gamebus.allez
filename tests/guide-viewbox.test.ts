import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFrames, exercises } from '../src/lib/motion.ts';
import { guideViewBox } from '../src/lib/guide-viewbox.ts';

test('one guide viewBox contains every pose including the head and extended limbs', () => {
	for (const exercise of exercises) {
		const frames = demoFrames(exercise);
		const [x, y, width, height] = guideViewBox(frames).split(' ').map(Number);
		for (const frame of frames) {
			for (const [key, point] of Object.entries(frame.points)) {
				const radius = frame.width * (key === 'nose' ? 0.031 : 0.008);
				assert.ok(point.x - radius > x && point.x + radius < x + width, `${exercise}: ${key} x`);
				assert.ok(point.y - radius > y && point.y + radius < y + height, `${exercise}: ${key} y`);
			}
		}
	}
});

test('a horizontal guide uses its movement bounds rather than the square source', () => {
	const frames = demoFrames('plank');
	const [, , width, height] = guideViewBox(frames).split(' ').map(Number);
	assert.ok(width > 2 * height);
	assert.ok(width < frames[0].width);
});
