<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import Live from '#lib/Live.svelte';
	import type ReferencePlayer from '#lib/ReferencePlayer.svelte';
	import { quickChoices } from '#lib/goal-launch.js';
	import { getEmbed, launchSettings } from '#lib/embed.js';
	import { onDestroy } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { randomWorkout } from '#lib/minimal-workout.js';
	import { updateLocked } from '#lib/offline.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { name, reps } from '#lib/words.js';
	import { encodeWorkout, type Workout } from '#lib/workout.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import { applyOverrides, preferredModel, remember } from '#lib/preferences.js';
	import { recommendation, readChoices, setDraft } from '#lib/today.js';
	import { scheduledIntent } from '#lib/planning.js';
	import { plannedSeconds } from '#lib/calendar.js';
	import { routineKey, type WorkoutIntent } from '#lib/intent.js';
	import { getPlan } from '#lib/history.js';
	import { matchesPlan, reviewPlan } from '#lib/plan-launch.js';
	import { primeAudio } from '#lib/start.js';
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Play from '@lucide/svelte/icons/play';
	import { Video, VideoOff } from '@lucide/svelte';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import type { Snippet } from 'svelte';

	let {
		preview,
		player
	}: {
		player?: typeof ReferencePlayer;
		preview?: Snippet<[Workout, boolean, 'mediapipe' | 'movenet', boolean]>;
	} = $props();

	let workout = $state.raw<Workout | null>(null);
	let planId = $state<string>();
	let intent = $state.raw<WorkoutIntent>();
	let substitution = $state('');
	let blocked = $state(false);
	let entered = $state(false),
		invalid = $state(false);
	let model = $state<'mediapipe' | 'movenet'>('mediapipe');
	let cameraId = $state('');
	let embedded = $state(false);
	let fromGoal = $state(false);
	let quick = $state(false);
	let cameraEnabled = $state(true);
	const nl = getLocale() === 'nl';
	const embed = getEmbed();
	let unsubscribe: (() => void) | undefined;
	let generation = 0;
	onDestroy(() => {
		generation++;
		unsubscribe?.();
	});
	function changePreference(key: 'camera' | 'sound', value: boolean) {
		if (key === 'camera') cameraEnabled = value;
		else sound = value;
		if (embedded) return;
		if (page.url.searchParams.has(key)) updateQuery(key, value ? '1' : '0');
	}
	function mute(value: boolean) {
		if (!embedded) remember('sound', value);
		changePreference('sound', value);
	}
	function toggleCamera(value: boolean) {
		if (!embedded) remember('camera', value);
		changePreference('camera', value);
	}
	function changeModel(value: 'mediapipe' | 'movenet') {
		model = value;
		updateQuery('model', value);
	}
	function updateQuery(key: string, value: string) {
		const url = new URL(page.url.href);
		url.searchParams.set(key, value);
		const route = preview ? 'workouts2' : 'workouts';
		void replaceState(
			resolve(
				page.params.workout
					? `${route}/${page.params.workout}/?${url.searchParams}${url.hash}`
					: `${route}/?${url.searchParams}${url.hash}`
			),
			page.state
		);
	}
	let sound = $state(true);
	let plannerPath = $derived(
		workout
			? (`workouts/create/${encodeWorkout(workout)}/?model=${model}&sound=${sound ? '1' : '0'}` as const)
			: ('/' as const)
	);

	afterNavigate(({ type, from }) => {
		const current = ++generation;
		embedded = window.parent !== window;
		unsubscribe?.();
		document.documentElement.lang = getLocale();
		const params = page.url.searchParams;
		const requested = !embedded && page.params.workout ? params.get('plan') : null;
		// Old calendar links must not turn a disabled camera or audio back on.
		const overrides = new SvelteURLSearchParams(params.toString());
		if (requested) {
			for (const key of ['camera', 'sound']) if (overrides.get(key) !== '0') overrides.delete(key);
		}
		const choices = applyOverrides(overrides);
		planId = undefined;
		intent = !embedded && !requested ? page.state.intent : undefined;
		substitution = '';
		blocked = false;
		const encoded = page.params.workout;
		invalid = false;
		entered = false;
		workout = null;
		quick = !embedded && (params.get('quick') === '1' || (!encoded && !params.has('workout')));
		fromGoal = type === 'goto' && from?.route.id === '/goals';
		const fromPlanner =
			type === 'goto' &&
			(from?.route.id === '/' || from?.route.id === '/workouts/create/[[workout]]');
		let fallback = encoded ?? params.get('workout');
		const configure = (host: Record<string, unknown>, auto = false) => {
			if (entered) return;
			if (fallback === null && host.workout == null) fallback = encodeWorkout(randomWorkout());
			const launch = launchSettings(params, fallback, { sound: choices.sound, ...host });
			invalid = launch.error;
			workout = invalid ? null : launch.workout;
			if (workout && fromGoal && !intent)
				intent = { origin: 'goal', seconds: plannedSeconds(workout), routine: routineKey(workout) };
			if (workout && requested) {
				const review = reviewPlan(workout);
				if (!review) blocked = true;
				else {
					workout = review.workout;
					substitution = review.changes
						.map(({ from, to }) => `${name(from)} → ${name(to)}`)
						.join(', ');
				}
			}
			({ model, sound } = launch.planner);
			cameraEnabled =
				host.camera == null
					? choices.camera
					: ![false, 0, '0'].includes(host.camera as boolean | string | number);
			const ready = () => {
				if (auto && !$updateLocked && !invalid && !blocked && !substitution) entered = true;
			};
			if (!embedded && !params.has('model')) {
				void preferredModel().then((choice) => {
					if (current !== generation || entered) return;
					model = choice;
					ready();
				});
			} else ready();
		};
		// Planner navigation already carries its compiled (and possibly edited) circuit.
		if (requested && encoded) {
			quick = true;
			void getPlan(requested)
				.then((plan) => {
					if (current !== generation) return;
					if (!plan) return configure({}); // Calendar opened on another device.
					if (!matchesPlan(plan, encoded)) {
						invalid = true;
						return;
					}
					planId = plan.id;
					intent = scheduledIntent(plan);
					const { preferences: options, timerOnly } = plan.routine;
					const baseline = readChoices();
					setDraft({
						...baseline,
						morePrep: options.morePrep,
						standing: baseline.standing || options.standing,
						easy: baseline.easy || options.easy,
						quiet: baseline.quiet || options.quiet,
						excludedExercises: [
							...new Set([
								...(baseline.excludedExercises ?? []),
								...(options.excludedExercises ?? [])
							])
						],
						excludedGroups: [
							...new Set([...(baseline.excludedGroups ?? []), ...(options.excludedGroups ?? [])])
						]
					});
					configure(
						{
							workout: plan.routine.workout,
							camera: choices.camera && options.camera && !timerOnly,
							sound: choices.sound && options.sound
						},
						fromPlanner
					);
				})
				.catch(() => {
					if (current === generation) invalid = true;
				});
		} else if (!embedded && !fallback && !params.has('workout')) {
			void recommendation()
				.then((result) => {
					if (current !== generation) return;
					fallback = encodeWorkout(result);
					configure({});
				})
				.catch(() => {
					if (current === generation) invalid = true;
				});
		} else if (encoded && (fromPlanner || fromGoal)) {
			configure({}, true);
		} else if (!embedded) {
			configure({});
		} else {
			unsubscribe = embed.settings.subscribe(({ variables, taskReceived }) => {
				if (encoded || taskReceived) configure(variables);
			});
		}
	});
</script>

<svelte:head>
	<title>{m.live()} · {m.brand()}</title><meta
		name="theme-color"
		content={preview ? '#101719' : '#f8f8f4'}
	/>
</svelte:head>

<main class="min-h-svh">
	{#if workout && entered}
		{#key workout}
			<Live
				{player}
				{planId}
				launchIntent={intent}
				onretry={(next: Workout) => {
					planId = undefined;
					intent = { origin: 'unknown', seconds: plannedSeconds(next), routine: routineKey(next) };
					workout = next;
					const route = preview ? 'workouts2' : 'workouts';
					void replaceState(resolve(`${route}/${encodeWorkout(next)}/?quick=1`), { intent });
				}}
				{workout}
				{model}
				onactivity={embed.onactivity}
				bind:cameraId
				bind:sound={() => sound, mute}
				bind:cameraEnabled={() => cameraEnabled, toggleCamera}
				campaign={embedded}
				{quick}
				{fromGoal}
				onexit={() => {
					if (quick) return void goto(resolve('/'));
					if (!fromGoal) return void goto(resolve(plannerPath));
					Object.assign(quickChoices, { model, sound });
					void goto(resolve('/goals'), { replace: true });
				}}
			/>
		{/key}
	{:else if workout || invalid}
		<section class="mx-auto max-w-[38rem] px-3 py-6" data-testid="workout-preview">
			{#if preview && workout}
				{@render preview(
					workout,
					!embedded && !page.url.searchParams.has('plan') && !blocked,
					model,
					sound
				)}
			{/if}
			<Card.Root class="mx-auto w-full max-w-xl rounded-3xl">
				<Card.Header>
					{#if workout}
						<Card.Action class="flex flex-wrap justify-end gap-2">
							{#if preview}
								<Button
									variant="ghost"
									size="icon"
									class="size-11"
									aria-label={m.camera_select()}
									aria-pressed={cameraEnabled}
									onclick={() => toggleCamera(!cameraEnabled)}
								>
									{#if cameraEnabled}<Video />{:else}<VideoOff />{/if}
								</Button>
							{/if}
							<TodaySettings
								cameraEnabled={preview ? cameraEnabled : undefined}
								onchange={changePreference}
								{sound}
								campaign={embedded}
								workoutModel={model}
								onmodelchange={changeModel}
							/>
						</Card.Action>
					{/if}
					<Card.Title>
						<h1 class="text-[clamp(1.5rem,5vw,2rem)] leading-[1.05] font-[750] tracking-[-0.055em]">
							{workout ? m.setup_circuit() : m.live()}
						</h1>
					</Card.Title>
				</Card.Header>
				{#if !preview || !workout || blocked || substitution}<Card.Content>
						{#if blocked || substitution}
							<Alert.Root>
								<Alert.Description>
									{blocked ? m.schedule_blocked() : m.schedule_swap()}
									{substitution}
								</Alert.Description>
							</Alert.Root>
						{/if}
						{#if workout && !preview}
							{@const plan = workout}
							<p class="text-xs text-muted-foreground">
								{plan.repeat && 'duration' in plan.repeat
									? `${m.setup_time()}: ${m.setup_s({ n: plan.repeat.duration })}`
									: `${m.setup_rounds()}: ${plan.repeat?.rounds ?? 1}`} · {m.setup_auto_short()}: {m.setup_s(
									{ n: plan.rest ?? 0 }
								)}
							</p>
							<ol class="max-h-[40dvh] overflow-y-auto">
								{#each plan.steps as step, i (i)}
									<li class="flex flex-wrap items-baseline gap-3 border-b py-2.5">
										<span
											class="font-mono text-xs font-bold tracking-[0.12em] text-studio-rust"
											aria-hidden="true"
										>
											{String(i + 1).padStart(2, '0')}
										</span><strong>
											{'exercise' in step ? name(step.exercise) : m.rest_title()}
										</strong><span class="ml-auto text-sm text-muted-foreground">
											{'reps' in step
												? reps(step.reps)
												: 'hold' in step
													? `${m.setup_hold()} · ${m.setup_s({ n: step.hold })}`
													: m.setup_s({ n: 'rest' in step ? step.rest : step.duration })}
										</span>
									</li>
								{/each}
							</ol>
						{:else if !workout}
							<Alert.Root variant="destructive">
								<Alert.Description>{m.invalid_link()}</Alert.Description>
							</Alert.Root>
						{/if}
					</Card.Content>{/if}
				<Card.Footer class="flex w-full  flex-col gap-3">
					<div class="flex w-full flex-wrap justify-between gap-3 md:flex-nowrap">
						{#if !embedded}
							<Button
								size="lg"
								class="w-full md:w-fit"
								variant="outline"
								href={resolve(quick ? '/' : plannerPath)}
							>
								<ArrowLeft data-icon="inline-start" />{m.back_setup()}
							</Button>
						{/if}
						{#if workout}
							<Button
								size="lg"
								class="ml-auto min-h-12 w-full [--primary-foreground:var(--studio-ink)] [--primary:#FC9252] md:w-fit"
								disabled={$updateLocked || blocked}
								onclick={() => {
									if (sound) primeAudio();
									entered = true;
								}}
							>
								<Play data-icon="inline-start" />{substitution
									? m.schedule_confirm()
									: embedded && cameraEnabled
										? m.camera_enable()
										: nl
											? 'Workout starten'
											: 'Start workout'}
							</Button>
						{/if}
					</div>
					<Alert.Root
						role="note"
						class="w-full [--card-foreground:var(--privacy-foreground)] [--card:var(--privacy-background)] [--muted-foreground:var(--privacy-foreground)]"
					>
						<ShieldCheck />
						<Alert.Title>{m.setup_privacy_title()}</Alert.Title>
						<Alert.Description>
							{cameraEnabled
								? nl
									? 'Bij de start vragen we cameratoegang. Video blijft op je apparaat.'
									: 'Starting requests camera access. Video stays on your device.'
								: nl
									? 'Alleen timer, zonder camera.'
									: 'Timer only, no camera.'}
							{#if embedded}{nl
									? 'Alleen geverifieerde resultaten gaan naar GameBus, ook zonder lokaal opslaan.'
									: 'Only verified results go to GameBus, even when local saving is off.'}{/if}
						</Alert.Description>
					</Alert.Root>
				</Card.Footer>
			</Card.Root>
		</section>
	{:else if embedded && !page.params.workout}
		<p role="status" class="grid min-h-svh place-items-center p-4">
			{getLocale() === 'nl'
				? 'Wachten op je GameBus-workout…'
				: 'Waiting for your GameBus workout…'}
		</p>
	{/if}
</main>
