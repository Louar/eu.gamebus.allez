<script lang="ts">
	import { tick } from 'svelte';
	import { CalendarDays, ChevronLeft, ChevronRight } from '@lucide/svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { dayOffset, type Plan } from '#lib/goals.js';
	import type { Day, Scope, Slot } from '#lib/progress.js';
	import * as m from '#lib/paraglide/messages.js';
	import { date, range } from './labels';

	let {
		scope,
		today,
		selected,
		pinned,
		plan,
		preview,
		pin,
		inspect,
		reset
	}: {
		scope: Scope;
		today: string;
		selected?: Slot;
		pinned?: Slot;
		plan?: Plan;
		preview: (slot?: Slot) => void;
		pin: (slot: Slot) => void;
		inspect: (day: string) => void;
		reset: () => void;
	} = $props();

	let width = $state(0);
	let reading = $state('');
	let chosen = $state('');
	const active = $derived(selected ?? pinned);
	// Mondays determine layout only. Goal boundaries always come from the supplied slots.
	const leading = $derived(scope.start ? (new Date(scope.start).getUTCDay() + 6) % 7 : 0);
	const monday = $derived(dayOffset(scope.start || today, -leading));
	const weekOf = (day: string) => Math.floor((Date.parse(day) - Date.parse(monday)) / 604800000);
	const weeks = $derived(scope.end ? weekOf(scope.end) + 1 : 0);
	const compact = $derived(width < 470 || weeks <= 7);
	const capacity = $derived(compact ? 8 : Math.floor((width - 40) / 36));
	const pages = $derived(Math.ceil(weeks / capacity));
	const size = $derived(pages ? Math.ceil(weeks / pages) : 1);

	function anchor(slot?: Slot) {
		if (slot) {
			const { start, end } = slot.row;
			if (chosen >= start && chosen <= end) return chosen;
			return today >= start && today <= end ? today : start;
		}
		return today < scope.start ? scope.start : today > scope.end ? scope.end : today;
	}

	function pageOf(day: string) {
		return day ? Math.max(0, Math.min(pages - 1, Math.floor(weekOf(day) / size))) : 0;
	}

	// External previews reveal their period temporarily without losing the browsed page.
	let browse = $derived(pageOf(anchor(pinned)));
	const page = $derived(
		!reading && selected && selected.row.start !== pinned?.row.start
			? pageOf(anchor(selected))
			: browse
	);
	const first = $derived(dayOffset(monday, page * size * 7));
	const columns = $derived(Math.min(size, weeks - page * size));
	const start = $derived(page ? first : scope.start);
	const end = $derived(page + 1 < pages ? dayOffset(first, columns * 7 - 1) : scope.end);
	const cells = $derived(
		Array.from({ length: columns * 7 }, (_, i) => {
			const day = dayOffset(first, i);
			return day >= start && day <= end ? scope.days.get(day) : undefined;
		})
	);
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, i) => date(dayOffset(first, i), { weekday: 'short' }))
	);
	const months = $derived.by(() => {
		const marks = [];
		let previous = '';
		for (let i = 0; i < columns; i++) {
			const last = i === columns - 1 ? end : dayOffset(first, i * 7 + 6);
			if (last.slice(0, 7) !== previous) {
				marks.push({ week: i, label: date(last, { month: 'short' }) });
				previous = last.slice(0, 7);
			}
		}
		return marks;
	});
	const target = $derived(anchor(active));
	const resting = $derived(target >= start && target <= end ? target : start);
	let cursor = $derived(resting);
	const detail = $derived(scope.days.get(reading || resting));

	function describe(entry: Day) {
		const { day, slot, hits, workouts, coverage } = entry;
		const below = workouts.length - hits;
		return [
			date(day, { dateStyle: 'full' }),
			day === today && m.dash_today(),
			day > today && m.map_future(),
			!slot && m.map_gap(),
			day <= today && coverage === 'disabled' && m.map_disabled(),
			day <= today && coverage === 'unknown' && m.map_unknown(),
			!slot && workouts.length && m.map_saved({ n: workouts.length }),
			slot && hits && m.dash_counted({ n: hits }),
			slot && below && m.dash_below({ n: below }),
			day <= today && coverage === 'known' && !workouts.length && m.dash_none(),
			plan?.day === day && m.dash_planned({ time: plan.time })
		]
			.filter(Boolean)
			.join(' · ');
	}

	function show(entry?: Day) {
		reading = entry?.day ?? '';
		preview(entry?.slot);
	}

	async function move(event: KeyboardEvent, day: string) {
		const horizontal = compact ? 1 : 7;
		const vertical = compact ? 7 : 1;
		const steps: Record<string, number> = {
			ArrowLeft: -horizontal,
			ArrowRight: horizontal,
			ArrowUp: -vertical,
			ArrowDown: vertical
		};
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		const next = dayOffset(day, step);
		if (next < scope.start || next > scope.end) return;
		const grid = (event.currentTarget as HTMLElement).parentElement;
		browse = pageOf(next);
		await tick();
		grid?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus();
	}
</script>

<Card.Root class="min-w-0 gap-4 px-3 py-5 min-[701px]:px-6">
	<Card.Header class="flex flex-wrap items-center justify-between gap-2 px-0">
		<div>
			<Card.Title><h2>{m.map_title()}</h2></Card.Title>
			<Card.Description aria-live="polite">
				{#if start}
					{range(start, end)}{start.slice(0, 4) === end.slice(0, 4) ? `, ${end.slice(0, 4)}` : ''}
				{:else}{m.map_empty()}{/if}
			</Card.Description>
		</div>
		<div class="flex gap-1">
			<Button
				variant="outline"
				size="sm"
				onclick={() => {
					chosen = '';
					show();
					reset();
					browse = pageOf(today);
				}}
			>
				<CalendarDays data-icon="inline-start" />{m.dash_today()}
			</Button>
			{#if pages > 1}
				<Button
					variant="outline"
					size="icon-sm"
					aria-label={m.map_previous()}
					disabled={!page}
					onclick={() => (browse = page - 1)}
				>
					<ChevronLeft />
				</Button>
				<Button
					variant="outline"
					size="icon-sm"
					aria-label={m.map_next()}
					disabled={page === pages - 1}
					onclick={() => (browse = page + 1)}
				>
					<ChevronRight />
				</Button>
			{/if}
		</div>
	</Card.Header>
	{#if start}
		<Card.Content class="px-0">
			<div
				class="map"
				class:compact
				bind:clientWidth={width}
				style:--weeks={columns}
				role="group"
				aria-label={m.map_title()}
			>
				{#each months as mark (mark.week)}
					<b
						aria-hidden="true"
						style:grid-column={compact ? 1 : mark.week + 2}
						style:grid-row={compact ? mark.week + 2 : 1}
					>
						{mark.label}
					</b>
				{/each}
				{#each weekdays as weekday, i (i)}
					<span
						aria-hidden="true"
						style:grid-column={compact ? i + 2 : 1}
						style:grid-row={compact ? 1 : i + 2}
					>
						{weekday}
					</span>
				{/each}
				{#each cells as entry, i (entry?.day ?? i)}
					{#if entry}
						{@const { day, slot, hits, workouts, coverage } = entry}
						<button
							type="button"
							data-day={day}
							tabindex={cursor === day ? 0 : -1}
							style:grid-column={(compact ? i % 7 : Math.floor(i / 7)) + 2}
							style:grid-row={(compact ? Math.floor(i / 7) : i % 7) + 2}
							class:active={slot && slot.row.start === active?.row.start}
							class:gap={!slot}
							class:future={day > today}
							class:hit={hits > 0}
							class:below={slot && !hits && workouts.length > 0}
							class:mixed={hits > 0 && workouts.length > hits}
							class:saved={!slot && workouts.length > 0}
							aria-current={day === today ? 'date' : undefined}
							aria-label={describe(entry)}
							onpointerenter={(e) => {
								if (e.pointerType === 'mouse') show(entry);
							}}
							onpointerleave={() => {
								if (reading === day) show();
							}}
							onfocus={() => {
								show(entry);
								cursor = day;
							}}
							onblur={() => {
								if (reading === day) show();
							}}
							onkeydown={(e) => move(e, day)}
							onclick={() => {
								if (slot) {
									chosen = day;
									pin(slot);
								}
								inspect(day);
							}}
						>
							{Number(day.slice(-2))}
							{#if day <= today && coverage !== 'known'}<small>?</small>{/if}
							{#if plan?.day === day}<CalendarDays
									size={11}
									class="absolute right-0 bottom-0"
								/>{/if}
						</button>
					{/if}
				{/each}
			</div>
			<p class="mt-3 text-sm font-medium" aria-live="polite">{detail ? describe(detail) : ''}</p>
		</Card.Content>
		<Card.Footer class="flex-wrap gap-x-4 gap-y-2 px-0">
			<span><i class="hit"></i>{m.map_counted()}</span>
			<span><i class="below"></i>{m.map_below()}</span>
			{#if cells.some((d) => d && d.hits && d.workouts.length > d.hits)}
				<span><i class="hit mixed"></i>{m.map_mixed()}</span>
			{/if}
			<span><i></i>{m.map_none()}</span>
			{#if plan}<span><CalendarDays size={14} />{m.map_plan()}</span>{/if}
			{#if cells.some((d) => d && !d.slot)}<span><i class="gap"></i>{m.map_gap()}</span>{/if}
			{#if cells.some((d) => d && d.day <= today && d.coverage !== 'known')}
				<span><i>?</i>{m.map_unknown()}</span>
			{/if}
		</Card.Footer>
	{/if}
</Card.Root>

<style>
	.map {
		--highlight: var(--color-orange-400);
		display: grid;
		grid-template-columns: 36px repeat(var(--weeks), minmax(0, 1fr));
		grid-auto-rows: 31px;
		grid-template-rows: 20px;
		gap: 4px;
		font-variant-numeric: tabular-nums;
	}
	.compact {
		grid-template-columns: 30px repeat(7, minmax(0, 1fr));
		grid-auto-rows: 38px;
	}
	span,
	b {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}
	.map :is(b, span) {
		justify-content: center;
		font-size: min(0.75rem, 3vw);
	}
	button,
	i {
		position: relative;
		display: grid;
		place-items: center;
		border: 1px solid transparent;
		border-radius: 6px;
		background: var(--muted);
		font-weight: 500;
		line-height: 1;
		color: var(--muted-foreground);
		min-width: 0;
	}
	button {
		cursor: pointer;
		font-size: 0.78rem;
	}
	i {
		width: 15px;
		height: 15px;
		border-radius: 4px;
		font-style: normal;
	}
	.gap {
		background: transparent;
		border-color: var(--border);
	}
	.active {
		background: color-mix(in srgb, var(--highlight) 20%, var(--card));
		border-color: color-mix(in srgb, var(--highlight) 55%, transparent);
		color: var(--foreground);
	}
	.hit {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.hit.active {
		background: var(--highlight);
		color: var(--color-neutral-950);
		font-weight: 700;
	}
	.below {
		border-color: var(--border);
		background-image: repeating-linear-gradient(-50deg, transparent 0 3px, var(--border) 3px 4.5px);
		color: var(--foreground);
	}
	.below.active {
		--border: color-mix(in srgb, var(--highlight) 60%, var(--card));
	}
	.future {
		border: 1px dashed var(--muted-foreground);
	}
	.mixed::after,
	.saved::after {
		content: '';
		position: absolute;
		top: 2px;
		right: 2px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: currentColor;
	}
	small {
		position: absolute;
		top: 0;
		left: 1px;
		font: bold 10px/1 sans-serif;
	}
	[aria-current] {
		box-shadow:
			inset 0 0 0 2px var(--color-orange-600),
			inset 0 0 0 3px var(--card);
	}
	button:hover,
	button:focus-visible {
		outline: 2px solid var(--foreground);
		outline-offset: 1px;
	}
</style>
