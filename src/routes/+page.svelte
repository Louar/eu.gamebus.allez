<script lang="ts">
	import { plannedSeconds } from '#lib/calendar.js';
	import { longerRoutine, progression, routineKey, type WorkoutIntent } from '#lib/intent.js';
	import type { Workout } from '#lib/workout.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import Customize from '#lib/Customize.svelte';
	import { getEmbed } from '#lib/embed.js';
	import { localDay } from '#lib/goals.js';
	import { guidance } from '#lib/commitment.js';
	import { declineReview, reviewPrompt, showReview, type Review } from '#lib/goal-review.js';
	import {
		clearAcknowledgements,
		activityToday,
		suggestions,
		type Suggestion
	} from '#lib/activity.js';
	import UpcomingPlans from '#lib/UpcomingPlans.svelte';
	import { duePlan, localPlan, type Scheduled } from '#lib/planning.js';
	import DurationPicker from './DurationPicker.svelte';
	import { history, openPlans, recording, type HistoryData } from '#lib/history.js';
	import { updateLocked } from '#lib/offline.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Plan from '#lib/Plan.svelte';
	import PlannerPage from '#lib/PlannerPage.svelte';
	import { applyOverrides, preferences, saving } from '#lib/preferences.js';
	import { progressIndex } from '#lib/progress.js';
	import { startPlan, startWorkout } from '#lib/start.js';
	import { cn } from '#lib/utils.js';
	import {
		circuit,
		feasibility,
		prepareToday,
		readChoices,
		replay,
		sequence,
		setDraft,
		shuffleSequence,
		preferencesDiffer,
		resetPreferences,
		dismissSuggestion,
		suggestionDismissed,
		type Choices
	} from '#lib/today.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import { name, preferenceSummary } from '#lib/words.js';
	import {
		rememberedFields,
		storedPreferences,
		temporaryPreferences
	} from '#lib/today-preferences.js';
	import { duration as lengthOf } from '#lib/duration.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarDays, ChartNoAxesColumn, Play, Target } from '@lucide/svelte';
	import { Tabs } from 'bits-ui';
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import Calendar from './goals/Calendar.svelte';
	import GoalEditor from './goals/GoalEditor.svelte';
	import GoalHero from './goals/GoalHero.svelte';
	import { date, exercises, form, requirement } from './goals/labels';
	import SessionDetail from './goals/SessionDetail.svelte';
	import HomeProgress from './HomeProgress.svelte';

	const { onactivity } = getEmbed();
	const planner = $derived(
		!import.meta.env.SSR && (!!onactivity || page.url.searchParams.has('workout'))
	);
	const progress = m.progress_tab();
	const todayLabel = m.dash_today();
	let tab = $state('today');
	const tabLabel = $derived(tab === 'today' ? todayLabel : progress);
	let creatingGoal = $state(false);
	let upward = $state(false);
	let review = $state.raw<Review>();
	function openGoal(open: boolean, increase = false) {
		upward = increase;
		creatingGoal = open;
		review = undefined;
	}
	const overview = resolve('goals/#overview');
	let data = $state.raw<HistoryData>({ workouts: [], goals: [], coverage: [], plans: [] });
	let now = $state(Date.now());
	let today = $state(localDay(new Date()));
	let choices = $state.raw(readChoices());
	let duration = $state<number>();
	let ready = $state(false);
	let unavailable = $state(false);
	const prepared = $derived(prepareToday(data, today, choices));
	const goal = $derived(prepared.goal);
	const noGoal = $derived(!goal && !prepared.next && !unavailable);
	let appointments = $state.raw<Scheduled[]>([]);
	let plansFailed = $state(false);
	const plans = $derived(
		appointments.map(localPlan).sort((a, b) => +a.scheduledAt - +b.scheduledAt)
	);
	const mobile = new MediaQuery('(width < 40rem)');
	const tabs = $derived([
		{ value: 'today', label: todayLabel, Icon: CalendarDays },
		{ value: 'progress', label: progress, Icon: ChartNoAxesColumn }
	]);
	const index = $derived(progressIndex(data, today));
	const { seconds: moved, outcome } = $derived(activityToday(data.workouts, today));
	const prior = $derived(
		data.workouts.some(
			(w) => w.duration > 0 && (!w.participation || w.participation === 'participated')
		)
	);
	const returning = $derived(!moved && index.returning && $saving && !unavailable);
	const gentle = $derived({ ...choices, easy: true, quiet: true, standing: true });
	const offerReturn = $derived(returning && duration === undefined && sequence(gentle).length > 0);
	let accepted = $state<Suggestion>();
	let dismissed = $state(false);
	let skipRepeat = $state(false);
	const hints = {
		standing: m.home_hint_standing,
		quiet: m.home_hint_quiet,
		morePrep: m.home_hint_prep,
		shorter: m.home_hint_shorter,
		timer: m.home_hint_timer,
		repeat: m.home_hint_repeat,
		extend: m.home_hint_extend
	};
	const trigger = $derived(
		data.workouts
			.find((w) => !w.participation || w.participation === 'participated')
			?.start.getTime() ?? 0
	);
	const suggestion = $derived(
		!$saving || unavailable || dismissed || returning || duration !== undefined
			? undefined
			: suggestions(data.workouts).find((key) => {
					if (suggestionDismissed(key, trigger)) return false;
					switch (key) {
						case 'standing':
						case 'quiet':
							return !choices[key] && sequence({ ...choices, [key]: true }).length > 0;
						case 'timer':
							return $preferences.camera;
						case 'shorter':
							return prepared.suggested > 30;
						case 'extend':
							return prepared.suggested > 120;
						case 'repeat':
							return !!replay(choices);
						case 'morePrep':
							return !choices.morePrep;
					}
				})
	);
	const adjustment = $derived(accepted === suggestion ? accepted : undefined);
	const due = $derived(duePlan(plans, today, now));
	const deliberate = $derived(duration !== undefined || !!adjustment);
	const adjusted = $derived(
		adjustment === 'standing' || adjustment === 'quiet' || adjustment === 'morePrep'
			? { ...choices, [adjustment]: true }
			: choices
	);
	const shorter = $derived(
		adjustment === 'shorter'
			? Math.max(30, Math.floor(prepared.suggested / 60) * 30)
			: adjustment === 'extend'
				? 120
				: undefined
	);
	const repeat = $derived(
		!offerReturn && duration === undefined && !shorter && !skipRepeat ? replay(adjusted) : undefined
	);
	const active = $derived(offerReturn ? gentle : adjusted);
	const seconds = $derived(
		duration ??
			shorter ??
			(offerReturn
				? Math.min(120, prepared.suggested, goal?.minimumDuration ?? Infinity)
				: repeat
					? plannedSeconds(repeat)
					: prepared.suggested)
	);
	const workout = $derived(
		repeat ??
			(active === choices && seconds === prepared.suggested
				? prepared.workout
				: circuit(active, seconds))
	);
	const total = $derived(plannedSeconds(workout));
	const lengthLabel = $derived(lengthOf(total));
	const usual = $derived(
		repeat && goal?.minimumDuration && total < goal.minimumDuration
			? (longerRoutine(repeat, prepared.suggested) ?? prepared.workout)
			: prepared.workout
	);
	const timerOnly = $derived(adjustment === 'timer');
	const stepUp = $derived(
		$saving && repeat && !dismissed
			? progression(repeat, data.workouts, goal?.minimumDuration)
			: undefined
	);
	let declined = $state('');
	const longer = $derived(
		stepUp &&
			repeat &&
			declined !== stepUp.key &&
			!suggestionDismissed(`progress:${stepUp.key}`, stepUp.count)
			? longerRoutine(repeat, stepUp.seconds)
			: undefined
	);
	function launchIntent(selected: Workout, standard = false): WorkoutIntent {
		const seconds = plannedSeconds(selected);
		const repeating = !!repeat && !standard && selected === repeat;
		const shortened =
			!standard &&
			!repeating &&
			!offerReturn &&
			seconds < prepared.suggested &&
			(duration !== undefined || !!shorter);
		return {
			origin: repeating
				? 'repeat'
				: !standard && offerReturn
					? 'return'
					: shortened
						? 'shortened'
						: goal
							? 'goal'
							: moved
								? 'additional'
								: !data.workouts.length && !unavailable && duration === undefined
									? 'intro'
									: 'unknown',
			seconds,
			routine: routineKey(selected),
			returning,
			shortened,
			repeat: repeating,
			goalId: goal?.start,
			target: goal?.minimumDuration
		};
	}
	const intent = $derived(launchIntent(workout));
	let undoReset = $state.raw<(() => void) | undefined>();
	const remembered = $derived.by(() => {
		if (!choices) return '';
		const { explicit } = storedPreferences();
		return preferenceSummary(rememberedFields(explicit), explicit);
	});
	const sessionOnly = $derived(choices && temporaryPreferences());
	const temporary = $derived(
		duration !== undefined &&
			(preferencesDiffer(active) ||
				duration !== (goal ? prepared.suggested : (readChoices().seconds ?? 120)))
	);
	const explanations = $derived({
		standing: m.home_change_standing(),
		quiet: m.home_change_quiet(),
		morePrep: m.home_change_prep(),
		shorter: lengthLabel,
		extend: lengthLabel,
		timer: m.studio_timer_notice(),
		repeat: m.home_change_repeat()
	});
	function dismiss(key: string, version: number) {
		dismissSuggestion(key, version);
		skipRepeat = key === 'repeat';
		accepted = undefined;
		dismissed = true;
	}
	const preview = $derived.by(() => {
		const { standing, quiet, wall, chair, floor } = feasibility(workout);
		const ids = workout.steps.flatMap((step) => ('exercise' in step ? [step.exercise] : []));
		const count = new Set(ids).size;
		return [
			count === 1 && ids.length > 1
				? `${name(ids[0])} · ${m.home_intervals({ n: ids.length })}`
				: exercises(count),
			standing ? m.home_standing() : floor ? m.home_floor() : '',
			wall ? m.home_wall() : '',
			chair ? m.picker_chair() : '',
			quiet ? m.home_quiet() : m.home_jumps()
		]
			.filter(Boolean)
			.join(' · ');
	});
	const row = $derived(index.days.get(today)?.slot?.row);
	const startLabel = $derived.by(() => {
		if (repeat) return m.home_again();
		if (!goal && moved) return m.home_start_another();
		if (offerReturn) return m.home_gentle();
		if (!goal) return m.hero_start();
		if (row?.met) return m.home_another();
		const count = goal?.minimumNrOfExercises;
		if (count && !goal?.minimumDuration && seconds === prepared.suggested) {
			return m.hero_start_exercises({
				exercises: count === 1 ? m.hero_one_exercise() : m.hero_exercises({ n: count })
			});
		}
		return m.hero_start();
	});
	let selected = $state('');
	const day = $derived(index.days.get(selected));
	const details = $derived(day?.workouts ?? []);
	function inspect(value: string) {
		selected = value;
	}
	function apply(value: Choices, n: number) {
		choices = { ...value, seconds: goal ? value.seconds : n };
		undoReset = undefined;
		duration = n;
	}
	function startPrepared(routine = workout, standard = false) {
		selected = '';
		setDraft(standard ? choices : active);
		startWorkout(routine, undefined, timerOnly, launchIntent(routine, standard));
	}
	function resetDraft() {
		skipRepeat = false;
		declined = '';
		accepted = undefined;
		dismissed = false;
		choices = readChoices();
		duration = undefined;
	}
	function refresh() {
		now = Date.now();
		if (today !== localDay(new Date(now))) resetDraft();
		today = localDay(new Date(now));
		history()
			.then((result) => {
				data = result;
				saving.set(recording());
				unavailable = false;
				const current = goal;
				const prompt =
					current && tab === 'today' && !creatingGoal
						? reviewPrompt(current, today, { tracking: $saving, returning, moved: !!moved }, () =>
								guidance(current, result, today, undefined, true)
							)
						: undefined;
				// A focus refresh is still the same visible invitation.
				review =
					prompt &&
					((review?.revision === prompt.revision && review.direction === prompt.direction) ||
						showReview(prompt, today))
						? prompt
						: undefined;
			})
			.catch(() => (unavailable = true))
			.finally(() => (ready = true));
	}
	onMount(() => {
		if (planner) return;
		setDraft(undefined);
		document.documentElement.lang = getLocale();
		applyOverrides(page.url.searchParams);
		const subscription = openPlans.subscribe({
			next: (value) => {
				appointments = value;
			},
			error: () => (plansFailed = true)
		});
		refresh();
		const timer = setInterval(() => {
			now = Date.now();
			if (today !== localDay(new Date(now))) refresh();
		}, 60000);
		window.addEventListener('focus', refresh);
		return () => {
			subscription.unsubscribe();
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
		};
	});
</script>

<svelte:head>
	{#if !planner}<title>{m.brand()} · {tabLabel}</title><meta
			name="theme-color"
			content="#f8f8f4"
		/>{/if}
</svelte:head>
{#snippet scheduledButton()}
	{#if due}
		{@const plan = due}
		<Button
			variant={deliberate ? 'outline' : 'default'}
			class={cn('h-auto min-h-12 w-full py-1 whitespace-normal', !deliberate && 'start-workout')}
			disabled={$updateLocked}
			onclick={() => startPlan(plan)}
		>
			<CalendarDays data-icon="inline-start" />{m.home_due({
				time: plan.time,
				duration: lengthOf(plannedSeconds(plan.routine.workout))
			})}
		</Button>
	{/if}
{/snippet}
{#snippet startButton(label?: string)}
	{@const quiet = !label && !deliberate && !!(moved || row?.met || due)}
	<Button
		variant={quiet ? 'outline' : 'default'}
		class={cn(
			'h-auto min-h-12 w-full scroll-mt-8 scroll-mb-2 gap-2.5 py-1 whitespace-normal',
			!quiet && 'start-workout'
		)}
		disabled={$updateLocked}
		onclick={() => startPrepared()}
	>
		<Play fill="currentColor" data-icon="inline-start" />{label ?? startLabel}
	</Button>
	{#if !label && offerReturn}
		<Button
			variant="ghost"
			class="min-h-11"
			disabled={$updateLocked}
			onclick={() => startPrepared(usual, true)}
		>
			{m.home_usual()}{#if total !== prepared.suggested && goal?.minimumDuration !== prepared.suggested}
				· {lengthOf(prepared.suggested)}{/if}
		</Button>
	{:else if !label && repeat}
		{#if goal?.minimumDuration && total < goal.minimumDuration}
			{@const target = plannedSeconds(usual)}
			<Button
				variant="outline"
				class="h-auto min-h-11 whitespace-normal"
				disabled={$updateLocked}
				onclick={() => startPrepared(usual, true)}
			>
				{m.home_goal_workout({ duration: lengthOf(target) })}
			</Button>
		{/if}
		{#if stepUp && longer}
			<section class="flex flex-col gap-2 rounded-xl border p-3 text-center">
				<strong>{m.home_longer()}</strong>
				<p class="text-sm text-muted-foreground">
					{m.home_completed({ n: stepUp.count })}
				</p>
				<Button
					variant="outline"
					class="min-h-11"
					disabled={$updateLocked}
					onclick={() => startPrepared(longer)}
				>
					{m.commit_try({ target: lengthOf(stepUp.seconds) })}
				</Button>
				<Button
					variant="ghost"
					class="min-h-11"
					onclick={() => {
						if (stepUp) {
							dismissSuggestion(`progress:${stepUp.key}`, stepUp.count);
							declined = stepUp.key;
						}
					}}
				>
					{m.home_keep_short()}
				</Button>
			</section>
		{/if}
		<Button
			variant="ghost"
			class="min-h-11"
			onclick={() =>
				apply({ ...choices, exact: undefined, list: shuffleSequence(choices, seconds) }, seconds)}
		>
			{m.home_different()}
		</Button>
	{/if}
{/snippet}
{#snippet goalCard()}
	<div class="text-center">
		{#if !goal && tab !== 'progress'}
			<p class="text-sm text-muted-foreground">
				{m.home_regular()}
			</p>
		{/if}
		<Dialog.Root bind:open={() => creatingGoal, openGoal}>
			{#if !goal || tab === 'progress'}<Dialog.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							class={tab === 'progress'
								? 'min-h-11 whitespace-normal'
								: 'mt-3 min-h-11 w-full whitespace-normal'}
							variant={tab === 'progress' ? 'ghost' : 'outline'}
						>
							<Target data-icon="inline-start" />{goal
								? m.dashboard_edit_goal()
								: m.dashboard_personal_goal()}
						</Button>
					{/snippet}
				</Dialog.Trigger>{/if}
			<Dialog.Content
				showCloseButton={false}
				class="flex max-h-[92dvh] min-w-0 flex-col gap-0 overflow-hidden p-0"
			>
				<GoalEditor
					{data}
					{today}
					current={goal}
					{upward}
					showSimulation={false}
					close={() => openGoal(false)}
					onsaved={() => {
						duration = undefined;
						refresh();
					}}
				/>
			</Dialog.Content>
		</Dialog.Root>
	</div>
{/snippet}
{#snippet navigation()}
	<Tabs.List class="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1 max-sm:flex-1">
		{#each tabs as { value, label, Icon } (value)}
			<Tabs.Trigger {value}>
				{#snippet child({ props })}
					<Button
						{...props}
						variant={tab === value ? 'default' : 'ghost'}
						class="h-9 rounded-lg max-sm:gap-1 max-sm:px-1 sm:h-11"
					>
						<Icon data-icon="inline-start" />{label}
					</Button>
				{/snippet}
			</Tabs.Trigger>
		{/each}
	</Tabs.List>
{/snippet}
{#if planner}
	<PlannerPage />
{:else}
	<main class="mx-auto max-w-[45.5rem]">
		{#snippet homeHeader()}
			<header class="flex items-center justify-between gap-2 sm:mb-2">
				<svg class="size-8 rounded-md" viewBox="0 0 40 40" role="img" aria-label={m.brand()}>
					<rect width="40" height="40" fill="#f3713c" />
					<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
				</svg>
				{#if mobile.current}{@render navigation()}{/if}
				<TodaySettings
					hideAudioShortcut
					onclear={() => {
						clearAcknowledgements();
						resetDraft();
						refresh();
					}}
				/>
			</header>
		{/snippet}
		<Tabs.Root bind:value={tab} onValueChange={() => (review = undefined)}>
			{#if !mobile.current}{@render homeHeader()}{/if}
			<Card.Root
				class="gap-4 rounded-none p-[clamp(1rem,4vw,1.5rem)] max-sm:min-h-dvh max-sm:gap-4 max-sm:border-0 max-sm:pt-[max(0.5rem,env(safe-area-inset-top))] max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:shadow-none max-sm:ring-0 sm:mx-auto sm:max-w-xl sm:rounded-3xl"
				data-testid="stage"
				data-stage="setup"
			>
				<Card.Header class="grid-cols-[minmax(0,1fr)] gap-4 px-0">
					{#if mobile.current}{@render homeHeader()}{:else}{@render navigation()}{/if}
					<h1 class="sr-only">{tabLabel}</h1>
					{#if plansFailed && !unavailable}<p role="alert">{m.goal_storage_error()}</p>{/if}
					{#if unavailable}
						<Card.Description role="alert">
							{m.home_history_error()}
						</Card.Description>
					{/if}
				</Card.Header>
				<Tabs.Content value="progress">
					{#if ready && !unavailable}<Card.Content class="flex flex-col gap-4 px-0">
							<HomeProgress
								{index}
								{data}
								{refresh}
								goalPrompt={tab === 'progress' && goal ? goalCard : undefined}
								upcomingGoalHref={!goal && prepared.next ? overview : undefined}
							/>
						</Card.Content>{/if}
				</Tabs.Content>
				<Tabs.Content value="today" class="flex flex-col gap-4">
					{#if ready}
						<Card.Content class="flex flex-col gap-4 px-0">
							<div class="offer grid gap-4">
								<div class="flex min-w-0 flex-col gap-4">
									{#if remembered || undoReset || temporary || sessionOnly}
										<div
											class="flex flex-wrap items-center justify-center gap-1 text-sm text-muted-foreground"
											role="status"
										>
											{#if sessionOnly}{m.settings_temporary()}{/if}
											{#if undoReset}
												{m.preferences_reset()}
												<Button
													variant="link"
													onclick={() => {
														undoReset?.();
														undoReset = undefined;
														setDraft();
														resetDraft();
													}}
												>
													{m.commit_undo()}
												</Button>
											{:else}
												{#if temporary}{m.temporary_preferences()}{/if}
												{#if remembered}
													{sessionOnly ? remembered : m.usual_preferences({ fields: remembered })}
													<Button
														variant="link"
														onclick={() => {
															undoReset = resetPreferences();
															setDraft();
															resetDraft();
														}}
													>
														{m.reset_preferences()}
													</Button>{/if}
											{/if}
										</div>
									{/if}
									{#if suggestion}
										<section class="rounded-xl border p-3 text-center text-sm" aria-live="polite">
											<p>{hints[suggestion]()}</p>
											{#if adjustment}
												{explanations[adjustment]} · {m.home_temporary()}
												<Button
													variant="link"
													class="min-h-11"
													onclick={() => adjustment && dismiss(adjustment, trigger)}
												>
													{m.commit_undo()}
												</Button>
											{:else}
												<Button
													class="mt-1 min-h-11"
													variant="outline"
													onclick={() => (accepted = suggestion)}
												>
													{m.home_try()}
												</Button>
												<Button class="min-h-11" variant="ghost" onclick={() => (dismissed = true)}>
													{m.home_not_now()}
												</Button>
											{/if}
										</section>
									{/if}
									{#if goal}
										{#if row}
											{@const summary = `${m.home_each({ target: requirement(goal) })}${goal.minimumQuality !== undefined ? ` · ${form(goal)}` : ''}`}
											<div class="goal-banner relative">
												{#if tab === 'today'}{@render goalCard()}{/if}
												<GoalHero {goal} {row} {returning} {moved} {outcome} {prior} {summary} />
												<button
													type="button"
													class="absolute inset-0 cursor-pointer rounded-2xl focus-visible:outline-offset-4 disabled:cursor-not-allowed"
													aria-label={`${m.dashboard_edit_goal()}, ${summary}`}
													onclick={() => openGoal(true)}
												></button>
											</div>
										{/if}
									{:else}
										{#if moved}<GoalHero {moved} {outcome} />{:else}
											<h2 class="text-center text-2xl font-semibold tracking-tight">
												{returning ? m.dashboard_returning() : m.home_ready()}
											</h2>
										{/if}
									{/if}
									<div class="text-center">
										{#if due}<p class="mb-1 text-sm font-medium">{m.home_immediate()}</p>{/if}
										<DurationPicker {total} {lengthLabel} apply={(n: number) => apply(active, n)} />
										<p class="text-sm text-muted-foreground">{preview}</p>
									</div>
								</div>
								<div data-testid="planner-start" class="flex min-w-0 flex-col gap-3">
									{#if !deliberate}{@render scheduledButton()}{/if}
									{@render startButton()}
									{#if deliberate}{@render scheduledButton()}{/if}
									{#if goal}
										<div class="mt-1.5 grid grid-cols-2 gap-2">
											<Customize
												{workout}
												choices={active}
												{seconds}
												{apply}
												minimum={seconds === prepared.suggested
													? goal.minimumNrOfExercises
													: undefined}
											/>
											<Plan
												{intent}
												{timerOnly}
												choices={active}
												{workout}
												workouts={data.workouts}
												nextPeriod={row?.met ? goal : undefined}
											/>
										</div>
									{:else}
										<Customize {workout} choices={active} {seconds} {apply} />
										{#if prepared.next}
											<Button
												variant="link"
												class="h-auto min-h-11 whitespace-normal"
												href={overview}
											>
												{m.home_manage_goal({ detail: date(prepared.next.start) })}
											</Button>
										{/if}
									{/if}
								</div>
							</div>
							{#if goal}
								{#if review && $saving && !unavailable && !returning && !moved}
									{@const prompt = review}
									{@const increase = prompt.direction === 'up'}
									<Card.Root size="sm">
										<Card.Header>
											<Card.Title>
												{increase ? m.home_bigger_goal() : m.home_different_goal()}
											</Card.Title>
											<Card.Description>
												{m.home_goal_met({ n: prompt.met })}
											</Card.Description>
										</Card.Header>
										<Card.Footer class="flex-wrap gap-2">
											<Button
												variant="outline"
												class="h-auto min-h-11 flex-auto whitespace-normal"
												onclick={() => openGoal(true, increase)}
											>
												{m.home_review_goal()}
											</Button>
											<Button
												variant="outline"
												class="h-auto min-h-11 flex-auto whitespace-normal"
												onclick={() => {
													declineReview(prompt, today);
													review = undefined;
												}}
											>
												{m.home_keep_goal()}
											</Button>
										</Card.Footer>
									</Card.Root>
								{/if}
								{#if !$saving}<Button
										variant="link"
										class="h-auto min-h-11 whitespace-normal"
										href={overview}
									>
										{m.home_enable_saving()}
									</Button>{/if}
								<div class="week">
									{#key today + row?.start}<Calendar
											compact
											history={index}
											{today}
											{plans}
											{inspect}
										/>{/key}
								</div>
							{/if}
							<UpcomingPlans {plans} featured={due?.id} now={new Date(now)} />
							{#if noGoal && tab === 'today'}
								<Separator />
								{@render goalCard()}
							{/if}
						</Card.Content>
					{/if}
				</Tabs.Content>
			</Card.Root>
		</Tabs.Root>
		<Dialog.Root
			open={!!selected}
			onOpenChange={(open) => {
				if (!open) selected = '';
			}}
		>
			<Dialog.Content
				class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0"
			>
				{#if selected}
					<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
						<Dialog.Title>{date(selected, { dateStyle: 'full' })}</Dialog.Title>
						<Dialog.Description>
							{day?.slot ? requirement(day.slot.goal) : m.dash_empty()}
						</Dialog.Description>
					</Dialog.Header>
					<div class="flex flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4">
						{#each details as entry (entry)}
							<SessionDetail {entry} goal={day?.slot?.goal} {today} />
						{:else}<p>{m.dash_none()}</p>{/each}
						{#each plans.filter((p) => p.day === selected) as plan (plan.id)}<p>
								{m.dash_planned({ time: plan.time })} · {plan.cue}
							</p>{/each}
					</div>
					{@const activity = details.length > 0}
					{#if activity || selected >= today}
						<Dialog.Footer class="flex-col border-t px-5 py-4 sm:flex-col">
							{#if activity}
								{@render startButton(m.home_start_another())}
							{:else if selected === today}
								{@render startButton()}
							{/if}
							{#if selected >= today}
								<Plan
									{intent}
									{timerOnly}
									choices={active}
									{workout}
									workouts={data.workouts}
									day={selected}
									triggerLabel={m.dash_plan()}
								/>
							{/if}
						</Dialog.Footer>
					{/if}
				{/if}
			</Dialog.Content>
		</Dialog.Root>
	</main>
{/if}

<style>
	main {
		padding: max(min(2dvh, 0.5rem), env(safe-area-inset-top))
			max(0.75rem, env(safe-area-inset-right)) max(2rem, env(safe-area-inset-bottom))
			max(0.75rem, env(safe-area-inset-left));
	}
	@media (width < 40rem) {
		main {
			padding: 0;
		}
	}
	@media (min-width: 640px) and (max-height: 500px) {
		.offer {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}
	.week {
		--flame: #ff763b;
		--glow: #ff9158;
		--charcoal: #1c2226;
		--ember: #ac3a0c;
		--tint: #fff2e8;
	}
	:global(.dark) .week {
		--ember: #ffbb90;
		--tint: #432618;
	}
</style>
