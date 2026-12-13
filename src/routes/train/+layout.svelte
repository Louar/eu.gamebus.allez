<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
	let { children }: { children: Snippet } = $props();
</script>

<main class="mx-auto flex max-w-302 flex-col gap-5 px-[clamp(1rem,3vw,2rem)] py-4 text-sm sm:py-6">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<a href={resolve('/')} class="flex min-w-0 items-center gap-2 font-bold">
			<Card.Root class="size-8 shrink-0 gap-0 overflow-hidden rounded-md p-0 shadow-none">
				<svg class="size-full" viewBox="0 0 40 40" role="img" aria-label={m.brand()}>
					<rect width="40" height="40" fill="#f3713c" />
					<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
				</svg>
			</Card.Root>
			Allez<span class="font-normal text-muted-foreground">/ Train</span>
		</a>
		<ToggleGroup.Root
			type="single"
			variant="outline"
			size="sm"
			value={page.route.id ?? ''}
			onValueChange={(value: string) => {
				if (value === '/train/classify' || value === '/train/validate') void goto(resolve(value));
			}}
		>
			<ToggleGroup.Item value="/train/classify">Classify</ToggleGroup.Item>
			<ToggleGroup.Item value="/train/validate">Validate</ToggleGroup.Item>
		</ToggleGroup.Root>
	</div>
	{@render children()}
</main>
