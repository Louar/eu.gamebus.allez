<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { CalendarDays, Target, ChevronRight } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { progressScope, type ProgressIndex, type Slot } from '#lib/progress.js';
	import type { Plan } from '#lib/goals.js';
	import { form, frequency, full, range, requirement } from './labels';
	import Timeline from './Timeline.svelte';
	import ActivityMap from './ActivityMap.svelte';
	import Measures from './Measures.svelte';

	let {
		index,
		plan,
		inspect,
		review,
		filter = $bindable(),
		pinnedStart = $bindable()
	}: {
		index: ProgressIndex;
		plan?: Plan;
		inspect: (day: string) => void;
		review: (slot: Slot) => void;
		filter: string;
		pinnedStart: string;
	} = $props();
	const today = $derived(index.today);
	const goals = $derived(index.reports.map((r) => r.goal));
	const scope = $derived(progressScope(index, filter));
	let hovering = $state('');
	const pinned = $derived(scope.days.get(pinnedStart)?.slot ?? scope.periods.at(-1));
	const selected = $derived(scope.days.get(hovering)?.slot ?? pinned);
	function preview(slot?: Slot) {
		hovering = slot?.row.effectiveStart ?? '';
	}
	function pin(slot: Slot) {
		hovering = '';
		pinnedStart = slot.row.effectiveStart;
	}
	function choose(value: string) {
		hovering = '';
		filter = value;
	}
	function reset() {
		if (!scope.days.has(today)) choose('');
		hovering = '';
		pinnedStart = index.days.get(today)?.slot?.row.effectiveStart ?? '';
	}
	function details(slot: Slot) {
		pin(slot);
		review(slot);
	}
</script>

<section class="progress" aria-label={m.progress_tab()}>
	{#if goals.length}
		<Timeline
			periods={scope.periods}
			{today}
			{selected}
			{pinned}
			filter={scope.filter}
			{goals}
			{choose}
			{preview}
			{pin}
			{details}
		/>
	{:else}
		<Card.Root>
			<Card.Header>
				<Card.Title>{m.dash_empty()}</Card.Title><Card.Description>
					{m.progress_empty()}
				</Card.Description>
			</Card.Header>
		</Card.Root>
	{/if}
	{#if scope.start}
		<div class="charts" class:solo={!selected}>
			<ActivityMap {scope} {today} {selected} {pinned} {plan} {preview} {pin} {inspect} {reset} />
			{#if selected}
				{@const { goal, row } = selected}
				{@const open = row.effectiveEnd >= today}
				{@const left = goal.minimumNrOfWorkouts - row.count}
				{@const saved = row.entries.reduce((n, e) => n + e.attempts.length, 0)}
				<Card.Root class="min-w-0 gap-4 rounded-[19px] py-5" data-testid="period-card">
					<Card.Header class="flex flex-wrap items-center justify-between gap-2 max-sm:px-4">
						<Card.Title><h2>{range(row.start, row.end)}</h2></Card.Title>
						<Badge variant={open ? 'outline' : 'secondary'}>
							{open
								? row.met
									? m.progress_reached()
									: m.dash_open()
								: row.met
									? m.progress_met()
									: m.goal_miss()}
						</Badge>
					</Card.Header>
					<Card.Content class="flex flex-1 flex-col gap-4 max-sm:px-4">
						<div aria-live="polite" aria-atomic="true">
							<p class="flex flex-wrap items-baseline gap-2 text-sm text-muted-foreground">
								<strong class="text-5xl font-semibold tracking-tighter text-foreground">
									{row.count}
								</strong><span class="text-3xl tracking-tight">
									/ {goal.minimumNrOfWorkouts}
								</span>{m.progress_count()}
							</p>
							<p class="mt-2 text-[.95rem]">
								{left < 0
									? m.progress_excess({ n: -left })
									: left === 0
										? m.hero_met()
										: open
											? m.progress_left({ n: left, date: full(row.effectiveEnd) })
											: m.progress_short({ n: left })}
							</p>
						</div>
						<div class="flex flex-col gap-2 border-t pt-4 text-sm">
							<p class="fact"><CalendarDays />{frequency(goal)}</p>
							<p class="fact">
								<Target />{goal.minimumDuration
									? m.hero_duration({ n: goal.minimumDuration / 60 })
									: requirement(goal)} · {form(goal)}
							</p>
						</div>
						<p class="mt-auto text-sm text-muted-foreground">
							{m.progress_saved({ n: saved })} · {m.dash_below({ n: saved - row.count })}
						</p>
					</Card.Content>
					<Card.Footer class="max-sm:px-4">
						<Button
							variant="outline"
							class="h-11 w-full rounded-xl"
							onclick={() => details(selected)}
						>
							{m.progress_details()}<ChevronRight data-icon="inline-end" />
						</Button>
					</Card.Footer>
				</Card.Root>
			{/if}
		</div>
	{/if}
	<Measures {scope} {inspect} />
</section>

<style>
	.progress {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		font-variant-numeric: tabular-nums;
	}
	.charts {
		display: grid;
		grid-template-columns: minmax(0, 1.83fr) minmax(325px, 1fr);
		gap: 18px;
	}
	.charts.solo {
		grid-template-columns: minmax(0, 1fr);
	}
	.fact {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	.fact :global(svg) {
		width: 17px;
		height: 17px;
		flex-shrink: 0;
		color: var(--muted-foreground);
	}
	@media (max-width: 810px) {
		.charts {
			grid-template-columns: minmax(0, 1fr);
		}
		.charts,
		.progress {
			gap: 14px;
		}
	}
</style>
