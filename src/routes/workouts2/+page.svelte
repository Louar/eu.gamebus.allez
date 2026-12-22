<script lang="ts">
	import WorkoutLaunch from '#lib/WorkoutLaunch.svelte';
	import SetupCircuit from '#lib/SetupCircuit.svelte';
	import Demo from '#lib/Demo.svelte';
	import { name } from '#lib/words.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { Workout } from '#lib/workout.js';
</script>

{#snippet preview(
	workout: Workout,
	editable: boolean,
	model: 'mediapipe' | 'movenet',
	sound: boolean
)}
	{@const first = workout.steps.find((step) => 'exercise' in step)}
	{#if first}
		<div class="intro">
			<div class="demonstration"><Demo exercise={first.exercise} /></div>
			<div>
				<small>{m.player_guide()}</small>
				<h2>{name(first.exercise)}</h2>
			</div>
		</div>
	{/if}
	{#if editable}
		{#key workout}
			<details class="editor">
				<summary>{m.setup_edit()}</summary>
				<SetupCircuit studio {workout} planner={{ model, sound }} />
			</details>
		{/key}
	{/if}
{/snippet}

<div class="studio">
	<WorkoutLaunch {preview} />
</div>

<style>
	.studio {
		background: #101719;
		min-height: 100dvh;
	}
	.studio :global([data-testid='workout-preview']) {
		--card: #1b2529;
		--card-foreground: #f7f9f9;
		--background: #101719;
		--foreground: #f7f9f9;
		--border: #324045;
		--muted-foreground: #b0bec3;
		--accent: #324045;
		--accent-foreground: #f7f9f9;
		color: var(--foreground);
		max-width: 72rem;
		display: grid;
		align-content: center;
		min-height: 100svh;
		gap: 1rem;
		padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
			max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
	}
	.intro {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.demonstration {
		position: relative;
		flex: 1;
		min-height: clamp(9rem, 28dvh, 23rem);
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
	h2 {
		font-size: clamp(1.6rem, 3vw, 3.4rem);
		font-weight: 700;
		line-height: 1.08;
		letter-spacing: -0.058em;
	}
	.editor {
		grid-column: 1/-1;
		order: 2;
	}
	.studio :global([data-testid='workout-preview']:has(.editor[open]) > :not(.editor)) {
		display: none;
	}
	summary {
		cursor: pointer;
		padding: 0.8rem;
		color: #ffa164;
		font-weight: 700;
	}
	@media (min-width: 800px) {
		.studio :global([data-testid='workout-preview']:has(.intro)) {
			grid-template-columns: 1.2fr 1fr;
			column-gap: 2.4vw;
		}
	}
	.studio :global(.hud) {
		--primary: #ff9453;
		--primary-foreground: #171a1c;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.025em;
		color: #f7f9f9;
	}
	.studio :global(.mirror),
	.studio :global(.hud .demonstration) {
		outline: 1px solid #ffffff10;
		outline-offset: -1px;
	}
	.studio :global(.hud .demonstration) {
		background: radial-gradient(ellipse at 50% 52%, #2c3a3f 0%, #202c30 68%, #1d282c);
	}
	.studio :global(.hud .demonstration)::before {
		content: '';
		position: absolute;
		inset: 0;
		background: radial-gradient(#9fb0b440 1px, transparent 1.15px) center / clamp(13px, 3cqh, 22px)
			clamp(13px, 3cqh, 22px);
		mask-image: radial-gradient(ellipse 75% 73%, black 25%, #0002 96%);
	}
	.studio :global(.hud .digits) {
		letter-spacing: -0.052em;
		line-height: 0.98;
	}
	.studio :global(.exercise-actions button) {
		font-weight: 700;
		letter-spacing: -0.025em;
	}
	.studio :global(.hud .coaching) {
		min-height: 2.6em;
	}
	@container player (width < 760px) or (height <= 570px) {
		.studio :global(.exercise-actions button) {
			flex: 1 1 auto;
			padding-inline: 3px;
		}
	}
	@container player (width < 420px) {
		.studio :global([data-stage='exercise'] .exercise-actions button:not(.primary) svg) {
			display: none;
		}
	}
	@container player (orientation:portrait) and (height > 700px) {
		.studio :global(.hud) {
			row-gap: clamp(9px, 1.58cqh, 20px);
		}
		.studio :global([data-view='equal'] .hud) {
			row-gap: clamp(14px, 2.4cqh, 26px);
		}
	}
	@container player (orientation:landscape) and (height > 570px) {
		.studio :global(.hud) {
			gap: clamp(10px, 1.8cqh, 24px) clamp(18px, 2.4cqw, 56px);
		}
		.studio :global(.identity h1) {
			margin-top: 8px;
			letter-spacing: -0.058em;
		}
	}
</style>
