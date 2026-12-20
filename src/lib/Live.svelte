<script lang="ts">
	import { onMount, untrack, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Volume from '@lucide/svelte/icons/volume-2';
	import Muted from '@lucide/svelte/icons/volume-x';
	import { Session, encodeWorkout, type Workout } from './workout';
	import {
		activitySnapshot,
		hasEffort,
		activityEntry,
		type ActivityListener,
		type ActivitySnapshot
	} from './lifecycle';
	import { recording, saveWorkout, saveDraft, loadDraft, discardDraft, history } from './history';
	import { localDay, progress, shortfalls, meets } from './goals';
	import { Tracker, type ExerciseId, type PoseFrame, type TrackingUpdate } from './motion';
	import { camera } from './camera';
	import { workoutAudio } from './workout-audio';
	import { workoutBusy } from './offline';
	import { name, feedback, clock, reps, staticExercise, movementGuide } from './words';
	import { replacementOptions } from './today';
	import { members } from './exercise-categories';
	import Skeleton from './Skeleton.svelte';
	import Demo from './Demo.svelte';
	import ExercisePicker from './ExercisePicker.svelte';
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
		cameraEnabled,
		campaign,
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
		quick: boolean;
	} = $props();
	const nl = getLocale() === 'nl';
	const replay = import.meta.env.VITE_REPLAY === 'true';
	const now = () => (replay ? virtual : performance.now() / 1000);
	let virtual = 0,
		gone = false;
	let stage = $state<
		| 'loading'
		| 'recover'
		| 'practice'
		| 'countdown'
		| 'exercise'
		| 'rest'
		| 'summary'
		| 'finalizing'
	>('loading');
	let paused = $state(false),
		timer = $state(false),
		error = $state<'' | 'camera' | 'model'>(''),
		connecting = $state(false);
	let panel = $state<'end' | 'swap' | ''>('');
	let countdown = $state(3),
		deadline = 0,
		extension = $state(0);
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
		generation = 0,
		practiceGeneration = 0;
	let practice = $state<ExerciseId>(
		untrack(() => workout.steps.find((s) => 'exercise' in s)!.exercise)
	);
	const tracker = new Tracker(untrack(() => practice));
	let count = $state(0),
		held = $state(0),
		quality = $state<number | null>(null);
	const audio = workoutAudio(() => sound && !paused && !gone && !document.hidden, getLocale, name);
	const create = (plan: Workout) =>
		new Session(plan, (score) => {
			activity('step');
			audio.complete(score);
		});
	let session = $state.raw(create(untrack(() => workout)));
	let sessionId: string = crypto.randomUUID(),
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
		snapshot: ActivitySnapshot;
		origin: number;
		clock: number;
		end: number;
		state: ReturnType<Session['checkpoint']>;
		recipe: string;
		campaign: boolean;
	};
	let recovery = $state.raw<{ sessionId: string; state: Draft }>();
	let target = $state(0),
		period = $state(''),
		rating = $state('');
	let summary = $state.raw<ActivitySnapshot>();
	function snapshot(): ActivitySnapshot {
		const data = activitySnapshot(session);
		return {
			...data,
			sessionId,
			verificationEligible: eligible && !timer && data.results.every((r) => r.source === 'camera')
		};
	}
	function activity(event: Parameters<ActivityListener>[0]) {
		if (onactivity) onactivity(event, snapshot());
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
				if (hasEffort(d.snapshot)) await saveWorkout(d.snapshot, d.origin, d.clock, d.end, model);
				else await discardDraft(id);
			} catch {
				storageFailed = true;
			}
			if (!gone) begin();
			return;
		}
		sessionId = id;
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
		if (session.state === 'finished') recap();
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
	const prep = $derived(stage === 'loading' || stage === 'countdown');
	const activeId = $derived(
		stage === 'practice'
			? practice
			: prep
				? live.workout.steps.find((s) => 'exercise' in s)!.exercise
				: 'exercise' in live.step
					? live.step.exercise
					: live.nextExercise
	);
	const total = $derived(
		extension ||
			(live.workout.repeat && 'duration' in live.workout.repeat ? live.workout.repeat.duration : 0)
	);
	const lost = $derived(!timer && !paused && signal?.status === 'lost');
	const choices = $derived.by(() => {
		if (panel !== 'swap') return [];
		const s = live.step;
		return replacementOptions().filter(
			(id) =>
				id !== activeId &&
				(!('group' in s && s.group) || members[s.group].includes(id)) &&
				(!('reps' in s) || !staticExercise(id)) &&
				(!('hold' in s) || staticExercise(id))
		);
	});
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
			if (extension) {
				session.extend(extension, deadline);
				extension = 0;
			} else {
				origin = Date.now() - t * 1000;
				startClock = deadline;
				session.start(deadline);
				activity('start');
			}
		} else if (stage !== 'exercise' && stage !== 'rest' && stage !== 'practice') return;
		if (stage !== 'practice') {
			endClock = t;
			session.tick(t);
			sync();
		}
		if (!timer && (stage === 'practice' || stage === 'exercise') && t - lastCapture > 0.65) {
			receive(
				{ timestamp: t, width: 1, height: 1, points: {}, missing: true, provider: model },
				epoch()
			);
		}
	}
	const epoch = () => (stage === 'practice' ? -practiceGeneration - 1 : session.epoch);
	function receive(frame: PoseFrame, token: number) {
		if (
			timer ||
			paused ||
			token !== epoch() ||
			frame.timestamp <= lastCapture ||
			(stage !== 'practice' && stage !== 'exercise')
		)
			return;
		lastCapture = frame.timestamp;
		image = frame;
		const previous = count + Math.floor(held);
		if (stage === 'practice') {
			signal = tracker.update(frame);
			quality = tracker.roundQuality;
			count += Number(signal.rep);
			held += signal.held;
		} else {
			session.observe(frame, token);
			if (session.update?.status === 'lost') eligible = false;
			sync();
		}
		if (count + Math.floor(held) > previous) audio.rep();
	}
	function practiceMove(id: ExerciseId) {
		stage = 'practice';
		paused = false;
		practice = id;
		tracker.reset(id);
		practiceGeneration++;
		lastCapture = now();
		count = held = 0;
		quality = image = signal = null;
		audio.stop();
	}
	function prepare() {
		stage = 'countdown';
		live = view();
		countdown = 3;
		deadline = now() + countdown;
		paused = document.hidden || !!panel;
		image = signal = null;
		quality = null;
		count = held = 0;
		if (activeId) audio.prepare(activeId);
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
	async function connect() {
		disconnect();
		connecting = true;
		error = '';
		await tick();
		if (gone || !connecting || !video) return;
		const active = camera(
			video,
			model,
			resolve('/'),
			() => !document.hidden && !paused && (stage === 'practice' || stage === 'exercise'),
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
		else if (stage === 'practice') play();
	}
	function useTimer(resume = true) {
		pause();
		disconnect();
		error = '';
		timer = true;
		eligible = false;
		session.useTimer();
		if (stage === 'loading') prepare();
		else if (resume) play();
	}
	function pause() {
		if (paused) return;
		audio.stop();
		paused = true;
		if (stage === 'countdown') countdown = Math.max(0, deadline - now());
		if (stage === 'practice') {
			tracker.breakContinuity();
			generation++;
		}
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
		if (stage === 'countdown') {
			deadline = now();
			paused = false;
			run(deadline);
			return;
		}
		pause();
		if (session.state !== 'paused') return;
		if (stage === 'exercise') eligible = false;
		session.skip(manual, now());
		paused = false;
		sync();
	}
	function replace(id: ExerciseId) {
		session.replace(id);
		play();
	}
	function finish() {
		panel = '';
		audio.stop();
		disconnect();
		if (session.state === 'ready') {
			leave();
			return;
		}
		session.finish(now());
		recap();
	}
	async function goalInfo(data: ActivitySnapshot) {
		if (!canSave || campaign) return;
		try {
			const stored = await history();
			const entry = activityEntry(data, new Date(origin + startClock * 1000));
			const day = localDay(entry.start);
			const goal = stored.goals.find((g) => g.start <= day && (!g.end || g.end >= day));
			if (!goal || summary !== data) return;
			const row = progress(goal, [...stored.workouts, entry], day)[0];
			const gap = shortfalls(entry, goal);
			if (gap.seconds && !gap.exercises && !gap.quality) target = goal.minimumDuration!;
			const dates = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' });
			const range = dates.formatRange(new Date(row.start + 'T12:00'), new Date(row.end + 'T12:00'));
			period = `${meets(entry, goal) ? (nl ? 'Telt mee voor je doel' : 'Counts toward your goal') : nl ? 'Activiteit, nog niet op doel' : 'Activity only'} · ${row.count}/${goal.minimumNrOfWorkouts} · ${range}`;
		} catch {
			storageFailed = true;
		}
	}
	function recap() {
		if (stage === 'summary' || stage === 'finalizing') return;
		disconnect();
		panel = '';
		stage = 'summary';
		paused = false;
		endClock = now();
		audio.finish(session.results.at(-1)?.partial ?? true);
		summary = snapshot();
		if (!hasEffort(summary)) {
			leave();
			return;
		}
		checkpoint(true);
		target = 0;
		period = '';
		rating = '';
		void goalInfo(summary);
	}
	function extend() {
		extension = target;
		summary = undefined;
		target = 0;
		begin();
	}
	async function finalize() {
		if (stage === 'finalizing' || !summary) return;
		stage = 'finalizing';
		const result = summary;
		// A failed local write may be retried. The host request must never be replayed.
		if (!finalized) {
			finalized = true;
			if (result.verificationEligible) onactivity?.('finish', result);
		}
		if (canSave) {
			try {
				await writes;
				if (!(await saveWorkout(result, origin, startClock, endClock, model)) && !recording()) {
					canSave = false;
					stage = 'summary';
					return;
				}
			} catch {
				storageFailed = true;
				stage = 'summary';
				return;
			}
		}
		leave();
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

<section class="player" data-testid="stage" data-stage={stage} data-immersive="true">
	<div class="sheet">
		{#if recovery}
			<h1 tabindex="-1" {@attach focusTitle}>
				{nl ? 'Onderbroken training' : 'Interrupted workout'} · {clock(
					Math.floor(recovery.state.snapshot.elapsed)
				)}
			</h1>
			{#if !campaign && !recovery.state.campaign && recovery.state.recipe === encodeWorkout(workout)}
				<Button onclick={() => void resolveDraft(true)}>{m.resume()}</Button>
			{/if}
			<Button variant="outline" onclick={() => void resolveDraft(false)}>
				{nl
					? 'Vorige training opslaan en opnieuw starten'
					: 'Save previous workout and start fresh'}
			</Button>
		{:else if summary}
			<h1 tabindex="-1" {@attach focusTitle}>{nl ? 'Goed bezig!' : 'Nicely done!'}</h1>
			<div class="soft">
				<strong class="digits">{clock(Math.floor(summary.elapsed))}</strong>
				<p>
					{[
						...new Set(summary.results.filter((r) => !r.partial).map((r) => name(r.exercise)))
					].join(' · ') || m.partial()}
				</p>
			</div>
			{#if period}<p role="status">{period}</p>{/if}
			{#if campaign && !summary.verificationEligible}<p>
					{nl ? 'Geen geverifieerd GameBus-resultaat.' : 'No verified GameBus result.'}
				</p>{/if}
			<p>
				{canSave
					? nl
						? 'Je resultaat wordt bij het afsluiten opgeslagen.'
						: 'Your result will be saved when you finish.'
					: nl
						? 'Opslaan staat uit. Je doel wordt niet bijgewerkt.'
						: 'Saving is off. Goal tracking is paused.'}
			</p>
			<Button class="primary" disabled={stage === 'finalizing'} onclick={() => void finalize()}>
				{finalized && canSave && stage === 'summary'
					? m.retry()
					: campaign
						? m.close_task()
						: fromGoal
							? m.goals()
							: nl
								? 'Klaar'
								: 'Done'}
			</Button>
			{#if finalized && canSave && stage === 'summary'}<Button variant="outline" onclick={leave}>
					{nl ? 'Afsluiten zonder opslaan' : 'Leave without saving'}
				</Button>{/if}
			{#if target && !finalized}<Button variant="outline" onclick={extend}>
					{nl ? 'Ga verder voor' : 'Continue for'}
					{clock(target - summary.elapsed)}
				</Button>{/if}
			{#if !campaign}<Plan workout={session.workout} />{/if}
			<details>
				<summary>{nl ? 'Trainingsdetails' : 'Workout details'}</summary>
				<p>
					{nl ? 'Inclusief rust, zonder pauzes.' : 'Includes rest, excludes pauses.'}
					{m.completed_rounds()}: {summary.completedRounds}
				</p>
				{#each summary.results as result, i (i)}
					<article data-testid="result">
						<strong>{name(result.exercise)} · {clock(Math.floor(result.elapsed))}</strong>
						<p>
							{result.partial ? m.partial() : m.complete()} · {result.source === 'manual'
								? nl
									? 'Handmatig'
									: 'Manual'
								: result.source === 'timer'
									? 'Timer'
									: staticExercise(result.exercise)
										? m.held_s({ n: result.held.toFixed(1) })
										: reps(result.reps)}
						</p>
						<p data-testid="quality-score">
							{m.form_quality()}: {result.quality === null
								? m.not_scored()
								: `${result.quality}/100`}
						</p>
						{#if result.source === 'camera'}<p>
								{m.time_lost({ n: result.lost.toFixed(1) })}{#if staticExercise(result.exercise)}
									· {m.longest({ n: result.longest.toFixed(1) })}{/if}
							</p>{/if}
					</article>
				{/each}
			</details>
			<strong>{nl ? 'Hoe voelde het?' : 'How did that feel?'}</strong>
			<div class="actions">
				{#each nl ? ['Te makkelijk', 'Precies goed', 'Te zwaar'] : ['Too easy', 'Just right', 'Too hard'] as label, i (label)}
					<Button
						variant="outline"
						aria-pressed={rating === String(i)}
						onclick={() => (rating = String(i))}
					>
						{label}
					</Button>
				{/each}
			</div>
			{#if rating}<p role="status">
					{rating === '0'
						? nl
							? 'Probeer een langere duur via Aanpassen.'
							: 'Try a longer duration in Customize.'
						: rating === '2'
							? nl
								? 'Kies de volgende keer rustigere oefeningen via Aanpassen.'
								: 'Choose gentler moves in Customize next time.'
							: nl
								? 'Houd dit tempo aan.'
								: 'Keep this pace next time.'}
				</p>{/if}
		{:else}
			<header data-testid="session-controls">
				<Button
					variant="outline"
					aria-pressed={sound}
					onclick={() => {
						sound = !sound;
						if (!sound) audio.stop();
						else if (activeId) audio.prepare(activeId);
					}}
				>
					{#if sound}<Volume data-icon="inline-start" />{:else}<Muted
							data-icon="inline-start"
						/>{/if}{m.setup_sound()}
				</Button>
				<Button
					variant="outline"
					onclick={() => {
						pause();
						panel = 'end';
					}}
				>
					{m.finish()}
				</Button>
			</header>
			<div class="line">
				<strong>
					{stage === 'practice'
						? m.practice_title()
						: prep
							? m.ready()
							: stage === 'rest'
								? m.rest_title()
								: m.current_exercise()}
				</strong>
				<span data-testid="workout-clock">
					{clock(live.elapsed)}{#if total}
						/ {clock(total)}{/if}
				</span>
			</div>
			{#if total}<Progress value={(100 * live.elapsed) / total} aria-label={m.active_time()} />{/if}
			{#if !quick && !prep && stage !== 'practice'}
				<details>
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
			<div class="soft" data-testid="current-exercise">
				{#if stage === 'practice'}<ExercisePicker
						label={m.practice_select()}
						value={practice}
						onchange={practiceMove}
					/>
				{:else}<h1 tabindex="-1" {@attach focusTitle}>
						{stage === 'rest' ? m.rest_title() : activeId ? name(activeId) : m.ready()}
					</h1>{/if}
				<div class="visual" class:camera={!timer && !error && !connecting}>
					<div class="preview" hidden={timer || !!error || connecting}>
						<video {@attach preview} muted autoplay playsinline aria-label={m.preview()}></video>
						{#if image && !paused && stage !== 'rest'}<div class="overlay">
								<Skeleton frame={image} />
							</div>{/if}
					</div>
					{#if activeId}<div class="demo">
							<Demo exercise={activeId} practice={stage === 'practice'} />
						</div>{/if}
				</div>
				<div data-testid="exercise-progress">
					<strong class="digits" data-testid="counter">
						{#if paused && !error}{m.paused()}
						{:else if prep}{Math.ceil(countdown)}
						{:else if stage === 'rest'}<span data-testid="rest-clock">{clock(live.remaining)}</span>
						{:else if stage === 'practice'}{timer
								? ''
								: staticExercise(practice)
									? m.held_s({ n: Math.floor(held) })
									: reps(count)}
						{:else if timer || 'duration' in live.step}{clock(live.remaining)}
						{:else if 'reps' in live.step}{m.rep_target({ now: count, target: live.step.reps })}
						{:else if 'hold' in live.step}{m.hold_target({
								now: Math.floor(live.current?.continuous ?? 0),
								target: live.step.hold
							})}{/if}
					</strong>
					{#if stage === 'exercise' && timer && 'reps' in live.step}<p>
							{reps(live.step.reps)} · {nl ? 'geschatte tijd' : 'estimated time'}
						</p>{/if}
					{#if !timer && (stage === 'exercise' || stage === 'practice')}
						<p data-testid="quality-score">
							{#if 'duration' in live.step && activeId}{staticExercise(activeId)
									? m.held_s({ n: Math.floor(held) })
									: reps(count)} ·
							{/if}{m.form_quality()}: {quality === null ? m.not_scored() : `${quality}/100`}
						</p>
					{/if}
				</div>
				{#if activeId && stage !== 'rest'}
					<p class="guide" role="status" data-testid="feedback">
						{timer || prep ? movementGuide(activeId).movement : feedback(activeId, signal)}
					</p>
				{/if}
				{#if !prep && stage !== 'practice' && live.nextExercise}<p data-testid="next">
						{m.next_ex({ exercise: name(live.nextExercise) })}
					</p>{/if}
			</div>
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
			{:else if panel === 'swap'}
				<strong tabindex="-1" {@attach focusTitle}>
					{nl ? 'Oefening vervangen' : 'Replace exercise'}
				</strong>
				<Button onclick={play}>{m.resume()}</Button>
				{#each choices as id (id)}<Button variant="outline" onclick={() => replace(id)}>
						{name(id)}
					</Button>
				{:else}<p>
						{nl
							? 'Geen alternatief binnen je voorkeuren.'
							: 'No alternative matches your preferences.'}
					</p>{/each}
			{:else}
				{#if error || connecting}
					<p role="status">
						{error === 'camera'
							? m.camera_error()
							: error === 'model'
								? nl
									? 'Bewegingsherkenning niet beschikbaar.'
									: 'Motion tracking unavailable.'
								: m.loading()}
					</p>
					{#if error && import.meta.env.DEV && onmodelchange}
						<Button
							variant="outline"
							onclick={() => onmodelchange?.(model === 'mediapipe' ? 'movenet' : 'mediapipe')}
						>
							{model}
						</Button>
					{/if}
					{#if error}<Button variant="outline" onclick={() => void connect()}>
							{m.retry()}
						</Button>{/if}
				{:else if stage === 'practice'}<Button class="primary" onclick={prepare}>
						{m.start_workout()}
					</Button>
				{:else}
					<Button class="primary" onclick={() => (paused ? play() : pause())}>
						{#if paused}<Play data-icon="inline-start" />{m.resume()}{:else}<Pause
								data-icon="inline-start"
							/>{m.pause()}{/if}
					</Button>
					<div class="actions">
						{#if stage === 'countdown' && !extension}<Button
								variant="outline"
								onclick={() => {
									if (activeId) practiceMove(activeId);
								}}
							>
								{m.practice_title()}
							</Button>{/if}
						{#if stage === 'exercise' && !campaign}<Button
								variant="outline"
								onclick={() => {
									pause();
									panel = 'swap';
								}}
							>
								{nl ? 'Vervangen' : 'Replace'}
							</Button>{/if}
						{#if !campaign || prep}<Button variant="outline" onclick={() => skip()}>
								{prep
									? nl
										? 'Nu starten'
										: 'Start now'
									: stage === 'rest'
										? nl
											? 'Rust overslaan'
											: 'Skip rest'
										: nl
											? 'Overslaan'
											: 'Skip'}
							</Button>{/if}
						{#if timer && stage === 'exercise' && ('reps' in live.step || 'hold' in live.step)}<Button
								variant="outline"
								onclick={() => skip(true)}
							>
								{nl ? 'Oefening voltooid' : 'Mark complete'}
							</Button>{/if}
					</div>
				{/if}
				{#if !timer}
					{#if lost}<strong data-testid="tracking-warning">{m.lost()}</strong>{/if}
					{#if campaign}<p>
							{nl
								? 'Zonder camera geen geverifieerd GameBus-resultaat.'
								: 'Timer mode cannot earn verified GameBus credit.'}
						</p>{/if}
					<Button variant={error ? 'default' : 'outline'} onclick={() => useTimer()}>
						{nl ? 'Verder zonder camera' : 'Continue without camera'}
					</Button>
					{#if prep}<p>
							{nl
								? 'De camera volgt je bewegingen. Video blijft op dit apparaat.'
								: 'The camera tracks movement. Video stays on this device.'}
						</p>{/if}
				{:else}<p>{nl ? 'Alleen timer · Geen camera' : 'Timer only · No camera'}</p>{/if}
			{/if}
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
	.guide {
		font-size: clamp(1rem, 3vw, 1.35rem);
		color: inherit;
		line-height: 1.35;
	}
	header,
	.actions,
	.line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		flex-wrap: wrap;
	}
	.line {
		font-size: 0.95rem;
	}
	.actions :global(button) {
		flex: 1;
	}
	.sheet :global(button),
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
	article {
		padding: 0.75rem;
		border-top: 1px solid var(--border);
		text-align: left;
	}
	.digits {
		font-size: clamp(2rem, 12vw, 5rem);
		font-weight: 680;
		line-height: 1.05;
		letter-spacing: -0.055em;
	}
	.visual {
		position: relative;
		width: 100%;
		border-radius: 0.875rem;
		overflow: hidden;
		background: var(--color-studio-ink);
	}
	.camera {
		height: clamp(10rem, 30dvh, 25rem);
	}
	.preview,
	video,
	.overlay {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	video,
	.overlay {
		transform: scaleX(-1);
	}
	.camera .demo {
		position: absolute;
		right: 0;
		bottom: 0;
		background: var(--color-studio-ink);
		width: 26%;
		border-radius: 0.75rem;
	}
	.visual :global(.docked .poses) {
		height: clamp(6rem, 18dvh, 12rem);
	}
	.camera :global(.docked .poses) {
		height: clamp(4rem, 10dvh, 7rem);
	}
	@media (max-height: 500px) and (orientation: landscape) {
		.soft {
			display: grid;
			grid-template-columns: 1fr 1fr;
		}
		.visual {
			grid-row: 1/5;
		}
		.camera {
			height: 42dvh;
		}
		.digits {
			font-size: 2.4rem;
		}
	}
</style>
