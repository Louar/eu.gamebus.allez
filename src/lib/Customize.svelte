<script lang="ts">
	import { ChevronDown, Shuffle, SlidersHorizontal } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { tick } from 'svelte';
	import ReplacementSheet from './ReplacementSheet.svelte';
	import type { Workout } from './workout.ts';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import TagsInput from '#lib/components/ui/tags-input/TagsInput.svelte';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { intensities, members } from './exercise-categories.ts';
	import { exercises, type ExerciseId } from './motion.ts';
	import { quickLimits } from './minimal-workout.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { duration as lengthOf } from '#lib/duration.js';
	import { name, groupName, intensityName, preferenceSummary } from './words.js';
	import { changedPreferences, storedPreferences } from './today-preferences.ts';
	import {
		muscleGroups,
		rememberPreferences,
		occurrenceOptions,
		replaceOccurrence,
		circuit,
		customize,
		intervalCount,
		restLimit,
		shuffleSequence,
		replacementOptions,
		type Choices
	} from './today.js';
	import QuickCounter from './QuickCounter.svelte';
	const maxSeconds = 30 * 60;

	let {
		choices,
		workout,
		seconds,
		minimum = 1,
		apply
	}: {
		choices: Choices;
		workout?: Workout;
		seconds: number;
		minimum?: number;
		apply: (value: Choices, duration: number) => void;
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
	let persist = $state(false);
	let opened = $state.raw<Choices>();
	let avoided = $state.raw<ExerciseId[]>([]);
	let selected = $state<number>();
	let row: HTMLElement | undefined;
	function touch() {
		if (draft) draft.exact = undefined;
	}
	let open = $state(false);
	let draft = $state<Choices>();
	let duration = $state(30);
	const changes = $derived(
		draft && opened ? changedPreferences({ ...draft, seconds: duration }, opened) : []
	);
	const options = $derived(draft ? replacementOptions(draft) : []);
	const compatible = $derived(
		draft ? replacementOptions({ ...draft, excludedExercises: [], excludedGroups: [] }) : []
	);
	const selectable = $derived(draft ? replacementOptions({ ...draft, excludedExercises: [] }) : []);
	const prepared = $derived(draft && customize(choices, draft));
	const count = $derived(
		Math.max(duration === seconds ? minimum : 1, intervalCount(prepared ?? choices, duration))
	);
	const limit = $derived(restLimit(count, duration));
	const timed = $derived(
		prepared?.list.length && prepared.rest <= limit
			? circuit(prepared, duration, duration === seconds ? minimum : 1)
			: undefined
	);
	const preview = $derived(
		timed?.steps.flatMap((step) => ('duration' in step ? [step] : [])) ?? []
	);
	const included = $derived([...new Set(preview.map((step) => step.exercise))]);
	const length = $derived(lengthOf(duration));
	const alternatives = $derived(
		selected !== undefined &&
			prepared &&
			occurrenceOptions(
				prepared,
				preview.map((step) => step.exercise),
				selected
			)
	);
	async function closePicker(id?: ExerciseId) {
		if (id && timed && draft && selected !== undefined)
			draft = replaceOccurrence(timed, draft, selected, id);
		selected = undefined;
		await tick();
		row?.focus();
	}
	function addAll() {
		if (!draft || !selectable.length) return;
		touch();
		draft.excludedExercises = draft.excludedExercises?.filter((id) => !selectable.includes(id));
		draft.list = [...new Set([...included, ...selectable])];
		draft.includeAll = true;
		const needed = 10 * selectable.length + draft.rest * (selectable.length - 1);
		duration = Math.max(duration, Math.min(maxSeconds, Math.ceil(needed / 5) * 5));
	}
	function updateIncluded(tags: string[]) {
		if (!draft) return;
		const removed = included.find((id) => !tags.includes(name(id)));
		if (removed) {
			touch();
			draft.excludedExercises = exclusions(draft.excludedExercises, removed, false);
			return;
		}
		const added = selectable.find((id) => !included.includes(id) && tags.includes(name(id)));
		if (!added) return;
		draft.exact = undefined;
		// Keep the new exercise inside the timed portion, ahead of any reserve exercises.
		draft.excludedExercises = exclusions(draft.excludedExercises, added, true);
		draft.list = [added, ...draft.list.filter((id) => id !== added)];
	}
	function changeOpen(value: boolean) {
		if (value) {
			persist = false;
			avoided = storedPreferences().explicit.excludedExercises ?? [];
			selected = undefined;
			draft = {
				wall: false,
				chair: false,
				...$state.snapshot(choices),
				intensity: workout?.intensity ?? choices.intensity ?? 'low'
			};
			if (
				workout?.steps.every((step) => 'duration' in step) &&
				workout.repeat &&
				'duration' in workout.repeat &&
				workout.repeat.duration === seconds
			) {
				draft.exact = $state.snapshot(workout);
				draft.list = workout.steps.flatMap((step) => ('duration' in step ? [step.exercise] : []));
				if (workout.steps.length > 1 && workout.rest !== undefined) draft.rest = workout.rest;
			}
			duration = Math.min(maxSeconds, seconds);
			opened = { ...$state.snapshot(draft), seconds: duration };
		}
		open = value;
	}
	function exclusions<T>(values: T[] = [], id: T, included: boolean) {
		return included ? values.filter((value) => value !== id) : [...values, id];
	}
</script>

{#snippet rows()}
	<ol class="divide-y">
		{#each preview as step, i (i)}
			<li>
				<Button
					variant="ghost"
					class="grid h-auto min-h-11 w-full grid-cols-[2ch_minmax(0,1fr)_auto] text-left whitespace-normal tabular-nums"
					aria-haspopup="dialog"
					onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
						row = event.currentTarget;
						selected = i;
					}}
				>
					<span class="text-muted-foreground">{i + 1}</span>
					<span>{name(step.exercise)}</span>
					<span>{lengthOf(step.duration)}</span>
				</Button>
			</li>
		{/each}
	</ol>
{/snippet}

<Dialog.Root bind:open={() => open, changeOpen}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" class="h-auto min-h-11 px-1 whitespace-normal">
				<SlidersHorizontal data-icon="inline-start" />{m.home_customize()}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="customize max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0 [&>[data-slot=dialog-close]]:top-2 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:size-10"
	>
		<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
			<Dialog.Title>{m.home_customize_title()}</Dialog.Title>
			<Dialog.Description>
				{m.home_total_with_rest()}
			</Dialog.Description>
		</Dialog.Header>
		{#if draft}
			{@const edit = draft}
			<div class="editor min-h-0 scroll-py-5 overflow-y-auto overscroll-contain">
				<Field.Group class="gap-3 px-5 py-4">
					<QuickCounter
						clock
						presets
						label={m.home_workout_duration()}
						bind:value={
							() => duration,
							(value: number) => {
								touch();
								edit.includeAll = false;
								duration = value;
							}
						}
						max={maxSeconds}
					/>
					<Field.Set class="gap-2">
						<Field.Legend>{m.home_intensity()}</Field.Legend>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							class="w-full flex-wrap"
							aria-label={m.home_intensity()}
							value={edit.intensity}
							onValueChange={(value: string) => {
								const level = intensities.find((level) => level === value);
								if (!level) return;
								touch();
								edit.intensity = level;
								edit.includeAll = false;
								edit.list = shuffleSequence(edit, duration);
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
						{#each filters as [key, label] (key)}
							<Field.Field orientation="horizontal">
								<Field.Label for="filter-{key}" class="min-h-11 flex-1 cursor-pointer">
									{label}
								</Field.Label>
								<Switch
									id="filter-{key}"
									checked={edit[key]}
									onCheckedChange={(value: boolean) => {
										touch();
										edit[key] = value;
									}}
								/>
							</Field.Field>
						{/each}
					</Field.Set>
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
								{#each equipment as [key, label] (key)}
									<Field.Field orientation="horizontal">
										<Field.Label for="equipment-{key}" class="min-h-11 flex-1 cursor-pointer">
											{label}
										</Field.Label>
										<Switch
											id="equipment-{key}"
											checked={edit[key]}
											onCheckedChange={(value: boolean) => {
												touch();
												edit[key] = value;
											}}
										/>
									</Field.Field>
								{/each}
								<QuickCounter
									clock="rest"
									label={m.setup_auto()}
									max={quickLimits.rest}
									bind:value={
										() => edit.rest,
										(value: number) => {
											touch();
											edit.rest = value;
										}
									}
								/>
								<Field.Set class="gap-0">
									<Field.Legend>
										{m.home_included_groups()}
									</Field.Legend>
									{#each muscleGroups as group (group)}
										{@const available = members[group].some((id) => compatible.includes(id))}
										<Field.Field orientation="horizontal">
											<Field.Label for="group-{group}" class="min-h-11 flex-1 cursor-pointer">
												{groupName(group)}
											</Field.Label>
											<Switch
												id="group-{group}"
												disabled={!available}
												checked={available && !edit.excludedGroups?.includes(group)}
												onCheckedChange={(checked: boolean) => {
													touch();
													edit.excludedGroups = exclusions(edit.excludedGroups, group, checked);
												}}
											/>
										</Field.Field>
									{/each}
								</Field.Set>
								<Field.Field>
									<div class="flex items-center justify-between gap-2">
										<Field.Label for="included-exercises">
											{m.home_included_exercises()}
										</Field.Label>
										<Button
											variant="outline"
											size="sm"
											onclick={addAll}
											disabled={selectable.every((id) => included.includes(id))}
										>
											{m.home_add_all()}
										</Button>
									</div>
									<TagsInput
										id="included-exercises"
										restrictToSuggestions
										suggestions={exercises.map(name)}
										disabledSuggestions={exercises
											.filter((id) => !selectable.includes(id))
											.map(name)}
										placeholder={m.setup_add()}
										removeLabel={(exercise: string) => m.home_remove({ exercise })}
										invalidLabel={m.home_no_match()}
										bind:value={() => included.map(name), updateIncluded}
									/>
								</Field.Field>
								{#each edit.excludedExercises ?? [] as id (id)}
									<Button
										variant="outline"
										class="h-auto min-h-11 whitespace-normal"
										onclick={() => {
											edit.excludedExercises = exclusions(edit.excludedExercises, id, true);
											touch();
										}}
									>
										{m.home_allow({ exercise: name(id) })}
									</Button>
								{/each}
							</Field.Group>
						</Collapsible.Content>
					</Collapsible.Root>
					{#if avoided.length}
						<Field.Description>
							{m.saved_exclusions()}: {avoided.map(name).join(', ')}
						</Field.Description>
					{/if}
					<Field.Field orientation="horizontal">
						<Field.Label for="remember-preferences" class="min-h-11 flex-1 cursor-pointer">
							{m.home_remember()}
						</Field.Label>
						<Checkbox
							id="remember-preferences"
							aria-describedby="save-scope"
							bind:checked={persist}
						/>
					</Field.Field>
					<Field.Description id="save-scope" aria-live="polite">
						{persist && changes.length
							? m.save_fields({
									fields: preferenceSummary(changes, { ...edit, seconds: duration })
								})
							: m.home_temporary()}
					</Field.Description>
					{#if preview.length}
						<div data-testid="customize-preview">
							{#if preview.length > 4}
								{@const standing = included.some((id) => members.standing.includes(id))}
								{@const floor = included.some((id) => members.floor.includes(id))}
								<Collapsible.Root>
									<Collapsible.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="outline"
												class="group h-auto min-h-11 w-full justify-between text-left whitespace-normal"
											>
												<span>
													{included.length === 1
														? m.hero_one_exercise()
														: m.hero_exercises({ n: included.length })}{included.length !==
													preview.length
														? ` · ${m.home_intervals({ n: preview.length })}`
														: ''} · {length}
												</span>
												<ChevronDown
													data-icon="inline-end"
													class="group-aria-expanded:rotate-180"
												/>
											</Button>
										{/snippet}
									</Collapsible.Trigger>
									<p class="mt-2 text-sm text-muted-foreground" aria-live="polite">
										{m.home_starts_with({ exercise: name(preview[0].exercise) })}
									</p>
									{#if standing && floor}<p class="text-sm text-muted-foreground">
											{m.home_mixed()}
										</p>{/if}
									<Collapsible.Content>{@render rows()}</Collapsible.Content>
								</Collapsible.Root>
							{:else}
								{@render rows()}
							{/if}
						</div>
					{/if}
				</Field.Group>
			</div>
			<Dialog.Footer class="flex-row flex-wrap items-center border-t px-5 py-4">
				{#if !options.length}
					<p role="alert" class="w-full text-sm text-destructive">
						{m.home_preferences_empty()}
					</p>
				{:else if edit.rest > limit}
					<p role="alert" class="w-full text-sm text-destructive">
						{m.home_rest_error()}
					</p>
					<Button
						variant="outline"
						class="min-h-11 w-full"
						onclick={() => {
							touch();
							edit.rest = limit;
						}}
					>
						{m.home_reduce_rest({ n: limit })}
					</Button>
				{/if}
				<Button
					variant="outline"
					class="min-h-11"
					disabled={options.length < 2}
					onclick={() => {
						edit.exact = undefined;
						if (prepared) edit.list = shuffleSequence(prepared, duration);
					}}
				>
					<Shuffle data-icon="inline-start" />{m.home_shuffle()}
				</Button>
				<Button
					class="h-auto min-h-11 flex-1 whitespace-normal"
					disabled={!options.length || edit.rest > limit}
					onclick={() => {
						if (!prepared?.list.length || edit.rest > limit) return;
						if (persist) rememberPreferences({ ...prepared, seconds: duration }, changes, opened);
						apply($state.snapshot(prepared), duration);
						open = false;
					}}
				>
					{m.home_update()}
				</Button>
			</Dialog.Footer>
			{#if alternatives}
				<ReplacementSheet
					choices={alternatives}
					replace={closePicker}
					cancel={() => closePicker()}
					cancelLabel={m.edit_cancel()}
				>
					<p class="text-sm text-muted-foreground">
						{m.home_interval_only()}
					</p>
				</ReplacementSheet>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>

<style>
	@media (max-height: 500px) {
		:global(.customize:has(.editor)) {
			max-width: 52rem;
			max-height: calc(100dvh - 1rem);
		}
		:global(
			.customize:has(.editor) > :is([data-slot='dialog-header'], [data-slot='dialog-footer'])
		) {
			padding-block: 0.375rem;
			gap: 0.25rem;
		}
		@media (min-width: 640px) {
			.editor > :global([data-slot='field-group']) {
				display: grid;
				grid-template-columns: repeat(2, minmax(0, 1fr));
				align-items: start;
			}
			.editor :global([data-testid='customize-preview']) {
				grid-column: 1 / -1;
			}
		}
	}
</style>
