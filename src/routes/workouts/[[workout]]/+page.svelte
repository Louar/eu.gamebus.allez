<script lang="ts">
	import { resolve } from '$app/paths';
	import WorkoutLaunch from '#lib/WorkoutLaunch.svelte';
	import playerStyles from './player.css?raw';
	import SetupCircuit from '#lib/SetupCircuit.svelte';
	import CircuitSummary from '#lib/CircuitSummary.svelte';
	import Demo from '#lib/Demo.svelte';
	import { name, reps } from '#lib/words.js';
	import { liveClock, duration } from '#lib/duration.js';
	import { ChevronDown, Pencil, PersonStanding } from '@lucide/svelte';
	import { BitsConfig } from 'bits-ui';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { Workout } from '#lib/workout.js';

	function stylesheet(node: HTMLElement) {
		const style = node.ownerDocument.createElement('style');
		style.textContent = playerStyles;
		node.ownerDocument.head.append(style);
		return () => style.remove();
	}
</script>

{#snippet preview(
	workout: Workout,
	editable: boolean,
	model: 'mediapipe' | 'movenet',
	sound: boolean
)}
	{@const movements = workout.steps.filter((step) => 'exercise' in step)}
	{@const first = movements[0]}
	{#if first}
		<header class="brand">
			<a aria-label={m.brand()} href={resolve('/')}>
				<svg viewBox="0 0 24 24" width="29" height="29" aria-hidden="true" fill="currentColor">
					<path d="M.8 21 9.4 3.2c.4-.8 1.1-1.2 2-1.2h5.3L7.6 21zM12.8 14l3.6-7.4L23.5 21h-7.2z" />
				</svg>
			</a>
			{#if workout.repeat && 'duration' in workout.repeat}
				<span>
					0:00 <span class="muted">
						/ {liveClock(workout.repeat.duration)}
					</span>
				</span>
			{:else}<span>{m.setup_rounds()}: {workout.repeat?.rounds ?? 1}</span>{/if}
			<span class="segments" aria-hidden="true">
				{#each workout.steps as step, i (i)}<i class:rest={'rest' in step}></i>{/each}
			</span>
		</header>
		<div class="demonstration">
			<Demo exercise={first.exercise} />
			<span class="guide"><PersonStanding size={19} />{m.player_guide()}</span>
		</div>
		<div class="intro">
			<small>{m.studio_first()}</small>
			<h1>{name(first.exercise)}</h1>
		</div>
		<div class="target">
			<strong>
				{'reps' in first
					? reps(first.reps)
					: liveClock('hold' in first ? first.hold : first.duration)}
			</strong>
			<span class="muted">
				{'hold' in first ? m.setup_hold() : m.studio_position({ n: 1, total: movements.length })}
			</span>
		</div>
	{/if}
	{#if workout.trainer}
		<div class="plan">
			<CircuitSummary {workout} detailed />
		</div>
	{:else}
		<details class="plan group w-full rounded-2xl border bg-card text-card-foreground">
			<summary
				class="flex cursor-pointer list-none items-center gap-3 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden"
			>
				{m.studio_details()}
				<span class="ml-auto text-sm text-muted-foreground">
					{movements.length === 1
						? m.hero_one_exercise()
						: m.hero_exercises({ n: movements.length })}
				</span>
				<ChevronDown class="size-4 group-open:rotate-180" />
			</summary>
			<div class="flex flex-col gap-3 border-t p-4">
				<dl class="flex flex-wrap justify-between gap-3 text-sm">
					<div>
						<dt class="text-muted-foreground">
							{workout.repeat && 'duration' in workout.repeat ? m.setup_time() : m.setup_rounds()}
						</dt>
						<dd class="font-semibold">
							{workout.repeat && 'duration' in workout.repeat
								? duration(workout.repeat.duration)
								: (workout.repeat?.rounds ?? 1)}
						</dd>
					</div>
					<div>
						<dt class="text-muted-foreground">{m.setup_auto()}</dt>
						<dd class="font-semibold">{duration(workout.rest ?? 0)}</dd>
					</div>
					{#if workout.roundRest !== undefined}
						<div>
							<dt class="text-muted-foreground">{m.setup_round_rest()}</dt>
							<dd class="font-semibold">{duration(workout.roundRest)}</dd>
						</div>
					{/if}
				</dl>
				<ol class="divide-y border-y">
					{#each workout.steps as step, i (i)}
						<li class="flex items-center gap-3 py-3">
							<span class="font-mono text-sm text-primary" aria-hidden="true">
								{String(i + 1).padStart(2, '0')}
							</span>
							<strong>{'exercise' in step ? name(step.exercise) : m.rest_title()}</strong>
							<span class="ml-auto shrink-0 text-sm text-muted-foreground">
								{'reps' in step
									? reps(step.reps)
									: 'hold' in step
										? `${m.setup_hold()} · ${duration(step.hold)}`
										: duration('rest' in step ? step.rest : step.duration)}
							</span>
						</li>
					{/each}
				</ol>
				{#if editable}
					{#key workout}
						<Dialog.Root>
							<Dialog.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="outline">
										<Pencil data-icon="inline-start" />{m.setup_edit()}
									</Button>
								{/snippet}
							</Dialog.Trigger>
							<Dialog.Content
								class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 p-4 sm:max-w-3xl"
							>
								<Dialog.Header class="min-h-8 justify-center pr-10">
									<Dialog.Title>{m.setup_edit()}</Dialog.Title>
								</Dialog.Header>
								<div class="overflow-y-auto overscroll-contain">
									<SetupCircuit studio {workout} planner={{ model, sound }} />
								</div>
							</Dialog.Content>
						</Dialog.Root>
					{/key}
				{/if}
			</div>
		</details>
	{/if}
{/snippet}

<div class="studio dark text-foreground" {@attach stylesheet}>
	<div id="studio-portals"></div>
	<BitsConfig defaultPortalTo="#studio-portals">
		<WorkoutLaunch {preview} />
	</BitsConfig>
</div>

<style>
	.studio {
		color-scheme: dark;
		background: var(--background);
		min-height: 100dvh;
		--primary: #ffa164;
		--primary-foreground: #171a1c;
		--card: #1b2529;
		--card-foreground: #f7f9f9;
		--background: #101719;
		--foreground: #f7f9f9;
		--border: #324045;
		--muted-foreground: #b0bec3;
		--accent: #324045;
		--accent-foreground: #f7f9f9;
	}
	.studio :global([data-testid='workout-preview']) {
		--edge: clamp(12px, 2.7vmin, 32px);
		max-width: none;
		min-height: 100dvh;
		padding: max(4px, env(safe-area-inset-top)) max(var(--edge), env(safe-area-inset-right))
			max(var(--edge), env(safe-area-inset-bottom)) max(var(--edge), env(safe-area-inset-left));
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.025em;
	}
	.studio :global([data-testid='workout-preview']:has(.intro)) {
		display: grid;
		grid-template:
			'brand settings' auto 'guide guide' minmax(9rem, 1fr)
			'title title' auto 'target target' auto 'plan plan' auto 'footer footer' auto / minmax(0, 1fr)
			auto;
		gap: clamp(6px, 1.3dvh, 18px) 12px;
	}
	.studio :global([data-testid='workout-preview']:has(.intro) > [data-slot='card']),
	.studio
		:global(
			[data-testid='workout-preview']:has(.intro) > [data-slot='card'] > [data-slot='card-header']
		) {
		display: contents;
	}
	.studio
		:global(
			[data-testid='workout-preview']:has(.intro)
				> [data-slot='card']
				> [data-slot='card-header']
				> [data-slot='card-title']
		) {
		display: none;
	}
	.studio :global([data-testid='workout-preview'] > [data-slot='card'] [data-slot='card-action']) {
		grid-area: settings;
		align-self: center;
		justify-self: end;
	}
	.studio
		:global(
			[data-testid='workout-preview']:has(.intro) > [data-slot='card'] > [data-slot='card-content']
		) {
		grid-column: 1 / -1;
		padding: 0;
		align-self: center;
		min-width: 0;
	}
	.studio
		:global(
			[data-testid='workout-preview']:has(.intro) > [data-slot='card'] > [data-slot='card-footer']
		) {
		grid-area: footer;
		flex-direction: column-reverse;
		padding: 0;
		border: none;
		background: none;
		gap: 0.6rem;
	}
	.studio
		:global([data-testid='workout-preview'] > [data-slot='card'] [data-slot='card-action'] button) {
		border: none;
		background: transparent;
		color: var(--foreground);
		box-shadow: none;
		border-radius: 50%;
	}
	.studio
		:global(
			[data-testid='workout-preview'] > [data-slot='card'] [data-slot='card-action'] button:hover
		) {
		background: #344147;
	}
	.studio
		:global(
			[data-testid='workout-preview']
				> [data-slot='card']
				[data-slot='card-footer']
				> div:has(> button):not([role])
		) {
		flex-wrap: nowrap;
		gap: 8px;
	}
	.studio
		:global(
			[data-testid='workout-preview']
				> [data-slot='card']
				[data-slot='card-footer']
				> div
				> :is(a, button)
		) {
		flex: 1;
		min-width: 0;
		white-space: normal;
		height: auto;
		min-height: clamp(48px, 6.6dvh, 66px);
		border-radius: 13px;
		padding: 6px;
		line-height: 1.15;
		font-weight: 700;
	}
	.studio
		:global(
			[data-testid='workout-preview'] > [data-slot='card'] [data-slot='card-footer'] > div > button
		) {
		color: #171a1c;
		flex: 1.3;
	}
	.studio
		:global(
			[data-testid='workout-preview'] > [data-slot='card'] [data-slot='card-footer'] [role='note']
		) {
		border: none;
		background: none;
		color: #b0bec3;
		padding: 0;
		--muted-foreground: #b0bec3;
	}
	.studio
		:global(
			[data-testid='workout-preview']
				> [data-slot='card']
				[data-slot='card-footer']
				[role='note']
				[data-slot='alert-title']
		) {
		display: none;
	}
	.brand,
	.guide,
	.target,
	.segments {
		display: flex;
		align-items: center;
	}
	.brand {
		grid-area: brand;
		gap: clamp(10px, 1.6vw, 32px);
		font-size: clamp(0.82rem, 1.3vw, 1.1rem);
		min-height: clamp(48px, 8dvh, 88px);
		white-space: nowrap;
	}
	.brand svg,
	.guide :global(svg) {
		color: #ff9453;
	}
	.segments {
		gap: 4px;
		flex: 1;
		max-width: 178px;
		overflow: hidden;
	}
	.segments i {
		flex: 1;
		height: 5px;
		border-radius: 20px;
		background: #37464b;
	}
	.segments i.rest {
		background: #293439;
		flex: 0.4;
	}
	.guide {
		position: absolute;
		top: 14px;
		left: 16px;
		gap: 7px;
		font-size: 0.875rem;
		font-weight: 700;
		color: #d7e0e3;
	}
	.target {
		grid-area: target;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		border-bottom: 5px solid #ff9453;
		padding-bottom: clamp(8px, 2dvh, 24px);
	}
	.target strong {
		font-size: clamp(3rem, min(16vw, 10dvh), 8rem);
		letter-spacing: -0.052em;
		line-height: 0.98;
	}
	.muted {
		color: #b0bec3;
	}
	.plan {
		grid-area: plan;
		min-width: 0;
	}
	.plan[open] {
		min-height: 0;
		overflow-y: auto;
		scroll-padding-block: 1rem;
	}
	.studio :global([data-testid='workout-preview']:has(.plan[open])) {
		height: 100dvh;
		grid-template-rows: auto minmax(0, 1fr) auto auto minmax(8rem, 1fr) auto;
	}
	@media (max-width: 460px) {
		.segments {
			gap: 2px;
		}
		.brand svg {
			width: 24px;
		}
	}
	.intro {
		grid-area: title;
	}
	.demonstration {
		grid-area: guide;
		position: relative;
		min-height: 0;
		container: visual / size;
		overflow: hidden;
		border-radius: 1.25rem;
		background:
			radial-gradient(#9fb0b440 1px, transparent 1.15px) center / 18px 18px,
			radial-gradient(ellipse at 50% 52%, #2c3a3f, #1d282c);
	}
	small {
		color: #ffa164;
		text-transform: uppercase;
		letter-spacing: 0.085em;
		font-weight: 700;
	}
	h1 {
		margin-top: 5px;
		font-size: clamp(1.6rem, 3vw, 3.4rem);
		font-weight: 700;
		line-height: 1.08;
		letter-spacing: -0.058em;
	}
	@media (orientation: landscape) and (min-width: 540px) {
		.studio :global([data-testid='workout-preview']:has(.plan[open])) {
			grid-template-rows: auto minmax(0, 1fr) auto minmax(6rem, 1fr) auto;
		}
		.studio :global([data-testid='workout-preview']:has(.intro)) {
			grid-template:
				'brand brand settings' auto 'guide title title' 1fr 'guide target target' auto 'plan plan plan' auto 'footer footer footer' auto / minmax(
					0,
					1.55fr
				)
				minmax(9rem, 1fr) auto;
			column-gap: clamp(10px, 2vw, 36px);
		}
		.intro {
			align-self: end;
		}
		.target strong {
			font-size: clamp(2.5rem, min(8vw, 12dvh), 8rem);
		}
		@media (max-height: 500px) {
			.studio :global([data-testid='workout-preview']:has(.plan[open])) {
				grid-template-areas: 'brand brand settings' 'plan title title' 'plan target target' 'footer footer footer';
				grid-template-rows: auto minmax(0, 1fr) auto auto;
			}
			.demonstration:has(~ .plan[open]) {
				display: none;
			}
			.brand {
				min-height: 44px;
			}
			h1 {
				font-size: 1.35rem;
				margin-top: 0;
			}
			summary {
				font-size: 0.8rem;
				min-height: 34px;
			}
			.studio :global([data-testid='workout-preview']:has(.intro)) {
				grid-template-columns: minmax(0, 1fr) minmax(8rem, 0.65fr) auto;
				gap: 4px 8px;
			}
		}
	}
</style>
