<script lang="ts">
	import { ChevronLeft, ChevronRight, CalendarDays, Check, Plus } from '@lucide/svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { dayOffset, type Plan } from '#lib/goals.js';
	import type { ProgressIndex } from '#lib/progress.js';
	import { date, full, range } from './labels';
	let {
		history,
		today,
		plan,
		mondayFirst = false,
		inspect
	}: {
		history: ProgressIndex;
		today: string;
		plan?: Plan;
		mondayFirst?: boolean;
		inspect: (day: string) => void;
	} = $props();
	let index = $state(0);
	const current = $derived(history.days.get(today)?.slot);
	// Retain the goal's weekday anchor, but give daily goals a Monday-first week.
	const anchor = $derived(
		!mondayFirst && current && current.goal.period !== 'daily'
			? current.row.start
			: dayOffset(today, -((new Date(today).getUTCDay() + 6) % 7))
	);
	const offset = $derived(((Date.parse(today) - Date.parse(anchor)) / 86400000) % 7);
	const start = $derived(dayOffset(today, -offset - index * 7));
	const end = $derived(dayOffset(start, 6));
	const entries = $derived(
		Array.from({ length: 7 }, (_, i) => {
			const day = dayOffset(start, i);
			const entry = history.days.get(day);
			const hits = entry?.hits ?? 0;
			const saved = entry?.workouts.length ?? 0;
			return { day, hits, saved, missed: entry?.slot ? saved - hits : 0 };
		})
	);
</script>

<Card.Root class="min-w-0 gap-4 rounded-[19px] px-3 py-5 min-[701px]:px-6">
	<Card.Header class="flex flex-wrap items-center justify-between gap-1 px-0">
		<div class="flex flex-wrap items-baseline gap-x-2">
			<Card.Title>
				<h2>{index ? m.dash_earlier() : m.dash_week()}</h2>
			</Card.Title><Card.Description>{range(start, end)}</Card.Description>
		</div>
		<div class="flex gap-1">
			<Button
				variant="outline"
				size="icon"
				aria-label={m.dash_prev()}
				disabled={!history.start || start <= history.start}
				onclick={() => index++}
			>
				<ChevronLeft />
			</Button><Button
				variant="outline"
				size="icon"
				aria-label={m.dash_forward()}
				disabled={end >= (current?.row.end ?? today)}
				onclick={() => index--}
			>
				<ChevronRight />
			</Button>
		</div>
	</Card.Header>
	<Card.Content class="px-0">
		<div class="days">
			{#each entries as { day, hits, saved, missed } (day)}
				{@const planned = plan?.day === day}
				{@const available = current && day >= today && day <= current.row.end && !current.row.met}
				{@const status = [
					hits ? m.dash_counted({ n: hits }) : '',
					missed ? m.dash_below({ n: missed }) : '',
					planned
						? m.dash_planned({ time: plan.time })
						: !saved
							? available
								? m.dash_plan()
								: m.dash_none()
							: !hits && !missed
								? m.map_saved({ n: saved })
								: ''
				]
					.filter(Boolean)
					.join(', ')}
				<button
					class="day"
					class:hit={hits > 0}
					aria-current={day === today ? 'date' : undefined}
					aria-label={`${full(day)}, ${status}`}
					onclick={() => inspect(day)}
				>
					<span>{day === today ? m.dash_today() : date(day, { weekday: 'short' })}</span><b>
						{Number(day.slice(-2))}
					</b>
					<span class="marks" aria-hidden="true">
						{#if hits}<i class="check">
								{#if hits === 1}<Check size={14} strokeWidth={3} />{:else}{hits}{/if}
							</i>{/if}
						{#if missed}<i class="stripe"></i>{/if}
						{#if saved && !hits && !missed}<i>{saved}</i>{/if}
						{#if planned}<CalendarDays
								size={16}
							/>{:else if !saved && available}{#if day === today}<Plus size={17} />{:else}<i
									class="available"
								></i>{/if}{/if}
					</span>
				</button>
			{/each}
		</div>
	</Card.Content>
	<Card.Footer class="flex-wrap gap-x-4 gap-y-1 px-0">
		<div class="key" aria-live="polite">
			<i class="check"><Check size={11} /></i>{m.dash_counted({
				n: entries.reduce((sum, e) => sum + e.hits, 0)
			})}<i class="stripe"></i>{m.dash_below({ n: entries.reduce((sum, e) => sum + e.missed, 0) })}
		</div>
	</Card.Footer>
</Card.Root>

<style>
	.days {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: clamp(3px, 0.7vw, 9px);
	}
	.day {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 10px 0;
		border-radius: 12px;
		background: var(--muted);
		color: var(--muted-foreground);
		font-size: 0.82rem;
		cursor: pointer;
		min-width: 0;
		transition:
			transform 0.18s,
			box-shadow 0.18s;
	}
	.day b {
		font-size: 1.18rem;
		line-height: 1.2;
		color: var(--foreground);
		font-weight: 620;
	}
	.day[aria-current] {
		box-shadow: inset 0 0 0 2px var(--flame);
		background: var(--tint);
		color: var(--ember);
	}
	.day.hit {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.day:is(.hit, [aria-current]) b {
		color: inherit;
	}
	.marks,
	.key,
	i {
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.marks {
		flex-wrap: wrap;
		min-height: 19px;
		gap: 2px;
		margin-top: 3px;
	}
	.key {
		flex-wrap: wrap;
		font-size: 0.84rem;
		gap: 6px;
		color: var(--muted-foreground);
	}
	i {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		font-style: normal;
	}
	.key i,
	.marks:has(> :nth-child(2)) i {
		width: 14px;
		height: 14px;
	}
	.check {
		background: var(--glow);
		color: var(--charcoal);
	}
	.key .check {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.key .stripe {
		margin-left: 8px;
	}
	.stripe {
		background: repeating-linear-gradient(-45deg, white, white 2px, #959c9e 2px, #959c9e 3.5px);
		border: 1px solid #959c9e;
	}
	.available {
		border: 1.5px dashed var(--ring);
	}
	@media (prefers-reduced-motion: no-preference) {
		.day:is(:hover, :focus-visible) {
			transform: translateY(-3px);
		}
		.day:has(+ .day:hover),
		.day:hover + .day {
			transform: translateY(-1px);
		}
	}
	@media (max-width: 500px) {
		.day {
			font-size: 0.73rem;
			border-radius: 9px;
			padding: 8px 0;
		}
		.day b {
			font-size: 1rem;
		}
	}
	.day[aria-current] > span:first-child {
		font-size: min(0.82rem, 21cqi);
	}
</style>
