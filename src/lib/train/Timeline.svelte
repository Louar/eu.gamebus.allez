<script lang="ts">
	import { onDestroy, type Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import {
		Film,
		Play,
		Pause,
		StepBack,
		StepForward,
		Repeat,
		LocateFixed,
		Scissors,
		ZoomIn,
		ZoomOut
	} from '@lucide/svelte';
	import type { Annotation } from './clips.js';

	let {
		clips,
		draft = $bindable(),
		cuts = $bindable(),
		loop = $bindable(),
		duration,
		now,
		select,
		seek,
		play,
		paused,
		pause,
		step,
		blank,
		disabled,
		children
	}: {
		clips: Annotation[];
		draft: Annotation;
		cuts: number[];
		loop: boolean;
		duration: number;
		now: number;
		select: (clip: Annotation) => void;
		seek: (ms: number) => void;
		play: () => void;
		paused: boolean;
		pause: () => void;
		step: (direction: number) => void;
		blank: (start: number, end: number) => Annotation;
		disabled: boolean;
		children: Snippet;
	} = $props();
	let zoom = $state(1),
		width = $state(600);
	let viewport: HTMLDivElement, track: HTMLDivElement;
	const percentage = (ms: number) => `${(100 * ms) / duration}%`;
	const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
	function clock(ms: number) {
		return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
	}
	const spacing = $derived(
		[
			1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000,
			300000, 600000, 1800000, 3600000
		].find((n) => (n * width * zoom) / duration >= 110) ?? 3600000
	);
	function center() {
		viewport.scrollLeft = (viewport.scrollWidth * now) / duration - viewport.clientWidth / 2;
	}
	function scale(factor: number) {
		zoom = Math.min(128, Math.max(1, zoom * factor));
		requestAnimationFrame(center);
	}

	// Keep independent and overlapping annotations on their own tracks. Fill only
	// the main edit track with selectable, uncategorized footage between clips.
	const rows = $derived.by(() => {
		const lanes: Annotation[][] = [[]];
		const pending = draft.start >= 0 && draft.end <= duration && draft.start < draft.end;
		const visible = clips.map((c) => (pending && draft.id === c.id ? draft : c));
		if (pending && !draft.id) visible.push(draft);
		for (const status of ['verified', 'proposed', 'exported']) {
			const group: Annotation[][] = status === 'verified' ? lanes : [];
			for (const c of visible
				.filter((c) => c.status === status)
				.sort((a, b) => a.start - b.start)) {
				const lane = group.find((row) => !row.length || row[row.length - 1].end <= c.start);
				if (lane) lane.push(c);
				else group.push([c]);
			}
			if (group !== lanes) lanes.push(...group);
		}
		const main: Annotation[] = [];
		let cursor = 0;
		function fill(end: number) {
			for (const point of [...cuts, end]) {
				if (point > cursor && point <= end) {
					main.push(blank(cursor, point));
					cursor = point;
				}
			}
		}
		for (const clip of lanes[0]) {
			fill(clip.start);
			main.push(clip);
			cursor = clip.end;
		}
		fill(duration);
		lanes[0] = main;
		return lanes;
	});
	const slice = $derived(rows[0].find((c) => !c.id && c.start < now && now < c.end));
	function updateCuts(points: number[]) {
		cuts = [...new Set(points)].filter((t) => t > 0 && t < duration).sort((a, b) => a - b);
	}
	function split() {
		if (!slice) return;
		pause();
		updateCuts([...cuts, slice.start, now, slice.end]);
		draft = { ...slice, start: now };
	}
	function isSelected(c: Annotation) {
		return c.id ? draft.id === c.id : !draft.id && draft.start === c.start && draft.end === c.end;
	}
	function pick(c: Annotation) {
		if (!isSelected(c)) select(c);
		else {
			pause();
			seek(c.start);
		}
	}
	type Edge = 'start' | 'end';
	let dragging: AbortController | undefined;
	onDestroy(() => dragging?.abort());
	function change(edge: Edge, ms: number) {
		const value =
			edge === 'start'
				? Math.max(0, Math.min(ms, draft.end - 1))
				: Math.min(duration, Math.max(ms, draft.start + 1));
		draft[edge] = value;
		seek(value);
	}
	function drag(e: PointerEvent, c: Annotation, edge: Edge) {
		if (disabled || e.button !== 0 || !e.isPrimary) return;
		e.preventDefault();
		pick(c);
		const initial = c[edge],
			x = e.clientX,
			ratio = duration / track.getBoundingClientRect().width;
		dragging?.abort();
		const token = (dragging = new AbortController());
		const options = { signal: token.signal };
		const move = (event: PointerEvent) => {
			if (event.pointerId !== e.pointerId) return;
			change(edge, initial + Math.round((event.clientX - x) * ratio));
		};
		const finish = () => {
			token.abort();
			if (!draft.id && initial !== draft[edge]) {
				updateCuts([
					...cuts.filter(
						(t) => t < Math.min(initial, draft[edge]) || t > Math.max(initial, draft[edge])
					),
					draft.start,
					draft.end
				]);
			}
		};
		window.addEventListener('pointermove', move, options);
		window.addEventListener('pointerup', finish, options);
		window.addEventListener('pointercancel', finish, options);
	}
	function label(c: Annotation) {
		return c.id ? `${c.status} ${c.exercise} ${c.value}${c.unit}` : 'Uncategorized';
	}
</script>

<section
	class="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs"
	aria-label="Video timeline"
>
	<div class="flex flex-wrap items-center justify-center gap-1 border-b p-2">
		<Button size="icon-sm" variant="ghost" aria-label="Previous frame" onclick={() => step(-1)}>
			<StepBack />
		</Button>
		<Button size="icon-sm" variant="ghost" aria-label={paused ? 'Play' : 'Pause'} onclick={play}>
			{#if paused}<Play />{:else}<Pause />{/if}
		</Button>
		<Button size="icon-sm" variant="ghost" aria-label="Next frame" onclick={() => step(1)}>
			<StepForward />
		</Button>
		<span class="px-1 font-mono text-xs tabular-nums">
			{clock(now)} <span class="text-muted-foreground">/ {clock(duration)}</span>
		</span>
		<Button
			size="icon-sm"
			variant={loop ? 'secondary' : 'ghost'}
			aria-label="Loop clip"
			aria-pressed={loop}
			title="Loop clip"
			onclick={() => (loop = !loop)}
		>
			<Repeat />
		</Button>
		<Button
			size="icon-sm"
			variant="ghost"
			aria-label="Center playhead"
			title="Center playhead"
			onclick={center}
		>
			<LocateFixed />
		</Button>
		<div class="w-20">{@render children()}</div>
	</div>
	<div class="overflow-x-auto" bind:this={viewport} bind:clientWidth={width}>
		<div class="relative flex flex-col gap-1 pb-1" bind:this={track} style:width={`${zoom * 100}%`}>
			<div class="relative h-10 overflow-hidden border-b bg-muted/40">
				{#each Array(Math.ceil(duration / spacing)) as _, i}
					<span
						class="absolute bottom-0 h-7 border-l pl-1 font-mono text-[11px] text-muted-foreground"
						style:left={percentage(i * spacing)}
					>
						{clock(i * spacing)}
					</span>
				{/each}
				<div
					class="absolute inset-x-0 bottom-0 h-1.5"
					style:background="repeating-linear-gradient(to right,var(--border) 0 1px,transparent 1px {percentage(
						spacing / 5
					)})"
				></div>
				<input
					class="absolute inset-0 size-full cursor-crosshair opacity-0"
					type="range"
					aria-label="Seek in milliseconds"
					min="0"
					max={duration}
					value={now}
					onpointerdown={pause}
					oninput={(e) => seek(+e.currentTarget.value)}
				/>
			</div>
			{#each rows as row, i}
				<div class={cn('relative bg-muted/50', i === 0 ? 'h-16' : 'h-10')}>
					{#each row as c}
						<div
							class={cn(
								'absolute inset-y-0 min-w-px overflow-hidden rounded-md border border-background',
								!c.id
									? 'bg-muted-foreground/15 text-muted-foreground'
									: c.status === 'exported'
										? 'border-dashed border-muted-foreground bg-secondary'
										: c.status === 'proposed'
											? 'bg-studio-orange/60 text-studio-ink'
											: 'bg-primary text-primary-foreground',
								isSelected(c) && 'ring-2 ring-studio-orange ring-inset'
							)}
							style:left={percentage(c.start)}
							style:width={percentage(c.end - c.start)}
						>
							<button
								class="flex size-full items-center gap-1.5 px-4 text-left text-xs font-medium"
								title={`${label(c)} · ${clock(c.start)} to ${clock(c.end)}`}
								aria-pressed={isSelected(c)}
								onclick={() => pick(c)}
							>
								<Film class="size-3.5 shrink-0" /><span class="truncate">{label(c)}</span>
							</button>
							{#if c.status !== 'exported'}
								{#each ['start', 'end'] as side, j}
									{@const edge = j ? 'end' : 'start'}
									<button
										class={cn(
											'absolute inset-y-0 flex w-3 max-w-[30%] touch-none items-center justify-center hover:bg-background/25',
											j ? 'right-0' : 'left-0'
										)}
										style:cursor="ew-resize"
										{disabled}
										aria-label={`Drag ${side} of ${label(c)}`}
										title={`Drag ${side} or use arrow keys`}
										onpointerdown={(event) => drag(event, c, edge)}
										onkeydown={(e) => {
											if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
											e.preventDefault();
											pick(c);
											change(
												edge,
												c[edge] + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 100 : 1)
											);
										}}
									>
										<span class="h-1/2 w-0.5 rounded-full bg-current opacity-65"></span>
									</button>
								{/each}
							{/if}
						</div>
					{/each}
				</div>
			{/each}
			<div
				class="pointer-events-none absolute inset-y-0 w-0.5 bg-studio-orange"
				style:left={`min(${percentage(now)}, calc(100% - 2px))`}
			>
				<div class="-ml-1 border-x-5 border-t-8 border-x-transparent border-t-studio-orange"></div>
			</div>
		</div>
	</div>
	<div class="flex flex-wrap items-center gap-1 border-t p-2">
		<Button variant="outline" size="sm" disabled={disabled || !slice} onclick={split}>
			<Scissors data-icon="inline-start" />Split
		</Button>
		<span class="ml-auto"></span>
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label="Zoom out"
			disabled={zoom === 1}
			onclick={() => scale(0.5)}
		>
			<ZoomOut />
		</Button>
		<span class="w-10 text-center font-mono text-xs">{zoom}x</span>
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label="Zoom in"
			disabled={zoom === 128}
			onclick={() => scale(2)}
		>
			<ZoomIn />
		</Button>
	</div>
</section>
