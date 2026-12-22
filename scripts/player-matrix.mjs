// Run with node scripts/player-matrix.mjs against the ordinary (non-replay) Vite server.
import assert from 'node:assert/strict';
import { chromium, webkit, expect } from '@playwright/test';

const origin = process.env.PLAYER_URL ?? 'http://localhost:5187/';
const studio = new URL(origin).pathname.endsWith('/workouts2/');
const routine = Buffer.from(
	JSON.stringify({
		v: 1,
		rest: 0,
		steps: [
			{ exercise: 'squat', duration: 34 },
			{ rest: 10 },
			{ exercise: 'jumping-jack', duration: 30 }
		]
	})
).toString('base64url');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const stage = (page, name) => expect(page.getByTestId('stage')).toHaveAttribute('data-stage', name);
const settle = (page) =>
	page.evaluate(
		() =>
			new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
	);

async function setup(browser, locale) {
	const page = await browser.newPage({
		locale,
		viewport: { width: 393, height: 852 },
		serviceWorkers: 'block'
	});
	page.setDefaultTimeout(6000);
	page.on('pageerror', (error) => issues.push(error.message));
	await page.routeWebSocket(/.*/, () => {});
	await page.route(/\/src\/lib\/workout\.ts(\?|$)/, async (route) => {
		const response = await route.fetch();
		await route.fulfill({
			response,
			body: `${await response.text()}
  const tick=Session.prototype.tick;
  Session.prototype.tick=function(...args){const p=window.probe;p.sessions.add(this);p.session=this;return tick.apply(this,args)};`
		});
	});
	await page.route(/\/src\/lib\/providers\.ts(\?|$)/, (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `export async function loadDetector(){
   window.probe.detectors++;
   return {estimate(_,timestamp){window.probe.inferences++;return {...window.probe.pose,timestamp}},dispose(){}};
 }`
		})
	);
	await page.addInitScript(() => {
		const probe = (window.probe = {
			captures: 0,
			detectors: 0,
			inferences: 0,
			cues: [],
			callbacks: new Map(),
			sessions: new Set()
		});
		HTMLAudioElement.prototype.play = async function () {
			probe.cues.push(this.src.split('/').pop());
		};
		if (window.speechSynthesis) speechSynthesis.speak = (prompt) => probe.cues.push(prompt.text);
		let serial = 0;
		HTMLVideoElement.prototype.requestVideoFrameCallback = (fn) => {
			probe.callbacks.set(++serial, fn);
			return serial;
		};
		HTMLVideoElement.prototype.cancelVideoFrameCallback = (id) => probe.callbacks.delete(id);
		MediaDevices.prototype.getUserMedia = async () => {
			probe.captures++;
			const canvas = document.createElement('canvas');
			canvas.width = 640;
			canvas.height = 480;
			const ctx = canvas.getContext('2d');
			function paint() {
				ctx.fillStyle = '#77918d';
				ctx.fillRect(0, 0, 640, 480);
				ctx.fillStyle = '#586660';
				ctx.fillRect(0, 395, 640, 85);
				ctx.strokeStyle = '#d2e8de';
				ctx.lineWidth = 4;
				ctx.strokeRect(4, 4, 632, 472);
				ctx.fillStyle = '#ffe2ab';
				ctx.fillRect(16, 16, 30, 30);
				const points = probe.frames[0].points;
				ctx.fillStyle = '#232b35';
				ctx.beginPath();
				ctx.arc(points.nose.x, points.nose.y, 20, 0, Math.PI * 2);
				ctx.fill();
				ctx.lineWidth = 23;
				ctx.lineCap = 'round';
				ctx.strokeStyle = '#232b35';
				for (const side of ['left', 'right']) {
					ctx.beginPath();
					for (const joint of ['wrist', 'elbow', 'shoulder', 'hip', 'knee', 'ankle']) {
						const { x, y } = points[`${side}_${joint}`];
						ctx.lineTo(x, y);
					}
					ctx.stroke();
				}
			}
			const stream = canvas.captureStream(10);
			paint();
			const interval = setInterval(paint, 100);
			stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(interval));
			return stream;
		};
	});
	await page.goto(`${origin}?workout=${routine}&camera=1&sound=1`);
	await page.getByTestId(studio ? 'workout-preview' : 'planner-start').waitFor();
	if (locale === 'nl' && (await page.locator('html').getAttribute('lang')) !== 'nl') {
		if (studio) await page.getByRole('button', { name: /settings/i }).click();
		await page.getByRole('radio', { name: 'Nederlands' }).click();
	}
	await expect(page.locator('html')).toHaveAttribute('lang', locale);
	await page.evaluate(async () => {
		const { demoFrames } = await import('/src/lib/motion.ts');
		const p = window.probe;
		p.frames = demoFrames('squat');
		p.ms = 100000;
		for (const frame of p.frames) {
			frame.width = 640;
			frame.height = 480;
			for (const point of Object.values(frame.points)) {
				point.x = 80 + point.x * 2.4;
				point.y *= 2.4;
			}
		}
		// Release exactly one captured frame, then wait for the real camera loop to reschedule.
		p.frame = async (ms, index = 0) => {
			p.ms += ms;
			p.pose = index < 0 ? { ...p.frames[0], missing: true, points: {} } : p.frames[index];
			if (p.callbacks.size !== 1)
				throw Error(`Expected one inference loop, got ${p.callbacks.size}`);
			const [[id, callback]] = p.callbacks;
			p.callbacks.delete(id);
			callback(p.ms, {});
			for (let i = 0; !p.callbacks.size; i++) {
				if (i > 300) throw Error('Camera loop stopped');
				await new Promise((resolve) => setTimeout(resolve, 0));
			}
		};
		p.rep = async () => {
			for (const index of [0, 1, 2]) for (let i = 0; i < 4; i++) await p.frame(80, index);
			await p.frame(40);
		};
	});
	if (!studio) await page.getByTestId('planner-start').getByRole('button').click();
	const preview = page.getByTestId('workout-preview');
	await preview.or(page.getByTestId('stage')).first().waitFor();
	if (await preview.isVisible())
		await button(page, locale === 'nl' ? 'Workout starten' : 'Start workout').click();
	await stage(page, 'ready');
	await page.evaluate(() => {
		performance.now = () => window.probe.ms;
	});
	return page;
}

async function active(page, nl, prefix) {
	await inspect(page, `${prefix}-ready`);
	await button(page, nl ? 'Nu starten' : 'Start now').click();
	await stage(page, 'countdown');
	await inspect(page, `${prefix}-countdown`);
	await button(page, nl ? 'Pauzeren' : 'Pause').click();
	await inspect(page, `${prefix}-paused-countdown`);
	await button(page, nl ? 'Hervatten' : 'Resume').click();
	await button(page, nl ? 'Aftellen overslaan' : 'Skip countdown').click();
	await stage(page, 'exercise');
	await page.evaluate(async () => {
		const p = window.probe;
		for (let i = 0; i < 28; i++) await p.frame(250);
		for (let i = 0; i < 6; i++) await p.rep();
	});
	await settle(page);
}

async function snapshot(page) {
	return page.evaluate(() => {
		const p = window.probe;
		return {
			sessions: p.sessions.size,
			remaining: p.session.remaining,
			reps: p.session.current?.reps,
			captures: p.captures,
			detectors: p.detectors,
			loops: p.callbacks.size,
			cues: p.cues,
			inferences: p.inferences
		};
	});
}

const sizes = [
	[393, 852, 'mirror'],
	[852, 393, 'guide'],
	[820, 1180, 'equal'],
	[1180, 820, 'equal'],
	[1512, 850, 'mirror'],
	[375, 667, 'mirror'],
	[667, 375, 'guide'],
	[320, 568, 'mirror'],
	[844, 320, 'guide'],
	[470, 820, 'mirror']
];
const modes = ['mirror', 'guide', 'equal'];
const issues = [];
const shots = [];
async function resize(page, width, height, mode) {
	await page.setViewportSize({ width, height });
	await settle(page);
	await expect(page.locator('.immersive')).toHaveAttribute('data-view', mode);
}
async function select(page, mode) {
	const control = page.locator(`[data-layout=${mode}]`);
	await control.click();
	await settle(page);
	await expect(page.locator('.immersive')).toHaveAttribute('data-view', mode);
	if ((await control.getAttribute(studio ? 'aria-pressed' : 'aria-checked')) !== 'true')
		issues.push(`deselected ${mode}`);
}
async function inspect(page, label) {
	await settle(page);
	const image = await page.screenshot({
		path: `visual-evidence/player/${label}.png`,
		animations: 'disabled'
	});
	const problems = await page.evaluate(() => {
		const issues = [];
		const { clientWidth: w, clientHeight: h, scrollWidth, scrollHeight } = document.documentElement;
		if (scrollWidth > w + 1 || scrollHeight > h + 1)
			issues.push(`page ${scrollWidth}x${scrollHeight}`);
		const root =
			document.querySelector('[role=dialog], [role=alertdialog]') ??
			document.querySelector('.immersive');
		const rects = [];
		for (const node of root.querySelectorAll(
			'button,[data-testid=counter],[data-testid=workout-clock],[data-testid=tracking-warning]'
		)) {
			const r = node.getBoundingClientRect();
			if (!r.width || !r.height) continue;
			const name = node.getAttribute('aria-label') || node.dataset.testid || node.innerText;
			// A flex item can fit its box while wrapping a single word or clock across rows.
			if (node.matches('button,[data-testid=counter]')) {
				const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
				const range = document.createRange();
				while (text.nextNode()) {
					for (const token of text.currentNode.data.matchAll(/\S+/g)) {
						range.setStart(text.currentNode, token.index);
						range.setEnd(text.currentNode, token.index + token[0].length);
						const boxes = [...range.getClientRects()].filter((box) => box.width > 0);
						if (boxes.some((box) => Math.abs(box.y - boxes[0].y) > box.height / 2))
							issues.push(`wrapped ${token[0]}`);
					}
				}
			}
			if (r.left < -1 || r.right > w + 1 || r.bottom > h + 1 || r.top < -1)
				issues.push(`${name} outside`);
			if (
				node.matches('button') &&
				!node.disabled &&
				!node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
			)
				issues.push(`${name} blocked`);
			if (node.scrollWidth > node.clientWidth + 2 && node.clientWidth)
				issues.push(`${name} overflow ${node.scrollWidth - node.clientWidth}`);
			for (const [other, b] of rects)
				if (
					Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 &&
					Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1
				)
					issues.push(`${name} overlaps ${other}`);
			rects.push([name, r]);
		}
		return issues;
	});
	if (problems.length) {
		console.error(label, problems);
		issues.push(label);
	}
	shots.push({ label, src: `data:image/png;base64,${image.toString('base64')}` });
}
async function matrix(page, prefix) {
	const before = await snapshot(page);
	for (const [width, height, initial] of sizes) {
		await resize(page, width, height, initial);
		for (const mode of modes) {
			if (mode !== (await page.locator('.immersive').getAttribute('data-view')))
				await select(page, mode);
			await inspect(page, `${prefix}-${width}x${height}-${mode}`);
		}
		await select(page, initial);
	}
	assert.deepEqual(await snapshot(page), before);
	await resize(page, 393, 852, 'mirror');
	await select(page, 'equal');
	for (const height of [770, 710, 760, 852]) await resize(page, 393, height, 'equal');
	await resize(page, 852, 393, 'guide');
	await select(page, 'mirror');
	await resize(page, 393, 852, 'equal');
	await select(page, 'mirror');
	await resize(page, 852, 393, 'mirror');
	await select(page, 'guide');
	if (prefix.startsWith('chromium')) {
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setSafeAreaInsetsOverride', {
			insets: { left: 44, right: 44, bottom: 21, top: 0 }
		});
		await inspect(page, `${prefix}-safe`);
		await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
		// 1512x850 physical pixels at 200% page zoom.
		await cdp.send('Emulation.setDeviceMetricsOverride', {
			width: 756,
			height: 425,
			deviceScaleFactor: 2,
			mobile: false
		});
		await inspect(page, `${prefix}-zoom`);
		await cdp.send('Emulation.clearDeviceMetricsOverride');
		await cdp.detach();
	}
	await resize(page, 393, 852, 'mirror');
	assert.deepEqual(await snapshot(page), before);
}
async function cycle(page, remaining, reps) {
	const before = await snapshot(page);
	assert.deepEqual(
		[
			before.sessions,
			before.captures,
			before.detectors,
			before.loops,
			before.remaining,
			before.reps
		],
		[1, 1, 1, 1, remaining, reps]
	);
	assert.equal(before.cues.filter((c) => c === 'rep.wav').length, reps);
	await page.evaluate(() => {
		window.probe.nodes = Array.from(
			document.querySelectorAll('.immersive,.mirror video,.demonstration')
		);
	});
	for (const mode of ['guide', 'equal', 'mirror']) await select(page, mode);
	await resize(page, 852, 393, 'guide');
	await resize(page, 393, 852, 'mirror');
	assert.deepEqual(await snapshot(page), before);
	assert.equal(
		await page.evaluate(
			() => window.probe.nodes.length === 3 && window.probe.nodes.every((n) => n.isConnected)
		),
		true
	);
	await expect(page.getByTestId('counter')).toContainText(
		`${studio ? '0' : '00'}:${String(remaining).padStart(2, '0')}`
	);
	await expect(page.getByTestId('exercise-progress')).toContainText(
		new RegExp(`${reps} (reps|herhalingen)`)
	);
}
async function continuity(page, nl, prefix) {
	const pause = button(page, nl ? 'Pauzeren' : 'Pause'),
		resume = button(page, nl ? 'Hervatten' : 'Resume');
	await resize(page, 393, 852, 'mirror');
	await cycle(page, 21, 6);
	await pause.click();
	await inspect(page, `${prefix}-paused-work`);
	await cycle(page, 21, 6);
	await page.evaluate(() => {
		window.probe.ms += 3000;
	});
	await settle(page);
	await resume.click();
	await page.evaluate(() => window.probe.rep());
	await settle(page);
	await cycle(page, 20, 7);
	console.log(prefix, 'continuity verified', JSON.stringify(await snapshot(page)));
	const positions = () =>
		page.locator('.immersive button,[data-testid=counter]').evaluateAll((nodes) =>
			nodes.map((n) => {
				const { x, y, width, height } = n.getBoundingClientRect();
				return [x, y, width, height];
			})
		);
	const before = await positions();
	await page.evaluate(async () => {
		for (let i = 0; i < 10; i++) await window.probe.frame(100, -1);
	});
	await settle(page);
	await expect(page.getByTestId('tracking-warning')).toBeVisible();
	await inspect(page, `${prefix}-lost`);
	if (JSON.stringify(before) !== JSON.stringify(await positions()))
		issues.push(`${prefix} tracking shift`);
	await page.evaluate(async () => {
		for (let i = 0; i < 10; i++) await window.probe.frame(100);
	});
	await settle(page);
	await expect(page.getByTestId('tracking-warning')).toBeHidden();
	for (const [name, label] of [
		[nl ? 'Maak het makkelijker' : 'Make it easier', 'adapt'],
		[nl ? 'Afronden' : 'Finish', 'finish']
	]) {
		await button(page, name).click();
		const dialog = page.locator('[role=dialog],[role=alertdialog]').first();
		await dialog.waitFor();
		await inspect(page, `${prefix}-${label}`);
		await resize(page, 852, 393, 'guide');
		await expect(dialog).toBeVisible();
		await inspect(page, `${prefix}-${label}-wide`);
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'hidden' });
		await resize(page, 393, 852, 'mirror');
		if (await resume.isVisible()) await resume.click();
	}
	await page.evaluate(async () => {
		for (let i = 0; i < 68; i++) await window.probe.frame(250);
	});
	await settle(page);
	await cycle(page, 1, 7);
	await page.evaluate(() => {
		window.probe.ms += 1000;
	});
	await stage(page, 'rest');
	await inspect(page, `${prefix}-rest`);
	await select(page, 'equal');
	await button(page, nl ? 'Cameratracking' : 'Camera tracking').click();
	await expect(page.locator('.immersive')).toHaveAttribute('data-view', 'solo');
	await expect(page.locator('[data-layout]')).toHaveCount(0);
	await inspect(page, `${prefix}-off`);
	await button(page, nl ? 'Cameratracking' : 'Camera tracking').click();
	await expect(page.locator('.immersive')).toHaveAttribute('data-view', 'equal');
	assert.equal((await snapshot(page)).captures, 2);
}
async function overview(browser, prefix) {
	const gallery = await browser.newPage({ viewport: { width: 1080, height: 800 } });
	for (const [name, items] of [
		['matrix', shots.filter((s) => /\d+x\d+/.test(s.label))],
		['states', shots.filter((s) => !/\d+x\d+/.test(s.label))]
	]) {
		if (!items.length) continue;
		await gallery.setContent(
			`<style>body{margin:0;display:grid;grid-template-columns:repeat(3,1fr);background:#333;color:white;text-align:center;font:14px system-ui} img{width:350px;height:240px;object-fit:contain;display:block;margin:auto}</style>${items.map(({ label, src }) => `<div>${label}<img src="${src}"></div>`).join('')}`
		);
		await gallery.screenshot({
			path: `visual-evidence/player/${prefix}-${name}.jpg`,
			fullPage: true,
			quality: 90
		});
	}
	shots.length = 0;
}
for (const engine of [chromium, webkit]) {
	const browser = await engine.launch();
	try {
		const locale = engine === chromium ? 'en' : 'nl';
		const prefix = `${studio ? 'workouts2-' : ''}${engine.name()}-${locale}`;
		const page = await setup(browser, locale);
		await active(page, locale === 'nl', prefix);
		if (!process.env.STATES_ONLY) await matrix(page, prefix);
		await continuity(page, locale === 'nl', prefix);
		await overview(browser, prefix);
	} finally {
		await browser.close();
	}
}
assert.deepEqual(issues, []);
