<script lang="ts">
	import { isGentle, needsFootLandmarks } from './gentle-motion';
	import { onMount, untrack, tick } from 'svelte';
	import { categoryFor, defaults, type Category, type Layout } from './workout-layout';
	import { resolve } from '$app/paths';
	import { beforeNavigate } from '$app/navigation';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { duration as timeLabel, liveClock as clock } from './duration';
	import { reportActivity, unverified } from './evidence';
	import { coverageLabel } from './coverage';
	import GoalEditor from '../routes/goals/GoalEditor.svelte';
	import { exercises, form } from '../routes/goals/labels';
	import { preferences, saving } from './preferences';
	import { isPrototype, randomId } from './scenarios';
	import { Portal } from 'bits-ui';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import { plannedSeconds } from './calendar';
	import Play from '@lucide/svelte/icons/play';
	import AudioModeButton from './AudioModeButton.svelte';
	import Info from '@lucide/svelte/icons/info';
	import { Ban, Check } from '@lucide/svelte';
	import { Session, encodeWorkout, preparation, type Workout } from './workout';
	import { acknowledge } from './activity';
	import {
		activitySnapshot,
		hasEffort,
		activityEntry,
		continuation,
		type ActivityListener,
		type ActivitySnapshot
	} from './lifecycle';
	import {
		recording,
		resolvePlan,
		saveWorkout,
		saveDraft,
		loadDraft,
		interruption,
		temporaryKey,
		discardDraft,
		history,
		type HistoryData,
		enableAndSave,
		updateEffort,
		type Effort
	} from './history';
	import { localDay } from './goals';
	import { recapFacts, recapGoal, recapHeadline, type RecapGoal } from './recap';
	import type { ExerciseId, PoseFrame, TrackingUpdate } from './motion';
	import { camera } from './camera';
	import { workoutAudio } from './workout-audio';
	import { workoutBusy } from './offline';
	import { name, feedback, reps, staticExercise, movementGuide } from './words';
	import {
		rankedReplacements,
		replacementOptions,
		avoidExercise,
		saveFeedback,
		currentChoices,
		feedbackChange,
		continuation as generateExtra
	} from './today';
	import { filteredExercises, members } from './exercise-categories';
	import { reliefOptions, offerRescue, type Rescue } from './relief';
	import Skeleton from './Skeleton.svelte';
	import Demo from './Demo.svelte';
	import ReplacementSheet from './ReplacementSheet.svelte';
	import Plan from '#lib/Plan.svelte';

	import type { WorkoutIntent } from './intent';
	import ReferencePlayer from './ReferencePlayer.svelte';
	let {
		workout,
		trainerTest: testing = false,
		launchIntent,
		onretry,
		model: preferredModel,
		cameraId = $bindable(''),
		sound = $bindable(),
		onexit,
		fromGoal = false,
		onactivity,
		cameraEnabled = $bindable(),
		campaign,
		planId,
		quick
	}: {
		workout: Workout;
		trainerTest?: boolean;
		launchIntent?: WorkoutIntent;
		onretry: (next: Workout) => void;
		model: 'mediapipe' | 'movenet';
		cameraId?: string;
		sound: boolean;
		onexit: (returnToGoal: boolean, completed: boolean) => void;
		fromGoal?: boolean;
		onactivity?: ActivityListener;
		cameraEnabled: boolean;
		campaign: boolean;
		planId?: string;
		quick: boolean;
	} = $props();
	// Teardown must still use this run's policy after navigation changes page state.
	const trainerTest = untrack(() => testing);
	const nl = getLocale() === 'nl';
	let category = $state<Category>();
	const manual = $state<Partial<Record<Category, Layout>>>({});
	const layout = $derived(category && (manual[category] ?? defaults[category]));
	const layouts = {
		mirror: [m.player_mirror(), m.player_expand_mirror(), undefined],
		guide: [m.player_guide(), m.player_expand_guide(), undefined],
		equal: [m.player_equal(), m.player_split(), undefined]
	} as const;
	function selectLayout(value: Layout) {
		if (category) manual[category] = value;
	}
	function measure(node: HTMLElement) {
		const update = () => {
			const next = categoryFor(node.clientWidth, node.clientHeight);
			if (next) category = next;
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(node);
		return () => observer.disconnect();
	}
	const replay = import.meta.env.VITE_REPLAY === 'true';
	const now = () => (replay ? virtual : performance.now() / 1000);
	let virtual = 0,
		gone = false;
	let stage = $state<
		'loading' | 'recover' | 'ready' | 'countdown' | 'exercise' | 'rest' | 'summary' | 'finalizing'
	>('loading');
	let paused = $state(false),
		timer = $state(false),
		error = $state<'' | 'camera' | 'model'>(''),
		connecting = $state(false);
	let panel = $state<'end' | 'swap' | ''>('');
	let helpOpen = $state(false);
	let leaving = false;
	let player: HTMLElement;
	async function focusAction(event?: Event) {
		if (stage === 'ready' && event) return;
		event?.preventDefault();
		await tick();
		if (!gone && !panel && !helpOpen) player.querySelector<HTMLButtonElement>('.main-btn')?.focus();
	}
	let rescue = $state<Rescue>();
	let gentle: ExerciseId | undefined;
	let breakSeconds = $state<number>();
	let breakUntil = 0;
	function workoutChoices() {
		return { ...currentChoices(), intensity: workout.intensity };
	}
	const restrictions = untrack(() => workout.trainer?.restrictions);
	const prescribed = restrictions && filteredExercises(restrictions);
	let permitted = replacementOptions(workoutChoices()).filter(
		(id) => !prescribed || prescribed.includes(id)
	);
	let swapping = $state(false),
		exclusion = $state('');
	let setupSeconds = $state(5);
	let countdown = $state(5),
		deadline = 0;
	let original = untrack(() => plannedSeconds(workout));
	let intent = $state.raw(untrack(() => launchIntent));
	let pauses = 0,
		refusedCamera = false,
		extended = false;
	let acknowledged = false;
	let extra = $state.raw<Workout>();
	let waiting = $state(false),
		decision = $state(false);
	let video: HTMLVideoElement | undefined, source: ReturnType<typeof camera> | undefined;
	let backdrop: HTMLVideoElement | undefined;
	function attachBackdrop(node: HTMLVideoElement) {
		backdrop = node;
		return () => {
			node.srcObject = null;
			backdrop = undefined;
		};
	}
	function syncBackdrop() {
		if (backdrop) backdrop.srcObject = video?.srcObject ?? null;
	}
	function preview(node: HTMLVideoElement) {
		video = node;
		return () => {
			if (video === node) video = undefined;
		};
	}
	let image = $state.raw<PoseFrame | null>(null),
		signal = $state.raw<TrackingUpdate | null>(null);
	let lastCapture = -Infinity,
		generation = 0;
	let count = $state(0),
		held = $state(0),
		quality = $state<number | null>(null);
	const audio = workoutAudio(
		() => sound && !paused && !gone && !document.hidden,
		getLocale,
		name,
		() => (trainerTest ? sound : $preferences.speech)
	);
	let simulating = false;
	const create = (plan: Workout) => {
		const next = new Session(plan, (score) => {
			if (simulating) return;
			activity('step');
			audio.complete(score);
		});
		next.guided = quick && !campaign;
		next.autoStartNext = true;
		next.morePrep = next.guided && !!currentChoices().morePrep;
		return next;
	};
	let session = $state.raw(create(untrack(() => workout)));
	// Keep one detector per session. MoveNet has ankles but no heels or toes.
	const model = $derived(
		session.workout.steps.some((step) => 'exercise' in step && needsFootLandmarks(step.exercise))
			? 'mediapipe'
			: preferredModel
	);
	const compatible = (id: ExerciseId) => model === 'mediapipe' || !needsFootLandmarks(id);
	let sessionId: string = randomId(),
		origin = 0,
		startClock = 0,
		endClock = 0;
	let canSave = $state(false),
		eligible = $state(true),
		finalized = $state(false);
	let lastSaved = -1,
		writes = Promise.resolve();
	type Draft = {
		countdown?: number;
		fromGoal?: boolean;
		permitted?: ExerciseId[];
		breakSeconds?: number;
		planId?: string;
		original?: number;
		effort?: Effort;
		snapshot: ActivitySnapshot;
		origin: number;
		clock: number;
		end: number;
		state: ReturnType<Session['checkpoint']>;
		recipe: string;
		campaign: boolean;
		early?: boolean;
	};
	type Recovery = { sessionId: string; state: Draft };
	let recovery = $state.raw<Recovery>();
	function clearTemporary() {
		try {
			sessionStorage.removeItem(temporaryKey);
		} catch {
			// Storage may be disabled, including in embedded browsers.
		}
	}
	let goalOpen = $state(false);
	let stored = $state.raw<HistoryData>(),
		trackingOpen = $state(false);
	let failedTracking = $state(false);
	let saved = $state(false),
		early = $state(false),
		adaptation = $state('');
	let offer = $state({ seconds: 120, goal: false }),
		credit = $state.raw<RecapGoal>(),
		retryWorkout = $state.raw<Workout>(),
		rating = $state<Effort>();
	const effortChoices: Effort[] = ['too-easy', 'just-right', 'too-hard'];
	let summary = $state.raw<ActivitySnapshot>();
	let summaryStart = $state.raw<Date>();
	function snapshot(): ActivitySnapshot {
		const data = activitySnapshot(session);
		return {
			...data,
			pauses,
			refusedCamera,
			extended,
			intent,
			shortened: session.shortened || (early && session.elapsed < original),
			sessionId,
			verificationEligible:
				eligible &&
				!timer &&
				data.results.every((r) => r.source === 'camera' && !isGentle(r.exercise))
		};
	}
	function periodLabel(row: NonNullable<RecapGoal>) {
		const dates = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' });
		const range = dates.formatRange(new Date(row.start + 'T12:00'), new Date(row.end + 'T12:00'));
		const label = saved && row.qualified ? m.studio_counts() : m.studio_activity();
		return `${label} · ${row.before} → ${saved ? row.after : row.before}/${row.goal.minimumNrOfWorkouts} · ${range}`;
	}
	function activity(event: Parameters<ActivityListener>[0]) {
		if (!trainerTest && onactivity && !isPrototype()) onactivity(event, snapshot());
	}
	function draft(): Draft {
		return {
			countdown: stage === 'countdown' ? countdown : undefined,
			fromGoal,
			permitted,
			breakSeconds,
			planId,
			original,
			early,
			effort: rating,
			snapshot: snapshot(),
			origin,
			clock: startClock,
			end: endClock,
			state: session.checkpoint(),
			recipe: encodeWorkout(workout),
			campaign
		};
	}
	function checkpoint(force = false) {
		if (
			!canSave ||
			finalized ||
			session.state === 'ready' ||
			(session.elapsed < 1 &&
				!session.current?.held &&
				!session.current?.reps &&
				!session.rejected.length &&
				!session.signals.gentle &&
				!session.signals.offered &&
				!session.shortened) ||
			(!force && session.elapsed - lastSaved < 3)
		)
			return;
		lastSaved = session.elapsed;
		const state = draft();
		const id = sessionId;
		writes = writes
			.then(async () => {
				await saveDraft(id, state);
			})
			.catch((error) => console.warn('Could not save workout draft', error));
	}
	async function initialize() {
		if (trainerTest) return begin();
		canSave = recording();
		recovery = campaign
			? await loadDraft<Draft>().catch(() => undefined)
			: await interruption<Draft>(encodeWorkout(workout), planId);
		if (gone) return;
		if (recovery) {
			stage = 'recover';
			return;
		}
		begin();
	}
	async function resolveDraft(resume: boolean) {
		if (!recovery) return;
		const { sessionId: id, state: d } = recovery;
		recovery = undefined;
		clearTemporary();
		if (!resume) {
			if (!canSave) return begin();
			try {
				if (d.state.current) d.snapshot.results.push({ ...d.state.current, endedAt: d.end });
				if (hasEffort(d.snapshot))
					await saveWorkout(d.snapshot, d.origin, d.clock, d.end, model, d.effort, d.planId);
				else await discardDraft(id);
			} catch (error) {
				console.warn('Could not finalize workout draft', error);
			}
			if (!gone) begin();
			return;
		}
		sessionId = id;
		fromGoal = d.fromGoal ?? fromGoal;
		permitted = d.permitted ?? permitted;
		breakSeconds = d.breakSeconds;
		breakUntil = now() + (breakSeconds ?? 0);
		original = d.original ?? original;
		intent = d.snapshot.intent;
		pauses = d.snapshot.pauses ?? 0;
		refusedCamera = !!d.snapshot.refusedCamera;
		extended = !!d.snapshot.extended;
		early = !!d.early;
		rating = d.effort;
		session = create(d.snapshot.workout);
		// Rebase timestamps from the previous page's monotonic clock.
		origin = Date.now() - now() * 1000;
		const offset = (d.origin - origin) / 1000;
		startClock = d.clock + offset;
		endClock = d.end + offset;
		for (const result of [...d.snapshot.results, d.state.current]) {
			if (result?.startedAt !== undefined) result.startedAt += offset;
			if (result?.endedAt !== undefined) result.endedAt += offset;
		}
		if (d.countdown !== undefined && !d.state.setup) {
			session.useTimer(d.state.timer);
		} else session.restore(d.state, d.snapshot, now());
		eligible = false;
		timer = d.state.timer;
		if (session.state === 'finished') recap(endClock);
		else {
			paused = true;
			if (d.countdown !== undefined) {
				countdown = d.countdown;
				swapping = !!d.state.setup;
				live = view();
				stage = 'countdown';
			} else sync();
			if (!timer && cameraEnabled) void connect();
			else useTimer(false);
		}
	}
	function view() {
		const {
			step,
			current,
			round,
			stepIndex,
			elapsed,
			remaining,
			circuitRemaining,
			nextExercise,
			workout
		} = session;
		const shortBy = Math.max(0, Math.min(remaining ?? 0, circuitRemaining ?? Infinity) - 10);
		return {
			step,
			current: current && { ...current },
			round,
			stepIndex,
			elapsed: Math.floor(elapsed),
			total: circuitRemaining === null ? 0 : Math.floor(elapsed + circuitRemaining + 1e-8),
			shortBy,
			shortTotal:
				circuitRemaining === null ? 0 : Math.floor(elapsed + circuitRemaining - shortBy + 1e-8),
			remaining: Math.ceil(Math.min(remaining ?? Infinity, circuitRemaining ?? Infinity)),
			nextExercise,
			workout
		};
	}
	let live = $state.raw(untrack(view));
	const prep = $derived(stage === 'loading' || stage === 'ready' || stage === 'countdown');
	const activeId = $derived(
		prep && !swapping
			? live.workout.steps.find((s) => 'exercise' in s)!.exercise
			: 'exercise' in live.step
				? live.step.exercise
				: live.nextExercise
	);
	const remainingFraction = $derived.by(() => {
		if (breakSeconds !== undefined) return breakSeconds / 30;
		if (stage === 'rest' && 'rest' in live.step) return live.remaining / live.step.rest;
		if (stage !== 'exercise' || !live.current) return;
		if (timer || live.current.adjusted || 'duration' in live.step) {
			return live.remaining / (live.remaining + live.current.elapsed || 1);
		}
		if ('reps' in live.step) return 1 - count / live.step.reps;
		if ('hold' in live.step) return 1 - live.current.continuous / live.step.hold;
	});
	const lost = $derived(!timer && !paused && signal?.status === 'lost');
	const dual = $derived(!!activeId && !timer && !error && !connecting && stage !== 'loading');
	const canPause = $derived(
		!panel && !error && !connecting && ['exercise', 'countdown', 'rest'].includes(stage)
	);
	function togglePause() {
		if (paused) return play();
		if (stage === 'exercise' || stage === 'rest') pauses++;
		session.transitionPause();
		pause();
		if (swapping) checkpoint(true);
	}
	function shortcut(event: KeyboardEvent) {
		if (
			event.code !== 'Space' ||
			!canPause ||
			event.repeat ||
			event.defaultPrevented ||
			event.ctrlKey ||
			event.altKey ||
			event.metaKey ||
			event.shiftKey ||
			document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]')
		)
			return;
		if (
			event.target instanceof HTMLElement &&
			(event.target.isContentEditable ||
				event.target.closest(
					'button,input,textarea,select,summary,a,[role="button"],[role="radio"]'
				))
		)
			return;
		event.preventDefault();
		togglePause();
	}
	function sessionChoices() {
		const preferences = workoutChoices();
		const restricted = replacementOptions(preferences).filter((id) => !permitted.includes(id));
		return {
			...preferences,
			exact: undefined,
			excludedExercises: [
				...new Set([...(preferences.excludedExercises ?? []), ...restricted, ...session.rejected])
			]
		};
	}
	function alternatives() {
		const s = live.step;
		if (!('exercise' in s)) return;
		const recent = session.results
			.filter((r) => r.elapsed || r.reps || r.held)
			.slice(-3)
			.map((r) => r.exercise);
		const pool = 'filter' in s && s.filter ? filteredExercises(s.filter) : undefined;
		const allowed = (id: ExerciseId) =>
			compatible(id) &&
			(!pool || pool.includes(id)) &&
			(!('group' in s && s.group) || members[s.group].includes(id)) &&
			(!('reps' in s) || !staticExercise(id)) &&
			(!('hold' in s) || staticExercise(id));
		const prefs = sessionChoices();
		const ranked = rankedReplacements(
			s.exercise,
			live.nextExercise ?? undefined,
			recent,
			prefs,
			allowed
		);
		if (stage === 'exercise') {
			const pool = replacementOptions(prefs).filter(allowed);
			ranked.suggestions = reliefOptions(
				s.exercise,
				pool,
				session.rejected,
				recent,
				live.nextExercise,
				session.changed
			).map((id) => ({ id, kind: id === ranked.easier ? 'easier' : 'different' }));
		}
		ranked.more = replacementOptions(prefs).filter(
			(id) =>
				permitted.includes(id) &&
				id !== s.exercise &&
				allowed(id) &&
				!ranked.suggestions.some((s) => s.id === id)
		);
		return ranked;
	}
	let choices = $state.raw<ReturnType<typeof alternatives>>();
	function sync() {
		if (session.state === 'finished') {
			recap();
			return;
		}
		if (session.state === 'ready') return;
		if (generation !== session.epoch) {
			generation = session.epoch;
			image = null;
			lastCapture = now();
		}
		live = view();
		if (session.setup) {
			swapping = true;
			image = signal = null;
			if (session.setup.ready || (paused && stage === 'recover')) stage = 'ready';
			else prepare();
			checkpoint(true);
			return;
		}
		stage = 'rest' in live.step ? 'rest' : 'exercise';
		signal = session.update;
		quality = live.current?.quality ?? null;
		count = live.current?.reps ?? 0;
		held = live.current?.held ?? 0;
		audio.update(session, live.nextExercise);
		checkpoint();
	}
	function run(t: number) {
		if (leaving) return;
		if (breakSeconds !== undefined && !helpOpen && !panel)
			breakSeconds = Math.max(0, Math.ceil(breakUntil - t));
		if (paused || connecting || error) return;
		if (stage === 'countdown') {
			countdown = Math.max(0, deadline - t);
			audio.countdown(countdown);
			if (countdown > 0) return;
			if (swapping) {
				session.resume(deadline);
				swapping = false;
			} else {
				origin = Date.now() - t * 1000;
				startClock = deadline;
				session.start(deadline);
				activity('start');
			}
		} else if (stage !== 'exercise' && stage !== 'rest') return;
		endClock = t;
		session.tick(t);
		sync();
		if (!timer && stage === 'exercise' && t - lastCapture > 0.65) {
			receive(
				{ timestamp: t, width: 1, height: 1, points: {}, missing: true, provider: model },
				epoch()
			);
		}
	}
	const epoch = () => session.epoch;
	function receive(frame: PoseFrame, token: number) {
		if (
			timer ||
			paused ||
			token !== epoch() ||
			frame.timestamp <= lastCapture ||
			stage !== 'exercise'
		)
			return;
		lastCapture = frame.timestamp;
		image = frame;
		const previousSeconds = Math.floor(held);
		const observation = session.observe(frame, token);
		if (observation?.status === 'lost') eligible = false;
		// A target rep can advance the step during observe, before sync replaces the tally.
		if (observation?.rep)
			player
				.querySelector('[data-rep-count]')
				?.animate([{ color: 'var(--mint)' }, { color: 'var(--mint)', offset: 0.35 }, {}], 220);
		sync();
		if (observation?.rep || Math.floor(held) > previousSeconds) audio.rep();
	}
	function prepare() {
		if (stage === 'loading' && (!session.setup || session.setup.ready)) {
			stage = 'ready';
			paused = false;
			return;
		}
		stage = 'countdown';
		live = view();
		countdown = session.setup?.seconds ?? setupSeconds;
		deadline = now() + countdown;
		paused = document.hidden || !!panel || helpOpen;
		image = signal = null;
		quality = null;
		count = held = 0;
		if (!countdown) run(deadline);
		else if (activeId) audio.prepare(activeId, countdown);
	}
	function begin() {
		stage = 'loading';
		if (cameraEnabled && !timer) void connect();
		else useTimer();
	}
	function disconnect() {
		source?.close();
		source = undefined;
		connecting = false;
		image = signal = null;
	}
	async function connect(resume = false) {
		disconnect();
		connecting = true;
		error = '';
		await tick();
		if (gone || !connecting || !video) return;
		const active = camera(
			video,
			model,
			resolve('/'),
			() => !document.hidden && !paused && stage === 'exercise',
			epoch,
			receive,
			(kind) => {
				if (source !== active || gone) return;
				if (stage === 'exercise') eligible = false;
				pause();
				disconnect();
				error = kind;
			},
			cameraId
		);
		source = active;
		if (!replay && !(await active.start())) return;
		if (gone || source !== active) return;
		connecting = false;
		lastCapture = now();
		if (stage === 'loading') prepare();
		else if (resume) play();
	}
	function toggleCamera() {
		const resume = !paused || !!error;
		if (!timer) {
			refusedCamera = true;
			cameraEnabled = false;
			useTimer(resume);
			return;
		}
		pause();
		cameraEnabled = true;
		timer = false;
		session.useTimer(false);
		if (stage === 'exercise' || stage === 'rest') sync();
		void connect(resume);
	}
	async function fallback() {
		// A failed connection is not a decision to disable camera tracking.
		error = '';
		await tick();
		if (!gone) useTimer();
	}
	function useTimer(resume = true) {
		pause();
		disconnect();
		error = '';
		timer = true;
		eligible = false;
		session.useTimer();
		if (stage === 'exercise' || stage === 'rest') sync();
		if (stage === 'loading') prepare();
		else if (resume) play();
	}
	function pause() {
		if (paused) return;
		audio.stop();
		paused = true;
		if (stage === 'countdown') countdown = Math.max(0, deadline - now());
		if (stage === 'exercise' || stage === 'rest') {
			endClock = now();
			session.pause(endClock);
			sync();
			checkpoint(true);
		}
	}
	function play() {
		if (helpOpen) return;
		breakSeconds = undefined;
		panel = '';
		if (error || connecting || document.hidden) return;
		if (stage === 'countdown') deadline = now() + countdown;
		if (stage === 'exercise' || stage === 'rest') {
			session.resume(now());
			sync();
		}
		paused = false;
	}
	function skip(manual = false) {
		audio.stop();
		panel = '';
		if (stage === 'countdown') {
			deadline = now();
			paused = false;
			run(deadline);
			return;
		}
		pause();
		if (session.state !== 'paused') return;
		if (stage === 'exercise') {
			eligible = false;
			if (!manual && !campaign && activeId) {
				exclusion = '';
			}
		}
		session.skip(manual, now());
		paused = false;
		sync();
		checkpoint(true);
	}
	function avoid(id: ExerciseId) {
		if (trainerTest) return;
		const result = avoidExercise(id);
		if (result !== 'unavailable') {
			session.reject(id);
			checkpoint(true);
		}
		exclusion =
			result === 'unavailable'
				? m.studio_no_alternative()
				: `${name(id)} · ${result === 'temporary' ? m.studio_temporary_exclusion() : m.studio_excluded()}`;
	}
	function changeExercise() {
		audio.stop();
		choices = alternatives();
		panel = 'swap';
	}
	function makeEasier() {
		if (panel) return;
		pause();
		if (session.state !== 'paused' || stage !== 'exercise') return;
		session.requestRelief();
		checkpoint(true);
		choices = alternatives();
		exclusion = '';
		panel = 'swap';
	}
	function adjust(kind: 'short' | 'slow' | 'small') {
		if (!session.current || session.state !== 'paused') return;
		if (kind === 'short') session.shorten();
		if (kind === 'slow') session.current.slow = true;
		if (kind === 'small') {
			if (!timer) useTimer(false);
			session.current.small = true;
		}
		checkpoint(true);
		play();
	}
	function confirmFinish() {
		if (panel === 'end') return;
		helpOpen = false;
		pause();
		if (session.state === 'finished') return;
		rescue = undefined;
		const signals = session.signals;
		if (
			!trainerTest &&
			!campaign &&
			!signals.offered &&
			signals.latest &&
			breakSeconds === undefined
		) {
			gentle = undefined;
			if (signals.latest === 'gentle' && (session.circuitRemaining ?? 0) >= 60) {
				const pool = replacementOptions({
					...sessionChoices(),
					standing: true,
					easy: true,
					quiet: true
				})
					.filter(isGentle)
					.filter(compatible);
				if (activeId)
					gentle = reliefOptions(
						activeId,
						pool,
						session.rejected,
						session.results.slice(-3).map((r) => r.exercise),
						live.nextExercise,
						true
					)[0];
			}
			rescue = offerRescue(signals, !!gentle);
			if (rescue) checkpoint(true);
		}
		panel = 'end';
	}
	function takeBreak() {
		panel = '';
		breakSeconds = 30;
		breakUntil = now() + 30;
		checkpoint(true);
	}
	function gentleMinute() {
		if (!gentle || rescue !== 'gentle') return;
		panel = '';
		session.rescue(gentle, now());
		sync();
		checkpoint(true);
	}
	function replace(id: ExerciseId) {
		if (swapping) return;
		audio.stop();
		if (session.state === 'ready' && activeId) {
			setupSeconds = preparation(activeId, id, 0, !timer, session.morePrep).seconds;
		}
		session.replace(id);
		panel = '';
		if (session.state === 'ready') live = view();
		else sync();
	}
	function simulateCompletion() {
		if (!isPrototype() || campaign || recovery || summary || simulating) return;
		simulating = true;
		session.beginSimulation();
		audio.stop();
		disconnect();
		error = '';
		eligible = false;
		timer = true;
		const t = now();
		if (session.state === 'exercise' || session.state === 'rest') session.pause(t);
		session.useTimer();
		session.guided = false;
		if (session.state === 'ready') {
			origin = Date.now() - t * 1000;
			startClock = t;
			session.start(t);
		} else session.resume(t);
		swapping = false;
		const before = session.elapsed;
		session.tick(t + plannedSeconds(session.workout) + 1);
		simulating = false;
		recap(t + session.elapsed - before);
	}
	function finish() {
		if (trainerTest) return leave();
		panel = '';
		audio.stop();
		disconnect();
		if (session.state === 'ready') {
			if (!campaign) clearTemporary();
			leave();
			return;
		}
		early = true;
		swapping = false;
		session.finish(now());
		recap();
	}
	async function goalInfo(data: ActivitySnapshot, start: Date) {
		if (campaign) return;
		try {
			const records = await history();
			if (summary !== data || gone) return;
			stored = records;
			const entry = activityEntry(data, start);
			const day = localDay(entry.start);
			const goal = records.goals.find((g) => g.start <= day && (!g.end || g.end >= day));
			if (!goal) return;
			credit = recapGoal(goal, records.workouts, { ...entry, sessionId });
			if (canSave) offer = continuation(entry, goal, original);
		} catch (error) {
			console.warn('Could not load workout progress', error);
		} finally {
			if (summary === data && decision && !gone) {
				extra = generateExtra(
					offer.seconds,
					data.results.map((r) => r.exercise),
					sessionChoices()
				);
				waiting = false;
			}
		}
	}
	function confirmActivity() {
		if (campaign || stage !== 'summary' || !session.results.some(unverified)) return;
		reportActivity(session.results);
		eligible = false;
		recap(endClock, true);
	}
	function recap(finishedAt = now(), confirmed = false) {
		if (trainerTest) return leave();
		if ((stage === 'summary' && !confirmed) || stage === 'finalizing') return;
		if (!campaign) clearTemporary();
		disconnect();
		panel = '';
		stage = 'summary';
		paused = false;
		endClock = finishedAt;
		summaryStart = new Date(origin + startClock * 1000);
		summary = snapshot();
		const facts = recapFacts(summary);
		if (facts.state === 'prepared' && !facts.simulated) {
			finalized = true;
			if (canSave) void writes.then(() => discardDraft(sessionId)).catch(console.warn);
			leave();
			return;
		}
		if (facts.state === 'participated')
			audio.finish(session.results.at(-1)?.partial ?? true, !early && facts.complete);
		else audio.stop();
		if (facts.performed.length || facts.simulated) checkpoint(true);
		else if (canSave) void writes.then(() => discardDraft(sessionId)).catch(console.warn);
		const attempted = facts.state === 'attempted' && !facts.simulated;
		decision = !early && !campaign && !attempted;
		waiting = decision;
		extra = undefined;
		offer = continuation(activityEntry(summary, new Date()), undefined, original);
		stored = undefined;
		credit = undefined;
		if (attempted && !campaign) {
			retryWorkout = generateExtra(
				original,
				summary.results.map((r) => r.exercise),
				{
					...sessionChoices(),
					standing: true,
					easy: true,
					quiet: true
				}
			);
		} else void goalInfo(summary, summaryStart);
		if (!campaign && (facts.performed.length || facts.simulated)) void finalize(false);
	}
	function extend() {
		if (!summary || stage !== 'summary' || !decision || !extra || (canSave && !saved)) return;
		audio.stop();
		const t = now();
		session.extend(Math.floor(summary.elapsed + 1e-8) + offer.seconds, t, extra);
		session.pause(t);
		if (session.current)
			session.setup = preparation(
				summary.results.at(-1)!.exercise,
				session.current.exercise,
				0,
				!timer,
				session.morePrep
			);
		live = view();
		extended = swapping = true;
		finalized = saved = acknowledged = false;
		decision = false;
		summary = undefined;
		checkpoint(true);
		trackingOpen = false;
		failedTracking = false;
		begin();
	}
	function payload(result: ActivitySnapshot): Parameters<typeof saveWorkout> {
		return [result, origin, startClock, endClock, model, rating, planId];
	}
	async function enableTracking() {
		if (stage !== 'summary' || !summary || canSave) return;
		stage = 'finalizing';
		try {
			if (!(await enableAndSave(...payload(summary)))) throw new Error('workout-not-saved');
			failedTracking = false;
			$saving = recording();
			canSave = saved = true;
			finalized = true;
			trackingOpen = false;
			stage = 'summary';
			return finalize();
		} catch {
			failedTracking = true;
		}
		stage = 'summary';
	}
	function rate(value: Effort) {
		if (stage !== 'summary') return;
		const answer = rating === value ? undefined : value;
		rating = answer;
		if (!campaign) {
			const outcome = saveFeedback(
				answer === 'too-hard'
					? 'hard'
					: answer === 'too-easy'
						? 'easy'
						: answer
							? 'right'
							: undefined,
				sessionId,
				session.workout
			);
			const change = feedbackChange();
			adaptation = !answer
				? m.studio_restored()
				: change === 'variation'
					? m.studio_variation()
					: change === 'different'
						? m.studio_different()
						: change === 'recovery'
							? m.studio_recovery()
							: change === 'progression'
								? m.studio_progression()
								: change === 'repeat'
									? m.studio_repeat()
									: m.studio_unchanged();
			if (outcome === 'temporary') adaptation += ` ${m.studio_temporary()}`;
		}
		if (saved)
			writes = writes
				.then(async () => {
					await updateEffort(sessionId, answer);
				})
				.catch((error) => console.warn('Could not update workout effort', error));
		else checkpoint(true);
	}
	async function finalize(exit = true) {
		if (stage === 'finalizing' || !summary) return;
		stage = 'finalizing';
		const result = summary;
		const facts = recapFacts(result, stored?.workouts, summaryStart);
		if (exit && !facts.performed.length && !facts.simulated && !campaign) return leave();
		// A failed local write may be retried. The host request must never be replayed.
		if (!finalized) {
			finalized = true;
			if (result.verificationEligible && !isPrototype()) onactivity?.('finish', result);
		}
		await writes;
		if (!canSave && !campaign && !acknowledged) {
			try {
				if (planId) await resolvePlan(planId, result);
				if (facts.state === 'participated' && !facts.simulated)
					acknowledge(
						sessionId,
						new Date(origin + startClock * 1000),
						Math.floor(result.elapsed + 1e-8),
						facts.outcome
					);
				acknowledged = true;
			} catch (error) {
				console.warn('Could not finalize workout', error);
				stage = 'summary';
				return;
			}
		}
		if (canSave && !saved && hasEffort(result)) {
			try {
				if (!(await saveWorkout(...payload(result))) && !recording()) {
					canSave = false;
					$saving = false;
					stage = 'summary';
					return;
				}
				saved = true;
			} catch (error) {
				console.warn('Could not save workout', error);
				stage = 'summary';
				return;
			}
		}
		if (exit) leave();
		else stage = 'summary';
	}
	function leave() {
		if (leaving) return;
		leaving = true;
		audio.stop();
		disconnect();
		if (campaign) window.parent.postMessage({ type: 'EXIT' }, '*');
		else onexit(fromGoal, !!summary);
	}
	function visibility(hidden: boolean) {
		if (!hidden) return;
		pause();
		audio.stop();
		if (trainerTest) return;
		checkpoint(true);
		if (
			(!canSave || session.state === 'ready' || extended) &&
			!campaign &&
			!leaving &&
			!summary &&
			!recovery &&
			(stage === 'countdown' || session.state === 'paused')
		) {
			try {
				// A synchronous, tab-only handoff. Never enqueue unsaved activity in history.
				sessionStorage.setItem(temporaryKey, JSON.stringify({ sessionId, state: draft() }));
			} catch {
				clearTemporary();
			}
		}
	}
	beforeNavigate((navigation) => {
		if (trainerTest) return;
		if (leaving || summary || recovery || (session.state === 'ready' && stage !== 'countdown'))
			return;
		if (navigation.type === 'leave') {
			// Browser-owned exits cannot show a custom dialog. Save before teardown.
			visibility(true);
			return;
		}
		navigation.cancel();
		confirmFinish();
	});
	onMount(() => {
		workoutBusy.set(true);
		void initialize();
		let raf = 0;
		const frame = () => {
			run(now());
			raf = requestAnimationFrame(frame);
		};
		if (!replay) raf = requestAnimationFrame(frame);
		const vis = () => visibility(document.hidden);
		const hide = () => {
			visibility(true);
			if (source) {
				disconnect();
				error = 'camera';
			}
		};
		document.addEventListener('visibilitychange', vis);
		window.addEventListener('pagehide', hide);
		if (replay)
			Object.assign(window, {
				__alez: {
					now,
					epoch,
					visibility,
					advance: (s: number) => {
						virtual += Math.max(0, s);
						run(virtual);
					},
					frame: (f: PoseFrame, token = epoch()) => {
						virtual = Math.max(virtual, f.timestamp);
						receive(f, token);
					}
				}
			});
		return () => {
			gone = true;
			hide();
			cancelAnimationFrame(raf);
			workoutBusy.set(false);
			document.removeEventListener('visibilitychange', vis);
			window.removeEventListener('pagehide', hide);
			if (replay) Reflect.deleteProperty(window, '__alez');
		};
	});
	function focusTitle(node: HTMLElement) {
		void tick().then(() => node.focus());
	}
</script>

{#snippet avoidAction(id: ExerciseId)}
	<AlertDialog.Root>
		<AlertDialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" class="h-auto min-h-11 whitespace-normal">
					<Ban data-icon="inline-start" />
					{m.studio_avoid()} · {name(id)}
				</Button>
			{/snippet}
		</AlertDialog.Trigger>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>{m.studio_avoid_confirm({ exercise: name(id) })}</AlertDialog.Title>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
				<AlertDialog.Action onclick={() => avoid(id)}>{m.studio_avoid_yes()}</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/snippet}

{#if isPrototype() && !trainerTest && !campaign && !summary && !recovery && (stage !== 'loading' || connecting || error)}
	{@const label = m.studio_simulate_label()}
	<Portal to="#prototype-action">
		<div class="flex items-center pl-1">
			<span aria-hidden="true">·</span>
			<button
				type="button"
				class="flex h-6 items-center gap-1 rounded px-1 font-semibold whitespace-nowrap hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2"
				title={label}
				onclick={simulateCompletion}
			>
				<FastForward size={15} aria-hidden="true" />
				{m.studio_simulate()}
			</button>
		</div>
	</Portal>
{/if}

<svelte:window onkeydown={shortcut} />
<section
	{@attach (node: HTMLElement) => {
		player = node;
	}}
	class="player"
	data-view={dual ? layout : 'solo'}
	class:immersive={!recovery && !summary}
	data-testid="stage"
	data-trainer-test={trainerTest || undefined}
	data-stage={stage}
	data-immersive="true"
>
	<div class="stable-size" {@attach measure}></div>
	<div
		class={recovery || summary ? 'sheet' : 'reference-shell dark'}
		class:timer={timer && !summary && !recovery}
	>
		{#if recovery}
			<h1 tabindex="-1" {@attach focusTitle}>
				{m.studio_interrupted()} · {clock(Math.floor(recovery.state.snapshot.elapsed))}
			</h1>
			{#if !campaign && !recovery.state.campaign && recovery.state.planId === planId && recovery.state.recipe === encodeWorkout(workout)}
				<Button onclick={() => void resolveDraft(true)}>{m.resume()}</Button>
			{/if}
			<Button variant="outline" onclick={() => void resolveDraft(false)}>
				{canSave ? m.studio_start_fresh() : m.studio_discard_fresh()}
			</Button>
		{:else if summary}
			{@const facts = recapFacts(summary, stored?.workouts, summaryStart)}
			{@const seconds = Math.floor(summary.elapsed + 1e-8)}
			{@const duration = seconds ? timeLabel(seconds) : ''}
			{@const headline = recapHeadline(summary, facts, saved ? credit : undefined, nl, duration)}
			{@const busy = stage === 'finalizing'}
			{@const today = localDay(new Date())}
			{#if facts.state === 'attempted' && !facts.simulated && !campaign}
				<h1 tabindex="-1" {@attach focusTitle}>{headline}</h1>
				{@const missing = summary.results.filter(unverified)}
				{@const work = Math.floor(missing.reduce((sum, r) => sum + r.elapsed, 0) + 1e-8)}
				{#if missing.length}
					{#each missing as r (r)}
						<p>{name(r.exercise)} · {coverageLabel(r)}</p>
					{/each}
					{#if work && !facts.performed.length}
						<p>{m.motion_scope()}</p>
						<Button
							class="h-auto min-h-11 whitespace-normal"
							disabled={busy}
							onclick={confirmActivity}
						>
							{m.motion_confirm({ duration: timeLabel(work) })}
						</Button>
					{/if}
				{/if}
				{#if retryWorkout}
					<p>{m.studio_retry_prompt()}</p>
					<Button disabled={busy} onclick={() => retryWorkout && onretry(retryWorkout)}>
						{m.studio_retry()}
					</Button>
				{/if}
				<Button variant="outline" disabled={busy} onclick={() => void finalize()}>
					{m.studio_today()}
				</Button>
			{:else}
				<h1 tabindex="-1" {@attach focusTitle} aria-live="polite">{headline}</h1>
				{@const incomplete = summary.results.find(
					(r) => r.coverage && (r.coverage !== 'measured' || r.source === 'manual' || unverified(r))
				)}
				{#if incomplete}<p>{name(incomplete.exercise)} · {coverageLabel(incomplete)}</p>{/if}
				{#if facts.simulated || facts.completed.length || (duration && !headline.includes(duration)) || facts.returning}
					<div class="soft">
						{#if facts.simulated}
							<strong class="digits">{clock(seconds)}</strong>
						{:else}
							{#if duration && !headline.includes(duration)}
								<strong class="text-xl">
									{facts.complete
										? m.studio_completed({ amount: duration })
										: m.studio_workout_time({ duration })}
								</strong>
							{/if}
							{#if facts.completed.length}
								<strong>{m.studio_completed({ amount: exercises(facts.completed.length) })}</strong>
							{/if}
							{#if facts.returning && facts.state === 'participated' && !(saved && credit?.reached)}
								<p>{m.studio_returning()}</p>
							{/if}
						{/if}
					</div>
				{/if}
				<Button
					class="start-workout h-auto min-h-12 w-full gap-2.5 whitespace-normal"
					disabled={busy}
					onclick={() => void finalize()}
				>
					<Check data-icon="inline-start" />
					{finalized && canSave && hasEffort(summary) && !saved && !busy
						? m.retry()
						: campaign
							? m.close_task()
							: m.dash_done()}
				</Button>
				{#if decision && (!canSave || saved)}
					{#if waiting || extra}
						<Button
							variant="outline"
							class="h-auto min-h-12 w-full gap-2.5 whitespace-normal"
							disabled={waiting || busy}
							onclick={extend}
						>
							<Play fill="currentColor" data-icon="inline-start" />
							{#if waiting}{m.loading()}{:else}
								{offer.goal
									? m.studio_continue_goal({ duration: timeLabel(offer.seconds) })
									: m.studio_continue_duration({ duration: timeLabel(offer.seconds) })}
							{/if}
						</Button>
					{/if}
				{/if}
				{#if campaign && !summary.verificationEligible}<p>
						{m.studio_unverified()}
					</p>{/if}
				{#if facts.state === 'participated' || facts.simulated}{@render difficulty()}{/if}
				{#if canSave && hasEffort(summary)}<p role="status">
						{saved ? m.studio_saved() : m.studio_save_on_finish()}
					</p>{/if}
				{#if finalized && canSave && hasEffort(summary) && !saved && !busy}<Button
						variant="outline"
						onclick={leave}
					>
						{m.studio_leave()}
					</Button>{/if}
				{#if !campaign}
					{#if !canSave && !$saving && hasEffort(summary)}
						<p>
							{m.studio_track_prompt()}
						</p>
						<AlertDialog.Root
							bind:open={trackingOpen}
							onOpenChange={(open) => {
								if (open) failedTracking = false;
							}}
						>
							<AlertDialog.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="outline" disabled={busy}>
										{m.dashboard_enable()}
									</Button>
								{/snippet}
							</AlertDialog.Trigger>
							<AlertDialog.Content
								class="max-h-[90dvh] overflow-y-auto sm:max-w-sm"
								escapeKeydownBehavior={busy ? 'ignore' : 'close'}
							>
								<AlertDialog.Header>
									<AlertDialog.Title>
										{m.studio_enable_prompt()}
									</AlertDialog.Title>
									<AlertDialog.Description>{m.studio_save_scope()}</AlertDialog.Description>
								</AlertDialog.Header>
								{#if failedTracking}
									<Alert.Root
										variant="destructive"
										class="text-left"
										{@attach focusTitle}
										tabindex={-1}
									>
										<Alert.Title>
											{m.studio_enable_error()}
										</Alert.Title>
										<Alert.Description>
											{m.studio_retry_save()}
										</Alert.Description>
									</Alert.Root>
								{/if}
								<div class="flex flex-col gap-2">
									<Button
										class="h-auto min-h-11 whitespace-normal"
										disabled={busy}
										onclick={enableTracking}
									>
										{failedTracking ? m.retry() : m.studio_include()}
									</Button>
									<AlertDialog.Cancel
										class="h-auto min-h-11 whitespace-normal"
										disabled={busy}
										variant="outline"
									>
										{m.edit_cancel()}
									</AlertDialog.Cancel>
								</div>
							</AlertDialog.Content>
						</AlertDialog.Root>
					{:else if !canSave && $saving}<p>
							{m.studio_track_next()}
						</p>{/if}
					{#if stored?.goals.some((g) => !g.end || g.end >= today)}
						<Plan
							workout={session.workout}
							intent={summary.intent}
							timerOnly={timer}
							choices={currentChoices()}
						/>
					{/if}
					{#if exclusion}<p role="status">{exclusion}</p>{/if}
				{/if}
				<Collapsible.Root>
					<Collapsible.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="secondary" class="group w-full justify-between">
								{m.studio_details()}
								<ChevronDown
									data-icon="inline-end"
									class="transition-transform group-aria-expanded:rotate-180"
								/>
							</Button>
						{/snippet}
					</Collapsible.Trigger>
					<Collapsible.Content forceMount class="mt-3 text-left data-[state=closed]:hidden">
						{#if !campaign && finalized && !busy && stored && facts.complete && !facts.simulated && !stored.goals.some((g) => !g.end || g.end >= today)}
							<Dialog.Root bind:open={goalOpen}>
								<Dialog.Trigger>
									{#snippet child({ props })}
										<Button {...props} variant="outline">
											{m.dashboard_personal_goal()}
										</Button>
									{/snippet}
								</Dialog.Trigger>
								<Dialog.Content
									showCloseButton={false}
									class="flex max-h-[92dvh] min-w-0 flex-col gap-0 overflow-hidden p-0"
								>
									<GoalEditor
										data={stored}
										{today}
										recapSeconds={seconds}
										pending={!canSave && !$saving ? payload(summary) : undefined}
										showSimulation={false}
										close={() => (goalOpen = false)}
										onsaved={(included) => {
											if (included) canSave = saved = true;
											void finalize();
										}}
									/>
								</Dialog.Content>
							</Dialog.Root>
						{/if}
						{#if credit}
							<p>{periodLabel(credit)}</p>
							<p>
								{m.studio_target()}:
								{#if credit.goal.minimumDuration}{m.home_each({
										target: timeLabel(credit.goal.minimumDuration)
									})}{/if}
								{#if credit.goal.minimumNrOfExercises}{exercises(
										credit.goal.minimumNrOfExercises
									)}{/if}
								{#if credit.goal.minimumQuality !== undefined}
									· {form(credit.goal)}{/if}
							</p>
							{#if !saved}
								<p>{m.studio_not_counted()}</p>
							{/if}
						{/if}
						<p>
							{m.active_time()}: {clock(seconds)} · {m.studio_intervals()}: {clock(
								Math.floor(facts.intervals + 1e-8)
							)} · {m.rest_title()}: {clock(Math.floor(facts.rest + 1e-8))}
						</p>
						<p>
							{m.studio_includes_rest()}
							{m.completed_rounds()}: {summary.completedRounds}
						</p>
						{#if facts.performed.length !== facts.completed.length}
							<p>
								{m.studio_performed({
									amount: exercises(facts.performed.length),
									count: facts.completed.length
								})}
							</p>
						{/if}
						<Item.Group class="pt-3">
							{#each summary.results.filter((r) => facts.segments.includes(r) || unverified(r)) as result (result)}
								<Item.Root variant="outline" size="sm" data-testid="result">
									<Item.Content class="min-w-0">
										<Item.Header>
											<Item.Title class="line-clamp-none">
												{name(result.exercise)}
											</Item.Title><strong>
												{result.elapsed < 1
													? `< ${m.setup_s({ n: 1 })}`
													: clock(Math.floor(result.elapsed + 1e-8))}
											</strong>
										</Item.Header>
										<Item.Description class="line-clamp-none">
											{#if unverified(result)}
												{coverageLabel(result)}
											{:else}{result.skipped
													? m.studio_skipped()
													: result.adjusted
														? m.studio_adjusted()
														: result.partial
															? m.partial()
															: m.complete()} · {result.source === 'manual'
													? m.studio_manual()
													: result.source === 'timer'
														? m.studio_timer()
														: staticExercise(result.exercise)
															? m.held_s({ n: result.held.toFixed(1) })
															: reps(result.reps)}
												{#if result.coverage && (result.source === 'manual' || result.coverage !== 'measured')}
													· {coverageLabel(result)}
												{/if}
											{/if}
										</Item.Description>
										{#if result.source === 'camera'}
											<Item.Description class="line-clamp-none" data-testid="quality-score">
												{m.form_quality()}: {result.quality === null
													? m.not_scored()
													: `${result.quality}/100`}
											</Item.Description>
											<Item.Description class="line-clamp-none">
												{m.time_lost({
													n: result.lost.toFixed(1)
												})}{#if staticExercise(result.exercise)}
													· {m.longest({ n: result.longest.toFixed(1) })}{/if}
											</Item.Description>{/if}
									</Item.Content>
								</Item.Root>
							{/each}
						</Item.Group>
					</Collapsible.Content>
				</Collapsible.Root>
			{/if}
			{#snippet difficulty()}
				<strong>{m.studio_effort()}</strong>
				<div class="actions">
					{#each [m.studio_easy(), m.studio_right(), m.studio_hard()] as label, i (label)}
						<Button
							variant={rating === effortChoices[i] ? 'default' : 'outline'}
							aria-pressed={rating === effortChoices[i]}
							disabled={stage === 'finalizing'}
							onclick={() => rate(effortChoices[i])}
						>
							{label}
						</Button>
					{/each}
				</div>
				{#if adaptation && !campaign}
					<p role="status">{adaptation}</p>
				{/if}
				{#if rating && !campaign}
					<Button variant="ghost" disabled={busy} onclick={() => rating && rate(rating)}>
						{m.commit_undo()}
					</Button>
				{/if}
			{/snippet}
		{:else}
			{#if error}
				<Dialog.Root open>
					<Dialog.Content
						class="max-h-[90dvh] overflow-y-auto sm:max-w-sm"
						showCloseButton={false}
						onEscapeKeydown={(event: Event) => event.preventDefault()}
						onInteractOutside={(event: Event) => event.preventDefault()}
					>
						<Dialog.Header>
							<Dialog.Title>
								{error === 'camera' ? m.player_camera_unavailable() : m.player_model_unavailable()}
							</Dialog.Title>
							<Dialog.Description>
								{m.player_timer_available()}
								{#if campaign}{m.studio_no_credit()}{/if}
							</Dialog.Description>
						</Dialog.Header>
						<div class="flex flex-col gap-2">
							<Button
								class="h-auto min-h-11 whitespace-normal"
								aria-describedby="fallback-scope"
								onclick={fallback}
							>
								{m.player_no_camera()}
							</Button>
							<p id="fallback-scope" class="text-sm text-muted-foreground">{m.fallback_scope()}</p>
							<Button class="min-h-11" variant="outline" onclick={() => void connect()}>
								{m.retry()}
							</Button>
							{#if trainerTest}<Button variant="outline" onclick={leave}>
									{m.back_setup()}
								</Button>{/if}
						</div>
						<Collapsible.Root class="rounded-lg bg-muted">
							<Collapsible.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" class="group min-h-11 w-full justify-start">
										<Info data-icon="inline-start" />
										{m.player_troubleshoot()}
										<ChevronDown
											data-icon="inline-end"
											class="ml-auto transition-transform group-aria-expanded:rotate-180"
										/>
									</Button>
								{/snippet}
							</Collapsible.Trigger>
							<Collapsible.Content
								class="flex flex-col gap-3 px-3 pb-3 text-sm text-muted-foreground"
							>
								<p>{error === 'camera' ? m.camera_error() : m.player_model_help()}</p>
							</Collapsible.Content>
						</Collapsible.Root>
					</Dialog.Content>
				</Dialog.Root>
			{/if}
			{#snippet feed()}
				<video
					class="backdrop"
					{@attach attachBackdrop}
					muted
					autoplay
					playsinline
					aria-hidden="true"
				></video>
				<video
					{@attach preview}
					onplaying={syncBackdrop}
					onemptied={syncBackdrop}
					muted
					autoplay
					playsinline
					aria-label={m.preview()}
				></video>
				{#if image && !paused && stage !== 'rest'}<div class="overlay">
						<Skeleton frame={image} />
					</div>{/if}
				{#if lost}<div class="tracking-shade" data-testid="tracking-overlay">
						<strong role="status">
							<span data-testid="tracking-warning">{m.lost()}</span> · {m.player_frame()}
						</strong>
						<Button variant="secondary" class="min-h-11 shrink-0" onclick={toggleCamera}>
							{m.motion_timer()}
						</Button>
					</div>{/if}
			{/snippet}
			{#snippet audioControl()}
				<AudioModeButton bind:sound {campaign} localOnly={trainerTest} onmodechange={audio.stop} />
			{/snippet}
			{#snippet options()}
				{#if panel === '' && breakSeconds === undefined}{@render workoutOptions()}{/if}
			{/snippet}
			<ReferencePlayer
				onTestExit={trainerTest ? leave : undefined}
				{feed}
				{audioControl}
				{instructions}
				{options}
				{stage}
				{activeId}
				{live}
				{layout}
				{layouts}
				{dual}
				{timer}
				{paused}
				{lost}
				tracking={stage === 'exercise' && !timer && !paused && signal?.status === 'tracking'}
				{canPause}
				{campaign}
				{swapping}
				{countdown}
				{breakSeconds}
				{remainingFraction}
				{count}
				{held}
				{quality}
				{selectLayout}
				{toggleCamera}
				{confirmFinish}
				prepare={() => {
					prepare();
					void focusAction();
				}}
				{togglePause}
				{makeEasier}
				skip={() => {
					skip();
					void focusAction();
				}}
				{focusTitle}
				busy={!!panel || connecting || !!error}
				coaching={activeId && signal ? feedback(activeId, signal) : ''}
				change={changeExercise}
			/>
			{#if panel === 'swap' && choices && activeId}
				<ReplacementSheet
					player
					{choices}
					{replace}
					explain={stage === 'exercise'}
					cancel={() => (panel = '')}
					resume={stage === 'ready' ? undefined : play}
					onCloseAutoFocus={focusAction}
					cancelLabel={stage === 'ready' ? m.edit_cancel() : m.studio_resume_original()}
				>
					{#snippet quick()}
						<Button
							variant="outline"
							class="h-auto min-h-11 shrink-0 flex-col gap-1 whitespace-normal"
							onclick={takeBreak}
						>
							{m.studio_extra_rest()}
							<span class="text-xs text-muted-foreground">{m.studio_rest_paused()}</span>
						</Button>
						{#if live.shortBy > 0}
							<Button
								variant="outline"
								class="h-auto min-h-11 shrink-0 flex-col gap-1 whitespace-normal"
								onclick={() => adjust('short')}
							>
								{m.studio_continue_short()}
								<span class="text-xs text-muted-foreground">
									{live.shortTotal
										? m.studio_short_total({ duration: timeLabel(live.shortTotal) })
										: m.studio_short_saves({ duration: timeLabel(Math.ceil(live.shortBy)) })}
								</span>
							</Button>
						{/if}
					{/snippet}
					{#snippet relief()}
						{#if stage === 'exercise'}
							{#if !staticExercise(activeId) && !live.current?.slow}
								<Button variant="outline" class="min-h-11 shrink-0" onclick={() => adjust('slow')}>
									{m.studio_slow()}
								</Button>
							{/if}
							{#if !live.current?.small && !session.rejectedSmall.includes(activeId) && ['march-in-place', 'side-steps', 'standing-side-bends', 'standing-side-leg-raises'].includes(activeId)}
								<Button
									variant="outline"
									class="h-auto min-h-11 shrink-0 whitespace-normal"
									onclick={() => adjust('small')}
								>
									{m.studio_small_notice()}
								</Button>
							{/if}
						{/if}
					{/snippet}
					{#if stage !== 'ready'}
						{#if !choices.suggestions.length}<Button variant="outline" onclick={() => skip()}>
								{m.studio_skip()}
							</Button>{/if}
						{#if !trainerTest && !exclusion}{@render avoidAction(activeId)}{:else if exclusion}<p
								role="status"
							>
								{exclusion}
							</p>{/if}
					{/if}
				</ReplacementSheet>
			{/if}
			{#if panel === 'end' || (panel !== 'swap' && breakSeconds !== undefined)}
				<div class="pane options">
					{#if panel === 'end'}
						<Dialog.Root
							open
							onOpenChange={(open) => {
								if (!open) play();
							}}
						>
							<Dialog.Content
								onCloseAutoFocus={focusAction}
								showCloseButton={false}
								class="max-h-[94dvh] overflow-y-auto sm:max-w-md [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal"
							>
								<Dialog.Header>
									<Dialog.Title>
										{m.studio_end()}
									</Dialog.Title>
								</Dialog.Header>
								<Button onclick={finish}>
									{m.studio_finish()}
								</Button>
								<Button variant="outline" onclick={play}>{m.resume()}</Button>
								{#if rescue === 'gentle'}
									<p>
										{m.studio_gentle_prompt()}
									</p>
									<Button variant="outline" onclick={gentleMinute}>
										{m.studio_gentle()}
									</Button>
								{:else if rescue === 'break'}
									<p>
										{m.studio_break_prompt()}
									</p>
									<Button variant="outline" onclick={takeBreak}>
										{m.studio_break()}
									</Button>
								{/if}
							</Dialog.Content>
						</Dialog.Root>
					{:else}
						<strong tabindex="-1" {@attach focusTitle}>{m.rest_title()}</strong>
						<Button onclick={play}>{m.resume()}</Button>
						<Button variant="outline" onclick={confirmFinish}>
							{m.studio_finish()}
						</Button>
					{/if}
				</div>
			{/if}
			{#snippet instructions(exercise: ExerciseId)}
				{@const info = m.studio_instructions()}
				<Dialog.Root
					bind:open={helpOpen}
					onOpenChange={(open) => {
						if (open && canPause) pause();
						if (!open && breakSeconds !== undefined) breakUntil = now() + breakSeconds;
					}}
				>
					<Dialog.Trigger>
						{#snippet child({ props })}<Button
								{...props}
								variant="ghost"
								size="icon-lg"
								aria-label={info}
								title={info}
							>
								<Info />
							</Button>{/snippet}
					</Dialog.Trigger>
					<Dialog.Content
						onCloseAutoFocus={focusAction}
						class="max-h-[90dvh] overflow-y-auto sm:max-w-sm"
					>
						<Dialog.Header>
							<Dialog.Title>{name(exercise)}</Dialog.Title>
							<Dialog.Description>
								{stage === 'ready' ? m.studio_timer_waits() : m.paused()}
							</Dialog.Description>
						</Dialog.Header>
						<div class="rounded-xl bg-studio-paper p-2">
							<Demo {exercise} slow={live.current?.slow} small={live.current?.small} />
						</div>
						<ol class="flex list-decimal flex-col gap-3 pl-5 text-sm marker:font-bold">
							<li>
								{timer ? m.studio_clear_space() : movementGuide(exercise).camera}
							</li>
							<li>
								{live.current?.small ? m.studio_smaller_range() : movementGuide(exercise).movement}
							</li>
							{#if stage === 'ready'}<li>
									{m.studio_start_tip()}
								</li>{/if}
						</ol>
						<Dialog.Close>
							{#snippet child({ props })}<Button {...props}>
									{m.studio_got_it()}
								</Button>{/snippet}
						</Dialog.Close>
					</Dialog.Content>
				</Dialog.Root>
			{/snippet}
			{#snippet workoutOptions()}
				{#if connecting}
					<p role="status">{m.loading()}</p>
				{:else if timer && stage === 'exercise' && ('reps' in live.step || 'hold' in live.step)}
					<Button variant="outline" onclick={() => skip(true)}>
						{m.studio_mark_complete()}
					</Button>
				{/if}
				{#if !timer && campaign}
					<p>{m.studio_no_credit()}</p>
				{/if}
			{/snippet}
		{/if}
	</div>
</section>

<style>
	.player {
		min-height: 100dvh;
		background: var(--studio-paper);
		padding: max(1rem, env(safe-area-inset-top)) max(0.625rem, env(safe-area-inset-right))
			max(1rem, env(safe-area-inset-bottom)) max(0.625rem, env(safe-area-inset-left));
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.sheet,
	.soft {
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: clamp(0.5rem, 1.5dvh, 1.125rem);
		border-radius: 1.4rem;
		padding: clamp(0.75rem, 3vw, 1.5rem);
		text-align: center;
	}
	.sheet {
		background: var(--card);
		max-width: 36rem;
		margin: auto;
		border: 1px solid var(--border);
	}
	.soft {
		background: var(--studio-paper);
		border-radius: 1rem;
		align-items: center;
	}
	h1 {
		font-size: clamp(1.6rem, 6vw, 2.4rem);
		font-weight: 720;
		letter-spacing: -0.04em;
		line-height: 1.1;
	}
	p {
		color: var(--muted-foreground);
		font-size: 0.92rem;
	}
	.actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		flex-wrap: wrap;
	}
	.actions :global(button) {
		flex: 1;
	}
	.player :global(button:not(.workout-surface button)) {
		min-height: 2.75rem;
		height: auto;
		white-space: normal;
		max-width: 100%;
		cursor: pointer;
	}
	.sheet :global(.primary) {
		--primary: #fc9252;
		--primary-foreground: var(--color-studio-ink);
		min-height: 3.375rem;
	}
	.digits {
		font-size: clamp(2rem, 12vw, 5rem);
		font-weight: 680;
		line-height: 1.05;
		letter-spacing: -0.055em;
	}
	.immersive {
		position: fixed;
		inset: 0;
		height: 100dvh;
		overflow: auto;
		overscroll-behavior: contain;
		isolation: isolate;
		padding: 0;
		background: #101719;
		container: player / size;
	}
	.reference-shell {
		height: 100%;
		display: flex;
		flex-direction: column;
	}
	.reference-shell .options {
		flex: none;
		padding: 6px;
	}
	/* Browser chrome changes the fit, not the remembered category. */
	.stable-size {
		position: fixed;
		inset: 0 0 auto;
		height: 100vh;
		height: 100lvh;
		visibility: hidden;
		pointer-events: none;
	}
	.overlay {
		pointer-events: none;
	}
	video,
	.overlay {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		transform: scaleX(-1);
	}
	.tracking-shade {
		position: absolute;
		inset: 0;
		background: rgb(155 24 18 / 48%);
		display: flex;
		flex-wrap: wrap;
		align-content: end;
		gap: 0.25rem;
		align-items: end;
		padding: 0.5rem;
	}
	.tracking-shade strong {
		color: white;
		background: #481710ee;
		padding: 0.4rem 0.65rem;
		border-radius: 0.65rem;
		font-size: clamp(0.75rem, 3cqw, 1rem);
		line-height: 1.15;
	}
	@container visual (height < 110px) {
		.tracking-shade {
			padding: 2px;
		}
		.tracking-shade strong {
			max-width: calc(100% - 44px);
			padding: 3px;
		}
	}
	.options:not(:has(> *)) {
		display: none;
	}
	.options {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		text-align: center;
	}
	.options p {
		font-size: 0.8rem;
		padding: 0.2rem;
	}
</style>
