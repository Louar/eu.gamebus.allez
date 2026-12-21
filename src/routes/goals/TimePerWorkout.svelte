<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { timeLabel } from './edit-labels.js';

	let { seconds = $bindable(), max = 1800 }: { seconds: number; max?: number } = $props();
</script>

<Field.Field class="gap-2">
	<div class="flex flex-wrap items-baseline justify-between gap-x-2">
		<Field.Title>{getLocale() === 'nl' ? 'Duur per training' : 'Time per workout'}</Field.Title>
		<strong class="text-lg tabular-nums" aria-live="polite">{timeLabel(seconds)}</strong>
	</div>
	<QuickCounter
		inline
		clock="goal"
		presets
		label={m.edit_duration()}
		valueText={timeLabel(seconds)}
		bind:value={seconds}
		{max}
	/>
</Field.Field>
