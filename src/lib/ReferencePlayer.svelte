<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import * as Menu from '#lib/components/ui/dropdown-menu/index.js';
	import { glyphs, drawGuide } from './player-graphics';
	import type { ExerciseId } from './motion';
	import type { Workout, Step, Result } from './workout';
	import type { Layout } from './workout-layout';
	import { name, reps, movementCue, movementGuide, staticExercise } from './words';
	import { duration, liveClock as fmt } from './duration';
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
		onTestExit,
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
			current?: Result | null;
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
		onTestExit?: () => void;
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
	const repKey = $derived(`${live.round}:${live.stepIndex}`);
	const unavailable = $derived(
		!timer &&
			!count &&
			!held &&
			live.current?.coverage !== 'measured' &&
			live.current?.coverage !== 'recovered'
	);
	const steps = $derived(live.workout.steps);
	const movements = $derived(steps.filter((s) => 'exercise' in s));
	const index = $derived(steps.slice(0, live.stepIndex).filter((s) => 'exercise' in s).length);
	const position = $derived(m.studio_position({ n: index + 1, total: movements.length }));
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
	function target(step: Step, format = duration) {
		return 'reps' in step
			? reps(step.reps)
			: format('duration' in step ? step.duration : 'hold' in step ? step.hold : step.rest);
	}
	function animate(node: SVGGElement) {
		let phase = 1.18,
			last = performance.now(),
			frame = 0;
		function render(now: number) {
			if (drawing) {
				phase += Math.min(0.12, (now - last) / 1000) * 1.72 * (live.current?.slow ? 0.6 : 1);
				node.innerHTML = drawGuide(drawing, phase, !!live.current?.small);
			}
			last = now;
			frame = requestAnimationFrame(render);
		}
		frame = requestAnimationFrame(render);
		return () => cancelAnimationFrame(frame);
	}
	let showPose = $state(true);
	const poseLabel = m.studio_pose();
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
<div class="workout-surface">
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
					{#if onTestExit}
						<button class="brand" title={m.back_setup()} onclick={onTestExit}>
							{m.player_test_label()}
						</button>
					{:else}
						<a class="brand" aria-label={m.brand()} href={resolve('/')}>{@render icon('logo')}</a>
					{/if}
					<div class="session" aria-label={m.active_time()}>
						<div class="elapsed flex flex-col">
							<!-- <span class="text-xs leading-none">{m.studio_elapsed()}</span> -->
							<div class="basetime" data-testid="workout-clock">
								<b>{fmt(live.elapsed)}</b>{#if live.total}<span class="total">
										/ {fmt(live.total)}
									</span>{/if}
							</div>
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
							<Menu.Trigger
								class="round layout-picker"
								aria-label="{m.player_layout()}: {layouts[layout ?? 'equal'][0]}"
							>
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
						aria-label={m.settings_camera()}
						title={campaign || onTestExit ? m.home_temporary() : m.device_scope()}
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
			{#if activeId}
				<p class="movement-cue">{movementCue[activeId]()}</p>
			{/if}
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
								aria-label="{poseLabel}: {tracking ? m.studio_tracking() : m.studio_not_tracking()}"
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
						{#if stage === 'exercise' && !timer && (coaching.trim() || quality !== null)}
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
						<span>{m.studio_cue()}</span>
						<p>{movementGuide(activeId).movement}</p>
					</div>{/if}
				<div
					class="visual guide demonstration"
					class:big={!dual || layout === 'guide'}
					class:small={dual && layout !== 'guide'}
				>
					<span class="pill">
						{@render icon('move')}{stage === 'rest' ? m.studio_up_next() : m.player_guide()}
					</span>
					{#if dual && layout !== 'equal'}
						{@const to = layout === 'guide' ? 'mirror' : 'guide'}
						{@const label = m.player_swap({ panel: layouts[to][0] })}
						<button
							class="enlarge"
							title={label}
							aria-label={label}
							onclick={() => selectLayout(to)}
						>
							{@render icon('swap')}
						</button>
					{/if}
					{#if drawing && !prefersReducedMotion.current}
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
					<div class="heading" data-testid="current-exercise" aria-live="polite" aria-atomic="true">
						<div class="state-label">
							{#if paused && breakSeconds === undefined}{m.paused()}
							{:else if rest}{m.rest_title()} · {m.studio_up_next()}
							{:else if ready}{m.studio_first()}
							{:else if prep}{m.ready()}
							{:else if live.current?.small}{m.studio_timer_only()} {position}
							{:else if live.current?.slow}{m.studio_slow()} {position}
							{:else}{m.setup_exercise_label({ n: position })}{/if}
							{#if live.round > 1}
								· {m.dashboard_round({ n: live.round })}{/if}
						</div>
						<h1 tabindex="-1" {@attach focusTitle}>{activeId ? name(activeId) : m.ready()}</h1>
						{#if activeId}{@render instructions(activeId)}{/if}
					</div>
					<div class="counter" data-testid="exercise-progress">
						<div class="tally">
							<span class="digits" data-testid="counter">
								{#if breakSeconds !== undefined}{fmt(breakSeconds)}
								{:else if ready}{'reps' in movements[0]
										? movements[0].reps
										: target(movements[0], fmt)}
								{:else if prep}{Math.ceil(countdown)}
								{:else if stage === 'rest'}<span data-testid="rest-clock">
										{fmt(live.remaining)}
									</span>
								{:else if timed}{fmt(live.remaining)}
								{:else if unavailable}–/{'reps' in live.step
										? live.step.reps
										: 'hold' in live.step
											? live.step.hold
											: ''}
								{:else if 'reps' in live.step}
									{#key repKey}<span data-rep-count>{count}/{live.step.reps}</span>{/key}
								{:else if 'hold' in live.step}{Math.floor(live.current?.continuous ?? 0)}/{live.step
										.hold}{/if}
							</span>
							<span class="unit">
								{prep
									? m.studio_sec()
									: ready
										? 'reps' in movements[0]
											? m.studio_reps()
											: m.studio_duration()
										: !rest && !timed
											? 'reps' in live.step
												? m.studio_reps()
												: m.studio_sec()
											: m.studio_left()}
							</span>
						</div>
						<div
							class="tally metric"
							class:muted={ready || prep || rest || timer || !timed || unavailable}
						>
							{#if ready}{position}{:else if prep}{m.ready()}{:else if rest}{m.rest_title()}
							{:else if timer}{'reps' in live.step
									? m.studio_estimated({ reps: reps(live.step.reps) })
									: m.studio_timer_only()}
							{:else if unavailable && activeId}
								<span data-testid="motion-unavailable">
									{staticExercise(activeId) ? m.motion_hold_unavailable() : m.motion_unavailable()}
								</span>
							{:else if timed && activeId}{#if staticExercise(activeId)}{m.held_s({
										n: Math.floor(held)
									})}{:else}
									{#key repKey}<span data-rep-count>{count}</span>{/key}
									<span class="unit">{reps(count).replace(/^\d+\s*/, '')}</span>{/if}
							{:else if 'hold' in live.step}{m.setup_hold()}{/if}
						</div>
						<div class="remaining"><i style:--frac={Math.max(0, Math.min(1, fraction))}></i></div>
					</div>
					<div class="coming" data-testid="next">
						{#if ready}<span>{m.live()}</span><b>
								{movements.length === 1
									? m.hero_one_exercise()
									: m.hero_exercises({ n: movements.length })}
							</b>
						{:else if breakSeconds !== undefined}<span>{m.studio_after_rest()}</span><b>
								{activeId ? name(activeId) : ''}
							</b>
						{:else}<span>{m.studio_up_next()}</span><b>
								{live.nextExercise ? name(live.nextExercise) : m.studio_finish()}
							</b>{#if next && next.exercise === live.nextExercise}<span class="next-time">
									{target(next)}
								</span>{/if}{/if}
					</div>
					<div class="actions">
						{#if ready && !busy && stage === 'ready'}
							<button class="main-btn" onclick={prepare}>
								{@render icon('play')}{m.schedule_start()}
							</button>
							{#if !campaign && !swapping && 'exercise' in live.step}<button
									class="minor adapt"
									onclick={change}
								>
									{@render icon('swap')}{m.player_change()}
								</button>{/if}
						{:else if canPause && breakSeconds === undefined}
							<button class="main-btn" onclick={togglePause}>
								{@render icon(paused ? 'play' : 'pause')}{paused ? m.resume() : m.pause()}
							</button>
							{#if !campaign && !rest && !prep}<button
									class="minor adapt"
									aria-label={m.studio_easier()}
									onclick={makeEasier}
								>
									{@render icon('feather')}<span>
										<span class="ease-long">{m.studio_easier()}</span>
										<span class="ease-short">{m.player_easier_short()}</span>
									</span>
								</button>{/if}
							{#if prep || !campaign}<button
									class="minor"
									class:skip={!prep && !rest}
									class:adapt={prep}
									onclick={skip}
								>
									{@render icon('skip')}{prep
										? m.studio_skip_countdown()
										: rest
											? m.studio_skip_rest()
											: m.studio_skip()}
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
	.counter:has([data-testid='motion-unavailable']) > .tally:first-child {
		flex-shrink: 0;
	}
	[data-testid='motion-unavailable'] {
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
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
	.movement-cue {
		text-align: center;
		font-size: clamp(14px, 2cqmin, 20px);
		line-height: 1.25;
		margin: 0 0 var(--gap);
	}
	@container display (width < 630px) {
		.elapsed {
			flex-direction: row;
			align-items: center;
			gap: 5px;
		}
		.workout-surface .heading {
			padding-inline-end: 32px;
		}
	}
	.workout-surface .guide .enlarge,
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
		.workout-surface .guide .enlarge,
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
	.ease-long {
		display: none;
	}
	@container display ((width >= 1060px) and (height >= 680px)) or ((orientation: portrait) and (width >= 630px)) {
		.ease-long:lang(en) {
			display: inline;
		}
		.ease-short:lang(en) {
			display: none;
		}
	}
	.workout-surface .player .actions {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1.15fr) minmax(0, 1fr);
	}
	.workout-surface .actions .minor:nth-child(2):last-child {
		grid-column: span 2;
	}
	.workout-surface .actions button {
		white-space: normal;
		line-height: 1.1;
	}
	.workout-surface .actions:lang(nl) button {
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
