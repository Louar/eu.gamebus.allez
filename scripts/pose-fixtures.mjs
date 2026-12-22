import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { filmedCases } from './filmed-cases.mjs';

export function paths(name) {
	const { url, start, duration, filter, format } = filmedCases[name];
	const source = createHash('sha256')
		.update(JSON.stringify([url, start, duration, filter, format]))
		.digest('hex')
		.slice(0, 12);
	return {
		source,
		video: `.workout-footage/${name}-${source}.webm`,
		fixture: `tests/poses/${name}.json.gz`
	};
}

export function validate(name, data) {
	assert.equal(
		data.source,
		paths(name).source,
		`${name}: source window changed, regenerate fixture`
	);
	for (const provider of ['mediapipe', 'movenet']) {
		const frames = data[provider];
		assert.equal(frames.length, filmedCases[name].frames, `${name}: ${provider} frame count`);
		assert(frames.some((f) => !f.missing && Object.keys(f.points).length));
		for (const [i, f] of frames.entries()) {
			assert.equal(f.provider, provider);
			assert(f.width > 0 && f.height > 0 && Number.isFinite(f.timestamp));
			if (i) assert(f.timestamp > frames[i - 1].timestamp);
		}
	}
}

export function saveFixture(name, poses) {
	const { source, fixture } = paths(name);
	const data = { source, mediapipe: poses.mediapipe, movenet: poses.movenet };
	validate(name, data);
	mkdirSync('tests/poses', { recursive: true });
	writeFileSync(fixture, gzipSync(JSON.stringify(data), { level: 9 }));
}
