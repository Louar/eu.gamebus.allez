<script lang="ts">
	import { isGentle } from './gentle-motion';
	import { onMount, untrack, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import GoalEditor from '../routes/goals/GoalEditor.svelte';
	import { timeLabel } from '../routes/goals/edit-labels';
	import { exercises } from '../routes/goals/labels';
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
	import * as Popover from '#lib/components/ui/popover/index.js';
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
		setRecording,
		enableAndSave,
		updateEffort,
		type Effort
	} from './history';
	import { localDay, progress, meets } from './goals';
	import type { ExerciseId, PoseFrame, TrackingUpdate } from './motion';
	import { camera } from './camera';
	import { workoutAudio } from './workout-audio';
	import { workoutBusy } from './offline';
	import { name, feedback, clock, reps, staticExercise, movementGuide } from './words';
	import {
		rankedReplacements,
		avoidExercise,
		saveFeedback,
		currentChoices,
		feedbackChange,
		continuation as generateExtra
	} from './today';
	import { members } from './exercise-categories';
	import Skeleton from './Skeleton.svelte';
	import Demo from './Demo.svelte';
	import Plan from '#lib/Plan.svelte';

	let {
		workout,
		model,
		onmodelchange,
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
		model: 'mediapipe' | 'movenet';
		cameraId?: string;
		onmodelchange?: (model: 'mediapipe' | 'movenet') => void;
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
	let swapping = $state(false),
		skipped = $state<ExerciseId>(),
		exclusion = $state('');
	let setupSeconds = $state(5);
	let countdown = $state(5),
		deadline = 0;
	let original = untrack(() => plannedSeconds(workout));
	let pauses = 0,
		refusedCamera = false,
		extended = false;
	let acknowledged = false;
	let extra = $state.raw<Workout>();
	let waiting = $state(false),
		decision = $state(false);
	let video: HTMLVideoElement | undefined, source: ReturnType<typeof camera> | undefined;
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
		next.morePrep = next.guided && !!currentChoices().morePrep;
		return next;
	};
	let session = $state.raw(create(untrack(() => workout)));
	let sessionId: string = randomId(),
		origin = 0,
		startClock = 0,
		endClock = 0;
	let canSave = $state(false),
		storageFailed = $state(false),
		eligible = $state(true),
		finalized = $state(false);
	let lastSaved = -1,
		writes = Promise.resolve();
	type Draft = {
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
	let stored = $state.raw<HistoryData>(),
		goalOpen = $state(false),
		trackingOpen = $state(false);
	let failedTracking = $state<'include' | 'future'>();
	let saved = $state(false),
		early = $state(false),
		adaptation = $state('');
	let offer = $state({ seconds: 120, goal: false }),
		period = $state(''),
		rating = $state<Effort>();
	const effortChoices: Effort[] = ['too-easy', 'just-right', 'too-hard'];
	let summary = $state.raw<ActivitySnapshot>();
	function snapshot(): ActivitySnapshot {
		const data = activitySnapshot(session);
		return {
			...data,
			pauses,
			refusedCamera,
			extended,
			shortened: early && session.elapsed < original,
			sessionId,
			verificationEligible:
				eligible &&
				!timer &&
				data.results.every((r) => r.source === 'camera' && !isGentle(r.exercise))
		};
	}
	function movementNames(data: ActivitySnapshot) {
		const moved = data.results.filter((r) => r.elapsed > 0 || !r.partial);
		return [...new Set(moved.map((r) => name(r.exercise)))].join(' · ');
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
			(session.elapsed < 1 && !session.current?.held && !session.current?.reps) ||
			(!force && session.elapsed - lastSaved < 3)
		)
			return;
		lastSaved = session.elapsed;
		const draft: Draft = {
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
			.catch(() => {
				storageFailed = true;
			});
	}
	async function initialize() {
		canSave = recording();
		if (canSave) {
			try {
				recovery = await loadDraft<Draft>();
			} catch {
				storageFailed = true;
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
			} catch {
				storageFailed = true;
			}
			if (!gone) begin();
			return;
		}
		sessionId = id;
		original = d.original ?? original;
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
	const total = $derived(
		live.workout.repeat && 'duration' in live.workout.repeat ? live.workout.repeat.duration : 0
	);
	const lost = $derived(!timer && !paused && signal?.status === 'lost');
	function alternatives() {
		const s = live.step;
		if (!('exercise' in s)) return;
		return rankedReplacements(
			s.exercise,
			live.nextExercise ?? undefined,
			session.results
				.filter((r) => !r.partial)
				.slice(-3)
				.map((r) => r.exercise),
			currentChoices(),
			(id) =>
				(!('group' in s && s.group) || members[s.group].includes(id)) &&
				(!('reps' in s) || !staticExercise(id)) &&
				(!('hold' in s) || staticExercise(id))
		);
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
		const previous = count + Math.floor(held);
		session.observe(frame, token);
		if (session.update?.status === 'lost') eligible = false;
		sync();
		if (count + Math.floor(held) > previous) audio.rep();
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
				skipped = activeId;
				exclusion = '';
			}
		}
		session.skip(manual, now());
		paused = false;
		sync();
		checkpoint(true);
	}
	function avoid(id: ExerciseId) {
		const result = avoidExercise(id);
		skipped = undefined;
		exclusion =
			result === 'unavailable'
				? nl
					? 'Geen alternatief beschikbaar.'
					: 'No alternative available.'
				: `${name(id)} · ${result === 'temporary' ? (nl ? 'Tijdelijk uitgesloten' : 'Temporarily excluded') : nl ? 'Uitgesloten' : 'Excluded'}`;
	}
	function makeEasier() {
		pause();
		if (session.state !== 'paused' || stage !== 'exercise') return;
		choices = alternatives();
		exclusion = '';
		if (!session.changed && choices?.easier) replace(choices.easier);
		else panel = 'swap';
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
	async function goalInfo(data: ActivitySnapshot) {
		if (campaign) return;
		try {
			const records = await history();
			if (summary !== data || gone) return;
			stored = records;
			const entry = activityEntry(data, new Date(origin + startClock * 1000));
			const day = localDay(entry.start);
			const goal = records.goals.find((g) => g.start <= day && (!g.end || g.end >= day));
			if (!goal) return;
			if (!canSave) {
				period = nl
					? 'Deze training telt niet mee voor je doel.'
					: 'This workout won’t count toward your goal.';
				return;
			}
			const row = progress(
				goal,
				[...records.workouts.filter((w) => w.sessionId !== sessionId), entry],
				day
			)[0];
			offer = continuation(entry, goal, original);
			const dates = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' });
			const range = dates.formatRange(new Date(row.start + 'T12:00'), new Date(row.end + 'T12:00'));
			period = `${meets(entry, goal) ? (nl ? 'Telt mee voor je doel' : 'Counts toward your goal') : nl ? 'Activiteit, nog niet op doel' : 'Activity only'} · ${row.count}/${goal.minimumNrOfWorkouts} · ${range}`;
		} catch {
			storageFailed = true;
		} finally {
			if (summary === data && decision && !gone) {
				extra = generateExtra(
					offer.seconds,
					data.results.map((r) => r.exercise)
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
		summary = snapshot();
		audio.finish(session.results.at(-1)?.partial ?? true, !early && summary.isCompleted);
		if (!hasEffort(summary)) {
			leave();
			return;
		}
		checkpoint(true);
		decision = !early && !campaign;
		waiting = decision;
		extra = undefined;
		offer = continuation(activityEntry(summary, new Date()), undefined, original);
		stored = undefined;
		period = '';
		void goalInfo(summary);
		if (early && !campaign) void finalize(false);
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
		failedTracking = undefined;
		begin();
	}
	function payload(result: ActivitySnapshot): Parameters<typeof saveWorkout> {
		return [result, origin, startClock, endClock, model, rating, planId];
	}
	function goalSaved(included: boolean) {
		goalOpen = false;
		$saving = recording();
		if (!canSave) {
			canSave = saved = included;
			finalized = true;
		}
		if (summary) void goalInfo(summary);
	}
	async function enableTracking(include: boolean) {
		if (stage !== 'summary' || !summary || canSave) return;
		stage = 'finalizing';
		try {
			if (include) {
				if (!(await enableAndSave(...payload(summary)))) throw new Error('workout-not-saved');
			} else if (!(await setRecording(true))) throw new Error('tracking-not-enabled');
			failedTracking = undefined;
			$saving = recording();
			storageFailed = false;
			canSave = saved = include;
			finalized = true;
			trackingOpen = false;
			void goalInfo(summary);
		} catch {
			failedTracking = include ? 'include' : 'future';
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
			adaptation =
				change === 'variation'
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
										? 'Je kunt hetzelfde tempo aanhouden of de training inkorten.'
										: 'Keep this pace or choose a shorter workout.';
			if (outcome === 'temporary') adaptation += nl ? ' Alleen tijdelijk.' : ' Temporary only.';
		}
		if (saved)
			writes = writes
				.then(async () => {
					await updateEffort(sessionId, answer);
				})
				.catch(() => {
					storageFailed = true;
				});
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
				acknowledge(
					sessionId,
					new Date(origin + startClock * 1000),
					Math.floor(result.elapsed + 1e-8)
				);
				acknowledged = true;
			} catch {
				storageFailed = true;
				stage = 'summary';
				return;
			}
		}
		if (canSave && !saved) {
			try {
				if (!(await saveWorkout(...payload(result))) && !recording()) {
					canSave = false;
					$saving = false;
					stage = 'summary';
					return;
				}
				saved = true;
				storageFailed = false;
			} catch {
				storageFailed = true;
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
	<Button variant="ghost" onclick={() => avoid(id)}>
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

<section
	class="player"
	class:immersive={!recovery && !summary}
	data-testid="stage"
	data-stage={stage}
	data-immersive="true"
>
	<div
		class={recovery || summary ? 'sheet' : 'hud dark'}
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
			{@const completed = summary.results.filter((r) => !r.partial)}
			{@const busy = stage === 'finalizing'}
			{@const today = localDay(new Date())}
			<h1 tabindex="-1" {@attach focusTitle}>{nl ? 'Goed bezig!' : 'Nicely done!'}</h1>
			<div class="soft">
				<strong class="digits">{clock(Math.floor(summary.elapsed + 1e-8))}</strong>
				{#if !decision}
					{#if completed.length}<strong>
							{exercises(completed.length)}
							{nl ? 'voltooid' : 'completed'}
						</strong>{/if}
					<p>{movementNames(summary)}</p>
				{/if}
			</div>
			{#if decision}
				{#if waiting || extra}
					<Button class="primary" disabled={waiting} onclick={extend}>
						{#if waiting}{m.loading()}{:else}
							{offer.goal
								? nl
									? `Ga nog ${timeLabel(offer.seconds)} door om je doel te halen`
									: `Continue for ${timeLabel(offer.seconds)} to reach your goal`
								: continueLabel(offer.seconds)}
						{/if}
					</Button>
				{/if}
				<Button variant="outline" disabled={busy} onclick={() => void finalize(false)}>
					{nl ? 'Training afronden' : 'Finish workout'}
				</Button>
			{:else}
				{#if period}<p role="status">{period}</p>{/if}
				{#if campaign && !summary.verificationEligible}<p>
						{nl ? 'Geen geverifieerd GameBus-resultaat.' : 'No verified GameBus result.'}
					</p>{/if}
				{@render difficulty()}
				{#if canSave}<p role="status">
						{saved
							? nl
								? 'Training opgeslagen.'
								: 'Workout saved.'
							: nl
								? 'Je resultaat wordt bij het afsluiten opgeslagen.'
								: 'Your result will be saved when you finish.'}
					</p>{/if}
				<Button class="primary" disabled={busy} onclick={() => void finalize()}>
					{finalized && canSave && !saved && !busy
						? m.retry()
						: campaign
							? m.close_task()
							: fromGoal
								? m.goals()
								: nl
									? 'Klaar'
									: 'Done'}
				</Button>
				{#if finalized && canSave && !saved && !busy}<Button variant="outline" onclick={leave}>
						{nl ? 'Afsluiten zonder opslaan' : 'Leave without saving'}
					</Button>{/if}
				{#if !campaign}
					{#if !canSave && !$saving}
						{#if trackingOpen}
							<p>{m.goal_local_privacy()}</p>
							<Button disabled={busy} onclick={() => void enableTracking(true)}>
								{nl
									? 'Bijhouden en deze training opslaan'
									: 'Enable tracking and include this workout'}
							</Button>
							<Button disabled={busy} variant="outline" onclick={() => void enableTracking(false)}>
								{nl ? 'Alleen toekomstige trainingen bijhouden' : 'Track future workouts only'}
							</Button>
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
										{failedTracking === 'include'
											? nl
												? 'Probeer opnieuw om deze training op te slaan.'
												: 'Try again to include this workout.'
											: nl
												? 'Probeer opnieuw om toekomstige trainingen bij te houden.'
												: 'Try again to track future workouts only.'}
										<Button
											disabled={busy}
											variant="outline"
											onclick={() => void enableTracking(failedTracking === 'include')}
										>
											{m.retry()}
										</Button>
									</Alert.Description>
								</Alert.Root>
							{/if}
							<Button
								disabled={busy}
								variant="ghost"
								onclick={() => {
									trackingOpen = false;
									failedTracking = undefined;
								}}
							>
								{nl ? 'Annuleren' : 'Cancel'}
							</Button>
						{:else}
							<Button disabled={busy} variant="ghost" onclick={() => (trackingOpen = true)}>
								{nl ? 'Voortgang bijhouden' : 'Enable progress tracking'}
							</Button>
						{/if}
					{:else if !canSave}<p>
							{nl
								? 'Vanaf je volgende training houden we je voortgang bij.'
								: 'Tracking starts with your next workout.'}
						</p>{/if}
					{#if stored && !stored.goals.some((g) => !g.end || g.end >= today)}
						<Dialog.Root bind:open={goalOpen}>
							<Dialog.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="outline" disabled={busy}>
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
									recapSeconds={Math.floor(summary.elapsed + 1e-8)}
									pending={!canSave && !$saving ? payload(summary) : undefined}
									close={() => (goalOpen = false)}
									onsaved={goalSaved}
								/>
							</Dialog.Content>
						</Dialog.Root>
					{:else if stored}
						<Plan workout={session.workout} />
					{/if}
					{#if skipped}{@render avoidAction(skipped)}{/if}
					{#if exclusion}<p role="status">{exclusion}</p>{/if}
				{/if}
				<Collapsible.Root>
					<Collapsible.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" class="group w-full justify-between">
								{nl ? 'Trainingsdetails' : 'Workout details'}
								<ChevronDown
									data-icon="inline-end"
									class="transition-transform group-aria-expanded:rotate-180"
								/>
							</Button>
						{/snippet}
					</Collapsible.Trigger>
					<Collapsible.Content forceMount class="text-left data-[state=closed]:hidden">
						<p>
							{nl ? 'Inclusief rust, zonder pauzes.' : 'Includes rest, excludes pauses.'}
							{m.completed_rounds()}: {summary.completedRounds}
						</p>
						<Item.Group class="pt-3">
							{#each summary.results as result, i (i)}
								<Item.Root variant="outline" size="sm" data-testid="result">
									<Item.Content class="min-w-0">
										<Item.Header>
											<Item.Title class="line-clamp-none">
												{name(result.exercise)}
											</Item.Title><strong>
												{clock(Math.floor(result.elapsed))}
											</strong>
										</Item.Header>
										<Item.Description class="line-clamp-none">
											{result.skipped
												? nl
													? 'Overgeslagen'
													: 'Skipped'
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
										<Item.Description class="line-clamp-none" data-testid="quality-score">
											{m.form_quality()}: {result.quality === null
												? m.not_scored()
												: `${result.quality}/100`}
										</Item.Description>
										{#if result.source === 'camera'}<Item.Description class="line-clamp-none">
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
				{#if rating && !campaign}
					<p role="status">{adaptation}</p>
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
						<Button size="lg" onclick={fallback}>{m.player_no_camera()}</Button>
						<Button size="lg" variant="outline" onclick={() => void connect()}>{m.retry()}</Button>
						<details>
							<summary>{m.player_troubleshoot()}</summary>
							<p>{error === 'camera' ? m.camera_error() : m.player_model_help()}</p>
							{#if import.meta.env.DEV && onmodelchange}
								<Button
									variant="outline"
									onclick={() => onmodelchange?.(model === 'mediapipe' ? 'movenet' : 'mediapipe')}
								>
									{model}
								</Button>
							{/if}
						</details>
						<Button variant="ghost" onclick={finish}>{m.finish()}</Button>
					</Dialog.Content>
				</Dialog.Root>
			{/if}
			<div class="preview" hidden={timer || !!error || connecting}>
				<video {@attach preview} muted autoplay playsinline aria-label={m.preview()}></video>
				{#if image && !paused && stage !== 'rest'}<div class="overlay">
						<Skeleton frame={image} />
					</div>{/if}
				{#if lost}<div class="tracking-shade" data-testid="tracking-overlay"></div>{/if}
			</div>
			<header class="pane" data-testid="session-controls">
				<div class="transport">
					{#if panel !== 'end' && !error && !connecting && stage !== 'ready' && stage !== 'loading'}
						<Button
							size="icon-lg"
							aria-label={paused ? m.resume() : m.pause()}
							title={paused ? m.resume() : m.pause()}
							onclick={() => {
								if (paused) play();
								else {
									if (stage === 'exercise' || stage === 'rest') pauses++;
									pause();
								}
							}}
						>
							{#if paused}<Play />{:else}<Pause />{/if}
						</Button>
					{/if}
					<span class="elapsed" data-testid="workout-clock">
						{clock(live.elapsed)}{#if total}<span>/{clock(total)}</span>{/if}
					</span>
				</div>
				<div class="tools">
					<Button
						variant="ghost"
						size="icon-lg"
						aria-label={nl ? 'Cameratracking' : 'Camera tracking'}
						title={nl ? 'Cameratracking' : 'Camera tracking'}
						aria-pressed={!timer}
						disabled={!!panel}
						onclick={toggleCamera}
					>
						{#if timer || error}<CameraOff />{:else}<Camera />{/if}
					</Button>
					<AudioModeButton bind:sound {campaign} onmodechange={audio.stop} />
					<Button
						variant="outline"
						onclick={() => {
							pause();
							panel = 'end';
						}}
					>
						{m.finish()}
					</Button>
				</div>
				{#if total}<Progress
						value={(100 * live.elapsed) / total}
						aria-label={m.active_time()}
					/>{/if}
			</header>
			{#if !quick && !prep && panel !== 'end'}
				<details class="pane circuit">
					<summary>{m.round_progress({ round: live.round, step: live.stepIndex + 1 })}</summary>
					{#each live.workout.steps as s, i (i)}<p
							aria-current={i === live.stepIndex ? 'step' : undefined}
						>
							{i + 1}. {'exercise' in s ? name(s.exercise) : m.rest_title()} · {'reps' in s
								? reps(s.reps)
								: clock('hold' in s ? s.hold : 'rest' in s ? s.rest : s.duration)}
						</p>{/each}
				</details>
			{/if}
			{#if lost && !timer && !panel}
				<strong class="pane warning" role="status" data-testid="tracking-warning">
					{m.lost()}
				</strong>
			{/if}
			{#if timer && activeId}
				<div class="demonstration">
					<Demo exercise={activeId} />
				</div>
			{/if}
			<div class="pane identity" class:choosing={panel === 'swap'} data-testid="current-exercise">
				{#if panel === 'swap' && choices && activeId}
					{@render replacements()}
				{:else}
					<div class="min-w-0">
						{#if prep}<small>
								{stage === 'ready' && !swapping
									? nl
										? 'Eerste oefening'
										: 'First exercise'
									: m.ready()}
							</small>{/if}
						<div class="flex items-center justify-between gap-1">
							<h1 class="min-w-0 wrap-anywhere" tabindex="-1" {@attach focusTitle}>
								{#if stage === 'exercise'}<span class="font-medium text-slate-400">
										{nl ? 'Nu: ' : 'Now: '}
									</span>{/if}{stage === 'rest'
									? m.rest_title()
									: activeId
										? name(activeId)
										: m.ready()}
							</h1>
							{#if activeId && stage !== 'rest'}
								{@const info = nl ? 'Oefeninstructies' : 'Exercise instructions'}
								{#key activeId}
									<Popover.Root>
										<Popover.Trigger>
											{#snippet child({ props })}
												<Button
													{...props}
													variant="ghost"
													size="icon-lg"
													aria-label={info}
													title={info}
												>
													<Info />
												</Button>
											{/snippet}
										</Popover.Trigger>
										<Popover.Content
											align="end"
											collisionPadding={12}
											class="max-h-[80dvh] w-80 max-w-[90vw] overflow-y-auto"
											aria-label={info}
										>
											<Popover.Title>{name(activeId)}</Popover.Title>
											<p>{movementGuide(activeId).movement}</p>
											{#if !timer}<Popover.Description>
													{movementGuide(activeId).camera}
												</Popover.Description>{/if}
										</Popover.Content>
									</Popover.Root>
								{/key}
							{/if}
						</div>
					</div>
					{#if !timer && activeId}<Demo exercise={activeId} />{/if}
					{#if activeId && !timer && stage === 'exercise' && signal}
						<p class="guide" role="status" data-testid="feedback">
							{feedback(activeId, signal)}
						</p>
					{/if}
					{#if stage === 'exercise' && !campaign && !panel && !error && !connecting}
						<div class="exercise-actions">
							<Button variant="outline" onclick={makeEasier}>
								<Feather data-icon="inline-start" />
								{nl ? 'Maak het makkelijker' : 'Make it easier'}
							</Button>
							<Button variant="outline" onclick={() => skip()}>
								<SkipForward data-icon="inline-start" />{nl ? 'Overslaan' : 'Skip'}
							</Button>
						</div>
					{/if}
					{#if !prep && live.nextExercise}
						<p class="mt-1" data-testid="next">
							<span class="text-slate-400">{nl ? 'Hierna:' : 'Next:'}</span>
							{name(live.nextExercise)}
						</p>
					{/if}
				{/if}
			</div>
			{#if stage !== 'ready' && stage !== 'loading'}
				<div class="pane telemetry" data-testid="exercise-progress">
					<strong class="digits" data-testid="counter">
						{#if paused && !error}{m.paused()}
						{:else if prep}{Math.ceil(countdown)}
						{:else if stage === 'rest'}<span data-testid="rest-clock">
								{clock(live.remaining)}
							</span>
						{:else if timer || 'duration' in live.step}{clock(live.remaining)}
						{:else if 'reps' in live.step}{m.rep_target({ now: count, target: live.step.reps })}
						{:else if 'hold' in live.step}{m.hold_target({
								now: Math.floor(live.current?.continuous ?? 0),
								target: live.step.hold
							})}{/if}
					</strong>
					{#if stage === 'countdown' && !panel && !error && !connecting}
						<div class="countdown-action">
							<Button variant="outline" onclick={() => skip()}>
								{nl ? 'Aftellen overslaan' : 'Skip countdown'}
							</Button>
						</div>
					{/if}
					{#if stage === 'exercise' && timer && 'reps' in live.step}<p>
							{reps(live.step.reps)} · {nl ? 'geschatte tijd' : 'estimated time'}
						</p>{/if}
					{#if !timer && stage === 'exercise'}
						{#if stage === 'exercise' && 'duration' in live.step && activeId}<strong>
								{staticExercise(activeId) ? m.held_s({ n: Math.floor(held) }) : reps(count)}
							</strong>{/if}
						<div class="quality" data-testid="quality-score" title={m.form_quality()}>
							<Progress value={quality ?? 0} aria-label={m.form_quality()} />
							<span class="sr-only">{m.form_quality()}: </span>
							{quality === null ? m.not_scored() : `${quality}/100`}
						</div>
					{/if}
				</div>
			{/if}
			{#if panel !== 'swap'}
				<div class="pane options" class:expanded={panel === 'end'}>
					{#if panel === 'end'}
						<strong tabindex="-1" {@attach focusTitle}>
							{nl ? 'Training beëindigen?' : 'End workout?'}
						</strong>
						<Button class="primary" onclick={play}>{m.resume()}</Button>
						<Button variant="outline" onclick={finish}>
							{live.elapsed
								? `${m.finish()} · ${clock(live.elapsed)}`
								: nl
									? 'Training verlaten'
									: 'Leave workout'}
						</Button>
					{:else}
						{@render workoutOptions()}
					{/if}
				</div>
			{/if}
			{#snippet replacements()}
				{#if choices && activeId}
					<strong tabindex="-1" {@attach focusTitle}>
						{m.player_better()}
					</strong>
					{#if stage === 'ready'}
						<Button variant="outline" onclick={() => (panel = '')}>
							{nl ? 'Annuleren' : 'Cancel'}
						</Button>
					{:else}
						<Button onclick={play}>
							{nl ? 'Oorspronkelijke oefening hervatten' : 'Resume original exercise'}
						</Button>
						{#if !exclusion}{@render avoidAction(activeId)}{:else}<p role="status">
								{exclusion}
							</p>{/if}
					{/if}
					{#each choices.suggestions as { id, kind } (id)}
						<div class="alternative">
							<Demo exercise={id} />
							<Button variant="outline" onclick={() => replace(id)}>
								<span>
									{name(id)}<br /><small>
										{kind === 'easier'
											? nl
												? 'Makkelijker alternatief'
												: 'Easier alternative'
											: kind === 'standing'
												? nl
													? 'Staand alternatief'
													: 'Standing alternative'
												: nl
													? 'Andere oefening'
													: 'Different exercise'}
									</small>
								</span>
							</Button>
						</div>
					{:else}<p>
							{nl
								? 'Geen alternatief binnen je voorkeuren.'
								: 'No alternative matches your preferences.'}
						</p>
						{#if stage !== 'ready'}<Button variant="outline" onclick={() => skip()}>
								{nl ? 'Overslaan' : 'Skip'}
							</Button>{/if}{/each}
					{#if choices.more.length}
						<details>
							<summary>{nl ? 'Kies uit alle oefeningen' : 'Choose from all exercises'}</summary>
							<div class="grid gap-1">
								{#each choices.more as id (id)}<Button
										variant="outline"
										onclick={() => replace(id)}
									>
										{name(id)}
									</Button>{/each}
							</div>
						</details>
					{/if}
				{/if}
			{/snippet}
			{#snippet workoutOptions()}
				{#if connecting}
					<p role="status">{m.loading()}</p>
				{:else if stage === 'ready' && activeId}
					<p>
						{swapping
							? timer
								? movementGuide(activeId).movement
								: movementGuide(activeId).camera
							: nl
								? `Neem de tijd. Na de start heb je ${setupSeconds} seconden om je positie in te nemen.`
								: `Take your time. You’ll have ${setupSeconds} seconds to get into position.`}
					</p>
					<Button onclick={prepare}>
						<Play data-icon="inline-start" />{nl ? 'Nu starten' : 'Start now'}
					</Button>
					{#if !campaign && !swapping && 'exercise' in live.step}
						<Button
							variant="outline"
							onclick={() => {
								audio.stop();
								choices = alternatives();
								panel = 'swap';
							}}
						>
							{m.player_change()}
						</Button>
					{/if}
					<Dialog.Root>
						<Dialog.Trigger>
							{#snippet child({ props })}<Button {...props} variant="ghost">
									{nl ? 'Laat zien hoe' : 'Show me how'}
								</Button>{/snippet}
						</Dialog.Trigger>
						<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-sm">
							<Dialog.Header>
								<Dialog.Title>{name(activeId)}</Dialog.Title>
								<Dialog.Description>
									{nl ? 'De timer wacht tot je start.' : 'The timer waits until you start.'}
								</Dialog.Description>
							</Dialog.Header>
							<div class="rounded-xl bg-studio-paper p-2"><Demo exercise={activeId} /></div>
							<ol class="flex list-decimal flex-col gap-3 pl-5 text-sm marker:font-bold">
								<li>
									{timer
										? nl
											? 'Zet je scherm goed in zicht en maak ruimte om te bewegen.'
											: 'Put your screen where you can see it and clear space to move.'
										: movementGuide(activeId).camera}
								</li>
								<li>
									{nl
										? 'Bekijk de beweging. Tik op het infopictogram bij de oefening voor uitleg.'
										: 'Watch the movement. Tap the info icon on the exercise card for instructions.'}
								</li>
								<li>
									{nl
										? 'Tik op Nu starten en neem je positie in. Begin na het aftellen. Met de pauzeknop kun je altijd stoppen.'
										: 'Select Start now and get into position. Move when the countdown ends. You can pause at any time.'}
								</li>
							</ol>
							<Dialog.Close>
								{#snippet child({ props })}<Button {...props}>
										{nl ? 'Begrepen' : 'Got it'}
									</Button>{/snippet}
							</Dialog.Close>
						</Dialog.Content>
					</Dialog.Root>
				{:else if stage !== 'loading'}
					{#if stage === 'rest' && !campaign}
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
					{#if skipped}{@render avoidAction(skipped)}{/if}
					{#if exclusion}<p role="status">{exclusion}</p>{/if}
				{/if}
				{#if !timer}
					{#if campaign}<p>
							{nl
								? 'Zonder camera geen geverifieerd GameBus-resultaat.'
								: 'Timer mode cannot earn verified GameBus credit.'}
						</p>{/if}
				{:else if stage === 'ready'}<p>
						{nl ? 'Alleen timer · Geen camera' : 'Timer only · No camera'}
					</p>{/if}
			{/snippet}
		{/if}
		{#if storageFailed}<p role="alert">{m.goal_storage_error()}</p>{/if}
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
	.player :global(button),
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
		background: #25323a;
	}
	.preview {
		position: fixed;
		inset: 0;
		z-index: -1;
		background: #182026;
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
		background: rgb(155 24 18 / 65%);
	}
	.hud {
		--gutter: clamp(0.5rem, 2vw, 2rem);
		--primary: #fc9252;
		--primary-foreground: #172026;
		--deck: clamp(21rem, 32vw, 32rem);
		color-scheme: dark;
		color: white;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: clamp(0.375rem, 1.2dvh, 0.75rem);
		min-height: 100%;
		padding: max(var(--gutter), env(safe-area-inset-top))
			max(var(--gutter), env(safe-area-inset-right)) max(var(--gutter), env(safe-area-inset-bottom))
			max(var(--gutter), env(safe-area-inset-left));
	}
	:global(body:has(#prototype-action)) .hud {
		padding-top: calc(1.5rem + max(var(--gutter), env(safe-area-inset-top)));
	}
	.pane,
	.hud [role='alert'] {
		border: 1px solid rgb(205 224 238 / 12%);
		width: min(100%, var(--deck));
		border-radius: 1rem;
		background: #172026;
		padding: clamp(0.625rem, 1.35vw, 1.5rem);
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
	header.pane,
	.options {
		padding: 0.375rem;
		gap: 0.375rem;
	}
	header.pane {
		width: min(100%, 25rem);
		gap: 0.375rem 0;
		container-type: inline-size;
	}
	.transport,
	.tools {
		display: flex;
		align-items: center;
		gap: clamp(0px, 2cqi, 0.625rem);
	}
	.elapsed {
		padding-inline: 0.25rem;
		font-size: clamp(0.875rem, 4.3cqi, 1.125rem);
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.elapsed span {
		color: #b6c3cb;
	}
	header :global([role='progressbar']) {
		flex-basis: 100%;
		height: 0.25rem;
	}
	@container (max-width: 23rem) {
		.transport,
		.tools {
			gap: 0;
		}
		.tools :global(button:last-child) {
			padding-inline: 0.5rem;
		}
	}
	@container (max-width: 19rem) {
		.elapsed {
			font-size: 0.75rem;
			padding-inline: 0.125rem;
		}
		.tools :global(button:last-child) {
			padding-inline: 0.25rem;
		}
	}
	.circuit {
		padding-block: 0;
	}
	.circuit p {
		padding-block: 0.35rem;
	}
	.circuit [aria-current],
	small {
		color: #ffc789;
		font-weight: 750;
	}
	small {
		font-size: clamp(0.72rem, 1vw, 1rem);
		text-transform: uppercase;
		letter-spacing: 0.09em;
	}
	.warning {
		color: #ffb4a7;
	}
	.identity,
	.options {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.identity,
	.telemetry {
		padding: clamp(0.5rem, 1vw, 1.125rem);
	}
	.identity {
		margin-top: auto;
		gap: 0.35rem;
	}
	.identity.choosing {
		max-height: 58dvh;
		overflow-y: auto;
		text-align: center;
	}
	.exercise-actions {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.375rem;
		margin-top: 0.25rem;
	}
	.exercise-actions :global(button) {
		padding-inline: 0.375rem;
	}
	.options:not(:has(> *)) {
		display: none;
	}
	.identity h1 {
		font-size: clamp(1.5rem, 3.2vw, 3.75rem);
	}
	.identity .guide {
		color: white;
		font-size: clamp(1rem, 1.3vw, 1.3rem);
	}
	.telemetry {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		container-type: inline-size;
	}
	.telemetry .digits {
		font-size: min(18cqi, 6.5rem);
		font-weight: 720;
		text-wrap: balance;
	}
	.telemetry:has(.quality) .digits {
		font-size: min(15cqi, 5rem);
	}
	.telemetry > :not(.quality, .countdown-action) {
		grid-column: 1;
	}
	.quality {
		grid-area: 1 / 2 / 3;
		display: grid;
		gap: 0.4rem;
		width: 5rem;
		font-size: 0.8rem;
		text-align: center;
	}
	.options {
		width: min(100%, var(--deck), 22rem);
		text-align: center;
	}
	.options.expanded {
		max-height: 58dvh;
		overflow-y: auto;
	}
	.alternative {
		display: grid;
		grid-template-columns: 30% minmax(0, 1fr);
		gap: 0.5rem;
	}
	.alternative :global(.docked .poses) {
		height: 4.5rem;
	}
	.options p {
		font-size: 0.8rem;
		padding: 0.2rem;
	}
	.demonstration {
		position: fixed;
		inset: 0 var(--deck) 0 0;
		display: grid;
		place-items: center;
		padding: var(--gutter);
		z-index: -1;
	}
	.demonstration :global(.docked .poses) {
		height: 55dvh;
	}
	@media (max-width: 900px) and (orientation: portrait), (max-width: 480px) {
		.hud {
			--deck: 100%;
		}
		.demonstration {
			position: static;
			width: 100%;
			margin-block: auto;
		}
		.demonstration :global(.docked .poses) {
			height: clamp(5rem, 100dvh - 28rem, 35dvh);
		}
		.preview {
			position: relative;
			flex: 1 0 25dvh;
			width: calc(100% + 2 * var(--gutter));
			margin-inline: calc(-1 * var(--gutter));
		}
		header,
		.circuit {
			order: -1;
		}
		.identity:not(.choosing) :global(.docked) {
			grid-area: 1 / 1;
			width: 27vw;
		}
		.identity p {
			grid-column: 1 / -1;
		}
		.telemetry .digits {
			font-size: min(14cqi, 4rem);
		}
		.telemetry:has(> strong + strong) {
			grid-template-columns: minmax(0, 1fr) auto 5rem;
			gap: 0.4rem;
		}
		.telemetry > strong + strong {
			grid-column: 2;
		}
		.telemetry:has(> strong + strong) .quality {
			grid-area: 1 / 3;
		}
		.telemetry:has(> strong + strong) .digits {
			font-size: min(11cqi, 3rem);
		}
		.hud:has(.expanded):has(.identity) .preview,
		.hud:has(.expanded):has(.identity) .demonstration {
			display: none;
		}
		.hud:not(.timer) .identity:not(.choosing) {
			grid-template-columns: auto minmax(0, 1fr);
		}
	}
	@media (orientation: landscape) and (min-width: 481px) and (max-width: 1100px) {
		.preview {
			right: calc(var(--deck) + var(--gutter));
		}
	}
</style>
