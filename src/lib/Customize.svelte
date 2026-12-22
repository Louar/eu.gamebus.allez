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
	import { members } from './exercise-categories.ts';
	import { exercises, type ExerciseId } from './motion.ts';
	import { quickLimits } from './minimal-workout.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { name, groupName } from './words.js';
	import {
		muscleGroups,
		rememberPreferences,
		occurrenceOptions,
		replaceOccurrence,
		type Preference,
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
	const nl = getLocale() === 'nl';
	const filters = [
		['standing', nl ? 'Alleen staand' : 'Standing only'],
		['quiet', nl ? 'Niet springen' : 'No jumping'],
		['easy', nl ? 'Rustigere oefeningen' : 'Easier exercises']
	] as const;
	const equipment = [
		['wall', nl ? 'Muur beschikbaar' : 'Wall available'],
		['chair', nl ? 'Stevige stoel beschikbaar' : 'Stable chair available']
	] as const;
	let persist = $state(false);
	let touched: Preference[] = [];
	let selected = $state<number>();
	let row: HTMLElement | undefined;
	function touch(key: Preference) {
		if (!touched.includes(key)) touched.push(key);
		if (draft) draft.exact = undefined;
	}
	let open = $state(false);
	let draft = $state<Choices>();
	let duration = $state(30);
	const options = $derived(draft ? replacementOptions(draft) : []);
	const compatible = $derived(
		draft ? replacementOptions({ ...draft, excludedExercises: [], excludedGroups: [] }) : []
	);
	const selectable = $derived(draft ? replacementOptions({ ...draft, excludedExercises: [] }) : []);
	const prepared = $derived(draft && customize(choices, draft));
	const count = $derived(
		Math.max(duration === seconds ? minimum : 1, intervalCount(choices, duration))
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
	const length = $derived(
		new Intl.NumberFormat(getLocale(), {
			style: 'unit',
			unit: duration % 60 ? 'second' : 'minute',
			unitDisplay: 'long'
		}).format(duration % 60 ? duration : duration / 60)
	);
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
	function updateIncluded(tags: string[]) {
		if (!draft) return;
		const removed = included.find((id) => !tags.includes(name(id)));
		if (removed) {
			touch('excludedExercises');
			draft.excludedExercises = exclusions(draft.excludedExercises, removed, false);
			return;
		}
		const added = selectable.find((id) => !included.includes(id) && tags.includes(name(id)));
		if (!added) return;
		if (draft.excludedExercises?.includes(added)) touch('excludedExercises');
		draft.exact = undefined;
		// Keep the new exercise inside the timed portion, ahead of any reserve exercises.
		draft.excludedExercises = exclusions(draft.excludedExercises, added, true);
		draft.list = [added, ...draft.list.filter((id) => id !== added)];
	}
	function changeOpen(value: boolean) {
		if (value) {
			persist = false;
			touched = [];
			selected = undefined;
			draft = { wall: false, chair: false, ...$state.snapshot(choices) };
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
					<span>{step.duration} s</span>
				</Button>
			</li>
		{/each}
	</ol>
{/snippet}

<Dialog.Root bind:open={() => open, changeOpen}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" class="h-auto min-h-11 px-1 whitespace-normal">
				<SlidersHorizontal data-icon="inline-start" />{nl ? 'Aanpassen' : 'Customize'}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0 [&>[data-slot=dialog-close]]:top-2 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:size-10"
	>
		<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
			<Dialog.Title>{nl ? 'Training aanpassen' : 'Customize workout'}</Dialog.Title>
			<Dialog.Description>
				{nl ? 'Totale tijd inclusief rust' : 'Total time including rest'}
			</Dialog.Description>
		</Dialog.Header>
		{#if draft}
			{@const edit = draft}
			<div class="min-h-0 overflow-y-auto overscroll-contain">
				<Field.Group class="gap-3 px-5 py-4">
					<QuickCounter
						clock
						presets
						label={nl ? 'Trainingsduur' : 'Workout duration'}
						bind:value={
							() => duration,
							(value: number) => {
								touch('seconds');
								duration = value;
							}
						}
						max={maxSeconds}
					/>
					<Field.Set class="gap-0">
						<Field.Legend class="sr-only">{nl ? 'Voorkeuren' : 'Preferences'}</Field.Legend>
						{#each filters as [key, label] (key)}
							<Field.Field orientation="horizontal">
								<Field.Label for="filter-{key}" class="min-h-11 flex-1 cursor-pointer">
									{label}
								</Field.Label>
								<Switch
									id="filter-{key}"
									checked={edit[key]}
									onCheckedChange={(value: boolean) => {
										touch(key);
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
									{nl ? 'Meer opties' : 'More options'}<ChevronDown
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
												touch(key);
												edit[key] = value;
											}}
										/>
									</Field.Field>
								{/each}
								<QuickCounter
									clock="rest"
									label={nl ? 'Rust tussen oefeningen' : 'Rest between exercises'}
									max={quickLimits.rest}
									bind:value={
										() => edit.rest,
										(value: number) => {
											touch('rest');
											edit.rest = value;
										}
									}
								/>
								<Field.Set class="gap-0">
									<Field.Legend>
										{nl ? 'Inbegrepen spiergroepen' : 'Included muscle groups'}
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
													touch('excludedGroups');
													edit.excludedGroups = exclusions(edit.excludedGroups, group, checked);
												}}
											/>
										</Field.Field>
									{/each}
								</Field.Set>
								<Field.Field>
									<Field.Label for="included-exercises">
										{nl ? 'Inbegrepen oefeningen' : 'Included exercises'}
									</Field.Label>
									<TagsInput
										id="included-exercises"
										restrictToSuggestions
										suggestions={exercises.map(name)}
										disabledSuggestions={exercises
											.filter((id) => !selectable.includes(id))
											.map(name)}
										placeholder={nl ? 'Oefening toevoegen' : 'Add exercise'}
										removeLabel={(tag) => (nl ? `${tag} verwijderen` : `Remove ${tag}`)}
										invalidLabel={nl ? 'Geen passende oefeningen' : 'No matching exercises'}
										bind:value={() => included.map(name), updateIncluded}
									/>
								</Field.Field>
								{#each edit.excludedExercises ?? [] as id (id)}
									<Button
										variant="outline"
										class="h-auto min-h-11 whitespace-normal"
										onclick={() => {
											edit.excludedExercises = exclusions(edit.excludedExercises, id, true);
											touch('excludedExercises');
										}}
									>
										{nl ? `${name(id)} toestaan` : `Allow ${name(id)}`}
									</Button>
								{/each}
							</Field.Group>
						</Collapsible.Content>
					</Collapsible.Root>
					<Field.Field orientation="horizontal">
						<Field.Label for="remember-preferences" class="min-h-11 flex-1 cursor-pointer">
							{nl
								? 'Deze voorkeuren voor toekomstige trainingen gebruiken'
								: 'Use these preferences for future workouts'}
						</Field.Label>
						<Checkbox id="remember-preferences" bind:checked={persist} />
					</Field.Field>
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
													{included.length}
													{nl
														? included.length === 1
															? 'oefening'
															: 'oefeningen'
														: included.length === 1
															? 'exercise'
															: 'exercises'}{included.length !== preview.length
														? ` · ${preview.length} ${nl ? 'intervallen' : 'intervals'}`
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
										{nl ? 'Begint met' : 'Starts with'}
										{name(preview[0].exercise)}
									</p>
									{#if standing && floor}<p class="text-sm text-muted-foreground">
											{nl
												? 'Met staande oefeningen en grondoefeningen'
												: 'Includes standing and floor exercises'}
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
						{nl
							? 'Geen passende oefeningen. Pas je voorkeuren aan.'
							: 'No exercises match. Change your preferences.'}
					</p>
				{:else if edit.rest > limit}
					<p role="alert" class="w-full text-sm text-destructive">
						{nl
							? 'Er blijft minder dan 10 seconden per oefening over. Kies minder rust of meer tijd.'
							: 'That leaves less than 10 seconds per exercise. Reduce rest or extend the workout.'}
					</p>
					<Button
						variant="outline"
						class="min-h-11 w-full"
						onclick={() => {
							touch('rest');
							edit.rest = limit;
						}}
					>
						{nl ? `Rust aanpassen naar ${limit} sec` : `Reduce rest to ${limit} sec`}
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
					<Shuffle data-icon="inline-start" />{nl ? 'Husselen' : 'Shuffle'}
				</Button>
				<Button
					class="h-auto min-h-11 flex-1 whitespace-normal"
					disabled={!options.length || edit.rest > limit}
					onclick={() => {
						if (!prepared?.list.length || edit.rest > limit) return;
						if (persist) rememberPreferences({ ...prepared, seconds: duration }, touched, choices);
						apply($state.snapshot(prepared), duration);
						open = false;
					}}
				>
					{nl ? 'Training bijwerken' : 'Update workout'}
				</Button>
			</Dialog.Footer>
			{#if alternatives}
				<ReplacementSheet
					choices={alternatives}
					{nl}
					replace={closePicker}
					cancel={() => closePicker()}
					cancelLabel={nl ? 'Annuleren' : 'Cancel'}
				>
					<p class="text-sm text-muted-foreground">
						{nl ? 'Alleen dit interval verandert.' : 'Only this interval will change.'}
					</p>
				</ReplacementSheet>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
