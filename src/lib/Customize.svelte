<script lang="ts">
	import { resolve } from '$app/paths';
	import { ArrowUp, ArrowUpRight, Plus, SlidersHorizontal, X } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ExerciseId } from './motion.ts';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { groups, members } from './exercise-categories.ts';
	import { quickLimits } from './minimal-workout.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { clock, name, groupName } from './words.js';
	import { maxSeconds, replacementOptions, sequence, type Choices } from './today.js';
	import QuickCounter from './QuickCounter.svelte';
	import LocalizedSelect from './LocalizedSelect.svelte';
	import { preferences } from './preferences.js';

	let {
		choices,
		seconds,
		apply
	}: { choices: Choices; seconds: number; apply: (value: Choices, duration: number) => void } =
		$props();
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
	const unused = $derived(options.filter((id) => !draft?.list.includes(id)));
	function changeOpen(value: boolean) {
		if (value) {
			draft = { ...choices, list: [...choices.list] };
			duration = seconds;
		}
		open = value;
	}
</script>

<Dialog.Root bind:open={() => open, changeOpen}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="h-auto min-h-11 px-1 whitespace-normal">
				<SlidersHorizontal data-icon="inline-start" />{nl ? 'Aanpassen' : 'Customize'}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-3xl max-sm:p-4"
	>
		<Dialog.Header>
			<Dialog.Title>{nl ? 'Training aanpassen' : 'Customize workout'}</Dialog.Title>
			<Dialog.Description>
				{nl ? 'Totale tijd inclusief rust' : 'Total time including rest'}
			</Dialog.Description>
		</Dialog.Header>
		{#if draft}
			{@const edit = draft}
			<Field.Group class="gap-2">
				<QuickCounter
					clock
					label={nl ? 'Trainingsduur' : 'Workout duration'}
					bind:value={duration}
					max={Math.max(maxSeconds, seconds)}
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
					{#each [30, 60, 90, 120] as n (n)}
						<ToggleGroup.Item class="h-11 min-w-0 flex-1 px-0" value={String(n)}>
							{clock(n)}
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
				<Field.Set class="gap-0">
					<Field.Legend class="sr-only">{nl ? 'Voorkeuren' : 'Preferences'}</Field.Legend>
					{#each filters as [key, label] (key)}
						<Field.Label class="min-h-11 cursor-pointer justify-between">
							{label}
							<Checkbox
								checked={edit[key]}
								onCheckedChange={(checked: boolean) => {
									edit[key] = checked;
									edit.list = sequence(edit);
								}}
							/>
						</Field.Label>
					{/each}
				</Field.Set>
				{#if !options.length}
					<p role="alert">
						{nl
							? 'Geen passende oefeningen. Pas je voorkeuren aan.'
							: 'No exercises match. Change your preferences.'}
					</p>
				{:else}
					<details>
						<summary class="cursor-pointer py-3 font-medium">
							{nl ? 'Oefeningen bewerken' : 'Edit exercises'} · {edit.list.length}
						</summary>
						<Field.Group class="gap-2">
							<Field.Description>
								{nl
									? 'De reeks herhaalt zich tot de tijd om is. Bij een korte training doe je soms maar één oefening.'
									: 'The sequence repeats until time runs out. Short workouts may only fit one exercise.'}
							</Field.Description>
							{#each edit.list as id, i (i)}
								<div class="flex items-center gap-1">
									<div class="min-w-0 flex-1">
										<LocalizedSelect
											label={`${nl ? 'Oefening' : 'Exercise'} ${i + 1}`}
											value={id}
											options={options
												.filter((x) => x === id || unused.includes(x))
												.map((value) => ({
													value,
													label: `${name(value)} · ${groups
														.filter((g) => members[g].includes(value))
														.map(groupName)
														.join(', ')}`
												}))}
											onchange={(value: ExerciseId) => (edit.list[i] = value)}
										/>
									</div>
									{#if i > 0}<Button
											variant="ghost"
											size="icon"
											class="size-11"
											aria-label={`${nl ? 'Omhoog' : 'Move up'}: ${name(id)}`}
											onclick={() => {
												edit.list.splice(i - 1, 2, id, edit.list[i - 1]);
											}}
										>
											<ArrowUp />
										</Button>{/if}
									{#if edit.list.length > 1}<Button
											variant="ghost"
											size="icon"
											class="size-11"
											aria-label={`${nl ? 'Verwijderen' : 'Remove exercise'}: ${name(id)}`}
											onclick={() => edit.list.splice(i, 1)}
										>
											<X />
										</Button>{/if}
								</div>
							{/each}
							{#if unused.length}<Button
									variant="outline"
									class="h-11"
									onclick={() => edit.list.push(unused[0])}
								>
									<Plus data-icon="inline-start" />{nl ? 'Oefening toevoegen' : 'Add exercise'}
								</Button>{/if}
							<QuickCounter
								clock="rest"
								label={nl ? 'Rust tussen oefeningen' : 'Rest between exercises'}
								max={quickLimits.rest}
								bind:value={edit.rest}
							/>
						</Field.Group>
					</details>
				{/if}
				<Button
					variant="ghost"
					class="min-h-11 whitespace-normal"
					href={resolve(`workouts/create/?sound=${$preferences.sound ? 1 : 0}`)}
				>
					{nl ? 'Zelf een training maken' : 'Build your own workout'}<ArrowUpRight
						data-icon="inline-end"
					/>
				</Button>
			</Field.Group>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} variant="ghost" class="h-11">{nl ? 'Annuleren' : 'Cancel'}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					class="h-12"
					style="--primary:#fc9252;--primary-foreground:var(--studio-ink)"
					disabled={!options.length}
					onclick={() => {
						apply($state.snapshot(edit), duration);
						open = false;
					}}
				>
					{nl ? 'Training bijwerken' : 'Update workout'}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
