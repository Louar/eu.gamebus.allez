<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { guideViewBox } from './guide-viewbox';
	import * as m from '#lib/paraglide/messages.js';
	import { demoFrames, type ExerciseId } from './motion';
	import Skeleton from './Skeleton.svelte';
	import { Popover } from 'bits-ui';
	import Info from '@lucide/svelte/icons/info';
	import { Button } from '#lib/components/ui/button/index.js';
	import { movementGuide, name } from './words';
	let {
		exercise,
		practice = false,
		slow = false,
		small = false,
		paused = false
	}: {
		exercise: ExerciseId;
		practice?: boolean;
		slow?: boolean;
		small?: boolean;
		paused?: boolean;
	} = $props();
	let guide = $derived(practice ? movementGuide(exercise) : undefined);
	let frames = $derived.by(() => {
		const poses = demoFrames(exercise);
		if (small) {
			for (const pose of poses.slice(1)) {
				for (const [key, point] of Object.entries(pose.points)) {
					const base = poses[0].points[key];
					if (base)
						pose.points[key] = { ...point, x: (point.x + base.x) / 2, y: (point.y + base.y) / 2 };
				}
			}
		}
		return poses;
	});
	let viewBox = $derived(guideViewBox(frames));
	let time = $state(0);
	function animate() {
		if (prefersReducedMotion.current || paused || frames.length === 1) return;
		let raf = 0;
		let previous = performance.now();
		function next(t: number) {
			time += Math.max(0, t - previous) / (slow ? 1400 : 800);
			previous = t;
			raf = requestAnimationFrame(next);
		}
		raf = requestAnimationFrame(next);
		return () => cancelAnimationFrame(raf);
	}
	let frame = $derived.by(() => {
		const i = Math.floor(time) % frames.length,
			a = frames[i],
			b = frames[(i + 1) % frames.length];
		const t = Math.min(1, (time % 1) * 1.4);
		const f = t * t * (3 - 2 * t);
		return {
			...a,
			points: Object.fromEntries(
				Object.entries(a.points).map(([k, p]) => [
					k,
					{
						...p,
						x: p.x + ((b.points[k]?.x ?? p.x) - p.x) * f,
						y: p.y + ((b.points[k]?.y ?? p.y) - p.y) * f
					}
				])
			)
		};
	});
</script>

<figure class="docked" aria-label={m.demo()}>
	{#if guide}
		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						class="absolute end-0 top-0"
						variant="ghost"
						size="icon-sm"
						aria-label={m.demo()}
						title={m.demo()}
					>
						<Info />
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content
					aria-label={m.demo()}
					side="top"
					collisionPadding={8}
					class="grid max-w-[min(20rem,90vw)] gap-2 rounded-lg border bg-popover p-4 text-popover-foreground shadow-md"
				>
					<strong>{name(exercise)}</strong>
					<p>{guide.movement}</p>
					<p>{guide.camera}</p>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	{/if}
	<div class="poses" {@attach animate}>
		{#if prefersReducedMotion.current}
			{#each frames as pose, i (i)}<Skeleton frame={pose} {viewBox} demo />{/each}
		{:else}
			<Skeleton {frame} {viewBox} demo />
		{/if}
	</div>
</figure>

<style>
	figure {
		position: relative;
		border-radius: 0.65rem;
		color: white;
		width: 100%;
	}
	.docked .poses {
		height: clamp(5rem, 18dvh, 12rem);
	}
	@media (max-width: 900px) {
		.docked .poses {
			height: 4rem;
		}
	}
	@media (max-height: 450px) {
		.docked .poses {
			height: 3rem;
		}
	}
	.poses {
		display: flex;
		background-image: radial-gradient(#ffffff29 1px, transparent 1px);
		background-size: 12px 12px;
	}
	.poses :global(svg) {
		min-width: 0;
		min-height: 0;
	}
	:global(.demonstration) > .docked {
		position: absolute;
		inset: 0;
		margin: 0;
		background: transparent;
		container-type: size;
	}
	:global(.demonstration) > .docked .poses {
		background: none;
		height: 100%;
		border-radius: inherit;
	}
	:global(.demonstration) > .docked .poses:has(:global(svg:only-child))::before {
		content: '';
		position: absolute;
		bottom: 4%;
		left: 50%;
		transform: translateX(-50%);
		width: min(52cqh, 65%);
		height: 7%;
		border-radius: 50%;
		background: radial-gradient(ellipse, #10171999 50%, transparent 55%);
		border: 1px solid #ffffff24;
	}
	:global(.demonstration) .poses :global(svg) {
		position: relative;
		filter: drop-shadow(0 3px 6px #17191c55);
	}
	:global(.demonstration) .poses :global(line) {
		stroke: #ff8946;
		stroke-width: clamp(3px, 2.4cqmin, 13px);
	}
	:global(.demonstration) > .docked .poses:has(:global(svg:nth-child(4))) {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		grid-auto-rows: minmax(0, 1fr);
	}
	@container (aspect-ratio < 1) {
		:global(.demonstration) > .docked .poses:has(:global(svg:nth-child(2))) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-auto-rows: minmax(0, 1fr);
		}
	}
</style>
