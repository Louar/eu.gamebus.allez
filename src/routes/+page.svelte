<script lang="ts">
	import { plannedSeconds, workoutTitle } from '#lib/calendar.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import Customize from '#lib/Customize.svelte';
	import { getEmbed } from '#lib/embed.js';
	import { localDay } from '#lib/goals.js';
	import {
		clearAcknowledgements,
		movedToday,
		suggestions,
		type Suggestion
	} from '#lib/activity.js';
	import ScheduledPlans from '#lib/ScheduledPlans.svelte';
	import { pendingPlans, type Scheduled } from '#lib/planning.js';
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
		remember,
		type Choices
	} from '#lib/today.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import { clock, name } from '#lib/words.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarClock, CalendarDays, ChartNoAxesColumn, Play, Target } from '@lucide/svelte';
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
	const scheduledLabel = nl ? 'Gepland' : 'Scheduled';
	const tabLabel = $derived(
		tab === 'scheduled' ? scheduledLabel : tab === 'today' ? todayLabel : progress
	);
	let creatingGoal = $state(false);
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
	const plans = $derived(pendingPlans(appointments, new Date(now)));
	const todaysPlans = $derived(plans.filter((plan) => plan.day === today));
	const hasToday = $derived(todaysPlans.length > 0);
	const tabs = $derived([
		{ value: 'today', label: todayLabel, Icon: CalendarDays },
		...(plans.length ? [{ value: 'scheduled', label: scheduledLabel, Icon: CalendarClock }] : []),
		{ value: 'progress', label: progress, Icon: ChartNoAxesColumn }
	]);
	const index = $derived(progressIndex(data, today));
	const moved = $derived(movedToday(data.workouts, today));
	const returning = $derived(!moved && index.returning && $saving && !unavailable);
	const gentle = $derived({ ...choices, easy: true, quiet: true, standing: true });
	const offerReturn = $derived(
		returning && duration === undefined && !hasToday && sequence(gentle).length > 0
	);
	let accepted = $state<Suggestion>();
	let dismissed = $state(false);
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
	const suggestion = $derived(
		!$saving || unavailable || hasToday || dismissed || returning || duration !== undefined
			? undefined
			: suggestions(data.workouts).find((key) => {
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
		!hasToday && !offerReturn && duration === undefined && !shorter ? replay(adjusted) : undefined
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
	const lengthLabel = $derived(
		new Intl.NumberFormat(getLocale(), {
			style: 'unit',
			unit: total % 60 ? 'second' : 'minute',
			unitDisplay: 'long'
		}).format(total % 60 ? total : total / 60)
	);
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
		if (!goal && moved) return nl ? 'Nog een training starten' : 'Start another workout';
		if (repeat) return nl ? 'Nog een keer' : 'Do it again';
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
	function apply(value: Choices, n: number, persist = false) {
		choices = { ...value, seconds: goal ? value.seconds : n };
		if (persist) remember(choices);
		duration = n;
	}
	function startPrepared(usual = false) {
		selected = '';
		setDraft(usual ? choices : active);
		startWorkout(usual ? prepared.workout : workout, undefined, adjustment === 'timer');
	}
	function resetDraft() {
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
				if (!value.length && tab === 'scheduled') tab = 'today';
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
			onclick={() => startPrepared(true)}
		>
			{nl ? 'Mijn gebruikelijke training' : 'My usual workout'} · {clock(prepared.suggested)}
		</Button>
	{:else if !label && repeat}
		<Button
			variant="ghost"
			class="min-h-11"
			onclick={() => apply({ ...choices, list: shuffleSequence(choices, seconds) }, seconds)}
		>
			{nl ? 'Iets anders proberen' : 'Try something different'}
		</Button>
	{/if}
{/snippet}
{#snippet goalCard()}
	<div class="text-center">
		{#if !goal}
			<p class="text-sm text-muted-foreground">
				{nl ? 'Wil je vaker bewegen?' : 'Want to exercise more regularly?'}
			</p>
		{/if}
		<Dialog.Root bind:open={creatingGoal}>
			{#if !goal || tab === 'progress'}<Dialog.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							class={goal ? 'min-h-11 w-full' : 'mt-3 min-h-11 w-full whitespace-normal'}
							variant="outline"
						>
							<Target data-icon="inline-start" />{goal
								? nl
									? 'Doel beheren'
									: 'Manage goal'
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
					showSimulation={false}
					close={() => (creatingGoal = false)}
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
		<Tabs.Root bind:value={tab}>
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
										class={plans.length
											? 'h-11 min-w-0 rounded-lg max-sm:h-14 max-sm:flex-col max-sm:gap-1 max-sm:px-0 max-sm:text-xs'
											: 'h-11 rounded-lg'}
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
				{#if plans.length}
					<Tabs.Content value="scheduled">
						<Card.Content class="flex flex-col gap-3 max-sm:px-4">
							{#if tab === 'scheduled'}<ScheduledPlans {plans} {today} now={new Date(now)} />{/if}
						</Card.Content>
					</Tabs.Content>
				{/if}
				<Tabs.Content value="progress">
					{#if ready && !unavailable}<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							{#if tab === 'progress' && goal}{@render goalCard()}{:else if !goal && prepared.next}<Button
									variant="outline"
									href={overview}
								>
									{nl ? 'Doel beheren' : 'Manage goal'}
								</Button>{/if}
							<HomeProgress
								{index}
								{data}
								{refresh}
								goalPrompt={tab === 'progress' && noGoal ? goalCard : undefined}
							/>
						</Card.Content>{/if}
				</Tabs.Content>
				<Tabs.Content value="today" class="flex flex-col gap-4">
					{#if ready}
						<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							{#if hasToday}
								{@const plan =
									todaysPlans.find((item) => item.scheduledAt.getTime() >= now) ??
									todaysPlans[todaysPlans.length - 1]}
								<div
									class="flex items-center gap-2 rounded-2xl bg-studio-paper p-2"
									data-testid="today-schedule"
								>
									<Button
										variant="ghost"
										class="h-auto min-h-11 min-w-0 flex-1 justify-start px-2 text-left whitespace-normal"
										onclick={() => (tab = 'scheduled')}
									>
										<CalendarClock data-icon="inline-start" />
										<span>
											<strong class="block tabular-nums">
												{scheduledLabel} · {plan.time}{#if todaysPlans.length > 1}
													(+{todaysPlans.length - 1}){/if}
											</strong>
											<span class="text-xs text-muted-foreground">
												{workoutTitle(plannedSeconds(plan.routine.workout), nl)}
											</span>
										</span>
									</Button>
									<Button
										class="start-workout min-h-11"
										disabled={$updateLocked}
										onclick={() => startWorkout(plan.routine.workout, plan.id)}
									>
										<Play fill="currentColor" data-icon="inline-start" />{m.schedule_start()}
									</Button>
								</div>
							{/if}
							{#if suggestion}
								<section class="rounded-xl border p-3 text-center text-sm" aria-live="polite">
									<p>{hints[suggestion]}</p>
									{#if adjustment}
										{nl ? 'Alleen voor deze training' : 'Just for this workout'}
										<Button variant="link" class="min-h-11" onclick={() => (accepted = undefined)}>
											{nl ? 'Ongedaan maken' : 'Undo'}
										</Button>
									{:else}
										{#if suggestion !== 'repeat'}<Button
												class="mt-1 min-h-11"
												variant="outline"
												onclick={() => (accepted = suggestion)}
											>
												{nl ? 'Proberen' : 'Try it'}
											</Button>{/if}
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
											onclick={() => (creatingGoal = true)}
										></button>
									</div>
								{/if}
								<p class="text-center text-sm text-muted-foreground">{lengthLabel} · {preview}</p>
								<div data-testid="planner-start" class="flex flex-col gap-2">
									{#if !hasToday}{@render startButton()}{/if}
									<div class="mt-1.5 grid grid-cols-2 gap-2">
										<Customize
											choices={active}
											{seconds}
											{apply}
											minimum={seconds === prepared.suggested
												? goal.minimumNrOfExercises
												: undefined}
										/>
										<Plan
											{workout}
											workouts={data.workouts}
											nextPeriod={row?.met ? goal : undefined}
										/>
									</div>
								</div>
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
										{#if !hasToday}{@render startButton()}{/if}
										<Customize choices={active} {seconds} {apply} />
										{#if prepared.next}
											<Button variant="link" href={overview}>
												{nl ? 'Doel beheren' : 'Manage goal'} · {date(prepared.next.start)}
											</Button>
										{/if}
									</div>
								</section>
							{/if}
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
