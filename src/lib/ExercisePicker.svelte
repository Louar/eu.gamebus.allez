<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Popover } from 'bits-ui';
	import ExercisePickerList from './ExercisePickerList.svelte';
	import type { Group } from './exercise-categories';
	import type { ExerciseId } from './motion';
	import { name, groupName } from './words';

	let {
		label,
		value,
		onchange,
		random,
		onrandom
	}: {
		label: string;
		value: ExerciseId;
		onchange: (id: ExerciseId) => void;
		random?: Group;
		onrandom?: (group: Group) => void;
	} = $props();
	const valueId = $props.id();
	let open = $state(false);
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="outline"
				class="exercise-picker w-full min-w-0 justify-between"
				aria-label={label}
				aria-describedby={valueId}
				data-exercise={value}
			>
				{#if random}<Shuffle data-icon="inline-start" />{/if}<span id={valueId} class="truncate">
					{random ? groupName(random) : name(value)}
				</span><ChevronDown data-icon="inline-end" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			align="start"
			sideOffset={4}
			collisionPadding={8}
			aria-label={label}
			class="w-[max(16rem,var(--bits-popover-anchor-width))] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border bg-popover shadow-md"
		>
			<ExercisePickerList bind:open {label} {value} {random} {onchange} {onrandom} />
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
