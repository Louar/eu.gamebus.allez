import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const calls = [];
const detected = [[{ x: 0.5, y: 0.5, z: 0, visibility: 1 }]];
const results = [[], detected, [], detected, [], [], []];
const model = {
	detectForVideo(bitmap, timestamp) {
		calls.push({ bitmap, timestamp });
		return { landmarks: results.shift() };
	},
	close: mock.fn()
};
mock.module('@mediapipe/tasks-vision', {
	namedExports: {
		FilesetResolver: { forVisionTasks: async () => ({}) },
		PoseLandmarker: { createFromOptions: async () => model }
	}
});

test('retry a previously tracked pose on the same captured image, not through an empty interval', async () => {
	globalThis.document = { baseURI: 'https://localhost/' };
	globalThis.location = new URL(document.baseURI);
	const { loadDetector } = await import('../src/lib/providers.ts');
	const detector = await loadDetector('mediapipe', '');
	const outputs = [];
	for (let i = 0; i < 5; i++) {
		const bitmap = { width: 640, height: 480, i };
		const timestamp = 1 + i / 1000;
		const frame = await detector.estimate(bitmap, timestamp);
		assert.equal(frame.timestamp, timestamp);
		outputs.push(frame.missing);
	}
	await detector.dispose();
	assert.deepEqual(outputs, [true, false, false, true, true]);
	assert.deepEqual(
		calls.map((c) => c.bitmap.i),
		[0, 1, 2, 2, 3, 3, 4]
	);
	assert.ok(calls.every((c, i) => !i || c.timestamp > calls[i - 1].timestamp));
	assert.equal(model.close.mock.callCount(), 1);
});
