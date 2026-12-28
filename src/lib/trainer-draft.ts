import type { Step, Workout } from './workout.ts';
import { storageKey } from './scenarios.ts';

export type Row = { id: string; step: Step };
export type Circuit = Omit<Workout, 'steps' | 'trainer' | 'rest' | 'repeat'> & {
	rows: Row[];
	trainer: NonNullable<Workout['trainer']>;
	rest: number;
	repeat: NonNullable<Workout['repeat']>;
};
export function row(step: Step): Row {
	return { id: crypto.randomUUID(), step };
}
export function circuit(workout?: Workout): Circuit {
	const { steps, ...settings } = workout ?? { v: 1 as const, steps: [], roundRest: 15 };
	return {
		rest: 15,
		repeat: { rounds: 1 },
		trainer: { work: 30, name: '', message: '' },
		...settings,
		rows: steps.map(row)
	};
}
export function prescription({ rows, ...settings }: Circuit): Workout {
	return { ...settings, steps: rows.map((r) => r.step) };
}
export function reuse(source: Circuit): Circuit {
	const copy = circuit(structuredClone(prescription(source)));
	copy.trainer.message = '';
	return copy;
}
export function defaultWork(plan: Circuit, seconds: number) {
	plan.trainer.work = seconds;
	for (const { step } of plan.rows) if ('duration' in step && step.inherit) step.duration = seconds;
}

export type Draft = { id: string; edited: number; plan: Circuit };
const prefix = storageKey('alez.creator.v1.');
const active = storageKey('alez.creator.current');
// In-memory navigation history belongs to this tab, not a shared prescription.
const sessions = new Map<string, { entries: string[]; cursor: number; edited: number }>();
export class Library {
	recent: Draft[] = [];
	failed = false;
	current = '';
	constructor() {
		try {
			this.current = localStorage.getItem(active) ?? '';
			for (const key of Object.keys(localStorage))
				if (key.startsWith(prefix)) {
					try {
						const draft = JSON.parse(localStorage.getItem(key)!) as Draft;
						if (
							prefix + draft.id === key &&
							draft.plan?.v === 1 &&
							Array.isArray(draft.plan.rows) &&
							draft.plan.trainer
						)
							this.recent.push(draft);
					} catch {
						this.failed = true;
					}
				}
			this.recent.sort((a, b) => b.edited - a.edited);
		} catch {
			this.failed = true;
		}
	}
	open(id: string | undefined, workout?: Workout) {
		const saved = this.recent.find((d) => d.id === (id ?? (!workout && this.current)));
		const session = id && sessions.get(id);
		if (session) return { id, ...session };
		return {
			id: saved?.id ?? crypto.randomUUID(),
			edited: saved?.edited ?? 0,
			entries: [JSON.stringify(saved?.plan ?? circuit(workout))],
			cursor: 0
		};
	}
	save(state: { id: string; edited: number; entries: string[]; cursor: number }) {
		const plan = JSON.parse(state.entries[state.cursor]) as Circuit;
		try {
			// Fork on concurrent changes, including deletion in a different tab.
			const disk = localStorage.getItem(prefix + state.id);
			if (state.edited && (!disk || (JSON.parse(disk) as Draft).edited !== state.edited))
				state.id = crypto.randomUUID();
		} catch {
			this.failed = true;
		}
		state.edited = Math.max(Date.now(), state.edited + 1);
		const draft = { id: state.id, edited: state.edited, plan };
		sessions.set(state.id, { ...state });
		this.recent = [draft, ...this.recent.filter((d) => d.id !== state.id)];
		this.current = state.id;
		try {
			localStorage.setItem(prefix + state.id, JSON.stringify(draft));
			localStorage.setItem(active, state.id);
			for (const old of this.recent.slice(10)) this.remove(old);
		} catch {
			this.failed = true;
		}
	}
	remove(draft: Draft) {
		this.recent = this.recent.filter((d) => d.id !== draft.id);
		sessions.delete(draft.id);
		try {
			const raw = localStorage.getItem(prefix + draft.id);
			if (raw && (JSON.parse(raw) as Draft).edited === draft.edited)
				localStorage.removeItem(prefix + draft.id);
		} catch {
			this.failed = true;
		}
	}
	rename(draft: Draft, name: string) {
		const plan = { ...draft.plan, trainer: { ...draft.plan.trainer, name } };
		const current = this.current;
		this.save({ ...draft, entries: [JSON.stringify(plan)], cursor: 0 });
		this.current = current;
		try {
			localStorage.setItem(active, current);
		} catch {
			this.failed = true;
		}
	}
}
