<script lang="ts">
	import {
		ChevronLeft,
		ChevronRight,
		CalendarDays,
		CircleFadingCheck,
		Check,
		Plus
	} from '@lucide/svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { dayOffset, monday, type Plan } from '#lib/goals.js';
	import type { ProgressIndex } from '#lib/progress.js';
	import { date, range } from './labels';
	let {
		compact = false,
		history,
		today,
		plans = [],
		inspect
	}: {
		compact?: boolean;
		history: ProgressIndex;
		today: string;
		plans?: Plan[];
		inspect: (day: string) => void;
	} = $props();
	let earlier = $state<string[]>([]);
	const current = $derived(history.days.get(today)?.slot);
	const anchor = $derived(earlier.at(-1) ?? today);
	const shown = $derived(history.days.get(anchor)?.slot);
	// The compact home strip always shows one full Monday-to-Sunday week.
	const week = $derived(monday(anchor));
	const start = $derived(compact ? week : (shown?.row.start ?? week));
	const end = $derived(compact ? dayOffset(start, 6) : (shown?.row.end ?? dayOffset(start, 6)));
	const title = $derived(
		earlier.length
			? m.dash_earlier()
			: compact
				? m.dash_week()
				: {
						daily: m.dash_today(),
						weekly: m.dash_week(),
						biweekly: m.dashboard_fortnight(),
						monthly: m.dash_month()
					}[shown?.goal.period ?? 'weekly']
	);
	const entries = $derived(
		Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) => {
			const day = dayOffset(start, i);
			const entry = history.days.get(day);
			const hits = entry?.hits ?? 0;
			const saved = entry?.workouts.length ?? 0;
			return { day, hits, saved, missed: saved - hits, met: entry?.slot?.row.met };
		})
	);
</script>

<Card.Root class="min-w-0 gap-4 rounded-[19px] px-2 py-4 min-[375px]:px-3 min-[701px]:px-6">
	<Card.Header class="flex flex-wrap items-center justify-between gap-1 px-0">
		<div class="flex flex-wrap items-baseline gap-x-2">
			<Card.Title>
				<h2>{title}</h2>
			</Card.Title><Card.Description>{range(start, end)}</Card.Description>
		</div>
		<div class="flex gap-1">
			<Button
				variant="outline"
				size="icon"
				class="size-11"
				aria-label={m.dash_prev()}
				disabled={!history.start || start <= history.start}
				onclick={() => earlier.push(dayOffset(start, compact ? -7 : -1))}
			>
				<ChevronLeft />
			</Button><Button
				variant="outline"
				size="icon"
				class="size-11"
				aria-label={m.dash_forward()}
				disabled={!earlier.length}
				onclick={() => earlier.pop()}
			>
				<ChevronRight />
			</Button>
		</div>
	</Card.Header>
	<Card.Content class="px-0">
		<div class="days" style:--columns={Math.min(entries.length, 7)}>
			{#each entries as { day, hits, saved, missed, met } (day)}
				{@const weekday = date(day, { weekday: 'short' })}
				{@const numeral = Number(day.slice(-2))}
				{@const planned = plans
					.filter((p) => p.day === day && p.status === 'planned')
					.map((p) => p.time)
					.join(', ')}
				{@const available =
					current && day >= today && day <= current.row.effectiveEnd && !current.row.met}
				{@const status = [
					`${weekday} ${numeral}`,
					day === today ? m.dash_today() : '',
					date(day, { dateStyle: 'full' }),
					hits ? m.dash_counted({ n: hits }) : '',
					missed ? m.dashboard_not_counted({ n: missed }) : '',
					planned
						? m.dash_planned({ time: planned })
						: !saved
							? available
								? m.dash_plan()
								: m.dash_none()
							: ''
				]
					.filter(Boolean)
					.join(', ')}
				<button
					class="day"
					class:hit={hits > 0}
					aria-current={day === today ? 'date' : undefined}
					aria-label={status}
					onclick={() => inspect(day)}
				>
					<span>{weekday}</span><b>{numeral}</b>
					<span class="marks" aria-hidden="true">
						{#if hits}<i class="check">
								{#if met}
									<Check size={14} strokeWidth={3} />
								{:else}
									<CircleFadingCheck size={14} strokeWidth={2.5} />
								{/if}
							</i>{/if}
						{#if missed && !(compact && hits && met)}
							<i class="stripe" class:today={compact && day === today}></i>
						{/if}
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
</Card.Root>

<style>
	.days {
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		gap: clamp(3px, 0.7vw, 9px);
	}
	.day {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: start;
		gap: 4px;
		padding: 10px 0;
		border-radius: var(--radius);
		background: var(--muted);
		color: var(--muted-foreground);
		font-size: 0.75rem;
		line-height: 1rem;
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
	i {
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.marks {
		width: 100%;
		flex-wrap: wrap;
		min-height: 19px;
		gap: 2px;
		margin-top: 3px;
	}
	i {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		font-style: normal;
	}
	.marks:has(> :nth-child(2)) i {
		width: 14px;
		height: 14px;
	}
	.check {
		background: var(--glow);
		color: var(--charcoal);
	}
	.stripe {
		color: #959c9e;
		background: repeating-linear-gradient(-45deg, white 0 2px, currentColor 2px 3.5px);
		border: 1px solid currentColor;
	}
	.stripe.today {
		color: var(--ember);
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
</style>
