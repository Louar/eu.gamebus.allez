<script lang="ts">
	// Adapted from ieedan/shadcn-svelte-extras Tags Input for an in-dialog listbox.
	import { X } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		id,
		value = $bindable([]),
		suggestions,
		restrictToSuggestions,
		placeholder,
		removeLabel,
		invalidLabel
	}: {
		id: string;
		value: string[];
		suggestions: string[];
		restrictToSuggestions: boolean;
		placeholder: string;
		removeLabel: (tag: string) => string;
		invalidLabel: string;
	} = $props();
	const listboxId = $props.id();
	let query = $state('');
	let focused = $state(false);
	const matches = $derived(
		suggestions.filter(
			(s) => !value.includes(s) && s.toLowerCase().includes(query.trim().toLowerCase())
		)
	);
	let active = $derived(matches.length ? 0 : -1);
	const open = $derived(focused && active >= 0);
	const invalid = $derived(restrictToSuggestions && !!query.trim() && !matches.length);

	async function reveal() {
		await tick();
		if (open)
			document.getElementById(`${listboxId}-${active}`)?.scrollIntoView({ block: 'nearest' });
	}
	function select(tag: string) {
		if (!tag || value.includes(tag) || (restrictToSuggestions && !suggestions.includes(tag)))
			return;
		value = [...value, tag];
		query = '';
		document.getElementById(id)?.focus();
		void reveal();
	}
	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			select(matches[active] ?? query.trim());
		} else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
			void reveal();
		} else if (event.key === 'Escape' && open) {
			event.preventDefault();
			event.stopPropagation();
			document.getElementById(id)?.blur();
		} else if (event.key === 'Backspace' && !query && value.length) {
			value = value.slice(0, -1);
			void reveal();
		}
	}
</script>

<div
	class="flex flex-wrap gap-1 rounded-lg border border-input bg-background p-2 focus-within:ring-2 focus-within:ring-ring"
>
	{#each value as tag (tag)}
		<Button
			type="button"
			variant="secondary"
			size="sm"
			class="h-auto min-h-9 max-w-full whitespace-normal"
			aria-label={removeLabel(tag)}
			onclick={() => {
				value = value.filter((t) => t !== tag);
				document.getElementById(id)?.focus();
				void reveal();
			}}
		>
			{tag}<X data-icon="inline-end" />
		</Button>
	{/each}
	<input
		{id}
		role="combobox"
		autocomplete="off"
		aria-autocomplete="list"
		aria-expanded={open}
		aria-controls={listboxId}
		aria-activedescendant={open ? `${listboxId}-${active}` : undefined}
		aria-invalid={invalid}
		{placeholder}
		bind:value={query}
		onkeydown={keydown}
		onfocus={() => {
			focused = true;
			void reveal();
		}}
		oninput={reveal}
		onblur={() => {
			focused = false;
			query = '';
		}}
		class="min-h-11 w-full min-w-0 px-1 text-base outline-none md:text-sm"
	/>
	{#if invalid}<span role="status" class="text-sm text-muted-foreground">{invalidLabel}</span>{/if}
	<div
		id={listboxId}
		role="listbox"
		aria-label={placeholder}
		hidden={!open}
		class="max-h-40 w-full overflow-y-auto overscroll-contain"
	>
		{#each matches as match, i (match)}
			<button
				type="button"
				role="option"
				tabindex="-1"
				id="{listboxId}-{i}"
				aria-selected={i === active}
				class="min-h-11 w-full rounded-md px-2 text-left hover:bg-muted aria-selected:bg-accent"
				onmousedown={(e) => e.preventDefault()}
				onclick={() => select(match)}
			>
				{match}
			</button>
		{/each}
	</div>
</div>
