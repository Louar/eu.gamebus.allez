import * as m from '#lib/paraglide/messages.js';
import type { Result } from './workout.ts';

export function coverageLabel(r: Pick<Result, 'source' | 'coverage'>) {
	if (r.source === 'manual') return m.motion_reported();
	if (r.coverage === 'measured') return m.motion_zero();
	if (r.coverage === 'recovered') return m.motion_recovered();
	if (r.coverage === 'lost') return m.motion_gap();
	return m.motion_no_pose();
}
