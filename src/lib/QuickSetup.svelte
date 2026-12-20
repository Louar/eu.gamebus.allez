<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { quickChoices } from '#lib/goal-launch.js';
	import {
		ArrowUpRight,
		Check,
		ChevronDown,
		ListOrdered,
		Play,
		Settings2,
		ShieldCheck,
		SlidersHorizontal,
		Timer
	} from '@lucide/svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import {
		eligible,
		groups,
		quickLimits,
		quickWorkout,
		workoutDefaults,
		type Group
	} from '#lib/minimal-workout.js';
	import { updateLocked } from '#lib/offline.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { clock, groupName } from '#lib/words.js';
	import { encodeWorkout } from '#lib/workout.js';
	import LocalizedSelect from './LocalizedSelect.svelte';
	import QuickCounter from './QuickCounter.svelte';
	import Offline from './Offline.svelte';

	let { planner }: { planner: { model: 'mediapipe' | 'movenet'; sound: boolean } } = $props();
	const nl = getLocale() === 'nl';
	let model = $derived(planner.model);
	const query = $derived(`?model=${model}&sound=${planner.sound ? '1' : '0'}`);
	let timed = $state(false);
	let count = $state<number>(workoutDefaults.steps);
	let rounds = $state<number>(workoutDefaults.rounds);
	let rest = $state(quickChoices.rest);
	let duration = $state(90);
	let include = $state<Group[]>(quickChoices.include);
	let avoid = $state<Group[]>(quickChoices.avoid);
	onMount(() => () => {
		Object.assign(quickChoices, {
			include: [...include],
			avoid: [...avoid],
			rest,
			model,
			sound: planner.sound
		});
	});
	const pool = $derived(eligible(include, avoid));
	const total = $derived(duration * rounds);
	let tooLong = $state(false);

	function changeModel(value: typeof model) {
		model = value;
		const url = new URL(location.href);
		url.searchParams.set('model', value);
		void goto(resolve(`/?${url.searchParams}${url.hash}`), {
			shallow: true,
			replace: true,
			state: page.state
		});
	}

	function start() {
		if ($updateLocked || !pool.length) return;
		const workout = quickWorkout(count, rounds, rest, pool, timed ? duration : undefined);
		let encoded: string;
		try {
			encoded = encodeWorkout(workout);
		} catch {
			tooLong = true;
			return;
		}
		void goto(resolve(`workouts/${encoded}/${query}`));
	}
</script>

{#snippet filters(label: string, selected: Group[], isAvoid: boolean)}
	<Field.Set class="gap-2">
		<Field.Legend>{label}</Field.Legend>
		<ToggleGroup.Root
			type="multiple"
			variant="outline"
			spacing={2}
			class="flex-wrap"
			aria-label={label}
			value={[...selected]}
			onValueChange={(values: string[]) => {
				const next = groups.filter((group) => values.includes(group));
				if (isAvoid) {
					avoid = next;
					include = include.filter((group) => !next.includes(group));
				} else {
					include = next;
					avoid = avoid.filter((group) => !next.includes(group));
				}
			}}
		>
			{#each groups as group (group)}
				<ToggleGroup.Item value={group}>
					{#if selected.includes(group)}<Check aria-hidden="true" />{/if}
					{groupName(group)}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	</Field.Set>
{/snippet}

<section class="quick mx-auto flex max-w-xl flex-col gap-4" data-testid="stage" data-stage="setup">
	<Card.Root class="gap-5 rounded-3xl">
		<Card.Header class="gap-4 max-sm:px-4">
			<Card.Title>
				<h1 class="text-2xl font-semibold tracking-tight">
					{nl ? 'Snelle training' : 'Quick workout'}
				</h1>
			</Card.Title>
			<ToggleGroup.Root
				type="single"
				spacing={1}
				class="modes w-full rounded-xl bg-muted p-1"
				aria-label={nl ? 'Trainingsvorm' : 'Workout mode'}
				bind:value={
					() => (timed ? 'time' : 'count'),
					(v: string) => {
						if (v) timed = v === 'time';
					}
				}
			>
				<ToggleGroup.Item value="count" class="h-11 flex-1 rounded-lg">
					{#if !timed}<Check />{:else}<ListOrdered />{/if}{nl ? 'Oefeningen' : 'Exercises'}
				</ToggleGroup.Item>
				<ToggleGroup.Item value="time" class="h-11 flex-1 rounded-lg">
					{#if timed}<Check />{:else}<Timer />{/if}{nl ? 'Tijdsduur' : 'Duration'}
				</ToggleGroup.Item>
			</ToggleGroup.Root>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3 max-sm:px-4">
			<Field.Group class="grid grid-cols-2 gap-3">
				{#if timed}
					<QuickCounter
						clock
						label={nl ? 'Tijd per ronde' : 'Time per round'}
						bind:value={duration}
						max={quickLimits.seconds}
					/>
				{:else}
					<QuickCounter
						label={nl ? 'Oefeningen' : 'Exercises'}
						bind:value={count}
						max={quickLimits.count}
					/>
				{/if}
				<QuickCounter
					label={nl ? 'Rondes' : 'Rounds'}
					bind:value={rounds}
					max={quickLimits.rounds}
				/>
				{#if timed}
					<output
						class="flex flex-col items-center justify-center rounded-[20px] bg-primary/15 py-3 text-studio-rust"
						aria-live="polite"
						aria-atomic="true"
					>
						<span class="text-sm font-medium">{nl ? 'Totale tijd' : 'Total time'}</span>
						<strong class="text-3xl font-semibold tracking-tight tabular-nums">
							{clock(total)}
						</strong>
						<span class="text-xs">{nl ? 'Incl. rust' : 'Includes rest'}</span>
					</output>
				{/if}
				<QuickCounter
					clock="rest"
					max={quickLimits.rest}
					label={nl ? 'Rust tussen oefeningen' : 'Rest between exercises'}
					bind:value={rest}
				/>
			</Field.Group>
			<Collapsible.Root>
				<Collapsible.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="secondary"
							class="group h-12 w-full justify-start rounded-2xl px-4"
						>
							<SlidersHorizontal data-icon="inline-start" />{nl
								? 'Oefengroepen'
								: 'Exercise groups'}
							<span class="ml-auto">
								{include.length + avoid.length || (nl ? 'Alle' : 'All')}
							</span><ChevronDown
								data-icon="inline-end"
								class="group-data-[state=open]:rotate-180"
							/>
						</Button>
					{/snippet}
				</Collapsible.Trigger>
				<Collapsible.Content>
					<Field.Group class="gap-4 pt-4">
						{@render filters(
							nl ? 'Opnemen (standaard alle)' : 'Include (all by default)',
							include,
							false
						)}
						{@render filters(nl ? 'Vermijden' : 'Avoid', avoid, true)}
					</Field.Group>
				</Collapsible.Content>
			</Collapsible.Root>
			{#if !pool.length || tooLong}
				<Alert.Root variant="destructive">
					<Alert.Description>
						{!pool.length
							? nl
								? 'Geen oefeningen gevonden. Pas de groepen aan.'
								: 'No exercises match. Change your exercise groups.'
							: m.setup_too_long()}
					</Alert.Description>
				</Alert.Root>
			{/if}
		</Card.Content>
		<Card.Footer class="flex-col gap-3 max-sm:px-4" data-testid="planner-start">
			<Button
				class="h-14 w-full"
				size="lg"
				disabled={$updateLocked || !pool.length}
				onclick={start}
			>
				<Play data-icon="inline-start" />{m.start_workout()}
			</Button>
			<Button variant="ghost" size="lg" class="w-full" href={resolve(`workouts/create/${query}`)}>
				{nl ? 'Zelf een training maken' : 'Build your own workout'}<ArrowUpRight
					data-icon="inline-end"
				/>
			</Button>
		</Card.Footer>
	</Card.Root>
	<Alert.Root role="note">
		<ShieldCheck />
		<Alert.Title>{m.setup_privacy_title()}</Alert.Title>
		<Alert.Description>{m.setup_privacy()}</Alert.Description>
	</Alert.Root>
	<Collapsible.Root class="w-full">
		<Collapsible.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" class="group w-full">
					<Settings2 data-icon="inline-start" />{nl
						? 'Modelinstellingen'
						: 'Model settings'}<ChevronDown
						data-icon="inline-end"
						class="group-data-[state=open]:rotate-180"
					/>
				</Button>
			{/snippet}
		</Collapsible.Trigger>
		<Collapsible.Content class="flex flex-col gap-3 pt-3">
			<LocalizedSelect
				label={m.setup_model()}
				value={model}
				onchange={changeModel}
				options={[
					{ value: 'mediapipe', label: m.setup_mp() },
					{ value: 'movenet', label: m.setup_mn() }
				]}
			/>
			<Offline {model} />
		</Collapsible.Content>
	</Collapsible.Root>
</section>

<style>
	.quick {
		--secondary: var(--studio-paper);
		--primary: #fc9252;
		--primary-foreground: #211d18;
		--ring: #b94f16;
	}
	.quick :global(.modes [data-state='on']) {
		background: var(--foreground);
		color: var(--background);
		box-shadow: var(--shadow-sm);
	}
</style>
