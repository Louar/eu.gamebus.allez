<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarDays, ChartNoAxesColumn, ChevronRight, Play } from '@lucide/svelte';
	import { Tabs } from 'bits-ui';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import Calendar from './goals/Calendar.svelte';
	import { date, range, requirement, form, recap, reason } from './goals/labels';
	import HomeProgress from './HomeProgress.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { getEmbed } from '#lib/embed.js';
	import { updateLocked } from '#lib/offline.js';
	import { history, type HistoryData } from '#lib/history.js';
	import { localDay, validMoment } from '#lib/goals.js';
	import { progressIndex } from '#lib/progress.js';
	import { preferences, saving, applyOverrides } from '#lib/preferences.js';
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
	const periods = {
		daily: m.hero_daily,
		weekly: m.hero_weekly,
		biweekly: m.hero_biweekly,
		monthly: m.hero_monthly
	};
	const progress = nl ? 'Voortgang' : 'Progress';
	const todayLabel = nl ? 'Vandaag' : 'Today';
	let tab = $state('today');
	const overview = resolve('goals/#overview');
	let data = $state.raw<HistoryData>({ workouts: [], goals: [], coverage: [], plan: undefined });
	let today = $state(localDay(new Date()));
	let choices = $state.raw(readChoices());
	let duration = $state<number>();
	let ready = $state(false);
	let unavailable = $state(false);
	let temporary = $state(false);
	const prepared = $derived(prepareToday(data, today, choices));
	const goal = $derived(prepared.goal);
	const seconds = $derived(duration ?? prepared.suggested);
	const workout = $derived(
		seconds === prepared.suggested ? prepared.workout : circuit(choices, seconds)
	);
	const first = $derived(workout.steps[0]);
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
	function refresh() {
		now = Date.now();
		today = localDay(new Date(now));
		history()
			.then((result) => {
				data = result;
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
{#if planner}
	<PlannerPage />
{:else}
	<main class="mx-auto max-w-302 px-2.5 pt-2 pb-8 sm:px-8 sm:pt-4">
		<header class="mb-2 flex items-center justify-between px-1 sm:mb-4">
			<svg class="size-8 rounded-md" viewBox="0 0 40 40" role="img" aria-label="Alez">
				<rect width="40" height="40" fill="#f3713c" />
				<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
			</svg>
			<TodaySettings />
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
					<Card.Title>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h1 class="text-2xl font-semibold tracking-tight">
								{tab === 'progress'
									? progress
									: prepared.returning
										? nl
											? 'Welkom terug!'
											: 'Welcome back!'
										: nl
											? 'Training van vandaag'
											: 'Today’s workout'}
							</h1>
							{#if tab === 'progress' && ready && !unavailable}<Button
									variant="outline"
									href={overview}
								>
									{goal || prepared.next
										? nl
											? 'Doel beheren'
											: 'Manage goal'
										: nl
											? 'Doel stellen'
											: 'Set goal'}
								</Button>{/if}
						</div>
					</Card.Title>
					{#if unavailable}
						<Card.Description role="alert">
							{nl
								? 'Lokale geschiedenis niet beschikbaar. Je kunt wel trainen.'
								: 'Local history unavailable. You can still exercise.'}
						</Card.Description>
					{:else if tab === 'today' && ready && !goal && !data.workouts.length}
						<Card.Description>
							{nl
								? 'Begin met een korte training. Je kunt altijd stoppen of een oefening wisselen.'
								: 'Start with a short workout. You can stop or swap an exercise at any time.'}
						</Card.Description>
					{/if}
				</Card.Header>
				<Tabs.Content value="progress">
					{#if ready && !unavailable}<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							<HomeProgress {index} {data} {plan} {inspect} back={() => (tab = 'today')} />
						</Card.Content>{/if}
				</Tabs.Content>
				<Tabs.Content value="today" class="flex flex-col gap-4">
					{#if ready}
						<Card.Content class="flex flex-col gap-4 max-sm:px-4">
							{#if row && goal}
								{@const left = goal.minimumNrOfWorkouts - row.count}
								<a
									href={overview}
									class="flex items-center gap-3 rounded-2xl bg-studio-paper p-3 hover:bg-muted sm:p-4"
								>
									<span
										class="score"
										style:--fill={`${Math.min(100, (row.count * 100) / goal.minimumNrOfWorkouts)}%`}
									>
										<b>{row.count}/{goal.minimumNrOfWorkouts}</b>
									</span>
									<div class="min-w-0 flex-1 text-sm">
										<h2 class="text-base font-semibold">
											{row.met
												? m.hero_met()
												: left === 1
													? m.hero_one_left()
													: m.hero_left({ n: left })}
										</h2>
										<p>
											{requirement(goal)}
											{nl ? 'per training' : 'each'}
											{#if goal.minimumQuality !== undefined}
												· {form(goal)}{/if}
										</p>
										<p class="text-muted-foreground">
											{periods[goal.period]()} · {range(row.start, row.end)}
										</p>
									</div>
									<ChevronRight aria-hidden="true" />
								</a>
								{#if !$saving}<Button
										variant="link"
										class="h-auto min-h-11 whitespace-normal"
										href={overview}
									>
										{nl
											? 'Bijhouden gepauzeerd · Opslaan inschakelen'
											: 'Tracking paused · Enable saving'}
									</Button>{/if}
							{/if}
							{#if prepared.next}<a href={overview} class="text-sm underline">
									{nl ? 'Nieuw doel vanaf' : 'New goal from'}
									{date(prepared.next.start)}
								</a>{/if}
							{#if goal || data.workouts.length}
								<div class="week">
									{#key today + row?.start}<Calendar
											history={index}
											{today}
											{plan}
											{inspect}
										/>{/key}
								</div>
								<Separator />
							{/if}
							<div class="flex flex-col gap-1 text-center">
								<h2 class="text-lg font-semibold">
									{workout.steps.length === 1 && 'exercise' in first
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
													? 'Circuittraining'
													: 'Circuit workout'}
								</h2>
								<p class="text-sm text-muted-foreground">
									{goal?.minimumNrOfExercises
										? nl
											? 'Geschatte tijd incl. rust'
											: 'Estimated time incl. rest'
										: nl
											? 'Totale tijd incl. rust'
											: 'Total time incl. rest'} · {clock(seconds)}
								</p>
								<p class="text-sm text-muted-foreground">
									{$preferences.camera
										? nl
											? 'Camera bij start · Video blijft op je apparaat'
											: 'Camera at start · Video stays on device'
										: nl
											? 'Alleen timer · Geen camera'
											: 'Timer only · No camera'}
								</p>
							</div>
							<div data-testid="planner-start" class="flex flex-col gap-2">
								<Button
									size="lg"
									class="h-14 w-full"
									style="--primary:#fc9252;--primary-foreground:var(--studio-ink)"
									disabled={$updateLocked}
									onclick={() => startWorkout(workout)}
								>
									<Play data-icon="inline-start" />{nl ? 'Start training' : 'Start workout'} · {clock(
										seconds
									)}
								</Button>
								<Plan {workout} />
								{#if prepared.returning && replacementOptions({ ...choices, easy: true }).length}
									<Button
										variant="outline"
										class="h-auto min-h-11 w-full whitespace-normal"
										disabled={$updateLocked}
										onclick={() => startWorkout(circuit({ ...choices, easy: true }, easySeconds))}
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
						</Card.Content>
						<Card.Footer class="flex-col gap-2 max-sm:px-4">
							<div class="grid w-full gap-2">
								<Customize {choices} {seconds} {apply} />
							</div>
							{#if !goal && !prepared.next && !unavailable}<Button
									variant="ghost"
									class="h-11"
									href={overview}
								>
									{nl ? 'Persoonlijk doel stellen' : 'Set a personal goal'}
								</Button>{/if}
						</Card.Footer>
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
			<Dialog.Content class="max-h-[85dvh] overflow-y-auto">
				{#if selected}
					<Dialog.Header>
						<Dialog.Title>{date(selected, { dateStyle: 'full' })}</Dialog.Title>
						<Dialog.Description>
							{day?.slot
								? `${requirement(day.slot.goal)} · ${form(day.slot.goal)}`
								: m.dash_empty()}
						</Dialog.Description>
					</Dialog.Header>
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
					{#if plan?.day === selected}<p>{m.dash_planned({ time: plan.time })} · {plan.cue}</p>{/if}
					{#if selected >= today && day?.slot && !day.slot.row.met}<Button href={overview}>
							{m.dash_plan()}
						</Button>{/if}
				{/if}
			</Dialog.Content>
		</Dialog.Root>
	</main>
{/if}

<style>
	.score {
		display: grid;
		place-items: center;
		min-width: 4rem;
		aspect-ratio: 1;
		border-radius: 50%;
		background: conic-gradient(var(--color-studio-orange) var(--fill), var(--border) 0);
		padding: 5px;
	}
	.score b {
		display: grid;
		place-items: center;
		background: var(--studio-paper);
		border-radius: 50%;
		width: 100%;
		height: 100%;
		font-variant-numeric: tabular-nums;
	}
	.week {
		--flame: var(--color-studio-orange);
		--glow: var(--color-studio-orange);
		--charcoal: var(--color-studio-ink);
		--ember: var(--color-studio-rust);
		--tint: var(--studio-paper);
	}
</style>
