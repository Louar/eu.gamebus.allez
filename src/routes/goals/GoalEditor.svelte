<script lang="ts">
	import { untrack } from 'svelte';
	import { dayOffset, periods, type Goal } from '#lib/goals.js';
	import { recording, saveGoal, type HistoryData, type saveWorkout } from '#lib/history.js';
	import { saving as tracking } from '#lib/preferences.js';
	import { maxSeconds } from '#lib/today.js';
	import { goalChange, suggestedDuration, suggestedStart, validDate } from '#lib/goal-edit.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import GoalDate from './GoalDate.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Timer, Check, ListOrdered } from '@lucide/svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import Simulation from './Simulation.svelte';
	import { date, dateSummary, labels, range, timeLabel } from './edit-labels.js';
	import { exercises as exerciseLabel } from './labels.js';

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
	let minutes = $state(
		untrack(
			() =>
				(initial?.minimumDuration ??
					suggestedDuration(data.workouts, today, maxSeconds, recapSeconds)) / 60
		)
	);
	let exercises = $state(initial?.minimumNrOfExercises ?? 5);
	let dates = $state(false);
	let more = $state(false);
	let include = $state(false);
	function options(values: number[], selected: number, label: (n: number) => string) {
		return [...new Set([...values, selected])]
			.sort((a, b) => a - b)
			.map((n) => ({ value: String(n), label: label(n) }));
	}
	const frequencies = $derived(
		options(
			[1, 2, 3, 4, 5, 6, 7],
			frequency,
			(n) => `${n} ${nl ? 'keer' : n === 1 ? 'time' : 'times'}`
		)
	);
	const amounts = $derived(
		byTime
			? options([30, 60, 90, 120, 180, 300, 600, 900, 1200, 1800], minutes * 60, timeLabel)
			: options([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], exercises, exerciseLabel)
	);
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
		...(byTime ? { minimumDuration: minutes * 60 } : { minimumNrOfExercises: exercises })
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

<Dialog.Header>
	<Dialog.Title>
		{editing ? m.edit_title() : nl ? 'Wil je dit vaker doen?' : 'Want to do this more often?'}
	</Dialog.Title>
	<Dialog.Description class="sr-only">{m.goal_hint()}</Dialog.Description>
</Dialog.Header>
<form onsubmit={submit} class="flex min-w-0 flex-col gap-5">
	<Field.Group class="gap-3">
		<Field.Group
			class="flex-row flex-wrap items-center gap-2 rounded-2xl bg-studio-paper p-4 text-lg font-medium"
		>
			{nl ? 'Ik wil' : 'I want to exercise'}
			<div class="max-w-full">
				<LocalizedSelect
					label={m.goal_count()}
					options={frequencies}
					value={String(frequency)}
					onchange={(v) => (frequency = Number(v))}
				/>
			</div>
			per {labels[period]()}
			{nl ? 'telkens' : byTime ? 'for' : 'and do'}
			<div class="max-w-full">
				<LocalizedSelect
					label={byTime ? m.edit_duration() : m.goal_steps()}
					options={amounts}
					value={String(byTime ? minutes * 60 : exercises)}
					onchange={(v) => {
						if (byTime) minutes = Number(v) / 60;
						else exercises = Number(v);
					}}
				/>
			</div>
			{nl ? (byTime ? 'bewegen.' : 'doen.') : 'each time.'}
		</Field.Group>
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
		{#if enable}
			<p class="text-sm">
				{nl
					? 'Je trainingsresultaten worden op dit apparaat opgeslagen zodat je je voortgang kunt volgen. Camerabeelden worden nooit opgeslagen.'
					: 'Your workout results will be saved on this device so you can follow your progress. Camera video is never saved.'}
			</p>
		{/if}
		{#if pending}
			<Field.Field orientation="horizontal">
				<Checkbox {id} bind:checked={include} disabled={saving} />
				<Field.Label for={id}>
					{nl ? 'Deze training ook opslaan' : 'Include this workout'}
				</Field.Label>
			</Field.Field>
		{/if}
		{#if error}<Field.Error>{error}</Field.Error>{/if}
		<Button type="submit" class="min-h-11 whitespace-normal" disabled={!change || saving}>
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
		<Field.Group class="flex-row flex-wrap justify-between gap-1">
			<Button type="button" variant="ghost" aria-expanded={more} onclick={() => (more = !more)}>
				{more ? (nl ? 'Minder opties' : 'Fewer options') : nl ? 'Meer opties' : 'More options'}
			</Button>
			<Button variant="ghost" type="button" disabled={saving} onclick={close}>
				{m.edit_cancel()}
			</Button>
		</Field.Group>
		{#if more}
			<Field.Group
				class="flex-row flex-wrap items-center justify-center gap-3 rounded-[20px] bg-studio-paper p-4"
			>
				<QuickCounter
					inline
					label={m.goal_count()}
					bind:value={frequency}
					max={Number.MAX_SAFE_INTEGER}
				/>
				<div class="flex items-center gap-2 whitespace-nowrap">
					<span class="text-base font-medium">
						{frequency === 1 ? m.edit_one_per() : m.edit_many_per()}
					</span>
					<div class="w-28">
						<LocalizedSelect
							label={m.edit_repeat()}
							value={period}
							options={periods.map((value) => ({ value, label: labels[value]() }))}
							onchange={(v: Goal['period']) => (period = v)}
						/>
					</div>
				</div>
			</Field.Group>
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
				{#if byTime && Number.isInteger(minutes)}
					<QuickCounter
						clock="minutes"
						label={m.goal_minutes()}
						bind:value={minutes}
						max={Math.floor(Number.MAX_SAFE_INTEGER / 60)}
					/>
				{:else if !byTime}
					<QuickCounter
						label={m.goal_steps()}
						bind:value={exercises}
						max={Number.MAX_SAFE_INTEGER}
					/>
				{/if}
			</Field.Set>
			{#if showSimulation && change}<Simulation {data} {today} goal={change.goal} />{/if}
		{/if}
	</Field.Group>
</form>
