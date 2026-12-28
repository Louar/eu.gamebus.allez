<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import Live from '#lib/Live.svelte';
	import { quickChoices } from '#lib/goal-launch.js';
	import { getEmbed, launchSettings } from '#lib/embed.js';
	import { onDestroy } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { randomWorkout } from '#lib/minimal-workout.js';
	import { updateLocked } from '#lib/offline.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { name } from '#lib/words.js';
	import { encodeWorkout, type Workout } from '#lib/workout.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import { applyOverrides, preferences, preferredModel, remember } from '#lib/preferences.js';
	import { recommendation, readChoices, setDraft } from '#lib/today.js';
	import { scheduledIntent } from '#lib/planning.js';
	import { plannedSeconds } from '#lib/calendar.js';
	import { routineKey, type WorkoutIntent } from '#lib/intent.js';
	import { getPlan, interruption } from '#lib/history.js';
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

	let { preview }: { preview: Snippet<[Workout, boolean, 'mediapipe' | 'movenet', boolean]> } =
		$props();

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
	let trainerTest = $state(false);
	let fromGoal = $state(false);
	let quick = $state(false);
	let cameraEnabled = $state(true);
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
		if (embedded || trainerTest) return;
		if (page.url.searchParams.has(key)) updateQuery(key, value ? '1' : '0');
	}
	function toggleCamera(value: boolean) {
		if (!embedded && !trainerTest) remember('camera', value);
		changePreference('camera', value);
	}
	function changeModel(value: 'mediapipe' | 'movenet') {
		model = value;
		updateQuery('model', value);
	}
	function updateQuery(key: string, value: string) {
		const url = new URL(page.url.href);
		url.searchParams.set(key, value);
		// page.url already includes the deployment base; only its query changed.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void replaceState(url, page.state);
	}
	let sound = $state(true);
	let plannerPath = $derived(
		workout?.trainer && page.params.workout
			? (`workouts/create/${page.params.workout}/` as const)
			: workout
				? (`workouts/create/${encodeWorkout(workout)}/?model=${model}&sound=${sound ? '1' : '0'}` as const)
				: ('/' as const)
	);

	afterNavigate(({ type, from }) => {
		const current = ++generation;
		embedded = window.parent !== window;
		trainerTest = !embedded && page.state.trainerTest === true;
		unsubscribe?.();
		document.documentElement.lang = getLocale();
		const params = page.url.searchParams;
		const requested = !embedded && !trainerTest && page.params.workout ? params.get('plan') : null;
		// Old calendar links must not turn a disabled camera or audio back on.
		const overrides = new SvelteURLSearchParams(params.toString());
		if (requested) {
			for (const key of ['camera', 'sound']) if (overrides.get(key) !== '0') overrides.delete(key);
		}
		const choices = trainerTest ? $preferences : applyOverrides(overrides);
		planId = undefined;
		intent = !embedded && !trainerTest && !requested ? page.state.intent : undefined;
		substitution = '';
		blocked = false;
		const encoded = page.params.workout;
		invalid = false;
		entered = false;
		workout = null;
		quick =
			!trainerTest &&
			!embedded &&
			(params.get('quick') === '1' || (!encoded && !params.has('workout')));
		fromGoal = !trainerTest && type === 'goto' && from?.route.id === '/goals';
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
			if (workout?.trainer && !requested) quick = false;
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
		if (trainerTest) {
			if (!encoded) invalid = true;
			else configure({}, true);
		} else if (requested && encoded) {
			quick = true;
			void getPlan(requested)
				.then(async (plan) => {
					// The original plan can already be fulfilled when an extra block is interrupted.
					const draft =
						plan?.status === 'completed' ? await interruption(encoded, requested) : undefined;
					const extending =
						draft?.state.snapshot.extended &&
						draft.state.planId === requested &&
						draft.state.recipe === encoded;
					if (current !== generation) return;
					if (!plan) return configure({}); // Calendar opened on another device.
					if (!matchesPlan(extending ? { ...plan, status: 'planned' } : plan, encoded)) {
						invalid = true;
						return;
					}
					planId = plan.id;
					intent = scheduledIntent(plan);
					const { preferences: options, timerOnly } = plan.routine;
					const baseline = readChoices();
					setDraft({
						...baseline,
						intensity: plan.routine.workout.intensity,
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
	<title>{m.live()} · {m.brand()}</title><meta name="theme-color" content="#101719" />
</svelte:head>

<main class="min-h-svh">
	{#if workout && entered}
		{#key workout}
			<Live
				{trainerTest}
				{planId}
				launchIntent={intent}
				onretry={(next: Workout) => {
					planId = undefined;
					intent = { origin: 'unknown', seconds: plannedSeconds(next), routine: routineKey(next) };
					workout = next;
					void replaceState(resolve(`workouts/${encodeWorkout(next)}/?quick=1`), { intent });
				}}
				{workout}
				{model}
				onactivity={trainerTest ? undefined : embed.onactivity}
				bind:cameraId
				bind:sound={() => sound, (value: boolean) => changePreference('sound', value)}
				bind:cameraEnabled={() => cameraEnabled, toggleCamera}
				campaign={embedded}
				{quick}
				{fromGoal}
				onexit={(returnToGoal, completed) => {
					if (trainerTest) return window.history.back();
					if (quick || completed) return void goto(resolve('/'));
					if (!returnToGoal) return void goto(resolve(plannerPath));
					Object.assign(quickChoices, { model, sound });
					void goto(resolve('/goals'), { replace: true });
				}}
			/>
		{/key}
	{:else if workout || invalid}
		<section class="mx-auto max-w-[38rem] px-3 py-6" data-testid="workout-preview">
			{#if workout && !trainerTest}
				{@render preview(
					workout,
					!embedded && !page.url.searchParams.has('plan') && !blocked,
					model,
					sound
				)}
			{/if}
			<Card.Root class="mx-auto w-full max-w-xl rounded-3xl">
				<Card.Header>
					{#if workout && !trainerTest}
						<Card.Action class="flex flex-wrap justify-end gap-2">
							<Button
								variant="ghost"
								size="icon"
								class="size-11"
								aria-label={m.camera_select()}
								title={embedded ? m.home_temporary() : m.device_scope()}
								aria-pressed={cameraEnabled}
								onclick={() => toggleCamera(!cameraEnabled)}
							>
								{#if cameraEnabled}<Video />{:else}<VideoOff />{/if}
							</Button>
							<TodaySettings
								{cameraEnabled}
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
				{#if !workout || blocked || substitution}<Card.Content>
						{#if blocked || substitution}
							<Alert.Root>
								<Alert.Description>
									{blocked ? m.schedule_blocked() : m.schedule_swap()}
									{substitution}
								</Alert.Description>
							</Alert.Root>
						{:else if !workout}
							<Alert.Root variant="destructive">
								<Alert.Description>{m.invalid_link()}</Alert.Description>
							</Alert.Root>
						{/if}
					</Card.Content>{/if}
				<Card.Footer class="flex w-full  flex-col gap-3">
					<div class="flex w-full flex-wrap justify-between gap-3 md:flex-nowrap">
						{#if trainerTest}
							<Button size="lg" variant="outline" onclick={() => window.history.back()}>
								<ArrowLeft data-icon="inline-start" />{m.back_setup()}
							</Button>
						{:else if !embedded}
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
										: m.hero_start()}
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
							{cameraEnabled ? m.studio_camera_notice() : m.studio_timer_notice()}
							{#if embedded}{m.studio_verified()}{/if}
						</Alert.Description>
					</Alert.Root>
				</Card.Footer>
			</Card.Root>
		</section>
	{:else if embedded && !page.params.workout}
		<p role="status" class="grid min-h-svh place-items-center p-4">
			{m.studio_waiting()}
		</p>
	{/if}
</main>
