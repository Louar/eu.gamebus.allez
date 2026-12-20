<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CalendarDays, ChartNoAxesColumn, ChevronRight, Play } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { getEmbed } from '#lib/embed.js';
	import { updateLocked } from '#lib/offline.js';
	import { history, type HistoryData } from '#lib/history.js';
	import { dayOffset, localDay } from '#lib/goals.js';
	import { progressIndex } from '#lib/progress.js';
	import { preferences, saving, applyOverrides } from '#lib/preferences.js';
	import { startWorkout } from '#lib/start.js';
	import { clock, name } from '#lib/words.js';
	import { circuit, prepareToday, readChoices, remember, type Choices } from '#lib/today.js';
	import TodaySettings from '#lib/TodaySettings.svelte';
	import Plan from '#lib/Plan.svelte';
	import Customize from '#lib/Customize.svelte';
	import PlannerPage from '#lib/PlannerPage.svelte';

	const { onactivity } = getEmbed();
	const planner = $derived(
		!import.meta.env.SSR && (!!onactivity || page.url.searchParams.has('workout'))
	);
	const nl = getLocale() === 'nl';
	const locale = nl ? 'nl-NL' : 'en-GB';
	const dates = new Intl.DateTimeFormat(locale, {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	const periods = nl
		? { daily: 'Dagdoel', weekly: 'Weekdoel', biweekly: 'Tweewekelijks doel', monthly: 'Maanddoel' }
		: {
				daily: 'Daily goal',
				weekly: 'Weekly goal',
				biweekly: 'Fortnightly goal',
				monthly: 'Monthly goal'
			};
	const overview = resolve('goals/#overview');
	const progress = resolve('goals/#progress');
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
	const alternative = $derived(seconds === 30 ? Math.max(60, prepared.suggested) : 30);
	const easySeconds = $derived(Math.max(30, Math.min(300, Math.floor(seconds / 10) * 5)));
	const days = $derived(progressIndex(data, today).days);
	const row = $derived(days.get(today)?.slot?.row);
	const monday = $derived(dayOffset(today, -((new Date(today).getUTCDay() + 6) % 7)));
	const week = $derived(Array.from({ length: 7 }, (_, i) => dayOffset(monday, i)));
	const active = $derived(week.filter((d) => days.get(d)?.workouts.length).length);
	function apply(value: Choices, n: number) {
		choices = { ...value, seconds: goal ? value.seconds : n };
		temporary = !remember(choices);
		duration = n;
	}
	function refresh() {
		today = localDay(new Date());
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
			if (today !== localDay(new Date())) refresh();
		}, 60000);
		window.addEventListener('focus', refresh);
		return () => {
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
		};
	});
</script>

<svelte:head>
	{#if !planner}<title>Alez · {nl ? 'Vandaag' : 'Today'}</title><meta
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
		<Card.Root
			class="mx-auto max-w-xl gap-4 rounded-3xl max-sm:py-4"
			data-testid="stage"
			data-stage="setup"
		>
			<Card.Header class="grid-cols-[minmax(0,1fr)] gap-4 max-sm:px-4">
				<nav class="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
					<Button class="h-11 rounded-lg" aria-current="page" href={resolve('/')}>
						<CalendarDays data-icon="inline-start" />{nl ? 'Vandaag' : 'Today'}
					</Button>
					<Button class="h-11 rounded-lg" variant="ghost" href={progress}>
						<ChartNoAxesColumn data-icon="inline-start" />{nl ? 'Voortgang' : 'Progress'}
					</Button>
				</nav>
				<Card.Title>
					<h1 class="text-2xl font-semibold tracking-tight">
						{prepared.returning
							? nl
								? 'Welkom terug!'
								: 'Welcome back!'
							: nl
								? 'Training van vandaag'
								: 'Today’s workout'}
					</h1>
				</Card.Title>
				{#if unavailable}
					<Card.Description role="alert">
						{nl
							? 'Lokale geschiedenis niet beschikbaar. Je kunt wel trainen.'
							: 'Local history unavailable. You can still exercise.'}
					</Card.Description>
				{:else if ready && !goal && !data.workouts.length}
					<Card.Description>
						{nl
							? 'Begin met een korte training. Je kunt altijd stoppen of een oefening wisselen.'
							: 'Start with a short workout. You can stop or swap an exercise at any time.'}
					</Card.Description>
				{/if}
			</Card.Header>
			{#if ready}
				<Card.Content class="flex flex-col gap-4 max-sm:px-4">
					{#if row && goal}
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
									{periods[goal.period]}{row.met ? (nl ? ' behaald' : ' met') : ''}
								</h2>
								<p>
									{#if goal.minimumDuration}{clock(goal.minimumDuration)}
										{nl ? 'per training' : 'each'}{/if}
									{#if goal.minimumNrOfExercises}{goal.minimumNrOfExercises}
										{nl ? 'oefeningen' : 'exercises'}{/if}
									{#if goal.minimumQuality !== undefined}
										· {goal.minimumQuality}% {nl ? 'techniek' : 'technique'}{/if}
								</p>
								<p class="text-muted-foreground">
									{dates
										.formatRange(new Date(row.start), new Date(row.end))
										.replaceAll(' ', '\u00a0')}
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
					{:else if data.workouts.length}
						<p class="font-medium">
							{nl ? `Actieve dagen deze week: ${active}` : `Active days this week: ${active}`}
						</p>
					{/if}
					{#if prepared.next}<a href={overview} class="text-sm underline">
							{nl ? 'Nieuw doel vanaf' : 'New goal from'}
							{dates.format(new Date(prepared.next.start))}
						</a>{/if}
					{#if goal || data.workouts.length}
						<a href={progress} class="grid grid-cols-7 text-center text-xs tabular-nums">
							{#each week as day (day)}
								{@const info = days.get(day)}
								<time
									datetime={day}
									aria-current={day === today ? 'date' : undefined}
									class="flex flex-col items-center gap-1"
								>
									{new Date(day).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' })}
									<span
										class="date"
										class:active={!!info?.workouts.length}
										class:hit={!!info?.hits}
									>
										{Number(day.slice(-2))}
									</span>
									<span class="sr-only">
										{info?.hits
											? nl
												? 'Doeltraining'
												: 'Qualifying workout'
											: info?.workouts.length
												? nl
													? 'Actief'
													: 'Active'
												: ''}
									</span>
								</time>
							{/each}
						</a>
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
					<div data-testid="planner-start">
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
						<Button
							variant="ghost"
							class="h-auto min-h-12 w-full flex-wrap whitespace-normal"
							disabled={$updateLocked}
							onclick={() => startWorkout(circuit(choices, alternative))}
						>
							{seconds > 30
								? nl
									? 'Weinig tijd?'
									: 'Short on time?'
								: nl
									? 'Meer tijd?'
									: 'Have more time?'}
							<strong>
								{nl ? 'Doe' : 'Do'}
								{alternative === 30 ? (nl ? '30 seconden' : '30 seconds') : clock(alternative)}
							</strong>
						</Button>
						{#if goal && $saving && alternative === 30 && ((goal.minimumDuration ?? 0) > 30 || (goal.minimumNrOfExercises ?? 0) > 1)}<p
								class="text-center text-xs text-muted-foreground"
							>
								{nl
									? '30 seconden telt als activiteit, niet voor je doel.'
									: '30 seconds adds activity, not goal credit.'}
							</p>{/if}
						{#if prepared.returning}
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
					<div class="grid w-full grid-cols-2 gap-2">
						<Customize {choices} {seconds} {apply} /><Plan {workout} />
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
		</Card.Root>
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
	.date {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: 50%;
		background: var(--studio-paper);
		font-weight: 600;
	}
	.active {
		background: repeating-linear-gradient(135deg, var(--border) 0 2px, var(--studio-paper) 2px 5px);
	}
	.hit {
		background: var(--foreground);
		color: var(--background);
	}
	time[aria-current] .date {
		outline: 2px solid var(--color-studio-orange);
		outline-offset: 1px;
	}
</style>
