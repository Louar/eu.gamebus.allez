<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import TagsInput from '#lib/components/ui/tags-input/TagsInput.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { exercises, type ExerciseId } from './motion.ts';
	import {
		filteredExercises,
		intensities,
		members,
		muscleGroups,
		type ExerciseFilter
	} from './exercise-categories.ts';
	import { groupName, intensityName, name } from './words.js';

	let {
		choices,
		included = [],
		onfilter,
		onincluded,
		addAll,
		children,
		inline = false
	}: {
		choices: ExerciseFilter;
		included?: ExerciseId[];
		onfilter: (patch: ExerciseFilter) => void;
		onincluded?: (tags: string[], selectable: ExerciseId[]) => void;
		addAll?: (selectable: ExerciseId[]) => void;
		children?: Snippet;
		inline?: boolean;
	} = $props();
	const filters = [
		['standing', m.home_standing()],
		['quiet', m.home_quiet()],
		['easy', m.home_easy()]
	] as const;
	const equipment = [
		['wall', m.home_wall_available()],
		['chair', m.home_chair_available()]
	] as const;
	const compatible = $derived(
		filteredExercises({ ...choices, excludedExercises: [], excludedGroups: [] })
	);
	const selectable = $derived(filteredExercises({ ...choices, excludedExercises: [] }));
</script>

{#snippet switches(items: typeof filters | typeof equipment, prefix: string)}
	{#each items as [key, label] (key)}
		<Field.Field orientation="horizontal">
			<Field.Label for="{prefix}-{key}" class="min-h-11 flex-1 cursor-pointer">{label}</Field.Label>
			<Switch
				id="{prefix}-{key}"
				checked={!!choices[key]}
				onCheckedChange={(value: boolean) => onfilter({ [key]: value })}
			/>
		</Field.Field>
	{/each}
{/snippet}

{#snippet selection()}
	<Field.Field>
		<div class="flex items-center justify-between gap-2">
			<Field.Label for="included-exercises">{m.home_included_exercises()}</Field.Label>
			<Button
				variant="outline"
				size="sm"
				onclick={() => addAll?.(selectable)}
				disabled={selectable.every((id) => included.includes(id))}
			>
				{m.home_add_all()}
			</Button>
		</div>
		<TagsInput
			id="included-exercises"
			restrictToSuggestions
			suggestions={exercises.map(name)}
			disabledSuggestions={exercises.filter((id) => !selectable.includes(id)).map(name)}
			placeholder={m.setup_add()}
			removeLabel={(exercise: string) => m.home_remove({ exercise })}
			invalidLabel={m.home_no_match()}
			bind:value={() => included.map(name), (tags: string[]) => onincluded?.(tags, selectable)}
		/>
	</Field.Field>
{/snippet}

{#snippet primary()}
	<Field.Set class="gap-2">
		<Field.Legend>{m.home_intensity()}</Field.Legend>
		<ToggleGroup.Root
			type="single"
			variant="outline"
			class="w-full flex-wrap"
			aria-label={m.home_intensity()}
			value={choices.intensity}
			onValueChange={(value: string) => {
				const intensity = intensities.find((level) => level === value);
				if (intensity) onfilter({ intensity });
			}}
		>
			{#each intensities as level (level)}
				<ToggleGroup.Item value={level} class="min-h-11 flex-1 px-2">
					{intensityName[level]()}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	</Field.Set>
	<Field.Set class="gap-0">
		<Field.Legend class="sr-only">{m.home_preferences()}</Field.Legend>
		{@render switches(filters, 'filter')}
	</Field.Set>
{/snippet}
{#snippet extra()}
	{@render switches(equipment, 'equipment')}
	{#if !inline}{@render children?.()}{/if}
	{@render groups()}
{/snippet}
{#if inline}
	<Field.Group class="gap-3">
		{@render primary()}
		{@render extra()}
	</Field.Group>
{:else}
	{@render primary()}
	<Collapsible.Root>
		<Collapsible.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="secondary"
					class="group h-auto min-h-11 w-full justify-between whitespace-normal"
				>
					{m.dashboard_options()}<ChevronDown
						data-icon="inline-end"
						class="transition-transform group-aria-expanded:rotate-180"
					/>
				</Button>
			{/snippet}
		</Collapsible.Trigger>
		<Collapsible.Content>
			<Field.Group class="gap-4 pt-4">
				{@render extra()}
				{@render selection()}
			</Field.Group>
		</Collapsible.Content>
	</Collapsible.Root>
{/if}
{#snippet groups()}
	<Field.Set class="gap-0">
		<Field.Legend>{m.home_included_groups()}</Field.Legend>
		{#each muscleGroups as group (group)}
			{@const available = members[group].some((id) => compatible.includes(id))}
			{@const excluded = choices.excludedGroups ?? []}
			<Field.Field orientation="horizontal">
				<Field.Label for="group-{group}" class="min-h-11 flex-1 cursor-pointer">
					{groupName(group)}
				</Field.Label>
				<Switch
					id="group-{group}"
					disabled={!available}
					checked={available && !excluded.includes(group)}
					onCheckedChange={(checked: boolean) =>
						onfilter({
							excludedGroups: checked ? excluded.filter((id) => id !== group) : [...excluded, group]
						})}
				/>
			</Field.Field>
		{/each}
	</Field.Set>
{/snippet}
