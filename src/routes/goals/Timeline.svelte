<script lang="ts">
	import { tick } from 'svelte';
	import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import type { Goal, Period } from '#lib/goals.js';
	import type { Slot } from '#lib/progress.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	let {
		periods,
		today,
		selected,
		pinned,
		filter,
		goals,
		choose,
		preview,
		pin,
		details
	}: {
		periods: Slot[];
		today: string;
		selected?: Slot;
		pinned?: Slot;
		filter: string;
		goals: Goal[];
		choose: (filter: string) => void;
		preview: (slot?: Slot) => void;
		pin: (slot: Slot) => void;
		details: (slot: Slot) => void;
	} = $props();

	const locale = getLocale() === 'en' ? 'en-GB' : 'nl-NL';
	const short = new Intl.DateTimeFormat(locale, {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	const medium = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
	const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });

	function axisLabel({ goal, row }: Slot) {
		const end = new Date(row.end);
		if (goal.period === 'daily') return short.format(end);
		if (goal.period === 'monthly') return month.format(end);

		// The Thursday determines the ISO week-year, even across New Year.
		const thursday = end.getTime() + (4 - (end.getUTCDay() || 7)) * 86400000;
		const january = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
		return `W${1 + Math.floor((thursday - january) / 604800000)}`;
	}
	const full = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
	const cadence = {
		daily: m.goal_daily,
		weekly: m.goal_weekly,
		biweekly: m.goal_biweekly,
		monthly: m.goal_monthly
	};
	const options = $derived([
		{ value: 'all', label: m.timeline_all() },
		...goals.map((goal) => ({
			value: goal.start,
			label: `${cadence[goal.period]()} · ${medium.format(new Date(goal.start))}`
		}))
	]);

	function summary({ row, goal }: Slot, compact = false) {
		const start = new Date(row.start),
			end = new Date(row.end);
		return m.timeline_summary({
			range: compact
				? medium.formatRange(start, end)
				: row.start === row.end
					? full.format(start)
					: `${full.format(start)} – ${full.format(end)}`,
			count: row.count,
			target: goal.minimumNrOfWorkouts,
			status: status(row)
		});
	}

	function status(row: Period) {
		if (row.end >= today) return row.met ? m.timeline_reached() : m.timeline_open();
		return row.met ? m.timeline_met() : m.timeline_below();
	}

	const scale = $derived(
		periods.reduce((max, { row, goal }) => Math.max(max, row.count / goal.minimumNrOfWorkouts), 1.2)
	);
	const current = $derived(periods.findIndex((slot) => slot.index === pinned?.index));
	const active = $derived(periods.findIndex((slot) => slot.index === selected?.index));
	// Balance pages so a small remainder never leaves the latest period on its own.
	const pages = $derived(Math.max(1, Math.ceil(periods.length / 120)));
	const jumps = $derived.by(() => {
		const latest: Partial<Record<Goal['period'], Slot>> = {};
		for (const slot of periods) latest[slot.goal.period] = slot;
		return Object.values(latest);
	});
	const size = $derived(Math.max(1, Math.ceil(periods.length / pages)));
	const cursor = $derived(active >= 0 ? active : current >= 0 ? current : periods.length - 1);
	const page = $derived(Math.floor(cursor / size));
	const offset = $derived(page * size);
	const visible = $derived(periods.slice(offset, offset + size));
	const groups = $derived.by(() => {
		const result: { goal: Goal; length: number }[] = [];
		for (const { goal } of visible) {
			const last = result.at(-1);
			if (last && last.goal.start === goal.start) last.length++;
			else result.push({ goal, length: 1 });
		}
		return result;
	});

	function reveal(scroller: HTMLElement) {
		const bar = scroller.querySelector(`[data-position="${current}"]`);
		if (!bar) return;
		function edges() {
			scroller.classList.toggle('earlier', scroller.scrollLeft > 1);
			scroller.classList.toggle(
				'later',
				scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1
			);
		}
		const resize = new ResizeObserver(() => {
			const box = bar.getBoundingClientRect(),
				view = scroller.getBoundingClientRect();
			if (box.left < view.left + 20 || box.right > view.right - 20)
				scroller.scrollLeft += box.left - view.left - (view.width - box.width) / 2;
			edges();
		});
		scroller.addEventListener('scroll', edges);
		resize.observe(scroller);
		return () => {
			resize.disconnect();
			scroller.removeEventListener('scroll', edges);
		};
	}

	async function navigate(event: KeyboardEvent, position: number) {
		const next = {
			ArrowLeft: position - 1,
			ArrowRight: position + 1,
			Home: 0,
			End: periods.length - 1
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		if (!periods[next]) return;
		const plot = (event.currentTarget as HTMLElement).closest('.plot');
		pin(periods[next]);
		await tick();
		plot?.querySelector<HTMLElement>(`[data-position="${next}"]`)?.focus({ preventScroll: true });
	}
</script>

<section class="timeline dark" aria-label={m.timeline_title()}>
	<header class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-x-4 gap-y-1">
			<h2 class="text-xl font-semibold">{m.timeline_title()}</h2>
			{#if periods.length}
				<span class="text-sm">
					{medium.formatRange(
						new Date(periods[0].row.start),
						new Date(periods[periods.length - 1].row.end)
					)}
				</span>
			{/if}
		</div>
		<div class="w-full sm:w-60">
			<LocalizedSelect
				label={m.timeline_filter()}
				value={filter || 'all'}
				{options}
				onchange={(value: string) => choose(value === 'all' ? '' : value)}
			/>
		</div>
	</header>
	{#if visible.length}
		{#if jumps.length > 1 && periods.length > 14}
			<div class="mt-3 flex flex-wrap gap-1">
				{#each jumps as slot (slot.goal.period)}
					<Button
						size="sm"
						variant={pinned?.goal.period === slot.goal.period ? 'secondary' : 'ghost'}
						onclick={() => pin(slot)}
					>
						{cadence[slot.goal.period]()}
					</Button>
				{/each}
			</div>
		{/if}
		<div class="frame" style:--target={1 / scale}>
			<div class="scroller" {@attach reveal}>
				<div class="plot" style:--columns={visible.length}>
					{#each groups as group (group.goal.start)}
						<div class="cadence" style:grid-column={`span ${group.length}`}>
							{cadence[group.goal.period]()}
						</div>
					{/each}
					{#each visible as slot, i (slot.index)}
						{@const { row, goal } = slot}
						{@const target = goal.minimumNrOfWorkouts}
						{@const step = 100 / scale / target}
						{@const position = offset + i}
						<button
							type="button"
							class="pillar"
							data-position={position}
							class:active={active === position}
							class:boundary={i > 0 && visible[i - 1].goal.start !== goal.start}
							class:pending={!row.met && row.end >= today}
							class:below={!row.met && row.end < today}
							aria-label={summary(slot)}
							aria-pressed={position === current}
							tabindex={position ===
							(current >= offset && current < offset + size ? current : cursor)
								? 0
								: -1}
							onpointerenter={(event) => {
								if (event.pointerType === 'mouse') preview(slot);
							}}
							onpointerleave={(event) => {
								if (event.pointerType === 'mouse') preview();
							}}
							onfocus={() => preview(slot)}
							onblur={() => preview()}
							onclick={() => pin(slot)}
							onkeydown={(event) => navigate(event, position)}
						>
							<span class="fraction tabular-nums">{row.count}<span class="opacity-70">/{target}</span></span>
							<span class="well">
								<span class="stack">
									<span class="track"></span>
									<span class="fill" style:height={`${row.count * step}%`}></span>
									{#if step >= 6}
										{#each Array.from({ length: Math.max(target, row.count) - 1 }, (_, j) => j + 1) as unit (unit)}
											<i style:bottom={`${unit * step}%`}></i>
										{/each}
									{/if}
								</span>
							</span>
							<span class="date">{axisLabel(slot)}</span>
							{#if row.met && row.end >= today}<span class="reached">
									{m.timeline_reached()}
								</span>{/if}
						</button>
					{/each}
				</div>
			</div>
		</div>
		<footer class="flex flex-wrap items-center gap-x-5 gap-y-2">
			<span><i class="fill"></i>{m.timeline_met()}</span>
			<span class="below"><i class="fill"></i>{m.timeline_below()}</span>
			<span class="pending"><i class="fill"></i>{m.timeline_open()}</span>
			<div class="ml-auto flex items-center gap-1.5">
				{#if pages > 1}
					<Button
						variant="outline"
						size="icon"
						aria-label={m.timeline_older()}
						disabled={!page}
						onclick={() => pin(periods[offset - 1])}
					>
						<ChevronsLeft />
					</Button>
					{page + 1}/{pages}
					<Button
						variant="outline"
						size="icon"
						aria-label={m.timeline_newer()}
						disabled={page === pages - 1}
						onclick={() => pin(periods[offset + size])}
					>
						<ChevronsRight />
					</Button>
				{/if}
				<Button
					variant="outline"
					size="icon"
					aria-label={m.dash_prev()}
					disabled={current === 0}
					onclick={() => pin(periods[current < 0 ? cursor : current - 1])}
				>
					<ChevronLeft />
				</Button>
				<Button
					variant="outline"
					size="icon"
					aria-label={m.dash_forward()}
					disabled={current === periods.length - 1}
					onclick={() => pin(periods[current + 1])}
				>
					<ChevronRight />
				</Button>
			</div>
		</footer>
		{#if selected}
			{@const slot = selected}
			<div class="mt-3 min-[811px]:hidden">
				<Button
					variant="outline"
					class="h-auto min-h-11 w-full justify-between whitespace-normal"
					onclick={() => details(slot)}
				>
					<span class="sr-only">{m.timeline_details()}</span>{summary(slot, true)}<ChevronRight
						data-icon="inline-end"
					/>
				</Button>
			</div>
		{/if}
	{:else}
		<p class="mt-5">{m.timeline_empty()}</p>
	{/if}
</section>

<style>
	.timeline {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		--hit: #ffad7d;
		min-width: 0;
		padding: 23px 28px 18px;
		border-radius: 21px;
		color: #d1d6d8;
		background:
			radial-gradient(ellipse at 87% 5%, #ff7a3917, transparent 55%),
			linear-gradient(112deg, #22292d, #171d20 85%);
	}
	.timeline::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: radial-gradient(#ffffff15 0.9px, transparent 1px) 0 0 / 9px 9px;
		mask-image: linear-gradient(240deg, black, transparent 55%);
	}
	h2,
	.fraction {
		color: white;
	}
	.frame {
		--height: 112px;
		margin: 17px 0 16px;
		font-size: 0.79rem;
	}
	.scroller {
		min-width: 0;
		mask-image: linear-gradient(
			to right,
			transparent,
			black var(--left, 0px),
			black calc(100% - var(--right, 0px)),
			transparent
		);
		padding-bottom: 16px;
		overflow-x: auto;
		scrollbar-width: thin;
		scrollbar-color: #606669 transparent;
	}
	.scroller:global(.earlier) {
		--left: 32px;
	}
	.scroller:global(.later) {
		--right: 32px;
	}
	.plot {
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		grid-template-rows: 28px auto;
		min-width: calc(var(--columns) * 62px);
	}
	.cadence {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		line-height: 1;
		text-align: center;
	}
	.cadence::before,
	.cadence::after {
		content: '';
		height: 1px;
		flex: 1;
		background: #ffffff20;
	}
	.pillar {
		display: flex;
		flex-direction: column;
		align-items: center;
		outline-offset: -2px;
		cursor: pointer;
	}
	.boundary {
		box-shadow: inset 1px 0 #ffffff1a;
	}
	.fraction {
		font-size: 1rem;
		line-height: 30px;
		font-weight: 630;
	}
	.date {
		margin-top: 8px;
	}
	.reached {
		font-size: 0.72rem;
	}
	.active,
	.active .fraction,
	.reached {
		color: var(--hit);
	}
	[aria-pressed='true'] .date {
		font-weight: 650;
		text-decoration: underline var(--hit);
		text-underline-offset: 3px;
	}
	.well {
		position: relative;
		width: 100%;
		height: var(--height);
	}
	.well::after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		height: 1px;
		background: #40464a;
		pointer-events: none;
	}
	.well::before {
		content: '';
		position: absolute;
		inset-inline: 0;
		top: calc(100% - 100% * var(--target));
		border-top: 1px dashed #ffffff70;
	}
	.stack {
		display: block;
		position: relative;
		margin: auto;
		width: min(44px, 65%);
		height: 100%;
	}
	.active .stack {
		transform: scaleX(1.13);
	}
	.stack > * {
		position: absolute;
		inset-inline: 0;
		bottom: 0;
		border-radius: 7px 7px 0 0;
	}
	.stack i {
		height: 2px;
		background: #1d2429;
	}
	.track {
		height: calc(100% * var(--target));
		border: 1px solid #ffffff27;
		background: #ffffff0a;
	}
	.pending .track {
		border: 1px dashed var(--hit);
		background: #ff905613;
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
	footer {
		border-top: 1px solid #ffffff19;
		padding-top: 12px;
		font-size: 0.82rem;
	}
	footer span {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	footer i {
		width: 12px;
		height: 12px;
		border-radius: 3px;
	}
	@media (max-width: 810px) {
		.timeline {
			padding: 17px 14px 14px;
			border-radius: 17px;
		}
		.frame {
			--height: 98px;
			margin-top: 12px;
		}
		footer {
			column-gap: 12px;
			font-size: 0.76rem;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.stack {
			transition: transform 0.23s cubic-bezier(0.15, 1.7, 0.45, 1);
		}
		.stack .fill {
			transform-origin: bottom;
			animation: rise 0.38s ease-out;
		}
	}
	@keyframes rise {
		from {
			transform: scaleY(0);
		}
	}
</style>
