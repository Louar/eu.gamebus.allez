<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import * as Menu from '#lib/components/ui/dropdown-menu/index.js';
	import { styles, glyphs, drawGuide } from 'virtual:workout-reference';
	import type { ExerciseId } from './motion';
	import type { Workout, Step } from './workout';
	import type { Layout } from './workout-layout';
	import { clock, name, reps, movementGuide, staticExercise } from './words';
	import { getLocale } from './paraglide/runtime.js';
	import * as m from './paraglide/messages.js';
	import Demo from './Demo.svelte';

	let {
		feed,
		audioControl,
		instructions,
		options,
		stage,
		activeId,
		live,
		layout,
		layouts,
		dual,
		timer,
		paused,
		lost,
		tracking,
		canPause,
		campaign,
		swapping,
		countdown,
		breakSeconds,
		remainingFraction,
		count,
		held,
		quality,
		selectLayout,
		toggleCamera,
		confirmFinish,
		prepare,
		togglePause,
		makeEasier,
		skip,
		focusTitle,
		busy,
		coaching,
		change
	}: {
		feed: Snippet;
		audioControl: Snippet;
		instructions: Snippet<[ExerciseId]>;
		options: Snippet;
		stage: string;
		activeId?: ExerciseId | null;
		live: {
			workout: Workout;
			step: Step;
			stepIndex: number;
			round: number;
			elapsed: number;
			total: number;
			remaining: number;
			nextExercise: ExerciseId | null;
			current?: { continuous: number; slow?: boolean; small?: boolean; adjusted?: boolean } | null;
		};
		layout?: Layout;
		layouts: Record<Layout, readonly [string, string, unknown]>;
		dual: boolean;
		timer: boolean;
		paused: boolean;
		lost: boolean;
		tracking: boolean;
		canPause: boolean;
		campaign: boolean;
		swapping: boolean;
		busy: boolean;
		countdown: number;
		breakSeconds?: number;
		remainingFraction?: number;
		count: number;
		held: number;
		quality: number | null;
		coaching: string;
		selectLayout: (layout: Layout) => void;
		toggleCamera: () => void;
		confirmFinish: () => void;
		prepare: () => void;
		togglePause: () => void;
		makeEasier: () => void;
		skip: () => void;
		focusTitle: (node: HTMLElement) => void;
		change: () => void;
	} = $props();
	const nl = getLocale() === 'nl';
	const modes: Layout[] = ['mirror', 'guide', 'equal'];
	const drawings: Partial<Record<ExerciseId, string>> = {
		'standing-side-bends': 'bends',
		'shoulder-rolls': 'rolls',
		squat: 'squat',
		'march-in-place': 'march',
		'side-steps': 'steps',
		'heel-raises': 'raises'
	};
	const drawing = $derived(activeId && drawings[activeId]);
	const ready = $derived(stage === 'ready' || stage === 'loading');
	const prep = $derived(stage === 'countdown');
	const rest = $derived(stage === 'rest' || breakSeconds !== undefined);
	const timed = $derived(timer || live.current?.adjusted || 'duration' in live.step);
	const steps = $derived(live.workout.steps);
	const movements = $derived(steps.filter((s) => 'exercise' in s));
	const index = $derived(steps.slice(0, live.stepIndex).filter((s) => 'exercise' in s).length);
	const position = $derived(`${index + 1} ${nl ? 'van' : 'of'} ${movements.length}`);
	const next = $derived(
		live.nextExercise && movements[(index + (stage === 'rest' ? 0 : 1)) % movements.length]
	);
	const parts = $derived(
		steps.flatMap((step, i) => {
			const amount =
				'rest' in step
					? step.rest
					: 'duration' in step
						? step.duration
						: 'hold' in step
							? step.hold
							: step.reps;
			const part = { weight: amount, rest: 'rest' in step, step: i };
			return live.workout.rest && i > 0 && 'exercise' in step && 'exercise' in steps[i - 1]
				? [{ weight: live.workout.rest, rest: true, step: i }, part]
				: [part];
		})
	);
	const fraction = $derived(
		ready ? 1 : prep ? Math.min(1, countdown / 5) : (remainingFraction ?? 1)
	);
	const fmt = (n: number) => clock(n).replace(/^0(?=\d:)/, '');
	function target(step: Step) {
		return 'reps' in step
			? reps(step.reps)
			: fmt('duration' in step ? step.duration : 'hold' in step ? step.hold : step.rest);
	}
	function animate(node: SVGGElement) {
		const reduced = matchMedia('(prefers-reduced-motion: reduce)');
		let phase = 1.18,
			last = performance.now(),
			frame = 0;
		function render(now: number) {
			if (!reduced.matches && drawing) {
				phase += Math.min(0.12, (now - last) / 1000) * 1.72 * (live.current?.slow ? 0.6 : 1);
				node.innerHTML = drawGuide(drawing, phase, !!live.current?.small);
			}
			last = now;
			if (!reduced.matches) frame = requestAnimationFrame(render);
		}
		function start() {
			cancelAnimationFrame(frame);
			if (drawing) node.innerHTML = drawGuide(drawing, phase, !!live.current?.small);
			render(performance.now());
		}
		// Timer ticks replace `live`; sample it in the loop without restarting the attachment.
		if (!drawing) return;
		untrack(start);
		reduced.addEventListener('change', start);
		return () => {
			cancelAnimationFrame(frame);
			reduced.removeEventListener('change', start);
		};
	}
	function stylesheet(node: HTMLElement) {
		const style = document.createElement('style');
		style.textContent = styles;
		node.ownerDocument.head.append(style);
		return () => style.remove();
	}
	let showPose = $state(true);
	const poseLabel = nl ? 'Skelet' : 'Pose overlay';
</script>

{#snippet icon(key: string, extra = '')}
	<svg
		class="icon {extra}"
		aria-hidden="true"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.85"
		stroke-linecap="round"
		stroke-linejoin="round"
		{@attach (node: SVGSVGElement) => {
			node.innerHTML = glyphs[key];
		}}
	></svg>
{/snippet}
{#snippet expand(kind: 'mirror' | 'guide')}
	{@const to = layout === kind ? (kind === 'guide' ? 'mirror' : 'guide') : kind}
	<button
		class="enlarge"
		title={layouts[to][1]}
		aria-label={layouts[to][1]}
		onclick={() => selectLayout(to)}
	>
		{@render icon(layout === kind ? 'swap' : 'expand')}
	</button>
{/snippet}
<div class="workout-surface" {@attach stylesheet}>
	<div class="reference-stage native no-tools">
		<article
			class="player"
			class:equal={dual && layout === 'equal'}
			class:off={!dual}
			class:rest
			class:readyState={ready}
			class:prepState={prep}
		>
			<header class="topbar" data-testid="session-controls">
				<div class="brand-side">
					<span class="brand">{@render icon('logo')}</span>
					<div class="session" aria-label={m.active_time()}>
						<div class="basetime" data-testid="workout-clock">
							<b>{fmt(live.elapsed)}</b>{#if live.total}<span class="total">
									/ {fmt(live.total)}
								</span>{/if}
						</div>
						<div class="mini-meter" aria-hidden="true">
							{#each parts as part, i (i)}
								{@const order =
									part.step - live.stepIndex || Number('rest' in live.step) - Number(part.rest)}
								<i
									class:rest-part={part.rest}
									style:flex={part.weight}
									style:--part={order < 0 ? 1 : order > 0 || ready || prep ? 0 : 1 - fraction}
								></i>
							{/each}
						</div>
					</div>
				</div>
				{#if dual}
					<div class="segment" role="group" aria-label={m.player_layout()}>
						{#each modes as mode (mode)}
							<button
								class="mode"
								data-layout={mode}
								aria-pressed={layout === mode}
								aria-label={layouts[mode][1]}
								onclick={() => selectLayout(mode)}
							>
								{@render icon(mode)}{layouts[mode][0]}
							</button>
						{/each}
					</div>
				{:else}<span aria-hidden="true"></span>{/if}
				<div class="menu">
					{#if dual}
						<Menu.Root>
							<Menu.Trigger class="round layout-picker" aria-label={m.player_layout()}>
								{@render icon(layout ?? 'equal')}
							</Menu.Trigger>
							<Menu.Content class="dark w-44" align="end">
								<Menu.RadioGroup
									value={layout}
									onValueChange={(value) => selectLayout(value as Layout)}
								>
									{#each modes as mode (mode)}
										<Menu.RadioItem value={mode} closeOnSelect>
											{@render icon(mode)}{layouts[mode][0]}
										</Menu.RadioItem>
									{/each}
								</Menu.RadioGroup>
							</Menu.Content>
						</Menu.Root>
					{/if}
					<button
						class="round"
						aria-pressed={!timer}
						aria-label={nl ? 'Cameratracking' : 'Camera tracking'}
						disabled={busy}
						onclick={toggleCamera}
					>
						{@render icon(timer ? 'videoOff' : 'video')}
					</button>
					{@render audioControl()}
					<button class="soft-btn" aria-label={m.finish()} onclick={confirmFinish}>
						{@render icon('flag')}{m.finish()}
					</button>
				</div>
			</header>
			<div class="bodygrid">
				<div
					class="visual mirror"
					class:big={layout === 'mirror'}
					class:small={layout !== 'mirror'}
					class:noPose={!showPose}
					hidden={!dual}
				>
					{@render feed()}
					{#if dual}
						<Menu.Root>
							<Menu.Trigger
								class="pill"
								aria-label="{poseLabel}: {tracking
									? nl
										? 'Actief'
										: 'Tracking'
									: nl
										? 'Inactief'
										: 'Not tracking'}"
							>
								<span class="dot" class:interrupted={!tracking}></span>{@render icon('down')}
							</Menu.Trigger>
							<Menu.Content class="dark w-40" align="start">
								<Menu.Group>
									<Menu.CheckboxItem bind:checked={showPose} closeOnSelect>
										{poseLabel}
									</Menu.CheckboxItem>
								</Menu.Group>
							</Menu.Content>
						</Menu.Root>
						{@render expand('mirror')}
						{#if stage === 'exercise' && !timer}
							<div class="feedback" class:quiet={lost}>
								<span data-testid="feedback" role="status">{lost ? '' : coaching}</span>
								{#if quality !== null}<span data-testid="quality-score" title={m.form_quality()}>
										{quality}/100
									</span>{/if}
							</div>
						{/if}
					{/if}
				</div>
				{#if !dual && activeId}<div class="tips">
						<span>{nl ? 'Bewegingstip' : 'Movement cue'}</span>
						<p>{movementGuide(activeId).movement}</p>
					</div>{/if}
				<div
					class="visual guide demonstration"
					class:big={!dual || layout === 'guide'}
					class:small={dual && layout !== 'guide'}
				>
					<span class="pill">
						{@render icon('move')}{stage === 'rest'
							? nl
								? 'Hierna'
								: 'Up next'
							: m.player_guide()}
					</span>
					{#if dual}{@render expand('guide')}{/if}
					{#if drawing}
						<svg
							class="athlete"
							aria-hidden="true"
							viewBox={drawing === 'squat' ? '40 0 270 400' : '67 0 206 400'}
							fill="none"
						>
							<ellipse cx="170" cy="365" rx="104" ry="15" fill="#121a1c" opacity=".27" /><ellipse
								cx="170"
								cy="365"
								rx="105"
								ry="15"
								stroke="#90a5af"
								stroke-width="1.5"
								opacity=".26"
							/>
							<ellipse cx="170" cy="365" rx="69" ry="8" fill="#0b1215" opacity=".32" />
							<g class="linework" stroke-linejoin="round" stroke-linecap="round" {@attach animate}
							></g>
						</svg>
					{:else if activeId}<Demo
							exercise={activeId}
							slow={live.current?.slow}
							small={live.current?.small}
						/>{/if}
				</div>
				<div class="details">
					<div class="heading" data-testid="current-exercise">
						<div class="state-label">
							{#if paused && breakSeconds === undefined}{m.paused()}
							{:else if rest}{m.rest_title()} · {nl ? 'Hierna' : 'Up next'}
							{:else if ready}{nl ? 'Eerste oefening' : 'First exercise'}
							{:else if prep}{m.ready()}
							{:else}{live.current?.small
									? nl
										? 'Alleen timer'
										: 'Timer only'
									: live.current?.slow
										? nl
											? 'Langzamer tempo'
											: 'Slower pace'
										: nl
											? 'Oefening'
											: 'Exercise'}
								{position}{/if}
							{#if live.round > 1}
								· {nl ? 'Ronde' : 'Round'} {live.round}{/if}
						</div>
						<h1 tabindex="-1" {@attach focusTitle}>{activeId ? name(activeId) : m.ready()}</h1>
						{#if activeId}{@render instructions(activeId)}{/if}
					</div>
					<div class="counter" data-testid="exercise-progress">
						<div class="tally">
							<span class="digits" data-testid="counter">
								{#if breakSeconds !== undefined}{fmt(breakSeconds)}
								{:else if ready}{target(movements[0])}
								{:else if prep}{Math.ceil(countdown)}
								{:else if stage === 'rest'}<span data-testid="rest-clock">
										{fmt(live.remaining)}
									</span>
								{:else if timed}{fmt(live.remaining)}
								{:else if 'reps' in live.step}{count}/{live.step.reps}
								{:else if 'hold' in live.step}{Math.floor(live.current?.continuous ?? 0)}/{live.step
										.hold}{/if}
							</span>
							<span class="unit">
								{prep
									? 'sec'
									: ready
										? 'reps' in movements[0]
											? ''
											: nl
												? 'duur'
												: 'duration'
										: !rest && !timed
											? 'reps' in live.step
												? nl
													? 'herh.'
													: 'reps'
												: 'sec'
											: nl
												? 'over'
												: 'left'}
							</span>
						</div>
						<div class="tally metric" class:muted={ready || prep || rest || timer || !timed}>
							{#if ready}{position}{:else if prep}{m.ready()}{:else if rest}{m.rest_title()}
							{:else if timer}{'reps' in live.step
									? `${reps(live.step.reps)} · ${nl ? 'geschat' : 'estimated'}`
									: nl
										? 'Alleen timer'
										: 'Timer only'}
							{:else if timed && activeId}{#if staticExercise(activeId)}{m.held_s({
										n: Math.floor(held)
									})}{:else}{count}
									<span class="unit">{reps(count).replace(/^\d+\s*/, '')}</span>{/if}
							{:else if 'hold' in live.step}{m.setup_hold()}{/if}
						</div>
						<div class="remaining"><i style:--frac={Math.max(0, Math.min(1, fraction))}></i></div>
					</div>
					<div class="coming" data-testid="next">
						{#if ready}<span>{nl ? 'Training' : 'Workout'}</span><b>
								{movements.length}
								{nl ? 'oefeningen' : 'exercises'}
							</b>{#if live.total}<span class="next-time">
									{fmt(live.total)}
									{nl ? 'totaal' : 'total'}
								</span>{/if}
						{:else if breakSeconds !== undefined}<span>{nl ? 'Na rust' : 'After rest'}</span><b>
								{activeId ? name(activeId) : ''}
							</b>
						{:else}<span>{nl ? 'Hierna' : 'Up next'}</span><b>
								{live.nextExercise
									? name(live.nextExercise)
									: nl
										? 'Training afronden'
										: 'Finish workout'}
							</b>{#if next && next.exercise === live.nextExercise}<span class="next-time">
									{target(next)}
								</span>{/if}{/if}
					</div>
					<div class="actions">
						{#if ready && !busy && stage === 'ready'}
							{#if !campaign && !swapping && 'exercise' in live.step}<button
									class="minor adapt"
									onclick={change}
								>
									{@render icon('swap')}{m.player_change()}
								</button>{/if}
							<button class="main-btn" onclick={prepare}>
								{@render icon('play')}{nl ? 'Nu starten' : 'Start now'}
							</button>
						{:else if canPause && breakSeconds === undefined}
							{#if !campaign && !rest && !prep}<button
									class="minor adapt"
									aria-label={nl ? 'Maak het makkelijker' : 'Make it easier'}
									onclick={makeEasier}
								>
									{@render icon('feather')}<span>
										{#if !nl}<span class="full-label">Make it </span><span class="case-e">
												E
											</span>asier{:else}{m.player_easier_short()}{/if}
									</span>
								</button>{/if}
							<button class="main-btn" onclick={togglePause}>
								{@render icon(paused ? 'play' : 'pause')}{paused ? m.resume() : m.pause()}
							</button>
							{#if prep || !campaign}<button
									class="minor"
									class:skip={!prep && !rest}
									class:adapt={prep}
									onclick={() => skip()}
								>
									{@render icon('skip')}{prep
										? nl
											? 'Aftellen overslaan'
											: 'Skip countdown'
										: rest
											? nl
												? 'Rust overslaan'
												: 'Skip rest'
											: nl
												? 'Overslaan'
												: 'Skip'}
								</button>{/if}
						{/if}
					</div>
				</div>
			</div>
		</article>
	</div>
	<div class="extra">{@render options()}</div>
</div>

<style>
	.workout-surface {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		line-height: normal;
	}
	.reference-stage {
		flex: 1;
		container: display / size;
		min-height: 0;
	}
	.heading h1 {
		font-weight: 700;
	}
	.extra {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 4px;
		color: white;
	}
	.extra:not(:has(> :global(*))) {
		display: none;
	}
	.menu :global(button:not(.round, .soft-btn)),
	.heading :global(button) {
		display: grid;
		place-items: center;
		background: transparent;
		border: none;
		color: inherit;
		width: 44px;
		height: 44px;
		padding: 0;
		box-shadow: none;
	}
	.heading :global(button) {
		position: absolute;
		right: 0;
		top: -8px;
		color: #b0bec3;
	}
	.feedback {
		position: absolute;
		background: #101618ba;
		color: white;
		padding: 6px 10px;
		border-radius: 12px;
		font-size: 13px;
		bottom: 8px;
		left: 8px;
		right: 8px;
		display: flex;
		justify-content: space-between;
		gap: 6px;
	}
	.quiet {
		visibility: hidden;
	}
	.workout-surface .player .mirror .dot {
		display: block;
		width: 8px;
		height: 8px;
	}
	.workout-surface .mirror .dot.interrupted {
		background: #ff625e;
		box-shadow: 0 0 0 3px #ff625e30;
	}
	.workout-surface .menu :global(.layout-picker) {
		display: none;
	}
	@container display (width < 750px) or (height < 500px) {
		.workout-surface .segment {
			display: none;
		}
		.workout-surface .menu {
			grid-column: 3;
		}
		.workout-surface .menu :global(.layout-picker) {
			display: flex;
		}
		.workout-surface .menu .soft-btn {
			border: 1px solid #536368;
			padding-inline: 9px;
			gap: 5px;
		}
		.workout-surface .menu .soft-btn :global(svg) {
			display: block;
		}
	}
	@container display (width < 390px) {
		.workout-surface .menu .soft-btn {
			width: 40px;
			font-size: 0;
			gap: 0;
		}
	}
	.noPose :global(.overlay) {
		display: none;
	}
	.workout-surface .mirror :global(video) {
		background: transparent;
	}
	.workout-surface .mirror :global(video.backdrop) {
		object-fit: cover;
		transform: scale(-1.12, 1.12);
		filter: blur(18px) brightness(0.65);
	}
	.mirror :global(.overlay svg) {
		filter: drop-shadow(0 1px 2px #07191dcc);
	}
	.mirror :global(.overlay line) {
		stroke: var(--mint);
		stroke-width: clamp(2px, 0.65cqmin, 5px);
	}
	.mirror :global(.overlay circle) {
		fill: #fff8f1;
		stroke: var(--orange);
		stroke-width: clamp(1px, 0.4cqmin, 3px);
	}
	.workout-surface .player button {
		min-height: 0;
	}
	.workout-surface .heading :global(button) {
		top: 0;
		height: 32px;
		width: 32px;
	}
	.workout-surface .actions:lang(nl) button {
		flex: 1 1 auto;
		padding-inline: 4px;
	}
	@container display (width < 420px) or (height <= 570px) {
		.workout-surface .actions:lang(nl) .minor :global(svg) {
			display: none;
		}
	}
	@container visual (width < 165px) or (height < 135px) {
		.workout-surface .visual :global(.enlarge) {
			inset: 0 0 auto auto;
			width: 36px;
			height: 36px;
		}
	}
	@container visual (width < 245px) or (height < 135px) {
		.feedback:not(:has([data-testid='quality-score'])) {
			background: transparent;
		}
		.feedback {
			bottom: 2px;
			left: auto;
			right: 2px;
			font-size: 11px;
			padding: 3px;
		}
		.feedback span:first-child {
			position: absolute;
			clip-path: inset(50%);
		}
	}
</style>
