<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { liveQuery } from 'dexie';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { cn } from '#lib/utils.js';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Target from '@lucide/svelte/icons/target';
	import Check from '@lucide/svelte/icons/check';
	import { history, recording, saveGoal, setRecording } from '#lib/history.js';
	import { localDay, periods, progress, type Goal } from '#lib/goals.js';

	let enabled = $state(false),
		failed = $state(false),
		saving = $state(false);
	let data = $state.raw<Awaited<ReturnType<typeof history>>>();
	let today = $state(''),
		start = $state(''),
		end = $state('');
	let period = $state<Goal['period']>('weekly');
	let metric = $state('minutes'),
		minutes = $state(10),
		exercises = $state(5);
	let frequency = $state(3),
		quality = $state<number>();
	let visible = $state<Record<string, number>>({});
	const labels = {
		daily: m.goal_daily,
		weekly: m.goal_weekly,
		biweekly: m.goal_biweekly,
		monthly: m.goal_monthly
	};
	const format = new Intl.DateTimeFormat(getLocale(), {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
	const date = (day: string) => format.format(new Date(day));
	const reports = $derived(
		data?.goals.map((goal) => ({ goal, rows: progress(goal, data!.workouts, today) })) ?? []
	);
	const active = $derived(reports.find(({ rows }) => rows[0]?.end >= today));
	const current = $derived(active?.rows[0]);
	const target = $derived(active?.goal.minimumNrOfWorkouts ?? frequency);

	onMount(() => {
		const refresh = () => {
			today = localDay(new Date());
			enabled = recording();
		};
		refresh();
		start = today;
		const timer = setInterval(refresh, 60000);
		window.addEventListener('storage', refresh);
		const sub = liveQuery(history).subscribe({
			next: (value) => (data = value),
			error: () => (failed = true)
		});
		return () => {
			sub.unsubscribe();
			clearInterval(timer);
			window.removeEventListener('storage', refresh);
		};
	});
	function toggle(value: boolean) {
		try {
			setRecording(value);
			enabled = value;
		} catch {
			failed = true;
			enabled = false;
		}
	}
	async function submit(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			await saveGoal({
				start,
				end: end || undefined,
				period,
				createdAt: new Date(),
				minimumNrOfWorkouts: frequency,
				minimumQuality: quality ?? undefined,
				...(metric === 'minutes'
					? { minimumDuration: minutes * 60 }
					: { minimumNrOfExercises: exercises })
			});
			document.getElementById('overview')?.focus();
		} catch {
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

<svelte:head><title>{m.goals()} | {m.brand()}</title></svelte:head>
<main class="mx-auto max-w-302 px-[clamp(1rem,3vw,2rem)] py-4 sm:py-6">
	<Button variant="ghost" href={resolve('/')}>
		<ArrowLeft data-icon="inline-start" />{m.planner_home()}
	</Button>
	<header class="my-5 flex flex-wrap items-center justify-between gap-5">
		<h1 class="flex items-center gap-3 text-3xl font-semibold tracking-tight">
			<Target />{m.goals()}
		</h1>
		<Field.Field orientation="horizontal" class="max-w-md">
			<Checkbox id="record" checked={enabled} onCheckedChange={toggle} disabled={!data} />
			<Field.Content>
				<Field.Label for="record">{m.goal_record()}</Field.Label><Field.Description>
					{m.goal_privacy()}
				</Field.Description>
			</Field.Content>
		</Field.Field>
	</header>
	{#if failed}<p role="alert" class="mb-4 text-destructive">{m.goal_storage_error()}</p>{/if}
	<div class="grid items-start gap-5 lg:grid-cols-[1fr_26rem]">
		<section id="overview" tabindex="-1" aria-label={m.goals()} class="flex min-w-0 flex-col gap-5">
			<div
				class="flex flex-wrap items-center gap-5 rounded-3xl bg-primary p-6 text-primary-foreground sm:p-8"
			>
				<div class="relative grid size-32 place-items-center">
					<svg
						viewBox="0 0 100 100"
						class="absolute size-full -rotate-90"
						fill="none"
						stroke-width="8"
						aria-hidden="true"
					>
						<circle cx="50" cy="50" r="44" stroke="currentColor" opacity="0.16" />
						<circle
							cx="50"
							cy="50"
							r="44"
							pathLength="100"
							stroke="var(--goal-highlight)"
							stroke-linecap="round"
							stroke-dasharray="{Math.min(100, (100 * (current?.count ?? 0)) / (target || 1))} 100"
						/>
					</svg>
					<strong class="text-2xl tabular-nums">{current?.count ?? 0} / {target || '?'}</strong>
				</div>
				<div class="flex min-w-40 flex-1 flex-col gap-2">
					<p class="text-sm font-medium tracking-widest uppercase">
						{labels[active?.goal.period ?? period]()}
					</p>
					<h2 class="text-xl font-semibold tracking-tight sm:text-2xl">
						{current
							? current.met
								? m.goal_met()
								: m.goal_left({ n: target - current.count, date: date(current.end) })
							: m.goal_hint()}
					</h2>
					{#if !enabled}<p class="text-sm">{m.goal_off()}</p>{/if}
				</div>
			</div>
			{#if reports.length}<p class="text-sm text-muted-foreground">{m.goal_detail()}</p>{/if}
			{#each reports as { goal, rows } (goal.start)}
				<Card.Root class="gap-4 rounded-3xl">
					<Card.Header>
						<Card.Description>
							{date(goal.start)}{goal.end ? ` – ${date(goal.end)}` : ' →'}
						</Card.Description>
						<Card.Title>
							{goal.minimumNrOfWorkouts} × {labels[goal.period]()} · {goal.minimumDuration
								? `${goal.minimumDuration / 60} min`
								: `${m.goal_steps()}: ${goal.minimumNrOfExercises}`}{#if goal.minimumQuality !== undefined}
								· {m.form_quality()} ≥ {goal.minimumQuality}%{/if}
						</Card.Title>
						<div>
							<Badge variant="secondary">
								{rows.length
									? m.goal_history({ n: rows.filter((r) => r.met).length, total: rows.length })
									: m.goal_future()}
							</Badge>
						</div>
					</Card.Header>
					<Card.Content class="flex flex-col gap-2">
						{#each rows.slice(0, visible[goal.start] ?? 6) as row (row.start)}
							<details class="rounded-xl bg-muted p-3 text-sm">
								<summary class="cursor-pointer">
									<strong class="float-right tabular-nums">
										{row.count} / {goal.minimumNrOfWorkouts}
										{#if row.met}<Check class="inline size-4" />{/if}
									</strong>
									{date(row.start)}{row.start === row.end ? '' : ` – ${date(row.end)}`}
									<span class="mt-3 grid grid-cols-7 gap-1">
										{#each row.entries as entry (entry.day)}
											<span
												title={date(entry.day)}
												class={cn(
													'grid min-h-8 place-items-center rounded-lg border border-transparent text-xs tabular-nums',
													entry.day > today && 'opacity-40',
													entry.attempts.length && 'border-primary',
													entry.hits && 'bg-primary text-primary-foreground',
													entry.day === today && 'ring-2 ring-[var(--goal-highlight)]'
												)}
											>
												{Number(entry.day.slice(-2))}{#if entry.hits > 1}
													×{entry.hits}{/if}
											</span>
										{/each}
									</span>
								</summary>
								{#each row.entries as entry (entry.day)}
									{#each entry.attempts as { workout, matches } (workout)}
										<div class="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
											<Badge variant={matches ? 'default' : 'outline'}>
												{matches ? m.goal_hit() : m.goal_miss()}
											</Badge>
											{date(entry.day)} · {Math.floor(workout.duration / 60)}:{String(
												workout.duration % 60
											).padStart(2, '0')} · {m.goal_steps()}: {workout.exercises} · {m.form_quality()}:
											{workout.quality ?? '–'}
										</div>
									{/each}
								{/each}
							</details>
						{/each}
						{#if rows.length > (visible[goal.start] ?? 6)}
							<Button
								variant="ghost"
								onclick={() => (visible[goal.start] = (visible[goal.start] ?? 6) + 12)}
							>
								{m.goal_more()}
							</Button>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
		</section>
		<Card.Root class="min-w-0 gap-5 rounded-3xl">
			<Card.Header>
				<Card.Title>
					<h2 class="text-2xl font-semibold tracking-tight">{m.goal_new()}</h2>
				</Card.Title>
			</Card.Header>
			<Card.Content class="max-sm:px-4">
				<form onsubmit={submit}>
					<Field.Group class="gap-5">
						<Field.Set class="gap-2">
							<Field.Legend>{m.goal_per()}</Field.Legend>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								value={metric}
								onValueChange={(v) => {
									if (v === 'minutes' || v === 'exercises') metric = String(v);
								}}
								class="w-full"
							>
								<ToggleGroup.Item value="minutes" class="h-12 flex-1 whitespace-normal">
									{m.goal_minutes()}
								</ToggleGroup.Item>
								<ToggleGroup.Item value="exercises" class="h-12 flex-1 whitespace-normal">
									{m.goal_steps()}
								</ToggleGroup.Item>
							</ToggleGroup.Root>
							{#if metric === 'minutes'}<Input
									type="number"
									aria-label={m.goal_minutes()}
									min={1}
									required
									bind:value={minutes}
								/>
							{:else}<Input
									type="number"
									aria-label={m.goal_steps()}
									min={1}
									required
									bind:value={exercises}
								/>{/if}
						</Field.Set>
						<Field.Field>
							<Field.Label for="quality">{m.goal_quality()}</Field.Label><Input
								id="quality"
								type="number"
								min={0}
								max={100}
								bind:value={quality}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for="frequency">{m.goal_count()}</Field.Label><Input
								id="frequency"
								type="number"
								min={1}
								required
								bind:value={frequency}
							/>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								value={period}
								onValueChange={(v) => {
									if (v) period = v as Goal['period'];
								}}
								spacing={1}
								class="grid w-full grid-cols-2"
							>
								{#each periods as p (p)}<ToggleGroup.Item value={p}>
										{labels[p]()}
									</ToggleGroup.Item>{/each}
							</ToggleGroup.Root>
						</Field.Field>
						<Field.Group class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<Field.Field>
								<Field.Label for="start">{m.goal_start()}</Field.Label><Input
									type="date"
									id="start"
									min="1900-01-01"
									max="9999-12-31"
									required
									bind:value={start}
								/>
							</Field.Field>
							<Field.Field>
								<Field.Label for="end">{m.goal_end()}</Field.Label><Input
									type="date"
									id="end"
									min={start}
									max="9999-12-31"
									bind:value={end}
								/>
							</Field.Field>
						</Field.Group>
						<Field.Description>{m.goal_rule()}</Field.Description>
						<Button type="submit" size="lg" disabled={!data || saving}>{m.goal_save()}</Button>
					</Field.Group>
				</form>
			</Card.Content>
		</Card.Root>
	</div>
</main>

<style>
	main {
		--goal-highlight: #f3713c;
	}
</style>
