<script lang="ts">
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import type { HistoryData } from '#lib/history.js';
	import type { ProgressIndex } from '#lib/progress.js';
	import { saving } from '#lib/preferences.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import Sessions from './goals/Sessions.svelte';
	import { axisLabel } from './goals/labels';

	let {
		index,
		data,
		inspect,
		simulation
	}: {
		index: ProgressIndex;
		data: HistoryData;
		inspect: (day: string) => void;
		simulation: boolean;
	} = $props();
	const nl = getLocale() === 'nl';
	const medium = new Intl.DateTimeFormat(nl ? 'nl-NL' : 'en-GB', {
		dateStyle: 'medium',
		timeZone: 'UTC'
	});
	const cadence = {
		weekly: m.goal_weekly,
		daily: m.goal_daily,
		monthly: m.goal_monthly,
		biweekly: m.goal_biweekly
	};
	let width = $state(0);
	let offset = $state(0);
	let expanded = $state(false);
	const periods = $derived(index.periods);
	const size = $derived(Math.max(1, Math.floor(width / 52)));
	const end = $derived(Math.max(1, periods.length - offset));
	const visible = $derived(periods.slice(Math.max(0, end - size), end));
	const groups = $derived.by(() => {
		const result: { goal: (typeof visible)[number]['goal']; length: number }[] = [];
		for (const { goal } of visible) {
			const last = result.at(-1);
			if (last?.goal.start === goal.start) last.length++;
			else result.push({ goal, length: 1 });
		}
		return result;
	});
	const scale = $derived(
		visible.reduce((max, { row, goal }) => Math.max(max, row.count / goal.minimumNrOfWorkouts), 1.2)
	);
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
{#if visible.length}
	<section class="flex min-w-0 flex-col gap-4" aria-label={m.timeline_title()}>
		<header class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h2 class="font-semibold">{m.timeline_title()}</h2>
				<p class="text-sm text-muted-foreground" aria-live="polite">
					{medium.formatRange(
						new Date(visible[0].row.start),
						new Date(visible[visible.length - 1].row.end)
					)}
				</p>
			</div>
		</header>
		<div
			class="plot"
			bind:clientWidth={width}
			style:--target={`${100 / scale}%`}
			style:--height={`${Math.min(11, 5 * scale)}rem`}
			style:--columns={visible.length}
		>
			{#each groups as group (group.goal.start)}
				<div
					class="cadence text-xs text-muted-foreground"
					style:grid-column={`span ${group.length}`}
				>
					{cadence[group.goal.period]()}
				</div>
			{/each}
			{#each visible as slot, i (slot.index)}
				{@const { goal, row } = slot}
				{@const target = goal.minimumNrOfWorkouts}
				{@const step = 100 / scale / target}
				{@const pending = !row.met && row.end >= index.today}
				{@const status = row.met
					? m.timeline_met()
					: pending
						? m.timeline_open()
						: m.timeline_below()}
				<div
					class="pillar"
					class:boundary={i > 0 && visible[i - 1].goal.start !== goal.start}
					class:pending
					class:below={!row.met && !pending}
					role="img"
					aria-label={m.timeline_summary({
						range: medium.formatRange(new Date(row.start), new Date(row.end)),
						count: row.count,
						target,
						status
					})}
				>
					<div class="well">
						<div class="stack">
							<span class="fill" style:height={`${row.count * step}%`}></span>
							{#if step >= 6}
								{#each Array.from({ length: Math.max(target, row.count) - 1 }, (_, i) => i + 1) as unit (unit)}
									<i style:bottom={`${unit * step}%`}></i>
								{/each}
							{/if}
						</div>
					</div>
					<span class="text-xs">{axisLabel(slot)}</span>
				</div>
			{/each}
		</div>
		<footer class="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
			<div class="legend flex flex-wrap gap-3 text-xs">
				<span><i class="fill"></i>{m.timeline_met()}</span>
				<span class="below"><i class="fill"></i>{m.timeline_below()}</span>
				<span class="pending"><i class="fill"></i>{m.timeline_open()}</span>
			</div>
			{#if periods.length > size || offset}
				<div class="ml-auto flex gap-1">
					<Button
						size="icon-lg"
						variant="outline"
						aria-label={m.timeline_older()}
						disabled={end <= size}
						onclick={() => (offset += size)}
					>
						<ChevronLeft />
					</Button>
					<Button
						size="icon-lg"
						variant="outline"
						aria-label={m.timeline_newer()}
						disabled={!offset}
						onclick={() => (offset = Math.max(0, offset - size))}
					>
						<ChevronRight />
					</Button>
				</div>
			{/if}
		</footer>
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
	.plot {
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		grid-template-rows: auto var(--height) auto;
		row-gap: 8px;
		font-variant-numeric: tabular-nums;
	}
	.cadence {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.cadence::before,
	.cadence::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}
	.cadence + .cadence,
	.boundary {
		position: relative;
	}
	.cadence + .cadence {
		background: linear-gradient(var(--border), var(--border)) left bottom / 1px 50% no-repeat;
	}
	.boundary::before {
		content: '';
		position: absolute;
		inset: -8px auto -1rem 0;
		width: 1px;
		background: var(--border);
	}
	.pillar {
		display: grid;
		grid-row: 2 / 4;
		grid-template-rows: subgrid;
		text-align: center;
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	.well {
		position: relative;
		border-bottom: 1px solid var(--border);
	}
	.well::before {
		content: '';
		position: absolute;
		inset: auto 0 var(--target);
		border-top: 1px dashed var(--muted-foreground);
	}
	.stack {
		width: min(66%, 2.25rem);
		height: 100%;
		margin: auto;
		position: relative;
	}
	.stack::before,
	.stack .fill {
		position: absolute;
		inset: auto 0 0;
		border-radius: 6px 6px 0 0;
	}
	.stack::before {
		content: '';
		height: var(--target);
		background: var(--muted);
		border: 1px solid var(--border);
	}
	.pending .stack::before {
		border: 1px dashed var(--color-studio-orange);
	}
	.stack i {
		position: absolute;
		inset-inline: 0;
		height: 2px;
		background: var(--card);
	}
	@media (prefers-reduced-motion: no-preference) {
		.plot {
			transition: grid-template-rows 320ms ease;
		}
		.stack .fill {
			animation: rise 320ms ease-out;
			transition: height 320ms ease;
			transform-origin: bottom;
		}
		@keyframes rise {
			from {
				transform: scaleY(0);
			}
			to {
				transform: scaleY(1);
			}
		}
	}
	.fill {
		background: linear-gradient(#ffab70, #ff7837 90%);
	}
	.below .fill {
		background: linear-gradient(#c0c6c9, #919a9f);
	}
	.pending .fill {
		background: repeating-linear-gradient(130deg, #ff9756 0 4px, #c66534 4px 7px);
	}
	.legend span {
		display: flex;
		align-items: center;
		gap: 5px;
	}
	.legend i {
		width: 12px;
		height: 12px;
		border-radius: 3px;
	}
</style>
