<script lang="ts">
	import type { Annotation } from './clips';
	let {
		clips,
		draft = $bindable(),
		duration,
		now,
		seek,
		select
	}: {
		clips: Annotation[];
		draft: Annotation;
		duration: number;
		now: number;
		seek: (ms: number) => void;
		select: (clip: Annotation) => void;
	} = $props();
	let zoom = $state(1);
	let viewport: HTMLDivElement;
	const percentage = (ms: number) => `${(100 * ms) / duration}%`;
	const colors = {
		verified: 'bg-primary text-primary-foreground',
		proposed: 'bg-studio-orange text-studio-ink',
		exported: 'border border-dashed bg-muted text-muted-foreground'
	};
	const lanes = $derived.by(() => {
		const rows: Annotation[][] = [];
		for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
			const row = rows.find((items) => items[items.length - 1].end <= clip.start);
			if (row) row.push(clip);
			else rows.push([clip]);
		}
		return rows;
	});
	function reveal() {
		viewport.scrollLeft = (viewport.scrollWidth * now) / duration - viewport.clientWidth / 2;
	}
</script>

<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
	<strong class="font-mono">{now} / {duration} ms</strong>
	<label>
		Zoom {zoom}x<input
			type="range"
			min="1"
			max="100"
			bind:value={zoom}
			oninput={() => requestAnimationFrame(reveal)}
		/>
	</label>
	<button class="underline" onclick={reveal}>Center playhead</button>
</div>
<div class="overflow-x-auto rounded-lg border p-2" bind:this={viewport}>
	<div class="relative flex flex-col gap-1" style:width={`${zoom * 100}%`}>
		<input
			class="w-full"
			aria-label="Seek in milliseconds"
			type="range"
			min="0"
			max={duration}
			value={now}
			oninput={(e) => seek(+e.currentTarget.value)}
		/>
		{#each lanes as row}
			<div class="relative h-7 bg-secondary">
				{#each row as clip}
					<button
						title={`${clip.status} ${clip.exercise} ${clip.start} to ${clip.end} ms`}
						class="absolute h-full min-w-px truncate rounded text-xs {colors[clip.status]}"
						class:ring-2={clip.id === draft.id}
						style:left={percentage(clip.start)}
						style:width={percentage(clip.end - clip.start)}
						onclick={() => select(clip)}
					>
						{clip.status} · {clip.exercise}
					</button>
				{/each}
			</div>
		{/each}
		<div class="relative h-11 bg-muted">
			<div
				class="absolute inset-y-0 bg-studio-orange/30"
				style:left={percentage(draft.start)}
				style:width={percentage(Math.max(0, draft.end - draft.start))}
			></div>
			{#each ['start', 'end'] as key, i}
				<input
					class="marker absolute w-full"
					style:top={`${i * 22}px`}
					aria-label={`Drag ${key}`}
					type="range"
					max={duration}
					min="0"
					value={i ? draft.end : draft.start}
					oninput={(e) => {
						const ms = +e.currentTarget.value;
						if (i) draft.end = ms;
						else draft.start = ms;
						seek(ms);
					}}
				/>
			{/each}
		</div>
		<div
			class="pointer-events-none absolute inset-y-0 w-px bg-studio-rust"
			style:left={percentage(now)}
		></div>
	</div>
</div>

<style>
	input {
		accent-color: var(--primary);
		cursor: pointer;
		margin: 0;
	}
	.marker {
		appearance: none;
		background: transparent;
		height: 22px;
		cursor: ew-resize;
	}
	.marker::-webkit-slider-thumb {
		appearance: none;
		width: 12px;
		height: 22px;
		background: var(--primary);
		border-radius: 3px;
	}
	.marker::-moz-range-thumb {
		width: 12px;
		height: 22px;
		background: var(--primary);
		border-radius: 3px;
	}
</style>
