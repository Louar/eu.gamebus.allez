<script lang="ts">
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { dayOffset, type Plan } from '#lib/goals.js';
	import type { HistoryData } from '#lib/history.js';
	import type { ProgressIndex } from '#lib/progress.js';
	import { saving } from '#lib/preferences.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import Sessions from './goals/Sessions.svelte';
	import { date, full, range, requirement } from './goals/labels';

	let {
		index,
		data,
		plan,
		inspect,
		simulation
	}: {
		index: ProgressIndex;
		data: HistoryData;
		plan?: Plan;
		inspect: (day: string) => void;
		simulation: boolean;
	} = $props();
	const nl = getLocale() === 'nl';
	const today = $derived(index.today);
	let offset = $state(0);
	const month = $derived.by(() => {
		const [year, number] = today.split('-').map(Number);
		return new Date(Date.UTC(year, number - 1 - offset, 1)).toISOString().slice(0, 10);
	});
	const leading = $derived((new Date(month).getUTCDay() + 6) % 7);
	const days = $derived(
		Array.from({ length: 31 }, (_, i) => dayOffset(month, i)).filter(
			(day) => day.slice(0, 7) === month.slice(0, 7)
		)
	);
	const active = $derived(days.filter((day) => index.days.get(day)?.workouts.length).length);
	let page = $state(0);
	const end = $derived(index.periods.length - page * 8);
	const periods = $derived(index.periods.slice(Math.max(0, end - 8), end));
	const weekly = $derived(periods.every((slot) => slot.goal.period === 'weekly'));
	const closed = $derived(periods.filter((slot) => slot.row.end < today));
	let chosen = $state('');
	const selected = $derived(periods.find((slot) => slot.row.start === chosen));
	let expanded = $state(false);
</script>

{#if !$saving && !simulation}<p class="text-center text-sm text-muted-foreground">
		{nl
			? 'Opslaan staat uit. Zet het aan in Instellingen.'
			: 'Saving is off. Turn it on in Settings.'}
	</p>{/if}
{#if !data.workouts.length && $saving}
	<p class="text-center text-sm text-muted-foreground">
		{nl
			? 'Je eerste opgeslagen training verschijnt hier.'
			: 'Your first saved workout will appear here.'}
	</p>
{/if}
{#if data.workouts.length || index.periods.length}
	<section class="flex flex-col gap-3">
		<div class="flex items-center justify-between">
			<Button
				variant="outline"
				size="icon"
				aria-label={nl ? 'Vorige maand' : 'Previous month'}
				disabled={month <= index.start}
				onclick={() => offset++}
			>
				<ChevronLeft />
			</Button>
			<h2 class="font-semibold" aria-live="polite">
				{date(month, { month: 'long', year: 'numeric' })}
			</h2>
			<Button
				variant="outline"
				size="icon"
				aria-label={nl ? 'Volgende maand' : 'Next month'}
				disabled={!offset}
				onclick={() => offset--}
			>
				<ChevronRight />
			</Button>
		</div>
		<div class="grid grid-cols-7 gap-y-1 text-center text-xs tabular-nums">
			{#each days.slice(0, 7) as day, i (day)}<span class="text-muted-foreground">
					{date(dayOffset(month, i - leading), { weekday: 'short' })}
				</span>{/each}
			{#each days as day, i (day)}
				{@const info = index.days.get(day)}
				{@const saved = info?.workouts.length ?? 0}
				{@const planned = plan?.day === day}
				<button
					class="cell"
					class:hit={!!info?.hits}
					class:active={saved > 0 && !info?.hits}
					class:planned
					style:grid-column-start={i === 0 ? leading + 1 : undefined}
					aria-current={day === today ? 'date' : undefined}
					aria-label={`${full(day)}, ${info?.hits ? m.dash_counted({ n: info.hits }) : saved ? m.map_saved({ n: saved }) : m.dash_none()} ${planned ? m.dash_planned({ time: plan.time }) : ''}`}
					onclick={() => inspect(day)}
				>
					{Number(day.slice(-2))}
				</button>
			{/each}
		</div>
		<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
			<strong>
				{active}
				{nl
					? active === 1
						? 'actieve dag'
						: 'actieve dagen'
					: active === 1
						? 'active day'
						: 'active days'}
			</strong>
			<span class="flex items-center gap-1">
				<i class="hit size-3 rounded-full"></i>{nl ? 'Telt mee' : 'Goal credit'}<i
					class="active ml-2 size-3 rounded-full"
				></i>{nl ? 'Overige activiteit' : 'Other activity'}
			</span>
		</div>
	</section>
{/if}
{#if periods.length}
	<Separator />
	<section class="flex flex-col gap-3">
		<div class="flex items-center gap-1">
			<h2 class="mr-auto font-semibold">
				{weekly ? (nl ? 'Weekdoelen' : 'Weekly goals') : nl ? 'Doelperiodes' : 'Goal periods'}
			</h2>
			<Button
				variant="outline"
				size="icon"
				aria-label={weekly
					? nl
						? 'Eerdere weken'
						: 'Earlier weeks'
					: nl
						? 'Eerdere periodes'
						: 'Earlier periods'}
				disabled={end <= 8}
				onclick={() => page++}
			>
				<ChevronLeft />
			</Button>
			<Button
				variant="outline"
				size="icon"
				aria-label={weekly
					? nl
						? 'Latere weken'
						: 'Later weeks'
					: nl
						? 'Latere periodes'
						: 'Later periods'}
				disabled={!page}
				onclick={() => page--}
			>
				<ChevronRight />
			</Button>
		</div>
		<div class="grid grid-cols-8 text-xs tabular-nums">
			{#each periods as { row, goal }, i (row.start)}
				<button
					class="flex cursor-pointer flex-col items-center gap-1 rounded-md py-1 hover:bg-muted aria-pressed:bg-muted"
					style:grid-column-start={9 - periods.length + i}
					aria-label={`${range(row.start, row.end)}, ${row.count}/${goal.minimumNrOfWorkouts}`}
					aria-pressed={chosen === row.start}
					onclick={() => (chosen = chosen === row.start ? '' : row.start)}
				>
					<b>{row.count}/{goal.minimumNrOfWorkouts}</b>
					<span class="flex h-16 w-4 items-end overflow-hidden rounded-full bg-muted">
						<i
							class="w-full"
							class:hit={row.met}
							class:active={!row.met}
							style:height={`${Math.min(100, (row.count * 100) / goal.minimumNrOfWorkouts)}%`}
						></i>
					</span>
					{#if row.end >= today}{nl ? 'Nu' : 'Now'}{:else}{Number(row.start.slice(-2))}<span>
							{date(row.start, { month: 'short' })}
						</span>{/if}
				</button>
			{/each}
		</div>
		{#if closed.length}<p class="text-sm text-muted-foreground" aria-live="polite">
				{m.dash_closed({
					n: closed.filter((slot) => slot.row.met).length,
					total: closed.length,
					unit: weekly
						? nl
							? closed.length === 1
								? 'week'
								: 'weken'
							: closed.length === 1
								? 'week'
								: 'weeks'
						: nl
							? closed.length === 1
								? 'periode'
								: 'periodes'
							: closed.length === 1
								? 'period'
								: 'periods'
				})}
			</p>{/if}
		{#if selected}
			<h3 class="font-semibold">
				{range(selected.row.start, selected.row.end)} · {requirement(selected.goal)}
			</h3>
			<Sessions
				workouts={selected.row.entries.flatMap(
					(entry) => index.days.get(entry.day)?.workouts ?? []
				)}
				goals={data.goals}
				{inspect}
			/>
		{/if}
	</section>
{/if}
{#if data.workouts.length}
	<Separator />
	<section class="flex flex-col">
		<h2 class="font-semibold">{nl ? 'Recente trainingen' : 'Recent workouts'}</h2>
		<Sessions
			workouts={expanded ? data.workouts : data.workouts.slice(0, 3)}
			goals={data.goals}
			{inspect}
		/>
		{#if data.workouts.length > 3}
			<Button variant="outline" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
				{expanded
					? nl
						? 'Minder tonen'
						: 'Show fewer'
					: `${nl ? 'Alle trainingen' : 'View all workouts'} (${data.workouts.length})`}
			</Button>
		{/if}
	</section>
{/if}

<style>
	.cell {
		width: min(90%, 2.5rem);
		aspect-ratio: 1;
		justify-self: center;
		cursor: pointer;
		border-radius: 50%;
		font-weight: 600;
		background: var(--muted);
	}
	.cell[aria-current],
	.cell:hover {
		outline: 2px solid var(--color-studio-orange);
		outline-offset: 1px;
	}
	.planned {
		border: 2px dashed var(--ring);
	}
	.hit {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.active {
		background: repeating-linear-gradient(135deg, var(--border) 0 2px, var(--studio-paper) 2px 5px);
	}
</style>
