import './assets.mjs';
import { build, preview } from 'vite';
import { chromium } from '@playwright/test';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { paths, saveFixture } from './pose-fixtures.mjs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { filmedCases } from './filmed-cases.mjs';

// A compiled static harness, not a dev server, replay fixture or mocked SDK.
const [input, name, ...flags] = process.argv.slice(2);
const exportIndex = flags.indexOf('--export-poses');
const prefix = exportIndex < 0 ? undefined : flags[exportIndex + 1];
if (exportIndex >= 0 && !prefix) throw new Error('Expected --export-poses PATH_PREFIX');
const labeled = input === '--case';
if (labeled && !Object.hasOwn(filmedCases, name))
	throw new Error(`Choose a filmed case: ${Object.keys(filmedCases).join(', ')}`);
const clip = filmedCases[labeled ? name : 'push-up'];
const capture = flags.includes('--save-fixture');
if (capture && !labeled) throw new Error('--save-fixture requires --case NAME');
const poses = {};
const cached = labeled && paths(name).video;
const reuse = cached && !flags.includes('--refresh-video') && existsSync(cached);
// Let a manually labeled local recording use the same paired-provider check as a named clip.
let expected = labeled ? clip.expected : null;
if (flags.includes('--expect-reps')) {
	const reps = Number(flags[flags.indexOf('--expect-reps') + 1]);
	if (labeled || !name || !Number.isInteger(reps) || reps < 0)
		throw new Error('Usage: CLIP EXERCISE --expect-reps N (N is the visual count)');
	expected = { [name]: reps };
	if (name === 'front-jack') expected['jumping-jack'] = 0;
	if (name === 'jumping-jack') expected['front-jack'] = 0;
}
const exercises = expected ? Object.keys(expected) : [name ?? 'push-up'];
const outDir = await mkdtemp(join(tmpdir(), 'allez-clips-'));
const base = '/allez.gamebus.eu/';
let server, browser;
try {
	const config = {
		configFile: false,
		root: resolve('scripts/provider-check'),
		base,
		logLevel: 'warn',
		publicDir: false,
		build: { outDir }
	};
	await build(config);
	await cp('static/models', join(outDir, 'models'), { recursive: true });
	if (input && !labeled) await cp(input, join(outDir, 'clip.webm'));
	else if (reuse) await cp(cached, join(outDir, 'clip.webm'));
	else {
		// Test input acquisition is host-side only; do not redistribute the source video.
		let source = clip.url;
		if (clip.format) {
			source = join(outDir, 'source.mp4');
			execFileSync('yt-dlp', ['--no-playlist', '-f', clip.format, '-o', source, clip.url], {
				timeout: 120_000
			});
		}
		execFileSync(
			'ffmpeg',
			[
				'-hide_banner',
				'-loglevel',
				'error',
				...(clip.start ? ['-ss', String(clip.start)] : []),
				...(clip.url.endsWith('.gif') ? ['-ignore_loop', '1'] : []),
				'-i',
				source,
				...(clip.duration ? ['-t', String(clip.duration)] : []),
				'-vf',
				clip.filter,
				'-an',
				'-c:v',
				'libvpx-vp9',
				'-pix_fmt',
				'yuv420p',
				join(outDir, 'clip.webm')
			],
			{ timeout: 120_000 }
		);
		if (clip.format) await rm(source);
	}
	server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
	console.log('Chromium', browser.version(), process.platform, process.arch);
	for (const [id, backend] of [
		['mediapipe', 'wasm'],
		['movenet', 'webgl'],
		...(expected ? [] : [['movenet', 'cpu']])
	]) {
		const page = await browser.newPage();
		const requests = [],
			violations = [];
		await page.route('**/*', (route) => {
			const req = route.request();
			if (!req.url().startsWith(origin + base) || req.method() !== 'GET') {
				violations.push(req.url());
				return route.abort();
			}
			requests.push(req.url().slice(origin.length + base.length));
			return route.continue();
		});
		// TFJS reads feature overrides before initializing its priority-ordered backends.
		await page.goto(origin + base + (backend === 'cpu' ? '?tfjsflags=HAS_WEBGL:false' : ''));
		await page.waitForFunction(() => typeof window.check === 'function');
		const result = await page.evaluate(
			([id, prescriptions, capture]) => window.check(id, prescriptions, capture),
			[id, exercises, Boolean(prefix) || capture]
		);
		if (prefix) {
			await writeFile(`${prefix}.${id}.${backend}.json`, JSON.stringify(result.poses), {
				flag: 'wx'
			});
		}
		if (capture) poses[id] = result.poses;
		delete result.poses;
		assert.deepEqual(violations, []);
		assert.equal(result.backend, backend);
		const assets = requests.filter((p) => p.startsWith('models/'));
		assert(assets.every((p) => p.startsWith(`models/${id}/`)));
		assert(assets.some((p) => p.endsWith(id === 'mediapipe' ? '.wasm' : '.bin')));
		if (labeled)
			assert.equal(
				result.frames,
				clip.frames,
				`Unexpected frame count for ${name}; recheck the source window`
			);
		if (expected) {
			for (const trial of result.trials) {
				trial.expected = expected[trial.exercise];
				const hold = typeof trial.expected === 'object';
				trial.error = hold
					? trial.longestHold - trial.expected.seconds
					: trial.reps - trial.expected;
				const tolerance = hold ? trial.expected.tolerance : 0;
				if (
					process.argv.includes('--assert-counts') &&
					(Math.abs(trial.error) > tolerance + 1e-9 || trial.trackerLost === result.frames)
				)
					process.exitCode = 1;
			}
		} else assert(result.missing < result.frames, `No poses from ${id}`);
		console.log(JSON.stringify({ ...result, assets }));
		await page.close();
	}
	if (cached && !reuse) {
		await mkdir('.workout-footage', { recursive: true });
		await cp(join(outDir, 'clip.webm'), cached);
	}
	if (capture) saveFixture(name, poses);
} finally {
	await browser?.close();
	await server?.close();
	await rm(outDir, { recursive: true, force: true });
}
