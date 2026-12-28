<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import ListFilter from '@lucide/svelte/icons/list-filter';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import ExerciseOptions from './ExerciseOptions.svelte';
	import ExercisePreview from './ExercisePreview.svelte';
	import {
		filteredExercises,
		groups,
		members,
		type ExerciseFilter,
		type Group
	} from './exercise-categories';
	import { exercises, type ExerciseId } from './motion';
	import { groupName, name } from './words';

	let {
		label,
		value,
		random,
		filter,
		onchange,
		onrandom,
		onfilter
	}: {
		label: string;
		value: ExerciseId;
		random?: Group;
		filter?: ExerciseFilter;
		onchange: (id: ExerciseId) => void;
		onrandom: (group: Group) => void;
		onfilter: (filter: ExerciseFilter) => void;
	} = $props();

	const valueId = $props.id();
	let open = $state(false);
	let expanded = $state(false);
	let query = $state('');
	let draft = $state.raw<ExerciseFilter>({});
	const active = $derived(
		!!(
			(draft.intensity && draft.intensity !== 'random') ||
			draft.standing ||
			draft.quiet ||
			draft.easy ||
			draft.wall ||
			draft.chair ||
			draft.excludedGroups?.length ||
			draft.excludedExercises?.length
		)
	);
	const normalize = (text: string) =>
		text
			.trim()
			.toLowerCase()
			.replace(/[-\s]+/g, ' ');
	const search = $derived(normalize(query));
	const visible = $derived(
		(active ? filteredExercises(draft) : exercises)
			.map((id) => ({
				id,
				tags: groups.filter((group) => members[group].includes(id)).map(groupName)
			}))
			.filter(({ id, tags }) => normalize([name(id), ...tags].join(' ')).includes(search))
	);
	const presets = $derived(
		active
			? []
			: groups.filter((group) =>
					normalize(`${m.picker_random()} ${groupName(group)}`).includes(search)
				)
	);
	function reset() {
		draft = { intensity: 'random' };
		query = '';
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(next) => {
		if (next) {
			expanded = false;
			query = '';
			draft = { intensity: 'random', ...filter };
		}
	}}
>
	<Dialog.Trigger>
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
				{#if filter || random}<Shuffle data-icon="inline-start" />{/if}
				<span id={valueId} class="truncate">
					{filter ? m.picker_custom_random() : random ? groupName(random) : name(value)}
				</span>
				<ChevronDown data-icon="inline-end" />
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="flex h-[min(90dvh,48rem)] flex-col gap-2 overflow-hidden p-3 sm:max-w-lg [&>[data-slot=dialog-close]]:top-2 [&>[data-slot=dialog-close]]:right-2"
	>
		<Dialog.Header class="shrink-0 px-1 py-1 pr-9 text-left">
			<Dialog.Title>{label}</Dialog.Title>
			<Dialog.Description class="sr-only" role="status">
				{m.picker_matches({ count: visible.length })}
			</Dialog.Description>
		</Dialog.Header>
		<Collapsible.Root bind:open={expanded} class="shrink-0">
			<div class="flex items-center gap-2">
				<Collapsible.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="secondary" class="group min-h-11 flex-1">
							<ListFilter data-icon="inline-start" />{m.planner_filters()}
							<ChevronDown
								data-icon="inline-end"
								class="ml-auto transition-transform group-aria-expanded:rotate-180"
							/>
						</Button>
					{/snippet}
				</Collapsible.Trigger>
				{#if active}<Button variant="ghost" onclick={reset}>{m.reset_preferences()}</Button>{/if}
			</div>
			<Collapsible.Content class="pt-2">
				<Card.Root size="sm" class="max-h-[min(35dvh,19rem)] overflow-y-auto overscroll-contain">
					<Card.Content>
						<ExerciseOptions
							inline
							choices={draft}
							onfilter={(patch: ExerciseFilter) => (draft = { ...draft, ...patch })}
						/>
					</Card.Content>
				</Card.Root>
			</Collapsible.Content>
		</Collapsible.Root>
		<Command.Root
			label={m.picker_search()}
			shouldFilter={false}
			disableInitialScroll
			loop
			class="min-h-0 flex-1 border"
		>
			<Command.Input
				placeholder={m.picker_search()}
				aria-label={m.picker_search()}
				bind:value={query}
			/>
			{#key draft}
				<Command.List class="max-h-none flex-1 overscroll-contain" aria-label={label}>
					{#if active && visible.length}
						<Command.Group>
							<Command.Item
								value="filtered"
								class="mb-2 min-h-11 gap-3 rounded-xl border p-2"
								onSelect={() => {
									const ids = new Set(visible.map((item) => item.id));
									onfilter(
										search
											? { ...draft, excludedExercises: exercises.filter((id) => !ids.has(id)) }
											: draft
									);
									open = false;
								}}
							>
								<Shuffle />{m.picker_random()}<span class="ml-auto text-muted-foreground">
									{m.picker_matches({ count: visible.length })}
								</span>
							</Command.Item>
						</Command.Group>
					{/if}
					<Command.Group>
						{#each visible as { id, tags } (id)}
							<Command.Item
								value={id}
								data-exercise={id}
								data-checked={!filter && !random && value === id}
								class="mb-2 gap-3 rounded-xl border p-2"
								onSelect={() => {
									onchange(id);
									open = false;
								}}
							>
								<ExercisePreview {id} eyebrow={tags.join(' · ')} />
							</Command.Item>
						{/each}
					</Command.Group>
					{#if presets.length}
						<Command.Group heading={m.picker_random()}>
							{#each presets as group (group)}
								<Command.Item
									value={`random:${group}`}
									data-checked={random === group}
									class="min-h-11"
									onSelect={() => {
										onrandom(group);
										open = false;
									}}
								>
									<Shuffle />{m.picker_random()} · {groupName(group)}
								</Command.Item>
							{/each}
						</Command.Group>
					{:else if !visible.length}<Command.Empty forceMount>
							{m.picker_empty()}
						</Command.Empty>{/if}
				</Command.List>
			{/key}
		</Command.Root>
	</Dialog.Content>
</Dialog.Root>
