<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	let { children } = $props();
</script>

<main class="training mx-auto flex max-w-302 flex-col gap-5 px-[clamp(1rem,3vw,2rem)] py-5 text-sm">
	<nav class="flex flex-wrap items-center gap-2">
		<a class="mr-auto font-bold" href={resolve('/')}>Allez / Train</a>
		{#each ['/train/classify', '/train/validate'] as route}
			<Button
				size="sm"
				href={resolve(route as '/train/classify' | '/train/validate')}
				variant={page.route.id === route ? 'default' : 'outline'}
			>
				{route.endsWith('classify') ? 'Classify' : 'Validate'}
			</Button>
		{/each}
	</nav>
	{@render children()}
	<p class="text-xs text-muted-foreground">Local processing only. Videos stay on this device.</p>
</main>

<style>
	:global(.training label:not(:has(input[type='checkbox'], input[type='radio']))) {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		font-weight: 500;
		min-width: 0;
	}
	:global(.training :is(select, input[type='text'], input[type='number'])) {
		width: 100%;
		min-width: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background-color: var(--background);
		font-size: 0.875rem;
		padding-block: 0.45rem;
	}
	:global(.training progress) {
		width: 100%;
		accent-color: var(--studio-orange, #f3713c);
	}
</style>
