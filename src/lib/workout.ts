import { quickLimits, randomWorkout, workoutDefaults } from './minimal-workout.ts';
import {
	filteredExercises,
	groups,
	intensities,
	members,
	metadata,
	muscleGroups,
	setupOrder,
	type ExerciseFilter,
	type Group,
	type Intensity
} from './exercise-categories.ts';
import { variation, signal, type Signals } from './relief.ts';
import {
	exercises,
	Tracker,
	type ExerciseId,
	type PoseFrame,
	type TrackingUpdate
} from './motion.ts';

export { normalizeFilter } from './exercise-categories.ts';

type ExerciseStep = { exercise: ExerciseId; after?: number; inherit?: boolean } & (
	{ reps: number } | { hold: number } | { duration: number; group?: Group; filter?: ExerciseFilter }
);
export type Step = ExerciseStep | { rest: number };
export type Workout = {
	v: 1;
	rest?: number;
	roundRest?: number;
	intensity?: Intensity;
	trainer?: { work: number; name: string; message: string; restrictions?: ExerciseFilter };
	steps: Step[];
	repeat?: { rounds: number } | { duration: number };
};

export const example: Workout = {
	v: 1,
	rest: workoutDefaults.rest,
	steps: [
		{ exercise: 'squat', reps: 5 },
		{ exercise: 'plank', hold: 15 },
		{ exercise: 'jumping-jack', duration: 15 }
	],
	repeat: { rounds: workoutDefaults.rounds }
};

const maxEncodedLength = 16_384;
function invalid(): never {
	throw new Error('invalid-workout');
}
function record(x: unknown, keys: string[]): x is Record<string, unknown> {
	return (
		x !== null &&
		typeof x === 'object' &&
		(Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null) &&
		Object.keys(x).every((k) => keys.includes(k))
	);
}
function integer(x: unknown, min = 1): number {
	return typeof x === 'number' && Number.isSafeInteger(x) && x >= min ? x : invalid();
}

function parseFilter(raw: unknown): ExerciseFilter {
	const flags = ['standing', 'quiet', 'easy', 'wall', 'chair'] as const;
	if (!record(raw, [...flags, 'intensity', 'excludedGroups', 'excludedExercises'])) invalid();
	const filter: ExerciseFilter = {};
	for (const key of flags) {
		if (!(key in raw)) continue;
		const value = raw[key];
		if (typeof value !== 'boolean') invalid();
		filter[key] = value;
	}
	if ('intensity' in raw) {
		filter.intensity = intensities.find((level) => level === raw.intensity) ?? invalid();
	}
	function exclusions<T extends string>(values: unknown, allowed: readonly T[]): T[] {
		if (!Array.isArray(values)) invalid();
		return Array.from(values, (value) => allowed.find((id) => id === value) ?? invalid());
	}
	if ('excludedGroups' in raw) filter.excludedGroups = exclusions(raw.excludedGroups, muscleGroups);
	if ('excludedExercises' in raw)
		filter.excludedExercises = exclusions(raw.excludedExercises, exercises);
	return filter;
}

type Selector = { group: Group } | { filter: ExerciseFilter };

function candidates(step: Step | Selector, restrictions?: ExerciseFilter): ExerciseId[] {
	if ('rest' in step) return [];
	const pool =
		'filter' in step && step.filter
			? filteredExercises(step.filter)
			: 'group' in step && step.group
				? [...members[step.group]]
				: 'exercise' in step
					? [step.exercise]
					: [];
	if (!restrictions) return pool;
	const allowed = filteredExercises(restrictions);
	return pool.filter((id) => allowed.includes(id));
}

export function poolFor(step: Step, restrictions?: ExerciseFilter): ExerciseId[] {
	return candidates(step, restrictions);
}

function parseTrainer(raw: unknown): NonNullable<Workout['trainer']> {
	if (
		!record(raw, ['work', 'name', 'message', 'restrictions']) ||
		typeof raw.name !== 'string' ||
		typeof raw.message !== 'string'
	)
		invalid();
	return {
		work: integer(raw.work),
		name: raw.name,
		message: raw.message,
		...('restrictions' in raw ? { restrictions: parseFilter(raw.restrictions) } : {})
	};
}

function drawIndex(draw: () => number, length: number) {
	const value = draw();
	if (!Number.isFinite(value) || value < 0 || value >= 1 || !length) invalid();
	return Math.floor(value * length);
}

export function parseWorkout(raw: unknown, draw = Math.random): Workout {
	if (
		record(raw, ['v', 'steps', 'rounds', 'rest']) &&
		!Array.isArray(raw.steps) &&
		(!('v' in raw) || raw.v === 1)
	) {
		const count = 'steps' in raw ? integer(raw.steps) : workoutDefaults.steps;
		const rounds = 'rounds' in raw ? integer(raw.rounds) : workoutDefaults.rounds;
		const rest = 'rest' in raw ? integer(raw.rest, 0) : workoutDefaults.rest;
		if (draw === Math.random) return randomWorkout(count, rounds, rest);
		// The legacy shorthand generator uses global randomness. For injected reads,
		// sample without replacement (the shorthand limit fits in one catalog).
		if (count > quickLimits.count) invalid();
		const pool = [...exercises];
		const selected = Array.from(
			{ length: count },
			() => pool.splice(drawIndex(draw, pool.length), 1)[0]
		);
		const steps = setupOrder(selected).map((exercise): Step =>
			exercise === 'plank' || exercise === 'squat-hold'
				? { exercise, hold: 15 }
				: { exercise, reps: exercise === 'burpee' ? 4 : 8 }
		);
		return { v: 1, rest, repeat: { rounds }, steps };
	}
	if (
		!record(raw, ['v', 'rest', 'roundRest', 'intensity', 'steps', 'repeat', 'trainer']) ||
		raw.v !== 1 ||
		!Array.isArray(raw.steps)
	)
		invalid();
	const trainer = 'trainer' in raw ? parseTrainer(raw.trainer) : undefined;
	const steps = Array.from(raw.steps, (s: unknown): Step => {
		if (record(s, ['rest'])) return { rest: integer(s.rest) };
		if (!record(s, ['exercise', 'reps', 'hold', 'duration', 'group', 'filter', 'after', 'inherit']))
			invalid();
		const options: { after?: number; inherit?: boolean } = {};
		if ('after' in s) options.after = integer(s.after, 0);
		if ('inherit' in s) {
			if (typeof s.inherit !== 'boolean') invalid();
			options.inherit = s.inherit;
		}
		if (['reps', 'hold', 'duration'].filter((key) => key in s).length !== 1) invalid();
		// Links carry a selector; a parsed row keeps its draw through preview and tracking.
		if ('group' in s || 'filter' in s) {
			if ('group' in s && 'filter' in s) invalid();
			const duration = integer(s.duration);
			const selector =
				'filter' in s
					? { filter: parseFilter(s.filter) }
					: { group: groups.find((group) => group === s.group) ?? invalid() };
			const pool = candidates(selector, trainer?.restrictions);
			if (!pool.length) invalid();
			const exercise =
				'exercise' in s ? (s.exercise as ExerciseId) : pool[drawIndex(draw, pool.length)];
			if (!pool.includes(exercise)) invalid();
			return { exercise, ...selector, duration, ...options };
		}
		const exercise = s.exercise as ExerciseId;
		if (
			!exercises.includes(exercise) ||
			(trainer?.restrictions && !filteredExercises(trainer.restrictions).includes(exercise))
		)
			invalid();
		const isStatic = exercise === 'plank' || exercise === 'squat-hold';
		if ('duration' in s) return { exercise, duration: integer(s.duration), ...options };
		if ('reps' in s && !isStatic) return { exercise, reps: integer(s.reps), ...options };
		if ('hold' in s && isStatic) return { exercise, hold: integer(s.hold), ...options };
		return invalid();
	});
	if (!steps.some((s) => 'exercise' in s)) invalid();
	const workout: Workout = {
		v: 1,
		rest: 'rest' in raw ? integer(raw.rest, 0) : workoutDefaults.rest,
		steps
	};
	if ('roundRest' in raw) workout.roundRest = integer(raw.roundRest, 0);
	if (trainer) workout.trainer = trainer;
	if ('intensity' in raw) {
		const intensity = intensities.find((level) => level === raw.intensity);
		if (!intensity) invalid();
		workout.intensity = intensity;
	}
	if ('repeat' in raw) {
		const r = raw.repeat;
		if (!record(r, ['rounds', 'duration']) || Object.keys(r).length !== 1) invalid();
		workout.repeat =
			'rounds' in r ? { rounds: integer(r.rounds) } : { duration: integer(r.duration) };
	}
	return workout;
}

/** Index zero is the transition into another round, never the start of the workout. */
export function restBefore(
	{ steps, rest = workoutDefaults.rest, roundRest }: Workout,
	index: number
) {
	if (index === 0 && roundRest !== undefined) return roundRest;
	const previous = steps[index ? index - 1 : steps.length - 1];
	if ('rest' in steps[index] || 'rest' in previous) return 0;
	return index === 0 ? rest : (previous.after ?? rest);
}

/** Replay and calendar links keep the selected exercises rather than redrawing them. */
export function exactWorkout(workout: Workout): Workout {
	return {
		...workout,
		steps: workout.steps.map((s) => {
			if (!('group' in s || 'filter' in s)) return s;
			const fixed = { ...s };
			delete fixed.group;
			delete fixed.filter;
			return fixed;
		})
	};
}

function base64url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}
// Wire v2 abbreviates field names, never user text or catalog IDs. Keep this table stable.
const shortKeys = new Map(
	Object.entries({
		v: 'v',
		rest: 'r',
		roundRest: 'R',
		steps: 's',
		repeat: 'p',
		rounds: 'n',
		intensity: 'i',
		trainer: 't',
		name: 'N',
		work: 'w',
		message: 'm',
		restrictions: 'x',
		exercise: 'e',
		duration: 'd',
		reps: 'c',
		hold: 'h',
		group: 'g',
		filter: 'f',
		after: 'a',
		inherit: 'I',
		standing: 'S',
		quiet: 'q',
		easy: 'E',
		wall: 'W',
		chair: 'C',
		excludedGroups: 'G',
		excludedExercises: 'X'
	})
);
const longKeys = new Map([...shortKeys].map(([key, code]) => [code, key]));

function remap(value: unknown, keys: Map<string, string>): unknown {
	if (Array.isArray(value)) return value.map((item) => remap(item, keys));
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [keys.get(key) ?? invalid(), remap(item, keys)])
	);
}

export function encodeWorkout(workout: Workout): string {
	const plan = parseWorkout(workout);
	const steps = plan.steps.map((s) => {
		if ('group' in s || 'filter' in s) {
			const selector: Partial<typeof s> = { ...s };
			delete selector.exercise;
			return selector;
		}
		return s;
	});
	const payload = plan.trainer ? remap({ ...plan, steps, v: 2 }, shortKeys) : { ...plan, steps };
	const bytes = new TextEncoder().encode(JSON.stringify(payload));
	if (Math.ceil((bytes.length * 4) / 3) > maxEncodedLength) invalid();
	return base64url(bytes);
}
export function decodeWorkout(encoded: string, draw = Math.random): Workout {
	if (
		typeof encoded !== 'string' ||
		!encoded.length ||
		encoded.length > maxEncodedLength ||
		!/^[A-Za-z0-9_-]+$/.test(encoded)
	)
		invalid();
	try {
		const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
			c.charCodeAt(0)
		);
		if (base64url(bytes) !== encoded) invalid(); // Reject non-zero unused bits, too.
		const payload: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
		if (!payload || typeof payload !== 'object' || !('v' in payload) || payload.v !== 2)
			return parseWorkout(payload, draw);
		const plan = remap(payload, longKeys);
		if (
			!plan ||
			typeof plan !== 'object' ||
			!('trainer' in plan) ||
			!('steps' in plan) ||
			!Array.isArray(plan.steps)
		)
			invalid();
		for (const step of plan.steps as unknown[]) {
			if (
				step &&
				typeof step === 'object' &&
				'exercise' in step &&
				('group' in step || 'filter' in step)
			)
				invalid();
		}
		return parseWorkout({ ...plan, v: 1 }, draw);
	} catch {
		return invalid();
	}
}

export interface Result {
	intended?: number;
	simulated?: boolean;
	adjusted?: boolean;
	adjustmentFinished?: boolean;
	slow?: boolean;
	small?: boolean;
	skipped?: boolean;
	source?: 'manual' | 'timer' | 'camera';
	coverage?: 'unavailable' | 'measured' | 'lost' | 'recovered';
	startedAt?: number;
	endedAt?: number;
	model?: string;
	quality: number | null;
	round: number;
	stepIndex: number;
	exercise: ExerciseId;
	reps: number;
	held: number;
	continuous: number;
	longest: number;
	lost: number;
	elapsed: number;
	partial: boolean;
}

export function preparation(
	from: ExerciseId,
	to: ExerciseId,
	rest = 0,
	camera = false,
	more = false
) {
	const a = metadata(from),
		b = metadata(to);
	const change = a.end !== b.start;
	const similar =
		from === to ||
		(a.end === 'standing' && a.objective === b.objective && a.framing === b.framing && b.familiar);
	return {
		seconds: Math.max(0, (more || change ? 10 : similar ? 3 : 5) - rest),
		ready: camera && (change || a.framing !== b.framing)
	};
}

/** All public clock inputs are monotonic seconds, including frame capture times. */
export class Session {
	readonly workout: Workout;
	readonly results: Result[] = [];
	state: 'ready' | 'exercise' | 'rest' | 'paused' | 'finished' = 'ready';
	epoch = 0;
	round = 1;
	completedRounds = 0;
	stepIndex = 0;
	step: Step;
	elapsed = 0;
	current: Result | null = null;
	update: TrackingUpdate | null = null;
	private tracker = new Tracker();
	private now = 0;
	private entered = 0; // Active clock at entry to this interval.
	private acceptFrom = 0; // Wall clock; a delayed observation can predate a ticking UI.
	private lastFrame = -Infinity;
	private automaticRest = false;
	private timer = false;
	private skipped = false;
	private intervalLength: number | null = null;
	private tracked = 0;
	private seenAt: number | null = null;
	guided = false;
	autoStartNext = false;
	morePrep = false;
	changed = false;
	shortened = false;
	rejected: ExerciseId[] = [];
	rejectedSmall: ExerciseId[] = [];
	private rescued = false;
	signals: Signals = {};
	private limit?: number;
	private simulated = false;
	setup?: ReturnType<typeof preparation>;
	private lastWorkEnd = 0;

	private readonly onExerciseComplete?: (quality: number | null) => void;
	constructor(workout: Workout, onExerciseComplete?: (quality: number | null) => void) {
		this.onExerciseComplete = onExerciseComplete;
		this.workout = parseWorkout(workout);
		this.step = this.workout.steps[0];
	}
	get remaining(): number | null {
		const seconds = this.intervalLength;
		return seconds === null ? null : Math.max(0, this.entered + seconds - this.elapsed);
	}
	get circuitRemaining(): number | null {
		if (this.limit !== undefined) return Math.max(0, this.limit - this.elapsed);
		const repeat = this.workout.repeat;
		return repeat && 'duration' in repeat ? Math.max(0, repeat.duration - this.elapsed) : null;
	}
	get nextExercise(): ExerciseId | null {
		if (this.rescued) return null;
		const { steps, repeat } = this.workout;
		let delay = this.remaining ?? 0;
		let index = this.stepIndex + (this.automaticRest ? 0 : 1);
		let resting = this.automaticRest;
		for (; ; index++) {
			if (index === steps.length) {
				if (!repeat || ('rounds' in repeat && this.round >= repeat.rounds)) return null;
				index = 0;
			}
			if (!resting) delay += restBefore(this.workout, index);
			resting = false;
			const next = steps[index];
			if ('exercise' in next) {
				return delay >= (this.circuitRemaining ?? Infinity) ? null : next.exercise;
			}
			delay += next.rest;
		}
	}
	start(timestamp: number) {
		if (this.state !== 'ready' || !Number.isFinite(timestamp)) return;
		this.now = timestamp;
		this.enter(this.step);
	}
	private enter(step: Step) {
		this.intervalLength =
			'rest' in step
				? step.rest
				: 'duration' in step
					? step.duration
					: this.timer
						? 'hold' in step
							? step.hold
							: 3 * step.reps
						: null;
		this.epoch++;
		this.entered = this.elapsed;
		this.acceptFrom = this.now;
		this.lastFrame = -Infinity;
		this.seenAt = null;
		this.tracked = 0;
		this.step = step;
		this.update = null;
		if ('rest' in step) {
			this.state = 'rest';
			this.current = null;
		} else {
			this.state = 'exercise';
			this.tracker.reset(step.exercise);
			this.current = {
				intended: Math.min(
					this.intervalLength ??
						('hold' in step ? step.hold : 'reps' in step ? 3 * step.reps : step.duration),
					this.circuitRemaining ?? Infinity
				),
				...(this.simulated ? { simulated: true } : {}),
				...(this.timer ? { source: 'timer' as const } : { coverage: 'unavailable' as const }),
				startedAt: this.now,
				quality: null,
				round: this.round,
				stepIndex: this.stepIndex,
				exercise: step.exercise,
				reps: 0,
				held: 0,
				continuous: 0,
				longest: 0,
				lost: 0,
				elapsed: 0,
				partial: true
			};
		}
	}
	private save(partial: boolean) {
		if (this.current) this.results.push({ ...this.current, endedAt: this.now, partial });
		this.current = null;
	}
	private end() {
		this.setup = undefined;
		this.save(true);
		this.state = 'finished';
		this.update = null;
		this.epoch++;
	}
	private advance(skip = false) {
		const { steps, repeat } = this.workout;
		let rest = 0;
		const quality = this.current?.quality ?? null;
		if (this.current) {
			this.lastWorkEnd = this.elapsed;
			if (skip) this.current.skipped = this.skipped = true;
		}
		const adjusted = this.current?.adjusted;
		if (this.current && adjusted && !skip) this.current.adjustmentFinished = true;
		if (adjusted) this.skipped = true;
		this.save(skip || !!adjusted);
		if (this.rescued) {
			if (!skip && !adjusted) this.onExerciseComplete?.(quality);
			this.end();
			return;
		}
		if (this.automaticRest) {
			this.automaticRest = false;
		} else {
			const last = this.stepIndex + 1 === steps.length;
			if (last && !this.skipped) this.completedRounds++;
			if (last) this.skipped = false;
			if (!skip && !adjusted && 'exercise' in this.step) this.onExerciseComplete?.(quality);
			if (last) {
				if (
					!repeat ||
					('rounds' in repeat && this.round >= repeat.rounds) ||
					this.circuitRemaining === 0
				) {
					this.end();
					return;
				}
				this.round++;
				this.stepIndex = 0;
			} else this.stepIndex++;
			if (!skip) rest = restBefore(this.workout, this.stepIndex);
			this.automaticRest = rest > 0;
		}
		if (this.circuitRemaining === 0) {
			this.end();
			return;
		}
		this.enter(rest ? { rest } : steps[this.stepIndex]);
		this.changed = false;
		const previous = this.results.at(-1);
		if (this.guided && previous && this.current) {
			const setup = preparation(
				previous.exercise,
				this.current.exercise,
				this.elapsed - this.lastWorkEnd,
				!this.timer && !this.autoStartNext,
				this.morePrep
			);
			if (setup.seconds || setup.ready) {
				this.setup = setup;
				this.state = 'paused';
			}
		}
	}

	private refreshLost() {
		if (!this.current) return;
		this.current.elapsed = this.elapsed - this.entered;
		// A visible detection covers at most 250 ms until the next observation.
		// This availability metric is independent of the tracker's verified hold intervals.
		const tail = this.seenAt === null ? 0 : Math.min(0.25, this.now - this.seenAt);
		this.current.lost = Math.max(0, this.current.elapsed - this.tracked - tail);
		if (this.seenAt !== null && this.now - this.seenAt > 0.65) this.current.coverage = 'lost';
	}
	tick(timestamp: number) {
		if (!Number.isFinite(timestamp) || timestamp < this.now) return;
		if (this.state !== 'exercise' && this.state !== 'rest') return;
		const target = this.elapsed + (timestamp - this.now);
		while (this.state === 'exercise' || this.state === 'rest') {
			const stepDeadline = this.entered + (this.intervalLength ?? Infinity);
			const repeat = this.workout.repeat;
			const circuitDeadline =
				this.limit ?? (repeat && 'duration' in repeat ? repeat.duration : Infinity);
			const deadline = Math.min(stepDeadline, circuitDeadline);
			const until = Math.min(target, deadline);
			this.now = timestamp - (target - until);
			this.elapsed = until;
			this.refreshLost();
			if (until < deadline) break;
			if (stepDeadline <= circuitDeadline) this.advance();
			else this.end();
		}
	}
	observe(frame: PoseFrame, epoch: number) {
		if (
			this.timer ||
			epoch !== this.epoch ||
			!Number.isFinite(frame.timestamp) ||
			frame.timestamp < this.acceptFrom ||
			frame.timestamp <= this.lastFrame
		)
			return;
		this.tick(frame.timestamp);
		if (
			epoch !== this.epoch ||
			this.state !== 'exercise' ||
			!this.current ||
			!('exercise' in this.step)
		)
			return;
		const u = this.tracker.update(frame);
		this.lastFrame = frame.timestamp;
		if (this.seenAt !== null) this.tracked += Math.min(0.25, frame.timestamp - this.seenAt);
		// Waiting for a movement phase with a visible pose is a valid zero.
		const r = this.current;
		if (u.status === 'lost') {
			if (r.coverage !== 'unavailable') r.coverage = 'lost';
			this.seenAt = null;
		} else {
			r.coverage =
				r.coverage === 'lost' ||
				r.coverage === 'recovered' ||
				(r.coverage === 'unavailable' && (r.elapsed > 0.65 || this.update?.status === 'lost'))
					? 'recovered'
					: 'measured';
			this.seenAt = frame.timestamp;
		}
		this.update = u;
		this.refreshLost();
		if (u.status === 'tracking') r.source = 'camera';
		r.model = frame.provider;
		r.quality = this.tracker.roundQuality;
		r.reps += Number(u.rep);
		r.held += u.held;
		r.continuous = u.continuous;
		r.longest = Math.max(r.longest, r.continuous);
		if (
			('reps' in this.step && r.reps >= this.step.reps) ||
			('hold' in this.step && r.continuous >= this.step.hold)
		)
			this.advance();
		// Advancing can clear this.update on the very frame that completed a rep.
		return u;
	}
	/** Change mode only at a stopped clock. Keep any measurements in their own segment. */
	useTimer(enabled = true) {
		if (
			this.timer === enabled ||
			(this.state !== 'ready' && this.state !== 'paused' && this.state !== 'finished')
		)
			return;
		this.timer = enabled;
		if (!this.current) return;
		const { intended, adjusted, slow } = this.current;
		const remaining =
			this.remaining ??
			('reps' in this.step
				? (this.step.reps - this.current.reps) * 3
				: 'hold' in this.step
					? this.step.hold
					: 0);
		if (this.current.elapsed || this.current.reps || this.current.held) this.save(true);
		this.enter(this.step);
		Object.assign(this.current, { intended, adjusted, slow });
		if (enabled || adjusted || 'duration' in this.step) this.intervalLength = remaining;
		this.state = 'paused';
	}
	skip(manual = false, timestamp = this.now) {
		if (this.state !== 'paused' || !Number.isFinite(timestamp) || timestamp < this.now) return;
		this.now = timestamp;
		if (manual && this.timer && this.current) {
			this.current.source = 'manual';
			this.advance();
		} else {
			if (this.current) this.rejectOutgoing(this.current.exercise);
			this.advance(true);
		}
	}
	reject(id: ExerciseId) {
		if (!this.rejected.includes(id)) this.rejected.push(id);
	}
	private rejectOutgoing(id: ExerciseId) {
		if (!this.current?.small) this.reject(id);
		else if (!this.rejectedSmall.includes(id)) this.rejectedSmall.push(id);
	}
	requestRelief() {
		if (this.state === 'paused' && this.current)
			signal(
				this.signals,
				'gentle',
				`${this.round}:${this.stepIndex}:${this.current.exercise}:${this.elapsed}`
			);
	}
	transitionPause() {
		const previous = this.results.at(-1);
		if (previous && (this.state === 'rest' || (this.setup && !this.changed)))
			signal(this.signals, 'break', `${previous.round}:${previous.stepIndex}`);
	}
	shorten() {
		if (this.state !== 'paused' || !this.current || this.remaining === null) return;
		const remove = Math.min(this.remaining, this.circuitRemaining ?? Infinity) - 10;
		if (remove <= 0) return;
		if (this.circuitRemaining !== null) this.limit = this.elapsed + this.circuitRemaining - remove;
		this.intervalLength = this.current.elapsed + 10;
		this.current.adjusted = this.shortened = true;
	}
	beginSimulation() {
		this.simulated = true;
		if (this.current) this.current.simulated = true;
	}
	replace(exercise: ExerciseId) {
		if ((this.state !== 'paused' && this.state !== 'ready') || !('exercise' in this.step)) return;
		const replacement = parseWorkout({ v: 1, steps: [{ ...this.step, exercise }] }).steps[0];
		if (exercise === this.step.exercise) return;
		if (!variation(this.step.exercise, exercise)) this.rejectOutgoing(this.step.exercise);
		this.workout.steps[this.stepIndex] = replacement;
		if (this.state === 'ready') {
			this.step = replacement;
			return;
		}
		const remaining = this.remaining;
		const adjusted = this.current?.adjusted;
		if (this.current?.elapsed || this.current?.reps || this.current?.held) this.save(true);
		this.changed = true;
		this.setup = preparation(this.step.exercise, exercise, 0, !this.timer, this.morePrep);
		this.enter(replacement);
		if (this.current && adjusted) this.current.adjusted = true;
		this.intervalLength = remaining;
		this.state = 'paused';
	}
	/** Keep previous template indices for history. Only the appended minute runs. */
	rescue(exercise: ExerciseId, timestamp: number) {
		if (
			this.state !== 'paused' ||
			(this.circuitRemaining ?? 0) < 60 ||
			this.rejected.includes(exercise) ||
			!members.standing.includes(exercise) ||
			metadata(exercise).difficulty !== 1 ||
			!Number.isFinite(timestamp) ||
			timestamp < this.now
		)
			return;
		const from = this.current?.exercise ?? this.results.at(-1)?.exercise ?? exercise;
		if (this.current && from !== exercise) this.rejectOutgoing(from);
		this.save(true);
		this.rescued = true;
		this.shortened = true;
		this.limit = this.elapsed + 60;
		this.stepIndex = this.workout.steps.push({ exercise, duration: 60 }) - 1;
		this.automaticRest = this.changed = false;
		this.now = timestamp;
		this.enter(this.workout.steps[this.stepIndex]);
		this.setup = preparation(from, exercise, 0, !this.timer, this.morePrep);
		this.state = 'paused';
	}
	/** Keep each block's rest prescription, without adding rest at the extension boundary. */
	extend(total: number, timestamp: number, continuation?: Workout) {
		if (
			this.state !== 'finished' ||
			!Number.isSafeInteger(total) ||
			total <= this.elapsed ||
			!Number.isFinite(timestamp)
		)
			return;
		if (continuation) {
			const extra = parseWorkout(continuation);
			const steps: Step[] = [];
			function append(block: Workout) {
				return block.steps.map((step, i) => {
					const rest = i && restBefore(block, i);
					if (rest) steps.push({ rest });
					const copy = { ...step };
					if ('after' in copy) delete copy.after;
					return steps.push(copy) - 1;
				});
			}
			const indices = append(this.workout);
			for (const result of this.results) result.stepIndex = indices[result.stepIndex];
			this.stepIndex = steps.length;
			append(extra);
			this.workout.steps = steps;
			this.workout.rest = 0;
			delete this.workout.roundRest;
		} else this.stepIndex = this.workout.steps.findIndex((s) => 'exercise' in s);
		this.workout.repeat = { duration: total };
		this.limit = undefined;
		this.rescued = false;
		this.round++;
		this.changed = false;
		this.automaticRest = this.skipped = false;
		this.now = timestamp;
		this.enter(this.workout.steps[this.stepIndex]);
	}
	checkpoint() {
		return {
			rejected: [...this.rejected],
			rejectedSmall: [...this.rejectedSmall],
			rescued: this.rescued,
			morePrep: this.morePrep,
			signals: { ...this.signals },
			limit: this.limit,
			shortened: this.shortened,
			changed: this.changed,
			lastWorkEnd: this.lastWorkEnd,
			setup: this.setup,
			round: this.round,
			stepIndex: this.stepIndex,
			automaticRest: this.automaticRest,
			skipped: this.skipped,
			timer: this.timer,
			intervalLength: this.intervalLength,
			entered: this.entered,
			current: this.current && { ...this.current },
			finished: this.state === 'finished'
		};
	}
	/** No tracker, camera, or wall-clock continuity survives a reload. */
	restore(
		saved: ReturnType<Session['checkpoint']>,
		ledger: Pick<Session, 'elapsed' | 'completedRounds' | 'results'>,
		timestamp: number
	) {
		if (this.state !== 'ready') return;
		this.round = saved.round;
		this.stepIndex = saved.stepIndex;
		this.automaticRest = saved.automaticRest;
		this.skipped = saved.skipped;
		this.changed = saved.changed ?? false;
		this.rejected = [...(saved.rejected ?? [])];
		this.rejectedSmall = [...(saved.rejectedSmall ?? [])];
		this.rescued = !!saved.rescued;
		this.morePrep ||= !!saved.morePrep;
		this.signals = { ...saved.signals };
		this.limit = saved.limit;
		this.shortened = !!saved.shortened;
		this.lastWorkEnd = saved.lastWorkEnd ?? 0;
		this.setup = saved.setup;
		this.timer = saved.timer;
		this.now = timestamp;
		this.elapsed = ledger.elapsed;
		this.completedRounds = ledger.completedRounds;
		this.results.push(...ledger.results);
		this.enter(
			saved.automaticRest
				? { rest: restBefore(this.workout, this.stepIndex) }
				: this.workout.steps[this.stepIndex]
		);
		this.entered = saved.entered;
		this.intervalLength = saved.intervalLength;
		this.current = saved.current && { ...saved.current, continuous: 0 };
		this.tracked = this.current ? this.current.elapsed - this.current.lost : 0;
		this.state = saved.finished ? 'finished' : 'paused';
	}
	/** Break motion on camera/provider interruption without stopping the active clock. */
	interrupt(timestamp: number) {
		if (!Number.isFinite(timestamp) || timestamp < this.now) return;
		this.tick(timestamp);
		if (this.state !== 'exercise' && this.state !== 'rest') return;
		this.epoch++;
		this.acceptFrom = timestamp;
		this.lastFrame = -Infinity;
		this.update = null;
		if (this.seenAt !== null) this.tracked += Math.min(0.25, this.now - this.seenAt);
		this.seenAt = null;
		if (this.current) {
			this.tracker.breakContinuity();
			this.current.continuous = 0;
		}
	}
	pause(timestamp: number) {
		if (!Number.isFinite(timestamp) || timestamp < this.now) return;
		this.interrupt(timestamp);
		if (this.state === 'exercise' || this.state === 'rest') this.state = 'paused';
	}
	resume(timestamp: number) {
		if (this.state !== 'paused' || !Number.isFinite(timestamp) || timestamp < this.now) return;
		if (this.current && !this.current.elapsed) this.current.startedAt = timestamp;
		this.setup = undefined;
		this.now = this.acceptFrom = timestamp;
		this.epoch++;
		this.state = 'rest' in this.step ? 'rest' : 'exercise';
	}
	finish(timestamp: number) {
		if (
			!Number.isFinite(timestamp) ||
			timestamp < this.now ||
			this.state === 'ready' ||
			this.state === 'finished'
		)
			return;
		this.tick(timestamp);
		if (this.current || this.state === 'rest' || this.state === 'paused') this.end();
	}
	setRounds(rounds: number): boolean {
		if (
			(this.state !== 'ready' && this.state !== 'paused') ||
			!Number.isSafeInteger(rounds) ||
			rounds < this.round ||
			(this.workout.repeat && 'duration' in this.workout.repeat)
		)
			return false;
		this.workout.repeat = { rounds };
		return true;
	}
}
