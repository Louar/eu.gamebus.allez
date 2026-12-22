<script lang="ts">
	import { onMount } from 'svelte';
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
	let time = $state(0);
	let reduced = $state(false);
	onMount(() => {
		const pref = matchMedia('(prefers-reduced-motion: reduce)');
		const change = () => {
			reduced = pref.matches;
		};
		change();
		pref.addEventListener('change', change);
		let raf = 0;
		let previous = performance.now();
		function next(t: number) {
			if (!pref.matches && !paused) time += Math.max(0, t - previous) / (slow ? 1400 : 800);
			previous = t;
			raf = requestAnimationFrame(next);
		}
		raf = requestAnimationFrame(next);
		return () => {
			cancelAnimationFrame(raf);
			pref.removeEventListener('change', change);
		};
	});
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
	<div class="poses">
		{#if reduced}{#each frames as pose, i (i)}<Skeleton frame={pose} demo />{/each}{:else}<Skeleton
				{frame}
				demo
			/>{/if}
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
		.docked .poses:has(:global(svg:nth-child(4))) :global(svg) {
			height: 1.8rem;
		}
	}
	.poses {
		display: flex;
		background-image: radial-gradient(#ffffff29 1px, transparent 1px);
		background-size: 12px 12px;
	}
	.poses :global(svg) {
		min-width: 0;
	}
	@media (prefers-reduced-motion: reduce) {
		.poses:has(:global(svg:nth-child(4))) {
			display: grid;
			grid-template-columns: repeat(4, minmax(0, 1fr));
			height: auto;
		}
		.docked .poses {
			display: flex;
		}
	}
</style>
