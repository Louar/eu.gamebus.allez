<script lang="ts">
	import { Search } from '@lucide/svelte';
	import { tick, type Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import Demo from './Demo.svelte';
	import { groups, members } from './exercise-categories';
	import type { ExerciseId } from './motion';
	import type { rankedReplacements } from './today';
	import { groupName, name } from './words';

	let {
		player = false,
		choices,
		nl,
		replace,
		cancel,
		cancelLabel,
		relief,
		reason,
		children
	}: {
		player?: boolean;
		choices: ReturnType<typeof rankedReplacements>;
		nl: boolean;
		replace: (id: ExerciseId) => void;
		cancel: () => void;
		cancelLabel: string;
		relief?: Snippet;
		reason?: (id: ExerciseId, nl: boolean) => string;
		children?: Snippet;
	} = $props();

	let expanded = $state(false);
	let sheet = $state<HTMLDivElement | null>(null);
	let group = $state('all');
	let search = $state<HTMLInputElement | null>(null);
	const all = $derived([...choices.suggestions.map(({ id }) => id), ...choices.more]);
	const filters = $derived([
		{ value: 'all', label: nl ? 'Alle groepen' : 'All groups' },
		...groups
			.filter((g) => all.some((id) => members[g].includes(id)))
			.map((value) => ({ value, label: groupName(value) }))
	]);
	const selected = $derived(groups.find((g) => g === group));
	const visible = $derived(selected ? all.filter((id) => members[selected].includes(id)) : all);
	const labels = $derived({
		easier: nl ? 'Makkelijker alternatief' : 'Easier alternative',
		standing: nl ? 'Staand alternatief' : 'Standing alternative',
		different: nl ? 'Ander alternatief' : 'Different alternative'
	});
	const searchLabel = $derived(nl ? 'Oefeningen zoeken' : 'Search exercises');

	async function expand() {
		const height = sheet?.offsetHeight;
		expanded = true;
		await tick();
		if (height && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
			sheet?.animate([{ height: `${height}px` }, { height: '100dvh' }], {
				duration: 360,
				easing: 'cubic-bezier(.22, 1, .36, 1)'
			});
		}
		search?.focus({ preventScroll: true });
	}
</script>

{#snippet preview(id: ExerciseId, eyebrow: string)}
	<div class="preview w-20 shrink-0" aria-hidden="true"><Demo exercise={id} /></div>
	<span class="flex min-w-0 flex-col gap-1 text-left whitespace-normal">
		<span class="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</span>
		<span class="text-base font-semibold">{name(id)}</span>
	</span>
{/snippet}

<Dialog.Root
	open
	onOpenChange={(open) => {
		if (!open) cancel();
	}}
>
	<Dialog.Content
		data-testid="current-exercise"
		data-player-sheet={player || undefined}
		showCloseButton={false}
		bind:ref={sheet}
		class="top-auto bottom-0 flex max-h-dvh max-w-full translate-y-0 flex-col gap-3 overflow-hidden rounded-b-none p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
		style={expanded ? 'height: 100dvh' : undefined}
	>
		<Dialog.Header><Dialog.Title>{m.player_better()}</Dialog.Title></Dialog.Header>
		{#if expanded}
			<Select.Root type="single" items={filters} bind:value={group}>
				<Select.Trigger
					aria-label={nl ? 'Tag of spiergroep' : 'Tag or muscle group'}
					class="min-h-11 w-full"
				>
					<Select.Value />
				</Select.Trigger>
				<Select.Content>
					<Select.Group>
						{#each filters as { value, label } (value)}
							<Select.Item {value} {label}>{label}</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
			<Command.Root class="min-h-0 flex-1 border">
				<Command.Input bind:ref={search} aria-label={searchLabel} placeholder={searchLabel} />
				<Command.List class="max-h-none flex-1 overscroll-contain">
					<Command.Empty>{nl ? 'Geen passende oefeningen' : 'No matching exercises'}</Command.Empty>
					<Command.Group>
						{#each visible as id (id)}
							{@const tags = groups.filter((g) => members[g].includes(id)).map(groupName)}
							<Command.Item
								value={name(id)}
								keywords={tags}
								onSelect={() => replace(id)}
								class="mb-2 gap-3 rounded-xl border p-2"
							>
								{@render preview(id, tags.join(' · '))}
							</Command.Item>
						{/each}
					</Command.Group>
				</Command.List>
			</Command.Root>
		{:else}
			<div class="flex min-h-0 flex-col gap-2 overflow-y-auto p-1">
				{@render relief?.()}
				{#each choices.suggestions as { id, kind } (id)}
					<Button
						variant="outline"
						class="h-auto w-full shrink-0 justify-start gap-3 rounded-xl p-2"
						onclick={() => replace(id)}
					>
						{@render preview(id, reason?.(id, nl) ?? labels[kind])}
					</Button>
				{:else}
					<p>
						{nl
							? 'Geen alternatief binnen je voorkeuren.'
							: 'No alternative matches your preferences.'}
					</p>
				{/each}
				{#if choices.more.length}
					<Button class="min-h-11 shrink-0" onclick={expand}>
						<Search data-icon="inline-start" />{nl
							? 'Kies uit alle oefeningen'
							: 'Choose from all exercises'}
					</Button>
				{/if}
				{@render children?.()}
			</div>
		{/if}
		<Dialog.Footer class="shrink-0 border-t pt-2">
			<Button variant="ghost" class="h-auto min-h-11 w-full whitespace-normal" onclick={cancel}>
				{cancelLabel}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<style>
	@media (min-width: 630px) and (height > 570px) {
		:global([data-player-sheet]) {
			top: 50%;
			bottom: auto;
			translate: -50% -50%;
			max-width: 32rem;
			max-height: min(90dvh, 52rem);
			border-radius: 1.25rem;
		}
	}
	@media (orientation: landscape) and (height <= 570px) {
		:global([data-player-sheet]) {
			max-width: min(95vw, 48rem);
			gap: 0.4rem;
			padding-block: 0.5rem;
		}
		:global([data-player-sheet] > .overflow-y-auto) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	.preview :global(.docked .poses) {
		height: 4rem;
	}
</style>
