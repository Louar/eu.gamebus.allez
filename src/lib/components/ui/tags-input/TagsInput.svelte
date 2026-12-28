<script lang="ts">
	// Adapted from ieedan/shadcn-svelte-extras Tags Input for an in-dialog listbox.
	import { Check, X } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';

	let {
		id,
		value = $bindable([]),
		suggestions,
		disabledSuggestions = [],
		restrictToSuggestions,
		placeholder,
		removeLabel,
		invalidLabel
	}: {
		id: string;
		value: string[];
		suggestions: string[];
		disabledSuggestions?: string[];
		restrictToSuggestions: boolean;
		placeholder: string;
		removeLabel: (tag: string) => string;
		invalidLabel: string;
	} = $props();
	const listboxId = $props.id();
	let query = $state('');
	let focused = $state(false);
	const matches = $derived(
		suggestions.filter((s) => s.toLowerCase().includes(query.trim().toLowerCase()))
	);
	const enabled = $derived(matches.filter((s) => !disabledSuggestions.includes(s)));
	let cursor = $derived(enabled.length ? 0 : -1);
	const active = $derived(matches.indexOf(enabled[cursor]));
	const open = $derived(focused && matches.length > 0);
	const invalid = $derived(restrictToSuggestions && !!query.trim() && !matches.length);

	function alignWithKeyboard(input: HTMLInputElement) {
		const viewport = window.visualViewport;
		const editor = input.closest<HTMLElement>('.editor');
		if (!viewport || !editor) return;

		const align = () => {
			// iOS pans the visual viewport as well as scrolling the focused field.
			if (viewport.scale !== 1 || innerHeight - viewport.height < 120) return;
			const keyboard = viewport.offsetTop + viewport.height;
			const target = Math.min(keyboard, editor.getBoundingClientRect().bottom) - 8;
			editor.scrollTop += input.getBoundingClientRect().bottom - target;
		};
		const observer = new ResizeObserver(align);
		observer.observe(input.parentElement!);
		viewport.addEventListener('resize', align);
		viewport.addEventListener('scroll', align);
		return () => {
			observer.disconnect();
			viewport.removeEventListener('resize', align);
			viewport.removeEventListener('scroll', align);
		};
	}

	function floatList(list: HTMLElement) {
		if (!open) return;
		const input = document.getElementById(id)!;
		const field = input.parentElement!;
		const viewport = window.visualViewport;
		function position() {
			const { left, width } = field.getBoundingClientRect();
			const { top, bottom } = input.getBoundingClientRect();
			const start = viewport?.offsetTop ?? 0;
			const below = start + (viewport?.height ?? innerHeight) - bottom;
			const above = top - start;
			const flip = below < 180 && above > below;
			list.style.left = `${left}px`;
			list.style.width = `${width}px`;
			list.style.maxHeight = `${Math.max(0, Math.min(220, (flip ? above : below) - 16))}px`;
			list.style.top = `${flip ? top - 8 : bottom + 8}px`;
			list.style.transform = flip ? 'translateY(-100%)' : 'none';
		}
		list.showPopover();
		position();
		const observer = new ResizeObserver(position);
		observer.observe(field);
		observer.observe(input);
		const controller = new AbortController();
		const options = { capture: true, signal: controller.signal };
		window.addEventListener('scroll', position, options);
		viewport?.addEventListener('resize', position, options);
		viewport?.addEventListener('scroll', position, options);
		return () => {
			controller.abort();
			observer.disconnect();
			list.hidePopover();
		};
	}

	async function reveal() {
		await tick();
		if (open)
			document
				.getElementById(`${listboxId}-${Math.max(0, active)}`)
				?.scrollIntoView({ block: 'nearest' });
	}
	function select(tag: string) {
		if (
			!tag ||
			disabledSuggestions.includes(tag) ||
			(restrictToSuggestions && !suggestions.includes(tag))
		)
			return;
		value = value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag];
		query = '';
		document.getElementById(id)?.focus();
		void reveal();
	}
	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			select(enabled[cursor] ?? query.trim());
		} else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			if (!enabled.length) return;
			cursor = (cursor + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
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
	class="flex min-h-9 w-full min-w-0 flex-wrap items-center gap-1 rounded-md border border-input bg-transparent p-1 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive"
>
	{#each value as tag (tag)}
		<Badge variant="secondary" class="h-auto max-w-full py-1">
			<button
				type="button"
				class="inline-flex min-h-8 min-w-0 cursor-pointer items-center gap-2 rounded-sm text-base whitespace-normal focus-visible:outline-ring"
				aria-label={removeLabel(tag)}
				onclick={() => {
					value = value.filter((t) => t !== tag);
					document.getElementById(id)?.focus();
					void reveal();
				}}
			>
				{tag}<X size={20} aria-hidden="true" />
			</button>
		</Badge>
	{/each}
	<input
		{id}
		{@attach focused && alignWithKeyboard}
		role="combobox"
		autocomplete="off"
		aria-autocomplete="list"
		aria-expanded={open}
		aria-controls={listboxId}
		aria-activedescendant={open && active >= 0 ? `${listboxId}-${active}` : undefined}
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
		class="h-10 min-w-0 flex-[1_1_9rem] appearance-none border-0! bg-transparent px-1.5 text-base shadow-none! ring-0! outline-none! placeholder:text-muted-foreground"
	/>
</div>
{#if invalid}<span role="status" class="text-sm text-muted-foreground">{invalidLabel}</span>{/if}
<div
	id={listboxId}
	role="listbox"
	aria-multiselectable="true"
	aria-label={placeholder}
	popover="manual"
	{@attach floatList}
	class="fixed inset-auto m-0 overflow-y-auto overscroll-contain rounded-md border bg-popover p-1 text-base text-popover-foreground shadow-md"
>
	{#each matches as match, i (match)}
		<button
			type="button"
			role="option"
			tabindex="-1"
			id="{listboxId}-{i}"
			disabled={disabledSuggestions.includes(match)}
			aria-selected={value.includes(match)}
			data-highlighted={i === active ? '' : undefined}
			class="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2 text-left enabled:hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
			onmousedown={(e) => e.preventDefault()}
			onclick={() => select(match)}
		>
			{match}
			{#if value.includes(match)}<Check size={16} aria-hidden="true" />{/if}
		</button>
	{/each}
</div>

<style>
	[role='listbox'] {
		scrollbar-width: thin;
		scrollbar-color: color-mix(in srgb, var(--muted-foreground) 45%, transparent) transparent;
	}
</style>
