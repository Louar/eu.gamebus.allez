import type { Clip } from './clips.js';

export type Result = {
	clip: Clip;
	filename: string;
	expected: number;
	processingMs: number;
} & ({ detected: number; durationMs: number } | { error: string });

export function within(result: Result, tolerance: number) {
	if ('error' in result) return false;
	const difference = Math.abs(result.detected - result.expected);
	return result.clip.unit === 'x'
		? difference <= tolerance
		: difference * 100 <= result.expected * tolerance;
}

export function summarize(results: Result[], tolerance: number) {
	const rows = new Map<string, ReturnType<typeof totals>>();
	function totals() {
		return { n: 0, exact: 0, within: 0, absolute: 0, signed: 0, processingMs: 0, durationMs: 0 };
	}

	for (const result of results) {
		if ('error' in result) continue;
		const { males, females, quality } = result.clip;
		const gender = males && females ? 'Mixed' : males ? 'Male' : females ? 'Female' : 'Unknown';
		const difference = result.detected - result.expected;
		for (const label of [
			'Overall',
			`Gender: ${gender}`,
			`People: ${males + females}`,
			`Quality: ${quality ?? 'unspecified'}`
		]) {
			const row = rows.get(label) ?? totals();
			row.n++;
			if (difference === 0) row.exact++;
			if (within(result, tolerance)) row.within++;
			row.absolute += Math.abs(difference);
			row.signed += difference;
			row.processingMs += result.processingMs;
			row.durationMs += result.durationMs;
			rows.set(label, row);
		}
	}
	return [...rows].sort(([a], [b]) =>
		a === 'Overall' ? -1 : b === 'Overall' ? 1 : a.localeCompare(b, 'en', { numeric: true })
	);
}
