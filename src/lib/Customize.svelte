<script lang="ts">
	import { ChevronDown, Shuffle, SlidersHorizontal } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import TagsInput from '#lib/components/ui/tags-input/TagsInput.svelte';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { exercises } from './motion.ts';
	import { members } from './exercise-categories.ts';
	import { quickLimits } from './minimal-workout.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { name, groupName } from './words.js';
	import {
		muscleGroups,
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
		seconds,
		minimum = 1,
		apply
	}: {
		choices: Choices;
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
	function changeOpen(value: boolean) {
		if (value) {
			draft = $state.snapshot(choices);
			duration = Math.min(maxSeconds, seconds);
		}
		open = value;
	}
	function exclusions<T>(values: T[] = [], id: T, included: boolean) {
		return included ? values.filter((value) => value !== id) : [...values, id];
	}
</script>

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
						label={nl ? 'Trainingsduur' : 'Workout duration'}
						bind:value={duration}
						max={maxSeconds}
					/>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						spacing={1}
						class="workout-modes w-full"
						aria-label={nl ? 'Snelle keuzes' : 'Quick choices'}
						value={String(duration)}
						onValueChange={(v: string) => {
							if (v) duration = Number(v);
						}}
					>
						{#each [30, 120, 300, 600] as time (time)}
							<ToggleGroup.Item class="h-11 min-w-0 flex-1 px-0" value={String(time)}>
								{time === 30 ? '30 sec' : `${time / 60} min`}
							</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
					<Field.Set class="gap-0">
						<Field.Legend class="sr-only">{nl ? 'Voorkeuren' : 'Preferences'}</Field.Legend>
						{#each filters as [key, label] (key)}
							<Field.Field orientation="horizontal">
								<Field.Label for="filter-{key}" class="min-h-11 flex-1 cursor-pointer">
									{label}
								</Field.Label>
								<Switch id="filter-{key}" bind:checked={edit[key]} />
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
								<QuickCounter
									clock="rest"
									label={nl ? 'Rust tussen oefeningen' : 'Rest between exercises'}
									max={quickLimits.rest}
									bind:value={edit.rest}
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
												onCheckedChange={(checked: boolean) =>
													(edit.excludedGroups = exclusions(edit.excludedGroups, group, checked))}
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
										suggestions={selectable.map(name)}
										placeholder={nl ? 'Oefening toevoegen' : 'Add exercise'}
										removeLabel={(tag) => (nl ? `${tag} verwijderen` : `Remove ${tag}`)}
										invalidLabel={nl ? 'Geen passende oefeningen' : 'No matching exercises'}
										bind:value={
											() => options.map(name),
											(tags: string[]) => {
												edit.excludedExercises = exercises.filter((id) =>
													selectable.includes(id)
														? !tags.includes(name(id))
														: edit.excludedExercises?.includes(id)
												);
											}
										}
									/>
								</Field.Field>
							</Field.Group>
						</Collapsible.Content>
					</Collapsible.Root>
					<!-- <div class="flex items-center gap-3 text-sm text-muted-foreground">
						<Separator class="flex-1" />{nl ? 'of' : 'or'}<Separator class="flex-1" />
					</div>
					<Button
						variant="ghost"
						class="min-h-11 whitespace-normal"
						href={resolve(`workouts/create/?sound=${$preferences.sound ? 1 : 0}`)}
					>
						{nl ? 'Zelf een training maken' : 'Build your own workout'}<ArrowUpRight
							data-icon="inline-end"
						/>
					</Button> -->
				</Field.Group>
			</div>
			<Dialog.Footer class="flex-row flex-wrap items-center border-t px-5 py-4">
				{#if prepared?.list.length}
					<p
						class="max-h-20 w-full overflow-y-auto text-center text-sm text-muted-foreground"
						aria-live="polite"
					>
						{prepared.list.slice(0, count).map(name).join(' · ')}
					</p>
				{/if}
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
					<Button variant="outline" class="min-h-11 w-full" onclick={() => (edit.rest = limit)}>
						{nl ? `Rust aanpassen naar ${limit} sec` : `Reduce rest to ${limit} sec`}
					</Button>
				{/if}
				<Button
					variant="outline"
					class="min-h-11"
					disabled={options.length < 2}
					onclick={() => {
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
						apply($state.snapshot(prepared), duration);
						open = false;
					}}
				>
					{nl ? 'Training bijwerken' : 'Update workout'}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
