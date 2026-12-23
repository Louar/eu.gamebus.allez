<script lang="ts">
	import { isGentle, needsFootLandmarks } from './gentle-motion';
	import { onMount, untrack, tick } from 'svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import Expand from '@lucide/svelte/icons/expand';
	import PanelLeft from '@lucide/svelte/icons/panel-left';
	import PanelRight from '@lucide/svelte/icons/panel-right';
	import Columns2 from '@lucide/svelte/icons/columns-2';
	import PersonStanding from '@lucide/svelte/icons/person-standing';
	import { categoryFor, defaults, type Category, type Layout } from './workout-layout';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { timeLabel } from '../routes/goals/edit-labels';
	import GoalEditor from '../routes/goals/GoalEditor.svelte';
	import { exercises, form } from '../routes/goals/labels';
	import { preferences, saving } from './preferences';
	import { isPrototype, randomId } from './scenarios';
	import { Portal } from 'bits-ui';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import { plannedSeconds } from './calendar';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import AudioModeButton from './AudioModeButton.svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import CameraOff from '@lucide/svelte/icons/camera-off';
	import Info from '@lucide/svelte/icons/info';
	import Feather from '@lucide/svelte/icons/feather';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import { ArrowLeftRight, Ban, Check, Flag } from '@lucide/svelte';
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
	import { name, feedback, clock, reps, staticExercise, movementGuide } from './words';
	import {
		rankedReplacements,
		replacementOptions,
		avoidExercise,
		saveFeedback,
		currentChoices,
		feedbackChange,
		continuation as generateExtra
	} from './today';
	import { members } from './exercise-categories';
	import { reliefOptions, reason, offerRescue, type Rescue } from './relief';
	import Skeleton from './Skeleton.svelte';
	import Demo from './Demo.svelte';
	import ReplacementSheet from './ReplacementSheet.svelte';
	import Plan from '#lib/Plan.svelte';

	import type { WorkoutIntent } from './intent';
	import type ReferencePlayer from './ReferencePlayer.svelte';
	let {
		player: Player,
		workout,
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
		player?: typeof ReferencePlayer;
		workout: Workout;
		launchIntent?: WorkoutIntent;
		onretry: (next: Workout) => void;
		model: 'mediapipe' | 'movenet';
		cameraId?: string;
		sound: boolean;
		onexit: () => void;
		fromGoal?: boolean;
		onactivity?: ActivityListener;
		cameraEnabled: boolean;
		campaign: boolean;
		planId?: string;
		quick: boolean;
	} = $props();
	const nl = getLocale() === 'nl';
	let category = $state<Category>();
	const manual = $state<Partial<Record<Category, Layout>>>({});
	const layout = $derived(category && (manual[category] ?? defaults[category]));
	const layouts = {
		mirror: [m.player_mirror(), m.player_expand_mirror(), PanelLeft],
		guide: [m.player_guide(), m.player_expand_guide(), PanelRight],
		equal: [m.player_equal(), m.player_split(), Columns2]
	} as const;
	function selectLayout(value: string) {
		if (category && Object.hasOwn(layouts, value)) manual[category] = value as Layout;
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
	let rescue = $state<Rescue>();
	let gentle: ExerciseId | undefined;
	let breakSeconds = $state<number>();
	let breakUntil = 0;
	let permitted = replacementOptions(currentChoices());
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
		() => $preferences.speech
	);
	let simulating = false;
	const create = (plan: Workout) => {
		const next = new Session(plan, (score) => {
			if (simulating) return;
			activity('step');
			audio.complete(score);
		});
		next.guided = quick && !campaign;
		next.autoStartNext = !!Player;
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
	let recovery = $state.raw<{ sessionId: string; state: Draft }>();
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
		const label =
			saved && row.qualified
				? nl
					? 'Telt mee voor je doel'
					: 'Counts toward your goal'
				: nl
					? 'Activiteit'
					: 'Activity';
		return `${label} · ${row.before} → ${saved ? row.after : row.before}/${row.goal.minimumNrOfWorkouts} · ${range}`;
	}
	function continueLabel(seconds: number) {
		if (nl) return `Ga nog ${timeLabel(seconds)} door`;
		if (seconds % 60) return `Continue for ${seconds} more ${seconds === 1 ? 'second' : 'seconds'}`;
		return `Continue for ${seconds / 60} more ${seconds === 60 ? 'minute' : 'minutes'}`;
	}
	function activity(event: Parameters<ActivityListener>[0]) {
		if (onactivity && !isPrototype()) onactivity(event, snapshot());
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
		const draft: Draft = {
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
		const id = sessionId;
		writes = writes
			.then(async () => {
				await saveDraft(id, draft);
			})
			.catch((error) => console.warn('Could not save workout draft', error));
	}
	async function initialize() {
		canSave = recording();
		if (canSave) {
			try {
				recovery = await loadDraft<Draft>();
			} catch (error) {
				console.warn('Could not load workout draft', error);
			}
			if (gone) return;
			if (recovery) {
				stage = 'recover';
				return;
			}
		}
		begin();
	}
	async function resolveDraft(resume: boolean) {
		if (!recovery) return;
		const { sessionId: id, state: d } = recovery;
		recovery = undefined;
		if (!resume) {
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
		session.restore(d.state, d.snapshot, now());
		eligible = false;
		timer = d.state.timer;
		if (session.state === 'finished') recap(endClock);
		else {
			paused = true;
			sync();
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
		return {
			step,
			current: current && { ...current },
			round,
			stepIndex,
			elapsed: Math.floor(elapsed),
			total: circuitRemaining === null ? 0 : Math.ceil(elapsed + circuitRemaining - 1e-8),
			canShorten: remaining !== null && Math.min(remaining, circuitRemaining ?? Infinity) > 10,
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
	const total = $derived(live.total);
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
		const preferences = currentChoices();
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
		const allowed = (id: ExerciseId) =>
			compatible(id) &&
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
		ranked.more = replacementOptions(currentChoices()).filter(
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
		if (breakSeconds !== undefined) breakSeconds = Math.max(0, Math.ceil(breakUntil - t));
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
		paused = document.hidden || !!panel;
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
		refusedCamera = true;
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
		session.reject(id);
		checkpoint(true);
		const result = avoidExercise(id);
		exclusion =
			result === 'unavailable'
				? nl
					? 'Geen alternatief beschikbaar.'
					: 'No alternative available.'
				: `${name(id)} · ${result === 'temporary' ? (nl ? 'Tijdelijk uitgesloten' : 'Temporarily excluded') : nl ? 'Uitgesloten' : 'Excluded'}`;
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
		pause();
		if (session.state === 'finished') return;
		rescue = undefined;
		const signals = session.signals;
		if (!campaign && !signals.offered && signals.latest && breakSeconds === undefined) {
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
		panel = '';
		audio.stop();
		disconnect();
		if (session.state === 'ready') {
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
	function recap(finishedAt = now()) {
		if (stage === 'summary' || stage === 'finalizing') return;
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
		checkpoint(true);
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
		if ((early || attempted) && !campaign) void finalize(false);
	}
	function extend() {
		if (!summary || stage !== 'summary' || finalized || !decision || !extra) return;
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
				? nl
					? 'Vorige aanbeveling hersteld.'
					: 'Previous recommendation restored.'
				: change === 'variation'
					? nl
						? 'Volgende keer een makkelijkere variant.'
						: 'Next time, an easier variation.'
					: change === 'different'
						? nl
							? 'Volgende keer een andere beweging.'
							: 'Next time, a different movement.'
						: change === 'recovery'
							? nl
								? 'Volgende keer meer hersteltijd.'
								: 'Next time, more recovery time.'
							: change === 'progression'
								? nl
									? 'Volgende keer iets meer uitdaging.'
									: 'Next time, a little more challenge.'
								: change === 'repeat'
									? nl
										? 'Je kunt deze training herhalen.'
										: 'You can repeat this routine.'
									: nl
										? 'Je aanbeveling blijft hetzelfde.'
										: 'Your recommendation stays the same.';
			if (outcome === 'temporary') adaptation += nl ? ' Alleen tijdelijk.' : ' Temporary only.';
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
		decision = false;
		const result = summary;
		// A failed local write may be retried. The host request must never be replayed.
		if (!finalized) {
			finalized = true;
			if (result.verificationEligible && !isPrototype()) onactivity?.('finish', result);
		}
		await writes;
		if (!canSave && !campaign && !acknowledged) {
			try {
				if (planId) await resolvePlan(planId, result);
				const facts = recapFacts(result);
				if (facts.state === 'participated' && !facts.simulated)
					acknowledge(
						sessionId,
						new Date(origin + startClock * 1000),
						Math.floor(result.elapsed + 1e-8)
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
		audio.stop();
		disconnect();
		if (campaign) window.parent.postMessage({ type: 'EXIT' }, '*');
		else onexit();
	}
	function visibility(hidden: boolean) {
		if (!hidden) return;
		pause();
		audio.stop();
		checkpoint(true);
	}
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
	<Button variant="outline" class="h-auto min-h-11 whitespace-normal" onclick={() => avoid(id)}>
		<Ban data-icon="inline-start" />
		{nl ? 'Deze oefening voortaan vermijden' : 'Avoid this exercise in future'} · {name(id)}
	</Button>
{/snippet}

{#if isPrototype() && !campaign && !summary && !recovery && (stage !== 'loading' || connecting || error)}
	{@const label = nl
		? 'Geslaagde training simuleren'
		: 'Simulate successful completion of the workout'}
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
				{nl ? 'Afronden simuleren' : 'Simulate completion'}
			</button>
		</div>
	</Portal>
{/if}

<svelte:window onkeydown={shortcut} />
<section
	class="player"
	data-view={dual ? layout : 'solo'}
	class:immersive={!recovery && !summary}
	data-testid="stage"
	data-stage={stage}
	data-immersive="true"
>
	<div class="stable-size" {@attach measure}></div>
	<div
		class={recovery || summary ? 'sheet' : Player ? 'reference-shell dark' : 'hud dark'}
		class:timer={timer && !summary && !recovery}
	>
		{#if recovery}
			<h1 tabindex="-1" {@attach focusTitle}>
				{nl ? 'Onderbroken training' : 'Interrupted workout'} · {clock(
					Math.floor(recovery.state.snapshot.elapsed)
				)}
			</h1>
			{#if !campaign && !recovery.state.campaign && recovery.state.planId === planId && recovery.state.recipe === encodeWorkout(workout)}
				<Button onclick={() => void resolveDraft(true)}>{m.resume()}</Button>
			{/if}
			<Button variant="outline" onclick={() => void resolveDraft(false)}>
				{nl
					? 'Vorige training opslaan en opnieuw starten'
					: 'Save previous workout and start fresh'}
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
				{#if retryWorkout}
					<p>{nl ? 'Wil je iets anders proberen?' : 'Want to try something different?'}</p>
					<Button disabled={busy} onclick={() => retryWorkout && onretry(retryWorkout)}>
						{nl ? 'Probeer een makkelijkere oefening' : 'Try an easier exercise'}
					</Button>
				{/if}
				<Button variant="outline" disabled={busy} onclick={() => void finalize()}>
					{nl ? 'Terug naar Vandaag' : 'Back to Today'}
				</Button>
			{:else}
				{#key decision}
					<h1 tabindex="-1" {@attach focusTitle} aria-live="polite">
						{decision && !facts.simulated
							? facts.complete
								? nl
									? 'Goed bezig!'
									: 'Nicely done!'
								: nl
									? 'Jouw activiteit'
									: 'Your activity'
							: headline}
					</h1>
				{/key}
				<div class="soft">
					{#if decision || facts.simulated}
						<strong class="digits">{clock(seconds)}</strong>
					{:else}
						{#if duration && !headline.includes(duration)}
							<strong class="text-xl">
								{duration}
								{facts.complete
									? nl
										? 'voltooid'
										: 'completed'
									: nl
										? 'trainingstijd'
										: 'workout time'}
							</strong>
						{/if}
						{#if facts.performed.length}
							<strong>
								{exercises(facts.performed.length)}
								{#if facts.completed.length !== facts.performed.length}
									{nl ? 'gedaan' : 'performed'} · {facts.completed.length}
								{/if}
								{nl ? 'voltooid' : 'completed'}
							</strong>
						{/if}
						{#if facts.returning && facts.state === 'participated' && !(saved && credit?.reached)}
							<p>{nl ? 'Je eerste training na een pauze.' : 'Your first workout after a break.'}</p>
						{/if}
					{/if}
				</div>
				{#if decision}
					{#if waiting || extra}
						<Button
							class="start-workout h-auto min-h-12 w-full gap-2.5 whitespace-normal"
							disabled={waiting}
							onclick={extend}
						>
							<Play fill="currentColor" data-icon="inline-start" />
							{#if waiting}{m.loading()}{:else}
								{offer.goal
									? nl
										? `Ga nog ${timeLabel(offer.seconds)} door om je doel te halen`
										: `Continue for ${timeLabel(offer.seconds)} to reach your goal`
									: continueLabel(offer.seconds)}
							{/if}
						</Button>
					{/if}
					<Button
						variant="outline"
						class="min-h-12 w-full gap-2.5"
						disabled={busy}
						onclick={() => void finalize(false)}
					>
						<Flag data-icon="inline-start" />
						{nl ? 'Training afronden' : 'Finish workout'}
					</Button>
				{:else}
					{#if campaign && !summary.verificationEligible}<p>
							{nl ? 'Geen geverifieerd GameBus-resultaat.' : 'No verified GameBus result.'}
						</p>{/if}
					{#if facts.state === 'participated' || facts.simulated}{@render difficulty()}{/if}
					{#if canSave && hasEffort(summary)}<p role="status">
							{saved
								? nl
									? 'Training opgeslagen.'
									: 'Workout saved.'
								: nl
									? 'Je resultaat wordt bij het afsluiten opgeslagen.'
									: 'Your result will be saved when you finish.'}
						</p>{/if}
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
								: fromGoal
									? m.goals()
									: nl
										? 'Klaar'
										: 'Done'}
					</Button>
					{#if finalized && canSave && hasEffort(summary) && !saved && !busy}<Button
							variant="outline"
							onclick={leave}
						>
							{nl ? 'Afsluiten zonder opslaan' : 'Leave without saving'}
						</Button>{/if}
					{#if !campaign}
						{#if !canSave && !$saving && hasEffort(summary)}
							<p>
								{nl ? 'Wil je je trainingen bijhouden?' : 'Want to keep track of your workouts?'}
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
											{nl ? 'Deze training opslaan' : 'Save this workout'}
										</Button>
									{/snippet}
								</AlertDialog.Trigger>
								<AlertDialog.Content
									class="max-h-[90dvh] overflow-y-auto sm:max-w-sm"
									escapeKeydownBehavior={busy ? 'ignore' : 'close'}
								>
									<AlertDialog.Header>
										<AlertDialog.Title>
											{nl ? 'Voortgang bijhouden?' : 'Enable progress tracking?'}
										</AlertDialog.Title>
										<AlertDialog.Description>{m.goal_local_privacy()}</AlertDialog.Description>
									</AlertDialog.Header>
									{#if failedTracking}
										<Alert.Root
											variant="destructive"
											class="text-left"
											{@attach focusTitle}
											tabindex={-1}
										>
											<Alert.Title>
												{nl
													? 'Bijhouden inschakelen is niet gelukt.'
													: 'Could not enable progress tracking.'}
											</Alert.Title>
											<Alert.Description>
												{nl
													? 'Probeer opnieuw om deze training op te slaan.'
													: 'Try again to include this workout.'}
											</Alert.Description>
										</Alert.Root>
									{/if}
									<div class="flex flex-col gap-2">
										<Button
											class="h-auto min-h-11 whitespace-normal"
											disabled={busy}
											onclick={enableTracking}
										>
											{failedTracking
												? m.retry()
												: nl
													? 'Bijhouden en deze training opslaan'
													: 'Enable tracking and include this workout'}
										</Button>
										<AlertDialog.Cancel
											class="h-auto min-h-11 whitespace-normal"
											disabled={busy}
											variant="outline"
										>
											{nl ? 'Annuleren' : 'Cancel'}
										</AlertDialog.Cancel>
									</div>
								</AlertDialog.Content>
							</AlertDialog.Root>
						{:else if !canSave && $saving}<p>
								{nl
									? 'Vanaf je volgende training houden we je voortgang bij.'
									: 'Tracking starts with your next workout.'}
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
									{nl ? 'Trainingsdetails' : 'Workout details'}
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
												{nl ? 'Persoonlijk doel instellen' : 'Set a personal goal'}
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
									{nl ? 'Doel per training' : 'Target per workout'}:
									{#if credit.goal.minimumDuration}{timeLabel(credit.goal.minimumDuration)}{/if}
									{#if credit.goal.minimumNrOfExercises}{exercises(
											credit.goal.minimumNrOfExercises
										)}{/if}
									{#if credit.goal.minimumQuality !== undefined}
										· {form(credit.goal)}{/if}
								</p>
								{#if !saved}
									<p>{nl ? 'Niet meegeteld zonder opslaan.' : 'Not counted unless saved.'}</p>
								{/if}
							{/if}
							<p>
								{nl ? 'Trainingstijd' : 'Workout time'}: {clock(seconds)} · {nl
									? 'Oefenintervallen'
									: 'Exercise intervals'}: {clock(Math.floor(facts.intervals + 1e-8))} · {nl
									? 'Rust'
									: 'Rest'}: {clock(Math.floor(facts.rest + 1e-8))}
							</p>
							<p>
								{nl ? 'Inclusief rust, zonder pauzes.' : 'Includes rest, excludes pauses.'}
								{m.completed_rounds()}: {summary.completedRounds}
							</p>
							<Item.Group class="pt-3">
								{#each facts.segments as result (result)}
									<Item.Root variant="outline" size="sm" data-testid="result">
										<Item.Content class="min-w-0">
											<Item.Header>
												<Item.Title class="line-clamp-none">
													{name(result.exercise)}
												</Item.Title><strong>
													{result.elapsed < 1 ? '< 1 s' : clock(Math.floor(result.elapsed + 1e-8))}
												</strong>
											</Item.Header>
											<Item.Description class="line-clamp-none">
												{result.skipped
													? nl
														? 'Overgeslagen'
														: 'Skipped'
													: result.adjusted
														? nl
															? 'Aangepast'
															: 'Adjusted'
														: result.partial
															? m.partial()
															: m.complete()} · {result.source === 'manual'
													? nl
														? 'Handmatig'
														: 'Manual'
													: result.source === 'timer'
														? 'Timer'
														: staticExercise(result.exercise)
															? m.held_s({ n: result.held.toFixed(1) })
															: reps(result.reps)}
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
			{/if}
			{#snippet difficulty()}
				<strong>{nl ? 'Hoe voelde het?' : 'How did that feel?'}</strong>
				<div class="actions">
					{#each nl ? ['Te makkelijk', 'Precies goed', 'Te zwaar'] : ['Too easy', 'Just right', 'Too hard'] as label, i (label)}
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
						{nl ? 'Ongedaan maken' : 'Undo'}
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
								{#if campaign}{nl
										? 'Zonder camera geen geverifieerd GameBus-resultaat.'
										: 'Timer mode cannot earn verified GameBus credit.'}{/if}
							</Dialog.Description>
						</Dialog.Header>
						<div class="flex flex-col gap-2">
							<Button class="h-auto min-h-11 whitespace-normal" onclick={fallback}>
								{m.player_no_camera()}
							</Button>
							<Button class="min-h-11" variant="outline" onclick={() => void connect()}>
								{m.retry()}
							</Button>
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
				{#if Player}
					<video
						class="backdrop"
						{@attach attachBackdrop}
						muted
						autoplay
						playsinline
						aria-hidden="true"
					></video>
				{/if}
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
					</div>{/if}
			{/snippet}
			{#snippet audioControl()}
				<AudioModeButton bind:sound {campaign} onmodechange={audio.stop} />
			{/snippet}
			{#snippet options()}
				{#if panel === '' && breakSeconds === undefined}{@render workoutOptions()}{/if}
			{/snippet}
			{#snippet enlarge(pane: 'mirror' | 'guide')}
				{#if dual}
					{@const target = layout === pane ? (pane === 'mirror' ? 'guide' : 'mirror') : pane}
					<Button
						class="enlarge absolute top-1 right-1"
						variant="ghost"
						size="icon-lg"
						aria-label={layouts[target][1]}
						title={layouts[target][1]}
						onclick={() => selectLayout(target)}
					>
						{#if layout === pane}<ArrowLeftRight />{:else}<Expand />{/if}
					</Button>
				{/if}
			{/snippet}
			{#if Player}
				<Player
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
					{prepare}
					{togglePause}
					{makeEasier}
					{skip}
					{focusTitle}
					busy={!!panel || connecting || !!error}
					coaching={activeId && signal ? feedback(activeId, signal) : ''}
					change={changeExercise}
				/>
			{:else}
				<div class="preview mirror" hidden={!dual}>
					{@render feed()}
					{#if dual && !lost}<span class="pane-label" aria-hidden="true">
							{m.player_mirror()}
						</span>{/if}
					{@render enlarge('mirror')}
				</div>
				<header class="pane" data-testid="session-controls">
					<div class="transport">
						<img src="{resolve('/')}icons/icon-192.png" alt="" width="32" height="32" />
						<span class="elapsed" data-testid="workout-clock">
							{clock(live.elapsed)}{#if total}<span>/{clock(total)}</span>{/if}
						</span>
					</div>
					{#if dual}
						<ToggleGroup.Root
							type="single"
							class="modes"
							bind:value={() => layout ?? '', selectLayout}
							aria-label={m.player_layout()}
						>
							{#each Object.entries(layouts) as [key, labels] (key)}
								<ToggleGroup.Item value={key} data-layout={key} aria-label={labels[1]}>
									{@const Icon = labels[2]}
									<Icon aria-hidden="true" />{labels[0]}
								</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					{/if}
					<div class="tools">
						<Button
							variant="outline"
							size="icon-lg"
							aria-label={nl ? 'Cameratracking' : 'Camera tracking'}
							title={nl ? 'Cameratracking' : 'Camera tracking'}
							aria-pressed={!timer}
							disabled={!!panel}
							onclick={toggleCamera}
						>
							{#if timer || error}<CameraOff />{:else}<Camera />{/if}
						</Button>
						{@render audioControl()}
						<Button variant="outline" aria-label={m.finish()} onclick={confirmFinish}>
							<Flag data-icon="inline-start" /><span>{m.finish()}</span>
						</Button>
					</div>
					{#if total}<Progress
							value={(100 * live.elapsed) / total}
							aria-label={m.active_time()}
						/>{/if}
				</header>
			{/if}
			{#snippet circuit()}
				{#if !quick && !prep && panel !== 'end'}
					<details class="pane circuit">
						<summary>{m.player_round({ round: live.round, step: live.stepIndex + 1 })}</summary>
						{#each live.workout.steps as s, i (i)}<p
								aria-current={i === live.stepIndex ? 'step' : undefined}
							>
								{i + 1}. {'exercise' in s ? name(s.exercise) : m.rest_title()} · {'reps' in s
									? reps(s.reps)
									: clock('hold' in s ? s.hold : 'rest' in s ? s.rest : s.duration)}
							</p>{/each}
					</details>
				{/if}
			{/snippet}
			{#if !Player && activeId}
				<div class="demonstration">
					<Demo
						exercise={activeId}
						{paused}
						slow={live.current?.slow}
						small={live.current?.small}
					/>
					<span class="pane-label" aria-hidden="true"><PersonStanding />{m.player_guide()}</span>
					{@render enlarge('guide')}
				</div>
			{/if}
			{#if panel === 'swap' && choices && activeId}
				<ReplacementSheet
					player
					{choices}
					{nl}
					{replace}
					reason={stage === 'exercise' ? reason : undefined}
					cancel={stage === 'ready' ? () => (panel = '') : play}
					cancelLabel={stage === 'ready'
						? nl
							? 'Annuleren'
							: 'Cancel'
						: nl
							? 'Oorspronkelijke oefening hervatten'
							: 'Resume original exercise'}
				>
					{#snippet relief()}
						{#if stage === 'exercise'}
							{#if live.canShorten}
								<Button
									class="h-auto min-h-11 shrink-0 whitespace-normal"
									onclick={() => adjust('short')}
								>
									{nl ? 'Nog maar 10 seconden doorgaan' : 'Continue for just 10 seconds'}
								</Button>
							{/if}
							{#if !staticExercise(activeId) && !live.current?.slow}
								<Button variant="outline" class="min-h-11 shrink-0" onclick={() => adjust('slow')}>
									{nl ? 'Langzamer tempo' : 'Slower pace'}
								</Button>
							{/if}
							{#if !live.current?.small && !session.rejectedSmall.includes(activeId) && ['march-in-place', 'side-steps', 'standing-side-bends', 'standing-side-leg-raises'].includes(activeId)}
								<Button
									variant="outline"
									class="h-auto min-h-11 shrink-0 whitespace-normal"
									onclick={() => adjust('small')}
								>
									{nl
										? 'Kleinere beweging · alleen timer, geen camerascore'
										: 'Smaller movement · timer only, no camera scoring'}
								</Button>
							{/if}
							<Button variant="outline" class="min-h-11 shrink-0" onclick={takeBreak}>
								{nl ? '30 seconden extra rust' : '30 seconds of extra recovery'}
							</Button>
						{/if}
					{/snippet}
					{#if stage !== 'ready'}
						{#if !choices.suggestions.length}<Button variant="outline" onclick={() => skip()}>
								{nl ? 'Overslaan' : 'Skip'}
							</Button>{/if}
						{#if !exclusion}{@render avoidAction(activeId)}{:else}<p role="status">
								{exclusion}
							</p>{/if}
					{/if}
				</ReplacementSheet>
			{:else if !Player}
				<div class="pane identity" data-testid="current-exercise">
					<div class="min-w-0">
						<div class="phase">
							{#if breakSeconds !== undefined}<small>
									{m.rest_title()}
								</small>{:else if paused && !error}<small>{m.paused()}</small>{:else if prep}<small>
									{stage === 'ready' && !swapping
										? nl
											? 'Eerste oefening'
											: 'First exercise'
										: m.ready()}
								</small>{:else if stage === 'exercise'}<small>{nl ? 'NU' : 'NOW'}</small>{/if}
							{@render circuit()}
						</div>
						<div class="flex items-center justify-between gap-1">
							<h1 class="min-w-0 wrap-anywhere" tabindex="-1" {@attach focusTitle}>
								{stage === 'rest' ? m.rest_title() : activeId ? name(activeId) : m.ready()}
							</h1>
							{#if activeId && stage !== 'rest'}
								{#key activeId}
									{@render instructions(activeId)}
								{/key}
							{/if}
						</div>
					</div>
					{#if live.current?.slow}<p>{nl ? 'Langzamer tempo' : 'Slower pace'}</p>{/if}
					{#if live.current?.small}<p>
							{nl ? 'Kleinere beweging · alleen timer' : 'Smaller movement · timer only'}
						</p>{/if}
				</div>
				<div class="exercise-actions">
					{#if stage === 'ready' && activeId && !panel && !connecting && !error}
						{#if !campaign && !swapping && 'exercise' in live.step}
							<Button variant="outline" onclick={changeExercise}>
								<ArrowLeftRight data-icon="inline-start" />{m.player_change()}
							</Button>
						{/if}
						<Button class="primary" onclick={prepare}>
							<Play data-icon="inline-start" />{nl ? 'Nu starten' : 'Start now'}
						</Button>
					{:else if canPause && breakSeconds === undefined}
						{#if stage === 'exercise' && !campaign}
							<Button
								variant="outline"
								aria-label={nl ? 'Maak het makkelijker' : 'Make it easier'}
								onclick={makeEasier}
							>
								<Feather data-icon="inline-start" />
								{m.player_easier_short()}
							</Button>
						{/if}
						<Button class="primary" onclick={togglePause}>
							{#if paused}<Play data-icon="inline-start" />{m.resume()}{:else}<Pause
									data-icon="inline-start"
								/>{m.pause()}{/if}
						</Button>
						{#if stage === 'exercise' && !campaign}
							<Button variant="outline" onclick={() => skip()}>
								<SkipForward data-icon="inline-start" />{nl ? 'Overslaan' : 'Skip'}
							</Button>
						{:else if stage === 'countdown'}
							<Button variant="outline" onclick={() => skip()}>
								{nl ? 'Aftellen overslaan' : 'Skip countdown'}
							</Button>
						{/if}
					{/if}
				</div>
				{#if !prep && live.nextExercise}
					<details class="compact-next">
						<summary>{nl ? 'Hierna' : 'Next'}</summary>{name(live.nextExercise)}
					</details>
					<p class="upcoming flex min-w-0 items-center gap-2" data-testid="next">
						<span class="shrink-0 text-muted-foreground">
							{nl ? 'Hierna:' : 'Next:'}
						</span>
						<span class="truncate font-bold">{name(live.nextExercise)}</span>
					</p>
				{/if}
			{/if}
			{#if !Player}
				{#if stage === 'ready' && 'exercise' in live.step}
					<div class="telemetry">
						<strong class="digits target">
							{'reps' in live.step
								? reps(live.step.reps)
								: clock('hold' in live.step ? live.step.hold : live.step.duration)}
						</strong>
					</div>
				{:else if stage !== 'ready' && stage !== 'loading'}
					<div class="pane telemetry" data-testid="exercise-progress">
						<strong
							class="digits"
							class:target={!timer &&
								stage === 'exercise' &&
								!live.current?.adjusted &&
								!('duration' in live.step)}
							data-testid="counter"
						>
							{#if breakSeconds !== undefined}{clock(breakSeconds)}
							{:else if prep}{Math.ceil(countdown)}
							{:else if stage === 'rest'}<span data-testid="rest-clock">
									{clock(live.remaining)}
								</span>
							{:else if timer || live.current?.adjusted || 'duration' in live.step}{clock(
									live.remaining
								)}
							{:else if 'reps' in live.step}{m.rep_target({ now: count, target: live.step.reps })}
							{:else if 'hold' in live.step}{m.hold_target({
									now: Math.floor(live.current?.continuous ?? 0),
									target: live.step.hold
								})}{/if}
						</strong>
						{#if stage === 'exercise' && timer && !live.current?.adjusted && 'reps' in live.step}<p>
								{reps(live.step.reps)} · {nl ? 'geschatte tijd' : 'estimated time'}
							</p>{/if}
						{#if !timer && stage === 'exercise'}
							{#if stage === 'exercise' && 'duration' in live.step && activeId}<strong>
									{staticExercise(activeId) ? m.held_s({ n: Math.floor(held) }) : reps(count)}
								</strong>{/if}
							<div class="quality" data-testid="quality-score" title={m.form_quality()}>
								<span>{m.form_quality()}: </span>
								{quality === null ? m.not_scored() : `${quality}/100`}
							</div>
							{#if activeId && signal}<p data-testid="feedback" class="coaching" role="status">
									<span class:sr-only={lost}>{feedback(activeId, signal)}</span>
								</p>{/if}
						{/if}
						{#if remainingFraction !== undefined}
							<div class="remaining" aria-hidden="true">
								<i style:transform={`scaleX(${Math.max(0, Math.min(1, remainingFraction))})`}></i>
							</div>
						{/if}
					</div>
				{/if}
			{/if}
			{#if panel !== 'swap' && (!Player || panel === 'end' || breakSeconds !== undefined)}
				<div class="pane options">
					{#if panel === 'end'}
						<Dialog.Root
							open
							onOpenChange={(open) => {
								if (!open) play();
							}}
						>
							<Dialog.Content
								showCloseButton={false}
								class="max-h-[94dvh] overflow-y-auto sm:max-w-md [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal"
							>
								<Dialog.Header>
									<Dialog.Title>
										{nl ? 'Training beëindigen?' : 'End workout?'}
									</Dialog.Title>
								</Dialog.Header>
								<Button onclick={finish}>
									{nl ? 'Training afronden' : 'Finish workout'}
								</Button>
								<Button variant="outline" onclick={play}>{m.resume()}</Button>
								{#if rescue === 'gentle'}
									<p>
										{nl
											? 'Liever wat rustiger? Ga door met 1 minuut staande oefeningen.'
											: 'Prefer a gentler workout? Continue with 1 minute of standing exercises.'}
									</p>
									<Button variant="outline" onclick={gentleMinute}>
										{nl ? 'Probeer 1 rustige minuut' : 'Try 1 gentle minute'}
									</Button>
								{:else if rescue === 'break'}
									<p>
										{nl
											? 'Iets meer tijd nodig? Neem 30 seconden pauze.'
											: 'Need a little more time? Take a 30-second break.'}
									</p>
									<Button variant="outline" onclick={takeBreak}>
										{nl ? 'Neem pauze' : 'Take a break'}
									</Button>
								{/if}
							</Dialog.Content>
						</Dialog.Root>
					{:else if breakSeconds !== undefined}
						<strong tabindex="-1" {@attach focusTitle}>{m.rest_title()}</strong>
						<Button onclick={play}>{m.resume()}</Button>
						<Button variant="outline" onclick={finish}>
							{nl ? 'Training afronden' : 'Finish workout'}
						</Button>
					{:else}
						{@render workoutOptions()}
					{/if}
				</div>
			{/if}
			{#snippet instructions(exercise: ExerciseId)}
				{@const info = nl ? 'Oefeninstructies' : 'Exercise instructions'}
				<Dialog.Root
					onOpenChange={(open) => {
						if (open && (stage === 'exercise' || stage === 'countdown')) pause();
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
					<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-sm">
						<Dialog.Header>
							<Dialog.Title>{name(exercise)}</Dialog.Title>
							<Dialog.Description>
								{stage === 'ready'
									? nl
										? 'De timer wacht tot je start.'
										: 'The timer waits until you start.'
									: m.paused()}
							</Dialog.Description>
						</Dialog.Header>
						<div class="rounded-xl bg-studio-paper p-2">
							<Demo {exercise} slow={live.current?.slow} small={live.current?.small} />
						</div>
						<ol class="flex list-decimal flex-col gap-3 pl-5 text-sm marker:font-bold">
							<li>
								{timer
									? nl
										? 'Zet je scherm goed in zicht en maak ruimte om te bewegen.'
										: 'Put your screen where you can see it and clear space to move.'
									: movementGuide(exercise).camera}
							</li>
							<li>
								{live.current?.small
									? nl
										? 'Maak de beweging kleiner, zoals in het voorbeeld.'
										: 'Use a smaller range, as shown.'
									: movementGuide(exercise).movement}
							</li>
							{#if stage === 'ready'}<li>
									{nl
										? 'Tik op Nu starten en neem je positie in. Begin na het aftellen. Met de pauzeknop kun je altijd stoppen.'
										: 'Select Start now and get into position. Move when the countdown ends. You can pause at any time.'}
								</li>{/if}
						</ol>
						<Dialog.Close>
							{#snippet child({ props })}<Button {...props}>
									{nl ? 'Begrepen' : 'Got it'}
								</Button>{/snippet}
						</Dialog.Close>
					</Dialog.Content>
				</Dialog.Root>
			{/snippet}
			{#snippet workoutOptions()}
				{#if connecting}
					<p role="status">{m.loading()}</p>
				{:else if stage !== 'loading' && stage !== 'ready'}
					{#if !Player && stage === 'rest' && !campaign}
						<Button variant="outline" onclick={() => skip()}>
							{nl ? 'Rust overslaan' : 'Skip rest'}
						</Button>
					{/if}
					{#if timer && stage === 'exercise' && ('reps' in live.step || 'hold' in live.step)}<Button
							variant="outline"
							onclick={() => skip(true)}
						>
							{nl ? 'Oefening voltooid' : 'Mark complete'}
						</Button>{/if}
				{/if}
				{#if !timer}
					{#if campaign}<p>
							{nl
								? 'Zonder camera geen geverifieerd GameBus-resultaat.'
								: 'Timer mode cannot earn verified GameBus credit.'}
						</p>{/if}
				{:else if !Player && stage === 'ready'}<p>
						{nl ? 'Alleen timer · Geen camera' : 'Timer only · No camera'}
					</p>{/if}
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
	header,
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
	.player :global(button:not(.workout-surface button)),
	summary {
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
	summary {
		padding-block: 0.65rem;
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
	.mirror,
	.demonstration {
		position: relative;
		min-height: 0;
		overflow: hidden;
		border-radius: clamp(0.75rem, 2cqw, 1.5rem);
		background: #182026;
		container: visual / size;
	}
	.mirror {
		grid-area: big;
	}
	.demonstration {
		grid-area: small;
		background:
			radial-gradient(#a0b7bc33 1px, transparent 1.3px) center / 18px 18px,
			radial-gradient(ellipse, #2c3a3f, #1d282c);
	}
	[data-view='guide'] .mirror {
		grid-area: small;
	}
	[data-view='guide'] .demonstration,
	[data-view='solo'] .demonstration {
		grid-area: big;
	}
	.pane-label,
	.hud :global(.enlarge) {
		position: absolute;
		top: clamp(4px, 2.4cqh, 20px);
		border: 1px solid #ffffff24;
		backdrop-filter: blur(12px);
		background: #101719ad;
	}
	@container visual (width < 200px) {
		.hud :global(.enlarge) {
			background: none;
			border: none;
			backdrop-filter: none;
			top: 0;
			right: 0;
			align-items: start;
			justify-content: end;
			padding: 8px;
			filter: drop-shadow(0 1px 3px #0009);
		}
	}
	.pane-label {
		left: clamp(8px, 2.4cqh, 20px);
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding-inline: 0.85rem;
		height: 40px;
		border-radius: 2rem;
		font-size: 0.875rem;
		font-weight: 700;
		pointer-events: none;
	}
	.mirror .pane-label::before {
		content: '';
		width: 8px;
		height: 8px;
		background: #88e0b5;
		border-radius: 50%;
		box-shadow: 0 0 0 3px #88e0b522;
	}
	.demonstration .pane-label {
		padding: 0;
		background: none;
		border: none;
		backdrop-filter: none;
		color: #d7e0e3;
	}
	.pane-label :global(svg) {
		width: 19px;
		color: var(--primary);
	}
	@container visual (width < 300px) or (height < 180px) {
		.pane-label {
			display: none;
		}
	}
	.hud :global(.enlarge) {
		transition-property: background-color, border-color;
		right: clamp(4px, 2.4cqh, 20px);
		border-radius: 50%;
		width: 44px;
	}
	.demonstration :global(.enlarge) {
		background: #ffffff09;
		border-color: #ffffff12;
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
	.hud {
		--gutter: clamp(0.5rem, min(2.7cqmin, 1.9cqw), 2rem);
		--primary: #fc9252;
		--primary-foreground: #172026;
		color-scheme: dark;
		color: white;
		display: grid;
		grid-template:
			'bar bar' auto 'big title' auto 'big small' minmax(7rem, 1fr)
			'big clock' auto 'big next' auto 'big actions' auto 'big options' auto / minmax(0, 1.6fr)
			minmax(21rem, 1fr);
		gap: clamp(0.3rem, 1.35cqh, 1.35rem) clamp(0.6rem, 2cqw, 2rem);
		height: 100%;
		padding: max(var(--gutter), env(safe-area-inset-top))
			max(var(--gutter), env(safe-area-inset-right)) max(var(--gutter), env(safe-area-inset-bottom))
			max(var(--gutter), env(safe-area-inset-left));
	}
	:global(body:has(#prototype-action)) .hud {
		padding-top: calc(1.5rem + max(var(--gutter), env(safe-area-inset-top)));
	}
	.hud > * {
		min-width: 0;
	}
	.hud p {
		color: #ced7dc;
		line-height: 1.3;
	}
	.hud h1:focus {
		outline: none;
	}
	.hud :global(:focus-visible:not(h1)) {
		outline: 3px solid #ffc789;
		outline-offset: 2px;
	}
	header.pane {
		grid-area: bar;
		position: relative;
		gap: 0.25rem;
		padding-bottom: 0.45rem;
	}
	@container player (width >= 820px) {
		header.pane {
			display: grid;
			grid-template-columns: 1fr auto 1fr;
		}
		.tools {
			grid-column: 3;
			justify-self: end;
		}
		.transport {
			gap: 1rem;
		}
		.elapsed {
			border-left: 1px solid #384347;
			padding-left: 1rem;
		}
	}
	.tools :global(button:not(:last-child)) {
		width: 44px;
		background: transparent;
		border-color: transparent;
		border-radius: 50%;
		box-shadow: none;
	}
	.tools :global(button[aria-pressed='false']) {
		color: var(--primary);
	}
	.tools :global(button:last-child) {
		border-radius: 0.8rem;
		border-color: #475257;
	}
	.tools :global(button svg) {
		width: 1.25rem;
		height: 1.25rem;
	}
	.tools :global(button:hover),
	.hud :global(.enlarge:hover) {
		background: #344147;
	}
	.hud :global(.modes) {
		background: #202a2e;
		border-radius: 0.85rem;
		padding: 2px;
		max-width: 100%;
	}
	.hud :global([data-layout]) {
		border-radius: 0.7rem;
		min-width: 44px;
		padding: 0 clamp(0.4rem, 1.35cqw, 1.7rem);
		font-weight: 650;
		color: #bac7cb;
		line-height: 1.1;
	}
	.hud :global([data-layout][data-state='on']) {
		background: #39454a;
		color: white;
		box-shadow:
			0 1px 3px #0003,
			inset 0 1px #ffffff12;
	}
	.hud :global([data-layout][data-state='on'] svg) {
		color: var(--primary);
	}
	@container player (width < 820px) {
		.hud :global([data-layout] svg) {
			display: none;
		}
	}
	.transport,
	.tools {
		display: flex;
		align-items: center;
		gap: clamp(0px, 2cqi, 0.625rem);
	}
	.elapsed {
		padding-inline: 0.25rem;
		font-size: clamp(0.8rem, 1.35cqw, 1.125rem);
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.elapsed span {
		color: #b6c3cb;
	}
	header :global([role='progressbar']) {
		position: absolute;
		inset: auto 0 0;
		border-radius: 0;
		height: 0.25rem;
	}
	.phase {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.circuit {
		font-size: 0.875rem;
	}
	.circuit summary {
		list-style: none;
		color: var(--primary);
		font-weight: 700;
		letter-spacing: 0.045em;
		text-transform: uppercase;
		font-size: 0.82rem;
		padding: 0;
		min-height: 0;
		cursor: pointer;
	}
	.circuit summary::-webkit-details-marker {
		display: none;
	}
	.circuit summary::after {
		content: '';
		display: inline-block;
		width: 0.44rem;
		height: 0.44rem;
		border: solid currentColor;
		border-width: 0 1.5px 1.5px 0;
		transform: translateY(-0.2rem) rotate(45deg);
		margin-left: 0.5rem;
	}
	.circuit[open] summary::after {
		transform: rotate(225deg);
	}
	.circuit p {
		padding-block: 0.35rem;
	}
	.circuit [aria-current],
	small {
		color: #ffa164;
		font-weight: 750;
	}
	small {
		font-size: clamp(0.72rem, 1vw, 1rem);
		text-transform: uppercase;
		letter-spacing: 0.09em;
	}
	.identity {
		grid-area: title;
		align-self: center;
		position: relative;
	}
	.phase {
		padding-right: 42px;
		gap: 0.45rem;
		line-height: 1.25;
		min-height: 20px;
	}
	.identity :global(button) {
		position: absolute;
		top: -10px;
		right: 0;
		color: #b0bec3;
		width: 44px;
	}
	.identity :global(button svg) {
		width: 20px;
		height: 20px;
	}
	[data-stage='rest'] .phase :is(summary, small) {
		color: #88e0b5;
	}
	.compact-next {
		display: none;
	}
	@container player (height < 362px) {
		.compact-next {
			display: block;
			grid-area: next;
			font-size: 0.875rem;
		}
		.compact-next summary {
			padding: 0;
			min-height: 0;
			cursor: pointer;
		}
		.hud .upcoming {
			display: none;
		}
	}
	.upcoming {
		grid-area: next;
	}
	.hud .upcoming {
		color: #f7f9f9;
		font-size: clamp(0.875rem, 1.17cqw, 1.2rem);
	}
	.exercise-actions {
		grid-area: actions;
		display: flex;
		gap: 0.375rem;
		align-self: center;
	}
	.exercise-actions :global(button) {
		flex: 1;
		min-height: clamp(44px, 6.8cqh, 68px);
		font-size: clamp(0.875rem, 1.2cqw, 1.25rem);
		border-radius: 0.8rem;
		padding-inline: 0.375rem;
		min-width: 0;
	}
	.exercise-actions :global(button:not(.primary)) {
		background: #222d31;
		border-color: #39454a;
	}
	.exercise-actions :global(button:not(.primary):hover) {
		background: #344147;
	}
	@container player (width >= 760px) and (height > 570px) {
		.exercise-actions {
			gap: clamp(8px, 0.8cqw, 14px);
		}
		[data-stage='exercise'] .exercise-actions :global(button) {
			flex: 1 1 auto;
			padding-inline: 0.25rem;
		}
	}
	.options:not(:has(> *)) {
		display: none;
	}
	.identity h1 {
		margin-top: 5px;
		padding-right: 36px;
		font-size: clamp(1.65rem, 2.95cqw, 3.375rem);
		letter-spacing: -0.05em;
	}
	.telemetry {
		grid-area: clock;
		align-self: center;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		container-type: inline-size;
	}
	.telemetry .digits {
		font-size: min(20cqi, 13cqh, 8rem);
		font-weight: 720;
		overflow-wrap: normal;
		white-space: nowrap;
	}
	.telemetry .digits.target {
		font-size: min(19cqi, 10cqh, 5rem);
		white-space: normal;
	}
	.telemetry > strong + strong {
		font-size: clamp(1.2rem, 6cqi, 2.5rem);
		letter-spacing: -0.04em;
		text-align: right;
	}
	.telemetry p,
	.remaining {
		grid-column: 1/-1;
	}
	.remaining {
		order: 1;
		height: clamp(4px, 0.7cqh, 6px);
		background: #344044;
		border-radius: 1rem;
		margin-block: clamp(3px, 0.8cqh, 10px);
	}
	.remaining i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--primary);
		transform-origin: left;
	}
	[data-stage='rest'] .remaining i {
		background: #88e0b5;
	}
	.telemetry .coaching {
		align-self: start;
		order: 2;
		grid-column: 1;
		font-size: 0.875rem;
		min-height: 1.3em;
	}
	.quality {
		align-self: start;
		order: 3;
		grid-column: 2;
		justify-self: end;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.8rem;
		color: #c4cfd3;
	}
	@container (width < 400px) {
		.quality span {
			position: absolute;
			clip-path: inset(50%);
			width: 1px;
			overflow: hidden;
		}
	}
	.options {
		grid-area: options;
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
	[data-view='equal'] .hud {
		grid-template:
			'bar bar bar bar' auto 'big big small small' minmax(7rem, 1fr)
			'title clock clock actions' auto 'next clock clock actions' auto 'options options options options' auto / minmax(
				0,
				2fr
			)
			minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr);
	}
	@container player (width < 1080px) and (height > 570px) {
		[data-view='equal'] .hud {
			grid-template:
				'bar bar' auto 'big small' minmax(7rem, 1fr)
				'title clock' auto 'next clock' auto 'actions actions' auto 'options options' auto / minmax(
					0,
					1fr
				)
				minmax(0, 1fr);
		}
	}
	@container player (orientation:portrait) or (width < 540px) {
		.hud {
			grid-template:
				'bar bar' auto 'big big' minmax(7rem, 1fr)
				'title title' auto 'small clock' minmax(19cqh, auto)
				'next next' auto 'actions actions' auto 'options options' auto / minmax(0, 0.82fr) minmax(
					0,
					1.18fr
				);
		}
		[data-view='solo'] .hud {
			grid-template:
				'bar' auto 'big' minmax(7rem, 1fr)
				'title' auto 'clock' auto 'next' auto 'actions' auto 'options' auto / minmax(0, 1fr);
		}
		.identity h1 {
			font-size: clamp(1.45rem, 6.5cqw, 3rem);
		}
	}
	@container player (width < 630px) {
		[data-view='equal'] .hud {
			grid-template:
				'bar bar' auto 'big small' minmax(7rem, 1fr)
				'title title' auto 'clock clock' auto 'next next' auto 'actions actions' auto 'options options' auto / minmax(
					0,
					1fr
				)
				minmax(0, 1fr);
		}
		.hud :global([data-layout]) {
			font-size: 0.82rem;
			padding-inline: 0.38rem;
		}
		.tools {
			gap: 0;
		}
		.tools :global(button:last-child) {
			padding: 0;
			width: 44px;
		}
		.tools :global(button:last-child span) {
			display: none;
		}
		.hud:has(.mirror:not([hidden])) .transport {
			order: 1;
			width: 100%;
			justify-content: end;
		}
		.transport img {
			width: 20px;
			margin-right: auto;
		}
	}
	@container player (width < 630px) and (orientation:portrait) {
		.hud {
			--gutter: clamp(9px, 3cqw, 16px);
			padding-top: max(4px, env(safe-area-inset-top));
			column-gap: 3.8cqw;
		}
		.hud:has(.mirror:not([hidden])) header {
			display: grid;
			grid-template-columns: auto 1fr auto;
			gap: 2px 6px;
			padding-bottom: 0;
		}
		.hud:has(.mirror:not([hidden])) .transport {
			display: contents;
		}
		.transport img {
			width: 24px;
		}
		.hud:has(.mirror:not([hidden])) .elapsed {
			grid-area: 2/1/3/-1;
			justify-self: end;
			padding: 0;
		}
		.hud:has(.mirror:not([hidden])) header :global([role='progressbar']) {
			width: calc(100% - 7rem);
			bottom: 7px;
			border-radius: 6px;
		}
		.tools :global(button:last-child) {
			width: auto;
			min-width: 44px;
			background: transparent;
			border: none;
		}
		.tools :global(button:last-child span) {
			display: inline;
		}
		.tools :global(button:last-child svg) {
			display: none;
		}
		.tools :global(button) {
			font-size: 0.82rem;
		}
	}
	@container player (width < 365px) {
		.hud:has(.mirror:not([hidden])) header {
			column-gap: 2px;
		}
		.tools :global(button:not(:last-child)) {
			width: 36px;
		}
		.tools :global(button:last-child span) {
			display: none;
		}
		.tools :global(button:last-child svg) {
			display: block;
		}
		.hud :global([data-layout]) {
			padding-inline: 0.25rem;
			font-size: 0.75rem;
		}
	}
	@container player (orientation:landscape) and (height <= 570px) and (width >= 540px) {
		.hud {
			grid-template:
				'bar bar bar' auto 'big title title' auto 'big small clock' minmax(min-content, 1fr)
				'big next next' auto 'big actions actions' auto 'big options options' auto / minmax(
					0,
					1.05fr
				)
				minmax(0, 0.4fr) minmax(0, 0.65fr);
			gap: 0.3rem 0.65rem;
		}
		[data-view='solo'] .hud {
			grid-template-areas: 'bar bar bar' 'big title title' 'big clock clock' 'big next next' 'big actions actions' 'big options options';
		}
		[data-view='equal'] .hud {
			grid-template:
				'bar bar bar bar' auto 'big big small small' minmax(5rem, 1fr)
				'title clock clock actions' auto 'next clock clock actions' auto 'options options options options' auto / minmax(
					0,
					2fr
				)
				minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr);
		}
		.identity h1 {
			font-size: clamp(1.1rem, 2.9cqw, 1.85rem);
		}
		.telemetry .coaching {
			font-size: 0.75rem;
			min-height: 1.3em;
		}
		.hud:has(.mirror:not([hidden])) .transport {
			order: 0;
			width: auto;
		}
		.exercise-actions :global(button) {
			padding-inline: 0.2rem;
			font-size: 0.81rem;
		}
		[data-stage='exercise'] .exercise-actions :global(svg) {
			display: none;
		}
	}
	@container (width < 345px) {
		.telemetry > strong + strong {
			grid-column: 1/-1;
			text-align: left;
		}
		.telemetry .digits {
			grid-column: 1/-1;
			font-size: min(32cqi, 13cqh);
		}
	}
	@container player (height <= 570px) and (540px <= width < 760px) {
		[data-view='equal'] .hud {
			grid-template-columns: minmax(0, 1.8fr) minmax(0, 1.1fr) minmax(0, 0.5fr) minmax(0, 2.4fr);
		}
		.exercise-actions :global(button) {
			font-size: 0.78rem;
			padding-inline: 0.1rem;
		}
	}
	@container player (width < 370px) {
		[data-stage='exercise'] .exercise-actions :global(svg) {
			display: none;
		}
	}
</style>
