<script lang="ts">
	import Demo from './Demo.svelte';
	import type { ExerciseId } from './motion';
	import { name } from './words';
	let { id, eyebrow }: { id: ExerciseId; eyebrow: string } = $props();
</script>

<div class="preview w-20 shrink-0" aria-hidden="true"><Demo exercise={id} /></div>
<span class="flex min-w-0 flex-col gap-1 text-left whitespace-normal">
	<span class="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</span>
	<span class="text-base font-semibold">{name(id)}</span>
</span>

<style>
	.preview :global(.docked .poses) {
		height: 4rem;
	}
</style>
