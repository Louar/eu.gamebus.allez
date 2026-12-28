import assert from 'node:assert/strict';
import test from 'node:test';
import { duration, liveClock } from '../src/lib/duration.ts';
import { getLocale, overwriteGetLocale } from '../src/lib/paraglide/runtime.js';
import { home_each } from '../src/lib/paraglide/messages.js';

for (const locale of ['en', 'nl'] as const) {
	test(`workout choices, clocks and goal thresholds in ${locale}`, (t) => {
		const original = getLocale;
		t.after(() => overwriteGetLocale(original));
		overwriteGetLocale(() => locale);
		const seconds = [0, 30, 60, 90, 120, 600];
		assert.deepEqual(seconds.map(duration), [
			'0 sec',
			'30 sec',
			'1 min',
			'1 min 30 sec',
			'2 min',
			'10 min'
		]);
		assert.deepEqual(seconds.map(liveClock), ['0:00', '0:30', '1:00', '1:30', '2:00', '10:00']);
		assert.equal(
			home_each({ target: duration(600) }),
			locale === 'en' ? '10 min each' : '10 min per training'
		);
	});
}
