<script lang="ts">
	import { plannedSeconds, workoutTitle } from '#lib/calendar.js';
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
		movedToday,
		suggestions,
		type Suggestion
	} from '#lib/activity.js';
	import UpcomingPlans from '#lib/UpcomingPlans.svelte';
	import { localPlan, type Scheduled } from '#lib/planning.js';
	import DurationPicker from './DurationPicker.svelte';
	import { history, openPlans, recording, type HistoryData } from '#lib/history.js';
	import { updateLocked } from '#lib/offline.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Plan from '#lib/Plan.svelte';
	import PlannerPage from '#lib/PlannerPage.svelte';
	import { applyOverrides, preferences, saving } from '#lib/preferences.js';
	import { progressIndex } from '#lib/progress.js';
	import { startWorkout } from '#lib/start.js';
	import {
		circuit,
		feasibility,
		prepareToday,
		readChoices,
		replay,
		sequence,
		setDraft,
		shuffleSequence,
		hasPreferences,
		preferencesDiffer,
		resetPreferences,
		dismissSuggestion,
		suggestionDismissed,
		type Choices
	} from '#lib/today.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import { clock, name } from '#lib/words.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarDays, ChartNoAxesColumn, Play, Target } from '@lucide/svelte';
	import { Tabs } from 'bits-ui';
	import { onMount } from 'svelte';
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
	const nl = getLocale() === 'nl';
	const progress = nl ? 'Voortgang' : 'Progress';
	const todayLabel = nl ? 'Vandaag' : 'Today';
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
	const tabs = $derived([
		{ value: 'today', label: todayLabel, Icon: CalendarDays },
		{ value: 'progress', label: progress, Icon: ChartNoAxesColumn }
	]);
	const index = $derived(progressIndex(data, today));
	const moved = $derived(movedToday(data.workouts, today));
	const returning = $derived(!moved && index.returning && $saving && !unavailable);
	const gentle = $derived({ ...choices, easy: true, quiet: true, standing: true });
	const offerReturn = $derived(returning && duration === undefined && sequence(gentle).length > 0);
	let accepted = $state<Suggestion>();
	let dismissed = $state(false);
	let skipRepeat = $state(false);
	const hints = nl
		? {
				standing: 'Je hebt vaker grondoefeningen overgeslagen. Alleen staand proberen?',
				quiet: 'Je hebt vaker sprongen overgeslagen. Zonder springen trainen?',
				morePrep: 'Je hebt vaker gepauzeerd. Meer tijd tussen oefeningen nemen?',
				shorter: 'Je hebt vaker een training ingekort. Korter beginnen?',
				timer: 'Je koos vaker zonder camera. Alleen de timer gebruiken?',
				repeat: 'Je vond meerdere trainingen precies goed. Herhaal je vertrouwde training.',
				extend: 'Je traint vaak langer. Kort beginnen en na afloop beslissen?'
			}
		: {
				standing: 'You’ve skipped several floor exercises. Try standing only?',
				quiet: 'You’ve skipped several jumps. Try a quieter workout?',
				morePrep: 'You’ve paused several workouts. Take more time between exercises?',
				shorter: 'You’ve shortened several workouts. Start with less time?',
				timer: 'You’ve declined the camera several times. Try the timer only?',
				repeat: 'Several workouts felt just right. Try your familiar routine again.',
				extend: 'You often continue after finishing. Start small and decide then?'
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
	function lengthOf(total: number) {
		return new Intl.NumberFormat(getLocale(), {
			style: 'unit',
			unit: total % 60 ? 'second' : 'minute',
			unitDisplay: 'long'
		}).format(total % 60 ? total : total / 60);
	}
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
	const remembered = $derived(choices && hasPreferences());
	const temporary = $derived(
		preferencesDiffer(active) ||
			(duration !== undefined && duration !== (readChoices().seconds ?? prepared.suggested))
	);
	const explanations = $derived({
		standing: nl ? 'Alleen staande oefeningen.' : 'Standing exercises only.',
		quiet: nl ? 'Geen sprongen.' : 'No jumps.',
		morePrep: nl ? 'Meer tijd tussen oefeningen.' : 'More time between exercises.',
		shorter: lengthLabel,
		extend: lengthLabel,
		timer: nl ? 'Alleen timer, zonder camera.' : 'Timer only, no camera.',
		repeat: nl ? 'Je vertrouwde training.' : 'Your familiar routine.'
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
				? `${name(ids[0])} · ${ids.length} ${nl ? 'intervallen' : 'intervals'}`
				: exercises(count),
			standing
				? nl
					? 'Alleen staand'
					: 'Standing only'
				: !floor
					? ''
					: nl
						? 'Ook grondoefeningen'
						: 'Includes floor exercises',
			wall ? (nl ? 'Muur' : 'Wall') : '',
			chair ? (nl ? 'Stevige stoel' : 'Stable chair') : '',
			quiet ? (nl ? 'Zonder springen' : 'No jumping') : nl ? 'Met sprongen' : 'Includes jumps'
		]
			.filter(Boolean)
			.join(' · ');
	});
	const row = $derived(index.days.get(today)?.slot?.row);
	const startLabel = $derived.by(() => {
		if (repeat) return `${nl ? 'Nog een keer' : 'Do it again'} · ${lengthLabel}`;
		if (!goal && moved) return nl ? 'Nog een training starten' : 'Start another workout';
		if (offerReturn) return `${nl ? 'Rustig beginnen' : 'Start a gentle workout'} · ${lengthLabel}`;
		if (!goal) return m.hero_start();
		if (row?.met) return nl ? 'Nog een training doen' : 'Do another workout';
		const count = goal?.minimumNrOfExercises;
		if (count && !goal?.minimumDuration && seconds === prepared.suggested) {
			return m.hero_start_exercises({
				exercises: count === 1 ? m.hero_one_exercise() : m.hero_exercises({ n: count })
			});
		}
		return seconds % 60
			? `${m.hero_start()} · ${clock(seconds)}`
			: m.hero_start_minutes({ n: seconds / 60 });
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
	{#if !planner}<title>Alez · {tabLabel}</title><meta name="theme-color" content="#f8f8f4" />{/if}
</svelte:head>
{#snippet startButton(label?: string)}
	<Button
		class="start-workout h-auto min-h-12 w-full gap-2.5 whitespace-normal"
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
			{nl ? 'Mijn gebruikelijke training' : 'My usual workout'} · {clock(prepared.suggested)}
		</Button>
	{:else if !label && repeat}
		{#if goal?.minimumDuration && total < goal.minimumDuration}
			<Button
				variant="outline"
				class="h-auto min-h-11 whitespace-normal"
				disabled={$updateLocked}
				onclick={() => startPrepared(usual, true)}
			>
				{nl
					? `Start doeltraining van ${lengthOf(plannedSeconds(usual))}`
					: `Start ${workoutTitle(plannedSeconds(usual), false).replace(' workout', ' goal workout')}`}
			</Button>
		{/if}
		{#if stepUp && longer}
			<section class="flex flex-col gap-2 rounded-xl border p-3 text-center">
				<strong>{nl ? 'Zin om iets langer te trainen?' : 'Ready to try a little longer?'}</strong>
				<p class="text-sm text-muted-foreground">
					{nl
						? `Je hebt deze training van twee minuten ${stepUp.count} keer voltooid.`
						: `You’ve completed this two-minute routine ${stepUp.count} times.`}
				</p>
				<Button
					variant="outline"
					class="min-h-11"
					disabled={$updateLocked}
					onclick={() => startPrepared(longer)}
				>
					{nl ? 'Probeer' : 'Try'}
					{lengthOf(stepUp.seconds)}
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
					{nl ? 'Houd het bij 2 minuten' : 'Keep it at 2 minutes'}
				</Button>
			</section>
		{/if}
		<Button
			variant="ghost"
			class="min-h-11"
			onclick={() =>
				apply({ ...choices, exact: undefined, list: shuffleSequence(choices, seconds) }, seconds)}
		>
			{nl ? 'Iets anders proberen' : 'Try something different'}
		</Button>
	{/if}
{/snippet}
{#snippet goalCard()}
	<div class="text-center">
		{#if !goal && tab !== 'progress'}
			<p class="text-sm text-muted-foreground">
				{nl ? 'Wil je vaker bewegen?' : 'Want to exercise more regularly?'}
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
								? nl
									? 'Doel bewerken'
									: 'Edit goal'
								: nl
									? 'Persoonlijk doel stellen'
									: 'Set a personal goal'}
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
{#if planner}
	<PlannerPage />
{:else}
	<main class="mx-auto max-w-302 px-2.5 pt-2 pb-8 sm:px-8 sm:pt-4">
		<header class="mb-2 flex items-center justify-between px-1 sm:mb-4">
			<svg class="size-8 rounded-md" viewBox="0 0 40 40" role="img" aria-label="Alez">
				<rect width="40" height="40" fill="#f3713c" />
				<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
			</svg>
			<TodaySettings
				hideAudioShortcut
				onclear={() => {
					clearAcknowledgements();
					resetDraft();
					refresh();
				}}
			/>
		</header>
		<Tabs.Root bind:value={tab} onValueChange={() => (review = undefined)}>
			<Card.Root
				class="mx-auto max-w-xl gap-4 rounded-3xl max-sm:py-4"
				data-testid="stage"
				data-stage="setup"
			>
				<Card.Header class="grid-cols-[minmax(0,1fr)] gap-4 max-sm:px-4">
					<Tabs.List class="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1">
						{#each tabs as { value, label, Icon } (value)}
							<Tabs.Trigger {value}>
								{#snippet child({ props })}
									<Button
										{...props}
										variant={tab === value ? 'default' : 'ghost'}
										class="h-11 rounded-lg"
									>
										<Icon data-icon="inline-start" />{label}
									</Button>
								{/snippet}
							</Tabs.Trigger>
						{/each}
					</Tabs.List>
					<h1 class="sr-only">{tabLabel}</h1>
					{#if plansFailed && !unavailable}<p role="alert">{m.goal_storage_error()}</p>{/if}
					{#if unavailable}
						<Card.Description role="alert">
							{nl
								? 'Lokale geschiedenis niet beschikbaar. Je kunt wel trainen.'
								: 'Local history unavailable. You can still exercise.'}
						</Card.Description>
					{/if}
				</Card.Header>
				<Tabs.Content value="progress">
					{#if ready && !unavailable}<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							<HomeProgress
								{index}
								{data}
								{refresh}
								goalPrompt={tab === 'progress' && (goal || noGoal) ? goalCard : undefined}
								upcomingGoalHref={!goal && prepared.next ? overview : undefined}
							/>
						</Card.Content>{/if}
				</Tabs.Content>
				<Tabs.Content value="today" class="flex flex-col gap-4">
					{#if ready}
						<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							{#if remembered || undoReset || temporary}
								<div
									class="flex flex-wrap items-center justify-center gap-1 text-sm text-muted-foreground"
									role="status"
								>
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
											{nl ? 'Ongedaan maken' : 'Undo'}
										</Button>
									{:else}
										{temporary ? m.temporary_preferences() : m.usual_preferences()}
										{#if remembered}· <Button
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
									<p>{hints[suggestion]}</p>
									{#if adjustment}
										{explanations[adjustment]} · {nl
											? 'Alleen voor deze training'
											: 'Just for this workout'}
										<Button
											variant="link"
											class="min-h-11"
											onclick={() => adjustment && dismiss(adjustment, trigger)}
										>
											{nl ? 'Ongedaan maken' : 'Undo'}
										</Button>
									{:else}
										<Button
											class="mt-1 min-h-11"
											variant="outline"
											onclick={() => (accepted = suggestion)}
										>
											{nl ? 'Proberen' : 'Try it'}
										</Button>
										<Button class="min-h-11" variant="ghost" onclick={() => (dismissed = true)}>
											{nl ? 'Niet nu' : 'Not now'}
										</Button>
									{/if}
								</section>
							{/if}
							{#if goal}
								{#if tab === 'today'}{@render goalCard()}{/if}
								{#if row}
									<div class="goal-banner relative">
										<GoalHero
											{goal}
											{row}
											{returning}
											{moved}
											summary={`${requirement(goal)} ${nl ? 'per training' : 'each'}${goal.minimumQuality !== undefined ? ` · ${form(goal)}` : ''}`}
										/>
										<button
											type="button"
											class="absolute inset-0 cursor-pointer rounded-2xl focus-visible:outline-offset-4 disabled:cursor-not-allowed"
											aria-label={`${nl ? 'Doel beheren' : 'Manage goal'} · ${requirement(goal)}`}
											onclick={() => openGoal(true)}
										></button>
									</div>
								{/if}
								<p class="text-center text-sm text-muted-foreground">{lengthLabel} · {preview}</p>
								<div data-testid="planner-start" class="flex flex-col gap-2">
									{@render startButton()}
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
								</div>
								{#if review && $saving && !unavailable && !returning && !moved}
									{@const prompt = review}
									{@const increase = prompt.direction === 'up'}
									<Card.Root size="sm">
										<Card.Header>
											<Card.Title>
												{increase
													? nl
														? 'Klaar voor een iets hoger doel?'
														: 'Ready for a slightly bigger goal?'
													: nl
														? 'Past een ander doel beter bij je?'
														: 'Would a different goal fit you better?'}
											</Card.Title>
											<Card.Description>
												{nl
													? `Je behaalde je doel in ${prompt.met} van de afgelopen 4 weken.`
													: `You reached your goal in ${prompt.met} of the last 4 weeks.`}
											</Card.Description>
										</Card.Header>
										<Card.Footer class="flex-wrap gap-2">
											<Button
												variant="outline"
												class="h-auto min-h-11 flex-auto whitespace-normal"
												onclick={() => openGoal(true, increase)}
											>
												{nl ? 'Mijn doel bekijken' : 'Review my goal'}
											</Button>
											<Button
												variant="outline"
												class="h-auto min-h-11 flex-auto whitespace-normal"
												onclick={() => {
													declineReview(prompt, today);
													review = undefined;
												}}
											>
												{nl ? 'Mijn huidige doel behouden' : 'Keep my current goal'}
											</Button>
										</Card.Footer>
									</Card.Root>
								{/if}
								{#if !$saving}<Button
										variant="link"
										class="h-auto min-h-11 whitespace-normal"
										href={overview}
									>
										{nl
											? 'Bijhouden gepauzeerd · Opslaan inschakelen'
											: 'Tracking paused · Enable saving'}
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
							{:else}
								{#if moved}<GoalHero {moved} />{/if}
								<section class="flex flex-col gap-3 pt-3 text-center">
									{#if !moved}
										<h2 class="text-2xl font-semibold tracking-tight">
											{returning
												? nl
													? 'Welkom terug. Begin rustig.'
													: 'Welcome back. Let’s start small.'
												: nl
													? 'Klaar om te bewegen?'
													: 'Ready to move?'}
										</h2>
									{/if}
									<div>
										<DurationPicker {total} {lengthLabel} apply={(n: number) => apply(active, n)} />
										<p class="text-sm text-muted-foreground">{preview}</p>
									</div>
									<div data-testid="planner-start" class="flex flex-col gap-2">
										{@render startButton()}
										<Customize {workout} choices={active} {seconds} {apply} />
										<Plan
											{workout}
											{intent}
											{timerOnly}
											choices={active}
											workouts={data.workouts}
										/>
										{#if prepared.next}
											<Button variant="link" href={overview}>
												{nl ? 'Doel beheren' : 'Manage goal'} · {date(prepared.next.start)}
											</Button>
										{/if}
									</div>
								</section>
							{/if}
							<UpcomingPlans {plans} now={new Date(now)} />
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
								{@render startButton(nl ? 'Nog een training starten' : 'Start another workout')}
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
