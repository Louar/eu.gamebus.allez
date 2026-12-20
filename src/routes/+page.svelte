<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarDays, ChartNoAxesColumn, Play, Target } from '@lucide/svelte';
	import { simulateHistory } from '#lib/goal-preview.js';
	import { Tabs } from 'bits-ui';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import Calendar from './goals/Calendar.svelte';
	import { date, requirement, form, recap, reason } from './goals/labels';
	import GoalHero from './goals/GoalHero.svelte';
	import GoalEditor from './goals/GoalEditor.svelte';
	import HomeProgress from './HomeProgress.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { getEmbed } from '#lib/embed.js';
	import { updateLocked } from '#lib/offline.js';
	import { history, type HistoryData } from '#lib/history.js';
	import { localDay, validMoment } from '#lib/goals.js';
	import { progressIndex } from '#lib/progress.js';
	import { saving, applyOverrides } from '#lib/preferences.js';
	import { startWorkout } from '#lib/start.js';
	import { clock, name } from '#lib/words.js';
	import {
		circuit,
		prepareToday,
		readChoices,
		remember,
		replacementOptions,
		type Choices
	} from '#lib/today.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import Plan from '#lib/Plan.svelte';
	import Customize from '#lib/Customize.svelte';
	import PlannerPage from '#lib/PlannerPage.svelte';

	const { onactivity } = getEmbed();
	const planner = $derived(
		!import.meta.env.SSR && (!!onactivity || page.url.searchParams.has('workout'))
	);
	const nl = getLocale() === 'nl';
	const progress = nl ? 'Voortgang' : 'Progress';
	const todayLabel = nl ? 'Vandaag' : 'Today';
	let tab = $state('today');
	let creatingGoal = $state(false);
	const overview = resolve('goals/#overview');
	let real = $state.raw<HistoryData>({ workouts: [], goals: [], coverage: [], plan: undefined });
	let simulation = $state(false);
	let simulatingWorkout = $state(false);
	let simulated = $state.raw<HistoryData['workouts']>([]);
	let today = $state(localDay(new Date()));
	const sample = $derived(simulation ? simulateHistory(today) : undefined);
	const data = $derived(
		sample ? { ...sample, workouts: [...simulated, ...sample.workouts] } : real
	);
	let choices = $state.raw(readChoices());
	let duration = $state<number>();
	let ready = $state(false);
	let unavailable = $state(false);
	let temporary = $state(false);
	const prepared = $derived(prepareToday(data, today, choices));
	const goal = $derived(prepared.goal);
	const noGoal = $derived(!goal && !prepared.next && !unavailable);
	const seconds = $derived(duration ?? prepared.suggested);
	const workout = $derived(
		seconds === prepared.suggested ? prepared.workout : circuit(choices, seconds)
	);
	const first = $derived(workout.steps[0]);
	const startLabel = $derived.by(() => {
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
	const easySeconds = $derived(Math.max(30, Math.min(300, Math.floor(seconds / 10) * 5)));
	const index = $derived(progressIndex(data, today));
	const row = $derived(index.days.get(today)?.slot?.row);
	let now = $state(Date.now());
	const plan = $derived(
		data.plan &&
			row &&
			data.plan.goal === goal?.start &&
			data.plan.period === row.start &&
			validMoment(data.plan.day, data.plan.time, new Date(now), row.end)
			? data.plan
			: undefined
	);
	let selected = $state('');
	const day = $derived(index.days.get(selected));
	function inspect(value: string) {
		selected = value;
	}
	function apply(value: Choices, n: number) {
		choices = { ...value, seconds: goal ? value.seconds : n };
		temporary = !remember(choices);
		duration = n;
	}
	function startPrepared() {
		selected = '';
		if (sample) simulatingWorkout = true;
		else startWorkout(workout);
	}
	function toggleSimulation(enabled: boolean) {
		simulation = enabled;
		simulated = [];
		selected = '';
	}
	function finishSimulation(hit: boolean) {
		if (!sample || !goal) return;
		const end = new Date();
		const length = hit ? Math.max(seconds, goal.minimumDuration ?? 0) : 30;
		const exercises = hit ? Math.max(workout.steps.length, goal.minimumNrOfExercises ?? 0) : 1;
		simulated = [
			{
				id: -1 - simulated.length,
				workoutTemplateId: 0,
				status: 'completed',
				start: new Date(Math.max(+end - length * 1000, Date.parse(`${today}T00:00`))),
				end,
				duration: length,
				exercises,
				quality: Math.max(86, goal.minimumQuality ?? 0),
				activeExerciseTime: Math.max(0, length - (exercises - 1) * (workout.rest ?? 0))
			},
			...simulated
		];
		simulatingWorkout = false;
	}
	function refresh() {
		now = Date.now();
		today = localDay(new Date(now));
		history()
			.then((result) => {
				real = result;
				unavailable = false;
			})
			.catch(() => (unavailable = true))
			.finally(() => (ready = true));
	}
	onMount(() => {
		if (planner) return;
		document.documentElement.lang = getLocale();
		applyOverrides(page.url.searchParams);
		refresh();
		const timer = setInterval(() => {
			now = Date.now();
			if (today !== localDay(new Date(now))) refresh();
		}, 60000);
		window.addEventListener('focus', refresh);
		return () => {
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
		};
	});
</script>

<svelte:head>
	{#if !planner}<title>Alez · {tab === 'today' ? todayLabel : progress}</title><meta
			name="theme-color"
			content="#f8f8f4"
		/>{/if}
</svelte:head>
{#snippet startButton()}
	<Button
		class="start-workout h-auto min-h-12 w-full gap-2.5 whitespace-normal"
		disabled={$updateLocked}
		onclick={startPrepared}
	>
		<Play fill="currentColor" data-icon="inline-start" />{startLabel}
	</Button>
{/snippet}
{#snippet goalCard()}
	<Card.Root class="gap-3 rounded-2xl bg-studio-paper p-4 text-center shadow-none">
		<Card.Header class="gap-1 px-0">
			<Card.Title>{nl ? 'Train met een doel' : 'Train with a goal'}</Card.Title>
			<Card.Description>
				{nl
					? 'Kies hoe vaak je wilt trainen en volg je voortgang.'
					: 'Choose how often you want to exercise and track your progress.'}
			</Card.Description>
		</Card.Header>
		<Card.Footer class="p-0">
			<Dialog.Root bind:open={creatingGoal}>
				<Dialog.Trigger>
					{#snippet child({ props })}
						<Button {...props} class="min-h-11 w-full whitespace-normal" variant="outline">
							<Target data-icon="inline-start" />{nl
								? 'Persoonlijk doel stellen'
								: 'Set a personal goal'}
						</Button>
					{/snippet}
				</Dialog.Trigger>
				<Dialog.Content
					class="home-goal flex max-h-[92dvh] min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-0"
				>
					<GoalEditor
						{data}
						{today}
						showSimulation={false}
						close={() => (creatingGoal = false)}
						onsaved={() => {
							duration = undefined;
							refresh();
						}}
					/>
				</Dialog.Content>
			</Dialog.Root>
		</Card.Footer>
	</Card.Root>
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
			<TodaySettings onclear={refresh} {simulation} onSimulationChange={toggleSimulation} />
		</header>
		<Tabs.Root bind:value={tab}>
			<Card.Root
				class="mx-auto max-w-xl gap-4 rounded-3xl max-sm:py-4"
				data-testid="stage"
				data-stage="setup"
			>
				<Card.Header class="grid-cols-[minmax(0,1fr)] gap-4 max-sm:px-4">
					<Tabs.List class="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
						{#each [{ value: 'today', label: todayLabel, Icon: CalendarDays }, { value: 'progress', label: progress, Icon: ChartNoAxesColumn }] as { value, label, Icon } (value)}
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
					<h1 class="sr-only">{tab === 'today' ? todayLabel : progress}</h1>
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
							{#if noGoal && tab === 'progress'}{@render goalCard()}{:else if !noGoal && !sample}<Button
									variant="outline"
									href={overview}
								>
									{nl ? 'Doel beheren' : 'Manage goal'}
								</Button>{/if}
							{#key simulation}<HomeProgress {index} {data} {inspect} {simulation} />{/key}
						</Card.Content>{/if}
				</Tabs.Content>
				<Tabs.Content value="today" class="flex flex-col gap-4">
					{#if ready}
						<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							{#if goal}
								{#if row}
									<div class="relative">
										<GoalHero
											{goal}
											{row}
											summary={`${requirement(goal)} ${nl ? 'per training' : 'each'}${goal.minimumQuality !== undefined ? ` · ${form(goal)}` : ''}`}
										/>
										<button
											type="button"
											class="absolute inset-0 cursor-pointer rounded-2xl focus-visible:outline-offset-4 disabled:cursor-not-allowed"
											aria-label={`${startLabel} · ${requirement(goal)}`}
											disabled={$updateLocked}
											onclick={startPrepared}
										></button>
									</div>
								{/if}
								<div data-testid="planner-start" class="grid grid-cols-2 gap-2">
									{@render startButton()}
									<Plan {workout} />
								</div>
								{#if !$saving && !sample}<Button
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
											mondayFirst
											history={index}
											{today}
											{plan}
											{inspect}
										/>{/key}
								</div>
							{:else}
								<section class="flex flex-col gap-3" class:intro={noGoal}>
									<div class="flex flex-col gap-1 text-center">
										<h2 class="text-lg font-semibold">
											{prepared.returning
												? nl
													? 'Welkom terug!'
													: 'Welcome back!'
												: workout.steps.length === 1 && 'exercise' in first
													? name(first.exercise)
													: choices.easy
														? nl
															? 'Rustige training'
															: 'Gentle movement'
														: choices.standing
															? nl
																? 'Staande training'
																: 'Standing workout'
															: nl
																? 'Eenmalige training'
																: 'One-off workout'}
										</h2>
										<p class="text-sm text-muted-foreground">
											{nl ? 'Totale tijd incl. rust' : 'Total time incl. rest'} · {clock(seconds)}
										</p>
									</div>
									<div data-testid="planner-start" class="flex flex-col gap-2">
										{@render startButton()}
										{#if prepared.next}<Plan {workout} />{/if}
										{#if !sample && prepared.returning && replacementOptions( { ...choices, easy: true } ).length}
											<Button
												variant="outline"
												class="h-auto min-h-11 w-full whitespace-normal"
												disabled={$updateLocked}
												onclick={() =>
													startWorkout(circuit({ ...choices, easy: true }, easySeconds))}
											>
												{nl ? 'Rustig opbouwen' : 'Ease back in'} · {clock(easySeconds)}
											</Button>
										{/if}
									</div>
									{#if temporary}<p role="status">
											{nl
												? 'Voorkeuren gelden alleen in dit tabblad.'
												: 'Preferences apply only in this tab.'}
										</p>{/if}
									{#if !sample}<Customize {choices} {seconds} {apply} />{/if}
								</section>
							{/if}
							{#if noGoal && tab === 'today'}
								<div class="flex items-center gap-3 text-sm text-muted-foreground">
									<Separator class="flex-1" />{nl ? 'of' : 'or'}<Separator class="flex-1" />
								</div>
								{@render goalCard()}
							{/if}
						</Card.Content>
					{/if}
				</Tabs.Content>
			</Card.Root>
		</Tabs.Root>
		{#if sample}
			<Dialog.Root bind:open={simulatingWorkout}>
				<Dialog.Content>
					<Dialog.Header>
						<Dialog.Title>{m.preview_train()}</Dialog.Title><Dialog.Description>
							{m.preview_choose()}
						</Dialog.Description>
					</Dialog.Header>
					<Dialog.Footer>
						<Button variant="outline" onclick={() => finishSimulation(false)}>
							{m.goal_miss()}
						</Button><Button onclick={() => finishSimulation(true)}>{m.preview_hit()}</Button>
					</Dialog.Footer>
				</Dialog.Content>
			</Dialog.Root>
		{/if}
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
							{day?.slot
								? `${requirement(day.slot.goal)} · ${form(day.slot.goal)}`
								: m.dash_empty()}
						</Dialog.Description>
					</Dialog.Header>
					<div class="flex flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4">
						{#each day?.workouts ?? [] as entry (entry)}
							<div>
								<p class="font-semibold">
									{entry.start.toLocaleTimeString(getLocale(), { timeStyle: 'short' })} · {recap(
										entry
									)}
								</p>
								{#if day?.slot}<p class="text-sm text-muted-foreground">
										{reason(entry, day.slot.goal)}
									</p>{/if}
							</div>
						{:else}<p>{m.dash_none()}</p>{/each}
						{#if plan?.day === selected}<p>
								{m.dash_planned({ time: plan.time })} · {plan.cue}
							</p>{/if}
					</div>
					{@const canStart = tab === 'today' && selected === today}
					{#if canStart || (selected >= today && day?.slot && !day.slot.row.met)}
						<Dialog.Footer class="flex-col border-t px-5 py-4 sm:flex-col">
							{#if canStart}
								{@render startButton()}
								<Plan {workout} triggerLabel={m.dash_plan()} />
							{:else}
								<Button href={overview}>{m.dash_plan()}</Button>
							{/if}
						</Dialog.Footer>
					{/if}
				{/if}
			</Dialog.Content>
		</Dialog.Root>
	</main>
{/if}

<style>
	:global(.home-goal > *) {
		flex-shrink: 0;
	}
	:global(.home-goal [data-slot='dialog-header']),
	:global(.home-goal [data-slot='dialog-footer']) {
		position: sticky;
		z-index: 1;
		margin-inline: -1.25rem;
		padding: 1rem 1.25rem;
		background: color-mix(in srgb, var(--background) 86%, transparent);
		backdrop-filter: blur(10px);
	}
	:global(.home-goal [data-slot='dialog-header']) {
		top: 0;
		padding-right: 3.25rem;
		border-bottom: 1px solid var(--border);
		text-align: left;
	}
	:global(.home-goal [data-slot='dialog-footer']) {
		bottom: 0;
		border-top: 1px solid var(--border);
	}
	.intro {
		border: 1px solid var(--border);
		border-radius: var(--radius-2xl, 1rem);
		padding: 1rem;
		background: var(--studio-paper);
	}
	:global(button.start-workout) {
		background: linear-gradient(#ff935a, #ff793b);
		border-color: #ff8e52;
		color: #20180f;
		font-size: 0.96rem;
		font-weight: 640;
		box-shadow:
			inset 0 1px 1px #ffffff42,
			0 3px 8px #0002;
	}
	:global(button.start-workout:hover) {
		background: #ff985e;
		box-shadow: 0 4px 14px #ff8d492e;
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
