<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Popover } from 'bits-ui';
	import * as m from '#lib/paraglide/messages.js';
	import { groups as categories, members, metadata, type Group } from './exercise-categories';
	import Shuffle from '@lucide/svelte/icons/shuffle';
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

<Popover.Root
	bind:open
	onOpenChange={(next) => {
		if (next) query = '';
	}}
>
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
			<Command.Root label={m.picker_search()} shouldFilter={false} loop>
				<Command.Input placeholder={m.picker_search()} bind:value={query} />
				<Command.List
					class="max-h-[min(22rem,50dvh,calc(var(--bits-popover-content-available-height)-3.5rem))]"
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
									{name(id)}<small class="ml-auto text-muted-foreground">
										{metadata(id).equipment === 'chair'
											? m.picker_chair()
											: groupName(members.floor.includes(id) ? 'floor' : 'standing')}
									</small>
								</Command.Item>
							{/each}
						</Command.Group>
					{/each}
					{#if !groups.length && !randomGroups.length}<Command.Empty forceMount>
							<span role="status">{m.picker_empty()}</span>
						</Command.Empty>{/if}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
