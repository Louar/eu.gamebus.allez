import assert from 'node:assert/strict';
import test from 'node:test';
import { categoryFor, defaults } from '../src/lib/workout-layout.ts';

test('workout defaults follow the available player area', () => {
	for (const [width, height, category, layout] of [
		[390, 844, 'phonePortrait', 'guide'],
		[844, 390, 'phoneLandscape', 'guide'],
		[393, 852, 'phonePortrait', 'guide'],
		[852, 393, 'phoneLandscape', 'guide'],
		[820, 1180, 'tabletPortrait', 'equal'],
		[1180, 820, 'tabletLandscape', 'equal'],
		[1440, 900, 'desktop', 'equal'],
		[1512, 850, 'desktop', 'equal'],
		[629, 629, 'phonePortrait', 'guide'],
		[630, 630, 'tabletPortrait', 'equal'],
		[1279, 570, 'phoneLandscape', 'guide'],
		[1279, 571, 'tabletLandscape', 'equal'],
		[1280, 570, 'desktop', 'equal'],
		[1280, 1280, 'tabletPortrait', 'equal']
	] as const) {
		assert.equal(categoryFor(width, height), category);
		assert.equal(defaults[category], layout);
	}
});

test('unmeasured areas do not select a new category', () => {
	assert.equal(categoryFor(0, 852), undefined);
	assert.equal(categoryFor(393, 0), undefined);
});
