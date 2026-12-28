<script lang="ts">
	import * as Command from '#lib/components/ui/command/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { groups as categories, members, type Group } from './exercise-categories';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import type { ExerciseId } from './motion';
	import { name, groupName } from './words';

	let {
		open = $bindable(),
		label,
		value,
		onchange,
		random,
		onrandom
	}: {
		open: boolean;
		label: string;
		value?: ExerciseId;
		onchange: (id: ExerciseId) => void;
		random?: Group;
		onrandom?: (group: Group) => void;
	} = $props();
	let query = $state('');
	const normalize = (s: string) =>
		s
			.trim()
			.toLowerCase()
			.replace(/[-\s]+/g, ' ');
	const groups = $derived.by(() => {
		const search = normalize(query);
		return categories
			.map((key) => ({
				key,
				heading: groupName(key),
				exercises: members[key].filter(
					(id) => normalize(groupName(key)).includes(search) || normalize(name(id)).includes(search)
				)
			}))
			.filter((group) => group.exercises.length);
	});
	const randomGroups = $derived(
		onrandom
			? categories.filter((key) =>
					normalize(`${m.picker_random()} ${groupName(key)}`).includes(normalize(query))
				)
			: []
	);
</script>

<Command.Root label={m.picker_search()} shouldFilter={false} disableInitialScroll loop>
	<Command.Input placeholder={m.picker_search()} bind:value={query} />
	<Command.List
		class="max-h-[min(22rem,50dvh,calc(var(--bits-popover-content-available-height,100dvh)-3.5rem))]"
		aria-label={label}
	>
		{#if randomGroups.length}
			<Command.Group heading={m.picker_random()}>
				{#each randomGroups as key (key)}
					<Command.Item
						value={`random:${key}`}
						data-checked={random === key}
						onSelect={() => {
							onrandom?.(key);
							open = false;
						}}
					>
						<Shuffle />{m.picker_random()} · {groupName(key)}
					</Command.Item>
				{/each}
			</Command.Group>
		{/if}
		{#each groups as group (group.key)}
			<Command.Group heading={group.heading}>
				{#each group.exercises as id (id)}
					<Command.Item
						value={`${group.heading}:${id}`}
						data-exercise={id}
						data-checked={!random && value === id}
						aria-current={!random && value === id ? 'true' : undefined}
						onSelect={() => {
							onchange(id);
							open = false;
						}}
					>
						{name(id)}
					</Command.Item>
				{/each}
			</Command.Group>
		{/each}
		{#if !groups.length && !randomGroups.length}<Command.Empty forceMount>
				<span role="status">{m.picker_empty()}</span>
			</Command.Empty>{/if}
	</Command.List>
</Command.Root>
