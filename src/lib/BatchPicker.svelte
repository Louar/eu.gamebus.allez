<script lang="ts">
	import { untrack } from 'svelte';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import X from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import BatchMovement from './BatchMovement.svelte';
	import ExerciseOptions from './ExerciseOptions.svelte';
	import { groups, members, type ExerciseFilter, type Group } from './exercise-categories';
	import { exercises, type ExerciseId } from './motion';
	import { groupName, intensityName, name } from './words';
	import { normalizeFilter, poolFor, type Step } from './workout';

	let {
		replace,
		restrictions,
		onaccept,
		oncancel
	}: {
		replace?: Step;
		restrictions?: ExerciseFilter;
		onaccept: (steps: Step[]) => void;
		oncancel: () => void;
	} = $props();

	type Choice = Extract<Step, { duration: number }>;
	const initial = untrack(() => (replace && 'duration' in replace ? replace : undefined));
	let open = $state(true);
	let staged = $state.raw<Choice[]>([]);
	let reviewing = $state(false);
	let editing = $state<number>();
	let query = $state('');
	let group = $state<Group | undefined>(initial?.group);
	let expanded = $state(!!initial?.filter);
	let draft = $state.raw(normalizeFilter(initial?.filter ?? {}));
	let filtering = $state(!!initial?.filter);

	function inherited(filter: ExerciseFilter) {
		const excluded = [
			...(filter.excludedGroups ?? []).map(groupName),
			...(filter.excludedExercises ?? []).map(name)
		];
		return [
			filter.intensity && intensityName[filter.intensity](),
			filter.standing && m.home_standing(),
			filter.quiet && m.home_quiet(),
			filter.easy && m.home_easy(),
			filter.wall ? m.home_wall_available() : m.batch_no_wall(),
			filter.chair ? m.home_chair_available() : m.batch_no_chair(),
			excluded.length && m.batch_excluded({ items: excluded.join(', ') })
		]
			.filter(Boolean)
			.join(' · ');
	}

	function update(patch: ExerciseFilter) {
		filtering = true;
		draft = normalizeFilter({ ...draft, ...patch });
	}

	function reset() {
		group = undefined;
		filtering = false;
		draft = normalizeFilter({});
		query = '';
		expanded = false;
	}

	const timed = (exercise: ExerciseId): Choice => ({ exercise, duration: 30 });
	// The resolver needs a typed step, but only its rule determines the random pool.
	const rule = $derived(group ? { group } : { filter: draft });
	const pool = $derived(poolFor({ ...timed(exercises[0]), ...rule }, restrictions));
	const library = $derived(
		group || filtering ? pool : exercises.filter((id) => poolFor(timed(id), restrictions).length)
	);
	const fold = (text: string) =>
		text
			.toLowerCase()
			.trim()
			.replace(/[-\s]+/g, ' ');
	const search = $derived(fold(query));
	const visible = $derived(
		library
			.map((id) => ({ id, tags: groups.filter((g) => members[g].includes(id)).map(groupName) }))
			.filter(({ id, tags }) => fold([name(id), ...tags].join(' ')).includes(search))
	);

	function label(step: Choice) {
		if (!step.group && !step.filter) return name(step.exercise);
		const title = step.group
			? `${m.picker_random()} · ${groupName(step.group)}`
			: m.picker_custom_random();
		return `${title} (${poolFor(step, restrictions).length})`;
	}

	function remove(index: number) {
		staged = staged.filter((_, i) => i !== index);
		if (!staged.length) reviewing = false;
	}

	function move(index: number, by: number) {
		const next = staged.slice();
		next.splice(index + by, 0, ...next.splice(index, 1));
		staged = next;
	}

	function edit(index: number) {
		const step = staged[index];
		reset();
		editing = index;
		group = step.group;
		if (step.filter) {
			update(step.filter);
			expanded = true;
		}
		reviewing = false;
	}

	function finishEdit() {
		editing = undefined;
		reviewing = true;
		reset();
	}

	function choose(step: Choice) {
		if (replace) return onaccept([step]);
		if (editing !== undefined) {
			staged = staged.map((item, i) => (i === editing ? step : item));
			finishEdit();
		} else staged = [...staged, step];
	}

	function chooseRandom() {
		if (!pool.length) return;
		choose({ ...timed(pool[0]), ...(group ? { group } : { filter: normalizeFilter(draft) }) });
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(value) => {
		if (!value) oncancel();
	}}
>
	<Dialog.Content
		class="flex h-[min(96dvh,48rem)] max-w-[calc(100%-1rem)] flex-col gap-2 overflow-hidden p-3 sm:max-w-2xl"
	>
		<Dialog.Header class="shrink-0 pr-10 text-left">
			<Dialog.Title>
				{replace
					? m.batch_replace()
					: editing !== undefined
						? m.batch_edit({ number: editing + 1 })
						: m.batch_title()}
			</Dialog.Title>
			<Dialog.Description class="sr-only" role="status">
				{m.batch_review({ count: staged.length })}
			</Dialog.Description>
		</Dialog.Header>
		{#key reviewing}
			<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
				{#if reviewing}
					<ol class="flex flex-col gap-2">
						{#each staged as step, i (step)}
							<li class="flex flex-wrap items-center gap-1 rounded-xl border p-1">
								<Button
									variant="ghost"
									class="h-auto min-h-11 flex-1 basis-36 justify-start text-left whitespace-normal"
									onclick={() => edit(i)}
								>
									{i + 1}. {label(step)}
									<span class="sr-only">{m.batch_edit({ number: i + 1 })}</span>
								</Button>
								<div class="ml-auto flex gap-1">
									<Button
										variant="outline"
										size="icon"
										aria-label={`${m.batch_up()} ${i + 1}`}
										disabled={!i}
										onclick={() => move(i, -1)}
									>
										<ArrowUp />
									</Button>
									<Button
										variant="outline"
										size="icon"
										aria-label={`${m.batch_down()} ${i + 1}`}
										disabled={i === staged.length - 1}
										onclick={() => move(i, 1)}
									>
										<ArrowDown />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										aria-label={m.home_remove({ exercise: label(step) })}
										onclick={() => remove(i)}
									>
										<X />
									</Button>
								</div>
							</li>
						{/each}
					</ol>
				{:else}
					<div class="flex flex-col gap-2">
						{#if restrictions}<p class="rounded-lg bg-muted p-2 text-xs">
								<strong>{m.batch_workout()}</strong> · {inherited(restrictions)}
							</p>{/if}
						<Input
							type="search"
							placeholder={m.picker_search()}
							aria-label={m.picker_search()}
							bind:value={query}
						/>
						{#if search}<p class="text-xs text-muted-foreground">{m.batch_search()}</p>{/if}
						<div class="flex flex-wrap gap-1">
							<Button
								variant="secondary"
								aria-expanded={expanded}
								onclick={() => {
									group = undefined;
									filtering = true;
									expanded = !expanded;
								}}
							>
								{m.planner_filters()}
							</Button>
							{#if filtering || group || query || expanded}<Button variant="ghost" onclick={reset}>
									{m.reset_preferences()}
								</Button>{/if}
						</div>
						{#if expanded}
							<div class="max-h-[42dvh] overflow-y-auto rounded-xl border p-3">
								<ExerciseOptions inline choices={draft} onfilter={update} />
								<details>
									<summary class="cursor-pointer py-3">
										{m.batch_exclude()} ({draft.excludedExercises?.length})
									</summary>
									{#each exercises as id (id)}
										{@const excluded = draft.excludedExercises ?? []}
										<div class="flex min-h-11 items-center justify-between gap-2">
											{name(id)}
											<Switch
												aria-label={name(id)}
												checked={excluded.includes(id)}
												onCheckedChange={(checked: boolean) =>
													update({
														excludedExercises: checked
															? [...excluded, id]
															: excluded.filter((item) => item !== id)
													})}
											/>
										</div>
									{/each}
								</details>
							</div>
						{/if}
						<details open={!!group}>
							<summary class="cursor-pointer py-2">{m.batch_categories()}</summary>
							<p class="mb-2 text-xs text-muted-foreground">{m.batch_category_hint()}</p>
							<div class="flex flex-wrap gap-1">
								{#each groups as category (category)}
									<Button
										variant={group === category ? 'secondary' : 'outline'}
										aria-pressed={group === category}
										data-batch-group={category}
										onclick={() => {
											group = group === category ? undefined : category;
											expanded = false;
											query = '';
										}}
									>
										{groupName(category)}
									</Button>
								{/each}
							</div>
						</details>
						<Button
							variant="secondary"
							class="h-auto min-h-11 whitespace-normal"
							data-batch-random
							disabled={!pool.length}
							onclick={chooseRandom}
						>
							<Shuffle data-icon="inline-start" />{group
								? `${m.picker_random()} · ${groupName(group)}`
								: m.picker_custom_random()} · {m.picker_matches({ count: pool.length })}
						</Button>
						{#if !pool.length}<p role="status">{m.batch_empty()}</p>{/if}
						<p class="text-xs text-muted-foreground" role="status">
							{visible.length ? m.picker_matches({ count: visible.length }) : m.picker_empty()}
						</p>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each visible as { id, tags } (id)}
								{@const index = staged.findIndex(
									(step) => !step.group && !step.filter && step.exercise === id
								)}
								{@const selected =
									replace && 'exercise' in replace
										? !initial?.filter && !initial?.group && replace.exercise === id
										: index >= 0}
								<Button
									variant={selected ? 'secondary' : 'outline'}
									class="h-auto min-w-0 justify-start gap-2 p-2"
									aria-pressed={selected}
									data-exercise={id}
									onclick={() =>
										index >= 0 && editing === undefined ? remove(index) : choose(timed(id))}
								>
									<BatchMovement {id} {tags} />
									{#if index >= 0}<strong class="ml-auto">{index + 1}</strong>{/if}
								</Button>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		{/key}
		<div class="flex shrink-0 flex-wrap items-center gap-1 pb-[env(safe-area-inset-bottom)]">
			{#if editing !== undefined}
				<Button variant="outline" onclick={finishEdit}>{m.edit_cancel()}</Button>
			{:else}
				<Dialog.Close>
					{#snippet child({ props })}<Button {...props} variant="ghost">
							{m.edit_cancel()}
						</Button>{/snippet}
				</Dialog.Close>
				{#if !replace && staged.length}
					<Button variant="outline" onclick={() => (reviewing = !reviewing)}>
						{reviewing ? m.batch_library() : m.batch_review({ count: staged.length })}
					</Button>
					<Button class="ml-auto" data-batch-accept onclick={() => onaccept(staged)}>
						{staged.length === 1 ? m.batch_one() : m.batch_add({ count: staged.length })}
					</Button>
				{/if}
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
