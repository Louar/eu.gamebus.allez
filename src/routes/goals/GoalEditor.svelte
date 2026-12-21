<script lang="ts">
	import { untrack } from 'svelte';
	import { dayOffset, periods, type Goal } from '#lib/goals.js';
	import { recording, saveGoal, type HistoryData, type saveWorkout } from '#lib/history.js';
	import { saving as tracking } from '#lib/preferences.js';
	import { maxSeconds } from '#lib/today.js';
	import { goalChange, suggestedDuration, suggestedStart, validDate } from '#lib/goal-edit.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import GoalDate from './GoalDate.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Timer, Check, ChevronDown, ListOrdered, X } from '@lucide/svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import Simulation from './Simulation.svelte';
	import { date, dateSummary, labels, range, timeLabel } from './edit-labels.js';

	let {
		data,
		today,
		editing,
		recapSeconds,
		pending,
		showSimulation = true,
		onsaved,
		close
	}: {
		data: HistoryData;
		today: string;
		editing?: Goal;
		recapSeconds?: number;
		pending?: Parameters<typeof saveWorkout>;
		showSimulation?: boolean;
		onsaved?: (included: boolean) => void;
		close: () => void;
	} = $props();
	const nl = getLocale() === 'nl';
	const id = $props.id();
	const enable = !recording();
	const initial = untrack(() => editing);
	const createdAt = new Date();
	let start = $state(untrack(() => editing?.start ?? suggestedStart(data.goals, today)));
	let end = $state(untrack(() => editing?.end ?? ''));
	let period = $state<Goal['period']>(initial?.period ?? 'weekly');
	let frequency = $state(initial?.minimumNrOfWorkouts ?? 3);
	let byTime = $state(!initial?.minimumNrOfExercises);
	let seconds = $state(
		untrack(
			() =>
				initial?.minimumDuration ??
				suggestedDuration(data.workouts, today, maxSeconds, recapSeconds)
		)
	);
	let exercises = $state(initial?.minimumNrOfExercises ?? 5);
	let dates = $state(false);
	let include = $state(false);
	let saving = $state(false);
	let error = $state('');
	const invalidStart = $derived(!validDate(start));
	const invalidEnd = $derived(!!end && (!validDate(end) || end < start));
	const draft = $derived<Goal>({
		start,
		end: end || undefined,
		period,
		createdAt,
		minimumNrOfWorkouts: frequency,
		minimumQuality: editing?.minimumQuality,
		...(byTime ? { minimumDuration: seconds } : { minimumNrOfExercises: exercises })
	});
	const change = $derived(goalChange(data.goals, draft, editing));
	const preview = $derived(
		change
			? [
					editing && m.edit_original({ dates: range(editing) }),
					range(change.goal),
					change.replace && m.edit_replaces({ date: date(start) }),
					change.shorten &&
						m.edit_previous({ start: date(change.shorten.start), end: date(dayOffset(start, -1)) }),
					change.capped && m.edit_capped({ date: date(change.capped) }),
					start <= today && (!change.goal.end || change.goal.end >= today) && m.edit_today()
				]
					.filter(Boolean)
					.join(' ')
			: ''
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!change || saving || (change.review && !window.confirm(`${preview}\n${m.edit_confirm()}`)))
			return;
		saving = true;
		const workout = include ? pending : undefined;
		try {
			if (await saveGoal(draft, editing, change.token, { enable, include: workout })) {
				$tracking = recording();
				close();
				onsaved?.(!!workout);
			} else error = m.edit_changed();
		} catch {
			error = m.goal_storage_error();
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Header class="relative shrink-0 border-b py-4 pr-13 pl-5 text-left">
	<Dialog.Title>
		{editing ? m.edit_title() : nl ? 'Persoonlijk doel instellen' : 'Set a personal goal'}
	</Dialog.Title>
	<Dialog.Description class="sr-only">{m.goal_hint()}</Dialog.Description>
	<Dialog.Close>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon"
				class="absolute top-2 right-2 size-10"
				aria-label={m.dash_close()}
				disabled={saving}
			>
				<X />
			</Button>
		{/snippet}
	</Dialog.Close>
</Dialog.Header>
<form onsubmit={submit} class="flex min-h-0 min-w-0 flex-col">
	<Field.Group class="min-h-0 gap-3 overflow-y-auto overscroll-contain px-5 py-4">
		<Field.Set
			class="items-center gap-1 rounded-2xl bg-studio-paper p-3 text-center text-base font-medium"
		>
			<span>{nl ? 'Ik wil' : 'I want to exercise'}</span>
			<div class="flex flex-wrap items-center justify-center gap-x-2">
				<QuickCounter
					inline
					label={m.goal_count()}
					bind:value={frequency}
					max={Number.MAX_SAFE_INTEGER}
				/>
				<span>{nl ? 'keer' : frequency === 1 ? 'time' : 'times'} per {labels[period]()}</span>
			</div>
			{#if byTime}
				<span>
					{nl ? 'telkens' : 'for'} <strong class="tabular-nums">{timeLabel(seconds)}</strong>
					{nl ? 'bewegen.' : 'each time.'}
				</span>
				<QuickCounter
					inline
					clock="goal"
					label={m.edit_duration()}
					valueText={timeLabel(seconds)}
					bind:value={seconds}
					max={Math.floor(Number.MAX_SAFE_INTEGER / 30) * 30}
				/>
			{:else}
				<div class="flex flex-wrap items-center justify-center gap-x-2">
					{nl ? 'telkens' : 'and do'}
					<QuickCounter
						inline
						label={m.goal_steps()}
						bind:value={exercises}
						max={Number.MAX_SAFE_INTEGER}
					/>
					<span>
						{nl
							? exercises === 1
								? 'oefening doen.'
								: 'oefeningen doen.'
							: exercises === 1
								? 'exercise each time.'
								: 'exercises each time.'}
					</span>
				</div>
			{/if}
		</Field.Set>
		<p class="text-sm text-muted-foreground">
			{nl ? 'Je kunt je doel later altijd aanpassen.' : 'You can always change your goal later.'}
		</p>
		{#if editing?.minimumQuality !== undefined}<p>
				{m.edit_threshold({ n: editing.minimumQuality })}
			</p>{/if}
		<Field.Group class="flex-row items-center justify-between gap-2">
			<p class="text-sm" aria-live="polite">
				{change ? dateSummary(change.goal, today) : m.edit_dates()}
			</p>
			<Button
				type="button"
				variant="outline"
				aria-expanded={dates}
				onclick={() => (dates = !dates)}
			>
				{dates ? (nl ? 'Gereed' : 'Done') : nl ? 'Wijzigen' : 'Change'}
			</Button>
		</Field.Group>
		{#if dates}
			<Field.Group class="grid gap-3 sm:grid-cols-2">
				<GoalDate label={m.goal_start()} bind:value={start} invalid={invalidStart} />
				<GoalDate label={m.goal_end()} bind:value={end} invalid={invalidEnd} min={start} />
			</Field.Group>
		{/if}
		{#if change?.review}<p class="text-sm" aria-live="polite">{preview}</p>{/if}
		{#if !change && !invalidStart && !invalidEnd}<Field.Error>{m.edit_changed()}</Field.Error>{/if}
		{#if pending}
			<Field.Field orientation="horizontal">
				<Checkbox {id} bind:checked={include} disabled={saving} />
				<Field.Label for={id}>
					{nl ? 'Deze training ook opslaan' : 'Include this workout'}
				</Field.Label>
			</Field.Field>
		{/if}
		<Collapsible.Root>
			<Collapsible.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						type="button"
						variant="ghost"
						class="group h-auto min-h-11 w-full justify-between whitespace-normal"
					>
						{nl ? 'Meer opties' : 'More options'}
						<ChevronDown
							data-icon="inline-end"
							class="transition-transform group-aria-expanded:rotate-180"
						/>
					</Button>
				{/snippet}
			</Collapsible.Trigger>
			<Collapsible.Content class="flex flex-col gap-4 pt-3">
				<Field.Field orientation="horizontal" class="justify-between">
					<Field.Title>{m.edit_repeat()}</Field.Title>
					<div class="w-32">
						<LocalizedSelect
							label={m.edit_repeat()}
							value={period}
							options={periods.map((value) => ({ value, label: labels[value]() }))}
							onchange={(v: Goal['period']) => (period = v)}
						/>
					</div>
				</Field.Field>
				<Field.Set class="gap-3">
					<Field.Legend>{m.goal_per()}</Field.Legend>
					<ToggleGroup.Root
						type="single"
						spacing={1}
						class="workout-modes w-full rounded-xl bg-muted p-1"
						aria-label={m.edit_measure()}
						value={byTime ? 'minutes' : 'steps'}
						onValueChange={(v: string) => {
							if (v) byTime = v === 'minutes';
						}}
					>
						<ToggleGroup.Item class="h-11 flex-1 rounded-lg" value="steps">
							{#if !byTime}<Check />{:else}<ListOrdered />{/if}{getLocale() === 'nl'
								? 'Oefeningen'
								: 'Exercises'}
						</ToggleGroup.Item>
						<ToggleGroup.Item class="h-11 flex-1 rounded-lg" value="minutes">
							{#if byTime}<Check />{:else}<Timer />{/if}{m.edit_duration()}
						</ToggleGroup.Item>
					</ToggleGroup.Root>
				</Field.Set>
				{#if showSimulation && change}<Simulation {data} {today} goal={change.goal} />{/if}
			</Collapsible.Content>
		</Collapsible.Root>
	</Field.Group>
	<Dialog.Footer class="shrink-0 flex-col border-t px-5 py-4 sm:flex-col">
		{#if error}<Field.Error>{error}</Field.Error>{/if}
		<Button
			type="submit"
			class="h-auto min-h-11 w-full whitespace-normal"
			disabled={!change || saving}
		>
			{enable
				? nl
					? 'Voortgang bijhouden en doel instellen'
					: 'Enable tracking and set goal'
				: change?.review
					? m.edit_review()
					: editing
						? m.goal_save()
						: nl
							? 'Mijn doel instellen'
							: 'Set my goal'}
		</Button>
	</Dialog.Footer>
</form>
