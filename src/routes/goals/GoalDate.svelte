<script lang="ts">
	import { parseDate, type DateValue } from '@internationalized/date';
	import { CalendarDays, ChevronDown } from '@lucide/svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { date } from './edit-labels';
	let {
		label,
		value = $bindable(),
		min,
		invalid
	}: { label: string; value: string; min?: string; invalid: boolean } = $props();
	let open = $state(false);
	const id = $props.id();
	const selected = $derived(value ? parseDate(value) : undefined);
	const minimum = $derived(parseDate(min || '1900-01-01'));
	function choose(day?: DateValue) {
		if (day || min) value = day?.toString() ?? '';
		open = false;
	}
</script>

<Field.Field orientation="horizontal" class="gap-2" data-invalid={invalid || undefined}>
	<Field.Label for={id}>{label}</Field.Label>
	<Popover.Root bind:open>
		<Popover.Trigger {id}>
			{#snippet child({ props })}
				<Button
					{...props}
					type="button"
					variant="outline"
					aria-invalid={invalid}
					class="ml-auto h-auto min-h-11 w-44 min-w-0 justify-start whitespace-normal"
				>
					<CalendarDays data-icon="inline-start" />{value
						? date(value)
						: m.edit_open_end()}<ChevronDown class="ml-auto" data-icon="inline-end" />
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content
			class="max-h-[var(--bits-popover-content-available-height)] w-auto gap-0 overflow-y-auto p-0"
			align={min ? 'end' : 'start'}
			collisionPadding={8}
		>
			<Calendar
				type="single"
				locale={getLocale()}
				weekStartsOn={1}
				initialFocus
				captionLayout="dropdown"
				value={selected}
				minValue={minimum}
				placeholder={invalid || !selected ? minimum : selected}
				preventDeselect
				onValueChange={choose}
			/>
			{#if min && value}<div class="border-t p-2">
					<Button variant="ghost" type="button" class="w-full" onclick={() => choose()}>
						{m.edit_clear()}
					</Button>
				</div>{/if}
		</Popover.Content>
	</Popover.Root>
</Field.Field>
