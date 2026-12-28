<script lang="ts">
	import { Activity, CalendarDays, Check, Clock, Dumbbell, Play, Target } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Goal, progress } from '#lib/goals.js';
	import type { Outcome } from '#lib/recap.js';
	import { duration, goalHeading } from './labels';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { prefersReducedMotion } from 'svelte/motion';

	let {
		goal,
		row,
		summary,
		returning = false,
		moved = 0,
		prior = false,
		outcome,
		plan,
		start,
		planLater,
		review
	}: {
		returning?: boolean;
		moved?: number;
		prior?: boolean;
		outcome?: Outcome;
		plan?: { day: string; time: string; cue: string };
	} & (
		| {
				moved: number;
				goal?: never;
				row?: never;
				summary?: never;
				start?: never;
				planLater?: never;
				review?: never;
		  }
		| ({ goal: Goal; row: ReturnType<typeof progress>[number] } & (
				| { summary: string; start?: never; planLater?: never; review?: never }
				| {
						summary?: never;
						start: () => void;
						planLater: () => void;
						review: () => void;
				  }
		  ))
	) = $props();

	const periods = {
		daily: m.hero_daily,
		weekly: m.hero_weekly,
		biweekly: m.hero_biweekly,
		monthly: m.hero_monthly
	};
	const options = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
	const short = new Intl.DateTimeFormat(getLocale(), options);
	const full = new Intl.DateTimeFormat(getLocale(), { ...options, weekday: 'short' });
	const range = $derived(row ? short.formatRange(new Date(row.start), new Date(row.end)) : '');
	const total = $derived(goal?.minimumNrOfWorkouts ?? 1);
	const feedback = {
		return: m.home_returned,
		shortened: m.home_shortened,
		partial: m.home_partial,
		complete: m.home_complete
	};
	const activity = $derived(outcome ? feedback[outcome]() : m.dashboard_activity());
	const minutes = $derived((goal?.minimumDuration ?? 0) / 60);
	const exercises = $derived(
		goal?.minimumNrOfExercises === 1
			? m.hero_one_exercise()
			: goal?.minimumNrOfExercises
				? m.hero_exercises({ n: goal.minimumNrOfExercises })
				: ''
	);
	const counted = $derived(
		row?.entries.flatMap(({ day, attempts }) =>
			attempts.filter((a) => a.matches).map(({ workout }) => ({ day, workout }))
		) ?? []
	);
	let hovered = $state(-1);
	const hit = $derived(counted[hovered]);

	const turn = Math.PI * 2;
	const ticks = $derived.by(() => {
		// Leave a gap per workout until the segments become too small to distinguish.
		const segments = total <= 24 ? total : 1;
		const perSegment = Math.ceil(99 / segments);
		const size = perSegment * segments;
		const lines = [];
		for (let i = 0; i < size; i++) {
			if (segments > 1 && i % perSegment === 0) continue;
			const fraction = i / size;
			const index = Math.floor(((i + 0.5) * total) / size);
			lines.push({
				i,
				index,
				angle: ((i + 0.5) * 360) / size,
				color: `hsl(${14 + 20 * fraction} 100% ${58 + 10 * fraction}%)`
			});
		}
		return lines;
	});

	let pointerAngle = $state<number>();
	let strength = $state(0);
	function trackTicks(svg: SVGSVGElement) {
		const reach = 60;
		function clear() {
			pointerAngle = undefined;
		}
		function move(event: PointerEvent) {
			if (event.pointerType === 'touch') return clear();
			const { left, top, width } = svg.getBoundingClientRect();
			const x = event.clientX - left - width / 2;
			const y = event.clientY - top - width / 2;
			const distance = Math.hypot(x, y);
			const outside = distance - width * 0.45;
			if (outside >= reach) return clear();
			strength = 1 - Math.max(0, outside) / reach;
			if (distance < 1 && pointerAngle !== undefined) return;
			pointerAngle = (((Math.atan2(x, -y) + turn) % turn) * 360) / turn;
		}
		document.addEventListener('pointermove', move);
		document.addEventListener('pointerleave', clear);
		return () => {
			document.removeEventListener('pointermove', move);
			document.removeEventListener('pointerleave', clear);
		};
	}

	const celebrating = $derived((!goal || (!!summary && row?.met)) && !prefersReducedMotion.current);
	let pulseAngle = $state<number>();
	function pulse() {
		const timer = setInterval(() => {
			pulseAngle = Math.random() * 360;
		}, 1100);
		return () => clearInterval(timer);
	}

	function proximityTo(angle: number, center?: number) {
		if (center === undefined) return 0;
		const distance = Math.abs(angle - center);
		const proximity = Math.max(0, 1 - Math.min(distance, 360 - distance) / 19);
		return proximity ** 2 * (3 - 2 * proximity);
	}

	function inspect(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
		const { left, top, width } = event.currentTarget.getBoundingClientRect();
		const x = event.clientX - left - width / 2;
		const y = event.clientY - top - width / 2;
		hovered =
			event.pointerType === 'mouse' && width >= 170 && Math.hypot(x, y) >= width * 0.29
				? Math.floor((((Math.atan2(x, -y) + turn) % turn) / turn) * total)
				: -1;
	}

	function wave(canvas: HTMLCanvasElement) {
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const observer = new ResizeObserver(
			([
				{
					contentRect: { width, height }
				}
			]) => {
				canvas.width = width * 2;
				canvas.height = height * 2;
				ctx.scale(2, 2);
				const gradient = ctx.createLinearGradient(width * 0.25, 0, width, 0);
				gradient.addColorStop(0, '#ffb08300');
				gradient.addColorStop(0.32, '#ffb48726');
				gradient.addColorStop(0.65, '#ff8b4585');
				gradient.addColorStop(1, '#ff9b6590');
				ctx.fillStyle = gradient;
				for (let j = 0; j < 52; j++) {
					const t = j / 51;
					ctx.beginPath();
					for (let i = 0; i < 195; i++) {
						const u = i / 194;
						const x = width * (0.25 + u * 0.88);
						const y =
							height *
							(0.85 -
								0.35 * u +
								0.29 * Math.sin(u * 7.9 - 4 + t * 2.7) +
								0.62 * t -
								0.39 * u * t -
								0.14 * Math.cos(u * 6 + t * 3));
						const radius = 0.38 + 0.82 * u + 0.36 * Math.sin(5 * u + t * 4);
						ctx.moveTo(x + radius, y);
						ctx.arc(x, y, radius, 0, turn);
					}
					ctx.fill();
				}
			}
		);
		observer.observe(canvas);
		return () => observer.disconnect();
	}
</script>

<div class="hero">
	<section class:compact={!goal || !!summary} class:celebrating>
		<canvas aria-hidden="true" {@attach wave}></canvas>
		{#if !goal || !row}
			<h2>{activity}</h2>
			<div class="terms">
				<span>
					<Clock size={16} />{m.dashboard_total({ time: duration(moved) })}
				</span>
			</div>
			<div class="dial" aria-hidden="true">{@render dial()}</div>
		{:else}
			{@const heading = goalHeading(goal, row.count, returning)}
			<div class="goal-period">
				<Target size={20} />
				<span class="overline">{periods[goal.period]()}</span>
				<span class="dates">· <span class="overline">{range}</span></span>
			</div>
			<h2>
				{moved && !row.met
					? activity
					: prior && !row.count && !returning
						? m.home_first_goal()
						: heading.title}
			</h2>
			{#if moved}<div class="terms">
					{row.met ? activity : ''}
					{duration(moved)}
				</div>{/if}
			{#if summary}
				<div class="terms">{summary} · {m.dashboard_edit_goal()}</div>
				<div class="dial">{@render dial()}</div>
			{:else}
				<div class="terms">
					{#if row.met}
						{heading.detail ?? range}
					{:else}
						{#if minutes}<span><Clock size={17} />{m.hero_duration({ n: minutes })}</span>{/if}
						{#if exercises}<span><Dumbbell size={17} />{exercises}</span>{/if}
						{#if goal.minimumQuality !== undefined}<span>
								<Activity size={17} />{m.hero_form({ n: goal.minimumQuality })}
							</span>{/if}
					{/if}
				</div>
				<div class="actions">
					{#if row.met}
						<Button variant="outline" onclick={review}>
							<Check data-icon="inline-start" />{m.hero_review()}
						</Button>
					{:else}
						<Button data-variant="default" onclick={start}>
							<Play fill="currentColor" data-icon="inline-start" />{minutes
								? m.hero_start_minutes({ n: minutes })
								: exercises
									? m.hero_start_exercises({ exercises })
									: m.hero_start()}
						</Button>
						<Button variant="outline" onclick={planLater}>
							<CalendarDays data-icon="inline-start" />{plan ? m.hero_edit() : m.hero_plan()}
						</Button>
					{/if}
				</div>
				{#if plan && !row.met}
					<Button variant="link" data-variant="link" onclick={planLater}>
						{full.format(new Date(plan.day))} · {plan.time}{#if plan.cue}
							· {plan.cue}{/if}
					</Button>
				{/if}
				<button
					type="button"
					class="dial"
					aria-label={m.hero_dial({ count: row.count, total })}
					onclick={review}
					onpointermove={inspect}
					onpointerleave={() => (hovered = -1)}
				>
					{@render dial()}
				</button>
			{/if}
		{/if}
	</section>
</div>

{#snippet dial()}
	<svg
		{@attach trackTicks}
		{@attach celebrating ? pulse : undefined}
		aria-hidden="true"
		viewBox="0 0 240 240"
		stroke-linecap="round"
		stroke-width="3.9"
	>
		{#each ticks as tick (tick.i)}
			<g transform="rotate({tick.angle} 120 120)">
				<line
					x1="120"
					y1="34"
					x2="120"
					y2="14"
					class:lit={!row || tick.index < row.count}
					class:near={tick.index === hovered}
					stroke={!row || tick.index < row.count ? tick.color : '#474d51'}
					style:--tick={tick.i}
					style:--scale={1 + 0.9 * strength * proximityTo(tick.angle, pointerAngle)}
					style:--pulse={celebrating ? 1 + 0.28 * proximityTo(tick.angle, pulseAngle) : 1}
					style:--phase={`${tick.angle / 360 - 1}`}
				/>
			</g>
		{/each}
	</svg>
	<span class="readout" class:inspect={hovered >= 0}>
		{#if !row}
			<Check size="38cqi" strokeWidth={3} class="text-white" />
		{:else if hovered < 0}
			<strong style:font-size="{Math.min(24, 76 / `${row.count}${total}`.length)}cqi">
				<span>{row.count}</span><em>/</em><span>{total}</span>
			</strong>
			{#if !summary}{total === 1 ? m.hero_workout() : m.hero_workouts()}{/if}
		{:else if hit}
			<strong>{short.format(new Date(hit.day))}</strong>
			<span>
				{duration(hit.workout.duration)}{#if hit.workout.quality !== undefined}
					· {Math.round(hit.workout.quality)}%{/if}
			</span>
		{:else if plan && hovered === row.count}
			<strong>{short.format(new Date(plan.day))}</strong>{m.hero_planned()}
		{:else}
			<strong>{m.hero_open()}</strong>{minutes ? m.hero_minutes({ n: minutes }) : exercises}
		{/if}
	</span>
{/snippet}

<style>
	.hero {
		container: hero / inline-size;
	}
	section {
		isolation: isolate;
		position: relative;
		overflow: hidden;
		display: grid;
		grid-template-columns: minmax(0, 1fr) clamp(180px, 23cqi, 236px);
		align-content: center;
		column-gap: 12px;
		min-height: 282px;
		padding: 32px 10% 32px 4%;
		border: 1px solid #15191b;
		border-radius: 23px;
		color: white;
		overflow-wrap: anywhere;
		background: linear-gradient(112deg, #20272b, #171c20 77%, #212528);
		box-shadow:
			0 4px 9px #11191b0a,
			inset 0 1px #ffffff17;
	}
	canvas,
	.dial > :global(svg) {
		overflow: visible;
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: -1;
	}
	.goal-period,
	.terms,
	.actions,
	.terms span {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	.goal-period {
		color: #eaedee;
		font-weight: 510;
		font-size: 0.94rem;
	}
	.goal-period :global(svg) {
		color: #ff9158;
		flex: none;
	}
	.dates {
		color: #b4babe;
		font-weight: 440;
	}
	h2 {
		font-size: clamp(2rem, 5cqi, 3.32rem);
		font-weight: 620;
		letter-spacing: -0.061em;
		line-height: 1.13;
		margin: 17px 0 13px;
		text-wrap: balance;
	}
	.terms {
		flex-wrap: wrap;
		gap: 6px 17px;
		color: #e3e6e8;
	}
	.terms span {
		gap: 7px;
	}
	.terms span + span {
		border-left: 1px solid #51565a;
		padding-left: 17px;
	}
	.terms :global(svg) {
		color: #bfc7cb;
		flex: none;
	}
	.actions {
		margin-top: 30px;
		gap: 12px;
		flex-wrap: wrap;
	}
	section :global(button) {
		cursor: pointer;
	}
	section :global(button:focus-visible) {
		outline: 2px solid white;
		outline-offset: 3px;
	}
	.actions :global(button) {
		height: auto;
		min-height: 48px;
		max-width: 100%;
		padding: 8px 20px;
		font-size: 0.96rem;
		gap: 10px;
		white-space: normal;
		border-radius: 12px;
		background: #ffffff0b;
		border-color: #ffffff30;
		color: white;
		box-shadow: inset 0 1px #ffffff09;
	}
	.actions :global(button:hover) {
		background: #ffffff1a;
	}
	.actions :global(button[data-variant='default']) {
		background: linear-gradient(#ff935a, #ff793b);
		border-color: #ff8e52;
		color: #20180f;
		font-weight: 640;
		box-shadow:
			inset 0 1px 1px #ffffff42,
			0 3px 8px #0002;
	}
	.actions :global(button[data-variant='default']:hover) {
		background: #ff985e;
		box-shadow: 0 4px 14px #ff8d492e;
	}
	section > :global(button[data-variant='link']) {
		color: #fbd5b9;
		margin-top: 14px;
		padding: 0;
		height: auto;
		white-space: normal;
		text-align: left;
		justify-self: start;
		max-width: 100%;
	}
	.dial {
		position: relative;
		isolation: isolate;
		grid-area: 1/2/6/3;
		align-self: center;
		width: 100%;
		aspect-ratio: 1;
		margin: -12px 0;
		border-radius: 50%;
		container-type: inline-size;
		font-variant-numeric: tabular-nums;
		background: radial-gradient(circle, #1e2326 54%, #191d20 64%, #171c20aa 68%, transparent 71%);
		box-shadow: 0 0 35px #181d2099;
	}
	.near {
		stroke: #ffca91;
	}
	.readout {
		display: grid;
		justify-items: center;
		gap: 2cqi;
		color: #c5cacc;
		font-size: clamp(0.72rem, 7cqi, 0.91rem);
		font-weight: 470;
	}
	strong {
		color: white;
		display: flex;
		align-items: center;
		gap: 3cqi;
		font-weight: 590;
		letter-spacing: -0.06em;
		line-height: 1.08;
	}
	.readout strong > span {
		font: inherit;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0;
	}
	em {
		font-size: inherit;
		font-style: normal;
		color: #878e92;
		font-weight: 350;
	}
	.inspect {
		font-size: 6cqi;
	}
	.inspect strong {
		font-size: 11cqi;
		letter-spacing: -0.04em;
	}
	@keyframes light {
		from {
			opacity: 0.16;
		}
	}
	@keyframes ripple {
		35% {
			stroke: #ffe0aa;
		}
	}
	@keyframes shimmer {
		0%,
		15%,
		100% {
			filter: brightness(1);
		}
		7% {
			filter: brightness(1.35);
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		line {
			transition:
				stroke 0.3s,
				transform 140ms ease-out;
		}
		.lit {
			/* Anchor the inner edge, including the rounded half-stroke. */
			transform-origin: 120px 35.95px;
			transform: scaleY(var(--scale));
			animation: light 0.23s calc(var(--tick) * 3ms) backwards;
		}
		:global(.goal-banner:is(:hover, :has(> button:focus-visible))) .lit,
		.dial:is(:hover, :focus-visible) .lit {
			animation:
				light 0.23s calc(var(--tick) * 3ms) backwards,
				ripple 380ms ease-in-out calc(var(--tick) * 7ms);
		}
		.celebrating .dial line.lit {
			scale: 1 var(--pulse);
			transition:
				scale 850ms ease-in-out,
				transform 140ms ease-out;
			animation: shimmer 5s ease-in-out calc(var(--phase) * 5s) infinite;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		section :global(button) {
			transition: none;
			translate: none;
		}
	}
	@container hero (max-width:900px) {
		section {
			padding: 27px 24px;
			min-height: 246px;
		}
		.terms {
			font-size: 0.92rem;
			gap: 6px 10px;
		}
		.terms span + span {
			padding-left: 10px;
		}
		.actions :global(button) {
			padding-inline: 12px;
		}
	}
	@container hero (max-width:670px) {
		section {
			padding: 22px 5% 19px;
			border-radius: 19px;
			grid-template-columns: minmax(0, 1fr) clamp(98px, 32cqi, 153px);
			column-gap: 6px;
			min-height: 0;
		}
		canvas {
			opacity: 0.5;
		}
		.goal-period,
		.actions,
		section > :global(button[data-variant='link']) {
			grid-column: 1/-1;
		}
		.goal-period {
			font-size: 0.86rem;
			gap: 7px;
		}
		h2 {
			font-size: clamp(1.55rem, 7cqi, 2.38rem);
			margin: 22px 0 10px;
			line-height: 1.08;
			align-self: end;
		}
		.dial {
			grid-area: 2/2/4/3;
			margin: 12px 0 0;
		}
		.terms {
			flex-direction: column;
			align-items: start;
			font-size: 0.85rem;
		}
		.terms span + span {
			border: 0;
			padding: 0;
		}
		.actions {
			gap: 8px;
			margin-top: 18px;
			align-items: stretch;
		}
		.actions :global(button) {
			flex: 1 1 auto;
			font-size: 0.88rem;
			gap: 6px;
			padding-inline: 8px;
		}
	}
	@container hero (max-width:335px) {
		.terms :global(svg) {
			display: none;
		}
		.actions {
			flex-direction: column;
		}
	}
	.compact {
		grid-template-columns: minmax(0, 1fr) clamp(72px, 24cqi, 110px);
		grid-template-rows: auto auto auto;
		padding: 14px 4%;
		border-radius: 17px;
	}
	.compact .goal-period {
		grid-column: 1;
		flex-wrap: wrap;
		gap: 2px 6px;
		font-size: 0.78rem;
	}
	.compact .goal-period :global(svg) {
		width: 16px;
		height: 16px;
	}
	.compact .goal-period > span {
		padding-top: 2px;
		white-space: nowrap;
	}
	.compact h2 {
		margin: 6px 0;
		font-size: clamp(1.25rem, 6cqi, 1.9rem);
		align-self: center;
	}
	.compact .terms {
		font-size: 0.83rem;
	}
	.compact .dial {
		display: grid;
		place-items: center;
		grid-area: 1/2/5/3;
		margin: -6px 0;
	}
</style>
