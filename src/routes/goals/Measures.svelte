<script lang="ts">
	import { Activity, Dumbbell, Layers, TrendingUp, X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { dayOffset, localDay } from '#lib/goals.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Scope } from '#lib/progress.js';
	import { date, frequency } from './labels.js';

	let { scope, inspect }: { scope: Scope; inspect: (day: string) => void } = $props();
	let pendingDay = '';
	let latest = $derived(scope.consistency[0]);
	let consistencyLabel = $derived.by(() => {
		if (!latest) return m.measure_none();
		const status = latest.closed ? m.measure_met() : m.measure_open();
		return scope.filter
			? status
			: `${m.measure_latest({ goal: stamp(latest.goal.start) })} · ${status}`;
	});
	let closed = $derived(
		scope.periods.filter((s) => s.goal.start === latest?.goal.start).slice(0, latest?.closed)
	);
	let active = $derived([...scope.days.values()].filter((d) => d.workouts.length));
	let participation = $derived(m.measure_days({ days: scope.activeDays, counted: scope.counted }));
	let sample = $derived(
		scope.scores.length ? m.measure_sample({ n: scope.scores.length }) : m.measure_empty()
	);
	let average = $derived(scope.average === undefined ? '–' : `${Math.round(scope.average)}%`);
	let points = $derived(
		scope.scores.map(({ quality }, i) => ({
			x: 3 + (100 * i) / Math.max(1, scope.scores.length - 1),
			y: 32 - quality * 0.29
		}))
	);
	let last = $derived(points.at(-1));

	function stamp(day: string) {
		return date(day, { day: 'numeric', month: 'short', year: 'numeric' });
	}

	let observation = $derived.by(() => {
		if (scope.incomplete || !latest || latest.met < 2 || latest.goal.period === 'daily') return '';
		const early = closed.filter(
			({ row }) =>
				row.met && row.entries.some((e) => e.hits > 0 && e.day <= dayOffset(row.start, 1))
		).length;
		if (early < 2) return '';
		const start = latest.goal.start;
		if (latest.goal.period === 'weekly' && latest.met === 2) {
			return m.measure_both({
				date: stamp(start),
				weekday: date(dayOffset(closed[0].row.start, 1), { weekday: 'long' })
			});
		}
		return m.measure_early({ date: stamp(start), early, met: latest.met });
	});

	// Let the metric dialog restore focus before opening the day inspector.
	function afterChange(open: boolean) {
		if (open || !pendingDay) return;
		const day = pendingDay;
		pendingDay = '';
		inspect(day);
	}
</script>

{#snippet bars(values: number[])}
	<span aria-hidden="true" class="flex h-8 max-w-24 min-w-0 flex-1 items-end justify-end gap-1">
		{#each values as value, i (i)}
			<span
				class="max-w-3 flex-1 rounded-xs bg-primary last:bg-studio-orange"
				style:height="{value * 100}%"
			></span>
		{/each}
	</span>
{/snippet}

{#snippet metric(
	title: string,
	Icon: typeof Activity,
	value: string,
	label: string,
	chart: Snippet,
	heading: string,
	description: string,
	details: Snippet,
	unit = ''
)}
	<Dialog.Root onOpenChangeComplete={afterChange}>
		<Dialog.Trigger
			type="button"
			class="group flex min-w-0 flex-col gap-1.5 rounded-xl px-4 py-4 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
		>
			<span
				class="flex w-full items-center justify-between gap-2 font-semibold group-hover:text-studio-rust"
			>
				{title}<Icon size={16} class="text-muted-foreground" />
			</span>
			<span class="flex w-full items-center justify-between gap-2">
				<strong class="text-3xl font-semibold tracking-tighter whitespace-nowrap tabular-nums">
					{value}
					{#if unit}<span class="text-sm font-normal tracking-normal">{unit}</span>{/if}
				</strong>
				{@render chart()}
			</span>
			<span class="text-muted-foreground">{label}</span>
		</Dialog.Trigger>
		<Dialog.Content
			showCloseButton={false}
			class="goal-dialog max-h-[min(90%,90dvh)] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl px-5 py-0"
		>
			<Dialog.Header class="border-b pb-4">
				<Dialog.Title>{heading}</Dialog.Title>
				<Dialog.Close
					aria-label={m.dash_close()}
					class="absolute top-2 right-2 grid size-10 cursor-pointer place-items-center rounded-lg hover:bg-muted"
				>
					<X size={18} />
				</Dialog.Close>
				<Dialog.Description>
					{description}
					{scope.incomplete ? m.measure_partial() : ''}
				</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-2 p-1">{@render details()}</div>
		</Dialog.Content>
	</Dialog.Root>
{/snippet}

{#snippet consistencyChart()}
	{@render bars(
		closed.slice(-10).map(({ row, goal }) => Math.min(1, row.count / goal.minimumNrOfWorkouts))
	)}
{/snippet}

{#snippet goals()}
	{#each scope.consistency as { goal, met, closed: total } (goal.start)}
		<div class="flex flex-wrap items-center justify-between gap-2 border-b py-2">
			<span>{frequency(goal)}<br />{m.dash_from({ date: stamp(goal.start) })}</span>
			<strong>
				{total ? `${met} / ${total} · ${Math.round((100 * met) / total)}%` : m.measure_open()}
			</strong>
		</div>
	{:else}
		{m.measure_none()}
	{/each}
{/snippet}

{#snippet participationChart()}
	{@const counts = active.slice(-10).map((d) => d.workouts.length)}
	{@const max = Math.max(1, ...counts)}
	{@render bars(counts.map((n) => n / max))}
{/snippet}

{#snippet dayRow(day: string, label: string, value: string)}
	<Dialog.Close onclick={() => (pendingDay = day)}>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				class="h-auto shrink-0 flex-wrap justify-between whitespace-normal"
			>
				{label}<strong>{value}</strong>
			</Button>
		{/snippet}
	</Dialog.Close>
{/snippet}

{#snippet days()}
	<strong>{scope.workouts.length} {m.measure_saved()} · {participation}</strong>
	{#each active as day (day.day)}
		{@render dayRow(day.day, stamp(day.day), `${day.workouts.length} ${m.measure_saved()}`)}
	{/each}
{/snippet}

{#snippet scoreChart()}
	{#if last}
		<svg
			aria-hidden="true"
			class="min-w-0 text-studio-orange"
			width="106"
			height="36"
			viewBox="0 0 106 36"
		>
			<polyline
				points={points.map((p) => `${p.x},${p.y}`).join(' ')}
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linejoin="round"
			/>
			<circle cx={last.x} cy={last.y} r="2.8" fill="currentColor" />
		</svg>
	{/if}
{/snippet}

{#snippet scores()}
	<strong>{average} · {sample}</strong>
	{#each scope.scores as score, i (i)}
		{@render dayRow(
			localDay(score.start),
			score.start.toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }),
			`${score.quality}%`
		)}
	{/each}
{/snippet}

<Card.Root role="region" aria-label={m.measure_summary()} class="gap-0 py-0">
	<Card.Content class="grid gap-2 p-2 md:grid-cols-3">
		{@render metric(
			m.measure_consistency(),
			Layers,
			latest?.closed ? `${latest.met} / ${latest.closed}` : '–',
			consistencyLabel,
			consistencyChart,
			m.measure_goals(),
			m.measure_rules(),
			goals
		)}
		{@render metric(
			m.measure_participation(),
			Dumbbell,
			String(scope.workouts.length),
			participation,
			participationChart,
			m.measure_participation(),
			m.measure_all(),
			days,
			m.measure_saved()
		)}
		{@render metric(
			m.measure_form(),
			Activity,
			average,
			sample,
			scoreChart,
			m.measure_form(),
			m.measure_caution(),
			scores
		)}
	</Card.Content>
	{#if observation || scope.incomplete}
		<Card.Footer class="gap-2 border-t py-4">
			{#if scope.incomplete}{m.measure_partial()}{:else}<TrendingUp
					size={18}
					class="shrink-0 text-studio-rust"
				/>{observation}{/if}
		</Card.Footer>
	{/if}
</Card.Root>
