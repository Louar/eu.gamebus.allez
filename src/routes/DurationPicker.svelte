<script lang="ts">
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { ChevronDown } from '@lucide/svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import TimePerWorkout from './goals/TimePerWorkout.svelte';

	let {
		total,
		lengthLabel,
		apply
	}: { total: number; lengthLabel: string; apply: (seconds: number) => void } = $props();
	let open = $state(false);
	let seconds = $state(120);
	let trigger = $state<HTMLButtonElement | null>(null);
	const compact = new MediaQuery('max-height: 660px');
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
	{#if open}
		<Popover.Portal>
			<div
				aria-hidden="true"
				class="fixed inset-0 bg-black/10 backdrop-blur-xs"
				data-testid="duration-backdrop"
			>
				<span data-duration-anchor class="absolute inset-x-0 top-[5dvh]"></span>
			</div>
		</Popover.Portal>
	{/if}
	<Popover.Content
		customAnchor={compact.current ? '[data-duration-anchor]' : undefined}
		aria-label={m.dashboard_time_per_workout()}
		class="max-h-[90dvh] w-[min(94vw,25rem)] overflow-auto rounded-2xl [@media(max-height:500px)]:gap-1 [@media(max-height:500px)]:p-2"
		onCloseAutoFocus={(event: Event) => {
			event.preventDefault();
			trigger?.focus({ preventScroll: true });
		}}
	>
		<TimePerWorkout compact bind:seconds max={Math.max(1800, total)} />
		<Button
			variant="default"
			class="min-h-11"
			onclick={() => {
				apply(seconds);
				open = false;
			}}
		>
			{m.home_apply()}
		</Button>
	</Popover.Content>
</Popover.Root>
