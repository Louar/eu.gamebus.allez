<script lang="ts">
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { ChevronDown } from '@lucide/svelte';
	import TimePerWorkout from './goals/TimePerWorkout.svelte';

	let {
		total,
		lengthLabel,
		apply
	}: { total: number; lengthLabel: string; apply: (seconds: number) => void } = $props();
	let open = $state(false);
	let seconds = $state(120);
	let trigger = $state<HTMLButtonElement | null>(null);
	const nl = getLocale() === 'nl';
</script>

<Popover.Root
	bind:open
	onOpenChange={(visible) => {
		if (visible) seconds = total;
	}}
>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				bind:ref={trigger}
				variant="outline"
				class="mb-3 min-h-12 border-2 px-4 text-xl"
			>
				{lengthLabel}<ChevronDown data-icon="inline-end" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		aria-label={nl ? 'Tijd per training' : 'Time per workout'}
		class="max-h-[80dvh] w-[min(94vw,25rem)] overflow-auto rounded-2xl"
		onCloseAutoFocus={(event: Event) => {
			event.preventDefault();
			trigger?.focus({ preventScroll: true });
		}}
	>
		<TimePerWorkout bind:seconds />
		<Button
			class="start-workout min-h-11"
			onclick={() => {
				apply(seconds);
				open = false;
			}}
		>
			{nl ? 'Toepassen' : 'Apply'}
		</Button>
	</Popover.Content>
</Popover.Root>
