<script lang="ts">
	import Demo from './Demo.svelte';
	import type { ExerciseId } from './motion';
	import { name } from './words';

	let { id, tags }: { id: ExerciseId; tags: string[] } = $props();
	let visible = $state(false);

	function observe(node: Element) {
		if (typeof IntersectionObserver === 'undefined') {
			visible = true;
			return;
		}
		const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
		observer.observe(node);
		return () => observer.disconnect();
	}
</script>

<span class="preview w-16 shrink-0" aria-hidden="true" {@attach observe}>
	<Demo exercise={id} paused={!visible} />
</span>
<span class="flex min-w-0 flex-col text-left whitespace-normal">
	<strong>{name(id)}</strong>
	<span class="text-xs text-muted-foreground">{tags.join(' · ')}</span>
</span>

<style>
	.preview :global(.docked .poses) {
		height: 3.5rem;
	}
</style>
