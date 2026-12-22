<script lang="ts">
	import { untrack } from 'svelte';
	import { dayOffset, periods, type Goal } from '#lib/goals.js';
	import { recording, saveGoal, type HistoryData, type saveWorkout } from '#lib/history.js';
	import { saving as tracking } from '#lib/preferences.js';
	import { goalChange, suggestedDuration, suggestedStart, validDate } from '#lib/goal-edit.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import GoalDate from './GoalDate.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { ChevronDown, ListOrdered, ShieldCheck, Target, Timer, X } from '@lucide/svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import Simulation from './Simulation.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { commitment, date, dateSummary, range } from './edit-labels.js';
	import TimePerWorkout from './TimePerWorkout.svelte';
	import Commitment from './Commitment.svelte';
	import { limits } from '#lib/commitment.js';

	let {
		data,
		today,
		editing,
		current,
		recapSeconds,
		upward = false,
		pending,
		showSimulation = true,
		onsaved,
		close
	}: {
		data: HistoryData;
		today: string;
		editing?: Goal;
		current?: Goal;
		recapSeconds?: number;
		upward?: boolean;
		pending?: Parameters<typeof saveWorkout>;
		showSimulation?: boolean;
		onsaved?: (included: boolean) => void;
		close: () => void;
	} = $props();
	const nl = getLocale() === 'nl';
	const id = $props.id();
	const enable = !recording();
	// Seed a successor from the current goal without editing its historical dates.
	const initial = untrack(() => editing ?? current);
	const maxFrequency = limits.frequency;
	const maxSeconds = limits.seconds;
	const createdAt = new Date();
	let start = $state(
		untrack(() => (current ? today : (editing?.start ?? suggestedStart(data.goals, today))))
	);
	let end = $state(initial?.end ?? '');
	let period = $state<Goal['period']>(initial?.period ?? 'weekly');
	let frequency = $state(Math.min(maxFrequency, initial?.minimumNrOfWorkouts ?? 3));
	let byTime = $state(!initial?.minimumNrOfExercises);
	let seconds = $state(
		untrack(() =>
			initial?.minimumDuration
				? Math.min(initial.minimumDuration, maxSeconds)
				: suggestedDuration(data.workouts, today, maxSeconds, recapSeconds)
		)
	);
	let exercises = $state(initial?.minimumNrOfExercises ?? 5);
	const repeatLabels = nl
		? {
				daily: 'Dagelijks',
				weekly: 'Wekelijks',
				biweekly: 'Elke twee weken',
				monthly: 'Maandelijks'
			}
		: { daily: 'Daily', weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly' };
	const frequencyLabels = nl
		? {
				daily: 'Trainingen per dag',
				weekly: 'Trainingen per week',
				biweekly: 'Trainingen per twee weken',
				monthly: 'Trainingen per maand'
			}
		: {
				daily: 'Workouts per day',
				weekly: 'Workouts per week',
				biweekly: 'Workouts every two weeks',
				monthly: 'Workouts per month'
			};
	let include = $state(false);
	let saving = $state(false);
	let error = $state('');
	const invalidStart = $derived(!validDate(start) || (!!current && start < today));
	const invalidEnd = $derived(!!end && (!validDate(end) || end < start));
	const draft = $derived<Goal>({
		start,
		end: end || undefined,
		period,
		createdAt,
		minimumNrOfWorkouts: frequency,
		minimumQuality: initial?.minimumQuality,
		...(byTime ? { minimumDuration: seconds } : { minimumNrOfExercises: exercises })
	});
	const change = $derived(invalidStart ? undefined : goalChange(data.goals, draft, editing));
	const appliesToday = $derived(
		change?.review && start <= today && (!change.goal.end || change.goal.end >= today)
	);
	let reviewing = $state(false);
	let reviewToken = $state('');

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!change || saving || reviewing) return;
		if (enable || change.review) {
			reviewToken = change.token;
			reviewing = true;
		} else void save(change.token);
	}

	async function save(token: string) {
		if (saving) return;
		reviewing = false;
		if (!change || change.token !== token) {
			error = m.edit_changed();
			return;
		}
		saving = true;
		const workout = include ? pending : undefined;
		try {
			if (await saveGoal(draft, editing, token, { enable, include: workout })) {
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
		{current
			? nl
				? 'Doel beheren'
				: 'Manage goal'
			: editing
				? m.edit_title()
				: nl
					? 'Persoonlijk doel instellen'
					: 'Set a personal goal'}
	</Dialog.Title>
	<Dialog.Description>
		{nl ? 'Je kunt je doel later altijd aanpassen.' : 'You can always change your goal later.'}
	</Dialog.Description>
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
		<Field.Set class="gap-3 rounded-2xl bg-studio-paper p-4">
			<div class="flex items-center justify-between gap-2">
				<Field.Title>{frequencyLabels[period]}</Field.Title>
				<QuickCounter inline label={m.goal_count()} bind:value={frequency} max={maxFrequency} />
			</div>
			<div class="border-t pt-3">
				{#if byTime}
					<TimePerWorkout bind:seconds max={maxSeconds} />
				{:else}
					<div class="flex items-center justify-between gap-2">
						<Field.Title>{nl ? 'Oefeningen per training' : 'Exercises per workout'}</Field.Title>
						<QuickCounter
							inline
							label={m.goal_steps()}
							bind:value={exercises}
							max={Number.MAX_SAFE_INTEGER}
						/>
					</div>
				{/if}
			</div>
		</Field.Set>
		{#if initial?.minimumQuality !== undefined}<p>
				{m.edit_threshold({ n: initial.minimumQuality })}
			</p>{/if}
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
						variant="secondary"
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
					<div class="w-44">
						<LocalizedSelect
							label={m.edit_repeat()}
							value={period}
							options={periods.map((value) => ({ value, label: repeatLabels[value] }))}
							onchange={(v: Goal['period']) => (period = v)}
						/>
					</div>
				</Field.Field>
				<Field.Field orientation="horizontal" class="flex-wrap gap-2">
					<Field.Title id="workout-focus">{nl ? 'Trainingsfocus' : 'Workout focus'}</Field.Title>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						class="ml-auto"
						aria-labelledby="workout-focus"
						bind:value={
							() => (byTime ? 'minutes' : 'steps'),
							(v: string) => {
								if (v) byTime = v === 'minutes';
							}
						}
					>
						<ToggleGroup.Item class="h-11 px-2" value="steps">
							<ListOrdered />{nl ? 'Oefeningen' : 'Exercises'}
						</ToggleGroup.Item>
						<ToggleGroup.Item class="h-11 px-2" value="minutes">
							<Timer />{m.edit_duration()}
						</ToggleGroup.Item>
					</ToggleGroup.Root>
				</Field.Field>
				{#if showSimulation && change}<Simulation {data} {today} goal={change.goal} />{/if}
				<Field.Group class="gap-3">
					<GoalDate
						label={m.goal_start()}
						bind:value={start}
						invalid={invalidStart}
						min={current ? today : undefined}
					/>
					<GoalDate label={m.goal_end()} bind:value={end} invalid={invalidEnd} min={start} />
				</Field.Group>
			</Collapsible.Content>
		</Collapsible.Root>
	</Field.Group>
	<Dialog.Footer
		class="max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-t px-5 py-4 sm:flex-col"
	>
		{#if change}
			<Commitment
				{draft}
				{data}
				{today}
				{recapSeconds}
				upward={upward &&
					current?.minimumDuration === draft.minimumDuration &&
					current?.minimumNrOfExercises === draft.minimumNrOfExercises &&
					current?.minimumNrOfWorkouts === frequency}
				dates={dateSummary(change.goal, today)}
				apply={(target: Goal) => {
					frequency = target.minimumNrOfWorkouts;
					if (target.minimumDuration) seconds = target.minimumDuration;
					else exercises = target.minimumNrOfExercises!;
				}}
			/>
		{/if}
		{#if error}<Field.Error>{error}</Field.Error>{/if}
		<Button
			type="submit"
			class="h-auto min-h-11 w-full whitespace-normal"
			disabled={!change || saving}
		>
			<Target data-icon="inline-start" />
			{change?.review
				? m.edit_review()
				: initial
					? m.goal_save()
					: nl
						? 'Doel instellen'
						: 'Set goal'}
		</Button>
	</Dialog.Footer>
</form>

<AlertDialog.Root bind:open={reviewing}>
	<AlertDialog.Content class="max-h-[92dvh] overflow-y-auto">
		<AlertDialog.Header>
			{#if enable}<AlertDialog.Media><ShieldCheck /></AlertDialog.Media>{/if}
			<AlertDialog.Title>
				{enable
					? nl
						? 'Voortgang bijhouden op dit apparaat?'
						: 'Track progress on this device?'
					: m.edit_confirm()}
			</AlertDialog.Title>
			<AlertDialog.Description class="flex flex-col gap-3">
				{#if enable}
					<span>
						{nl
							? 'Om je voortgang te tonen bewaart Alez je doel en trainingsresultaten in deze browser. Denk aan de datum, duur, oefeningen en eventuele scores. Camerabeelden worden nooit opgeslagen.'
							: 'To show your progress, Alez saves your goal and workout results in this browser. This includes dates, duration, exercises and any scores. Camera video is never saved.'}
					</span>
					<span>
						{nl
							? 'Je kunt het bijhouden uitschakelen en je gegevens verwijderen in Instellingen. Voor GameBus-trainingen worden resultaten apart met GameBus gedeeld.'
							: 'You can turn off tracking and delete your data in Settings. GameBus workouts share results with GameBus separately.'}
					</span>
					{#if pending}<strong class="text-foreground">
							{include
								? nl
									? 'Deze training wordt ook opgeslagen.'
									: 'This workout will also be saved.'
								: nl
									? 'Deze training wordt niet opgeslagen.'
									: 'This workout won’t be saved.'}
						</strong>{/if}
				{/if}
				{#if change?.review}
					<span>{dateSummary(change.goal, today)}</span>
					<strong class="text-foreground">{commitment(change.goal, true)}</strong>
					<span>
						{nl ? 'Je eerdere resultaten blijven bewaard.' : 'Your previous results will be kept.'}
					</span>
				{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		{#if change?.review}
			<Collapsible.Root>
				<Collapsible.Trigger
					class="group flex min-h-11 w-full items-center justify-between text-sm"
				>
					{nl ? 'Hoe werkt dit?' : 'How this works'}<ChevronDown
						class="size-4 group-aria-expanded:rotate-180"
					/>
				</Collapsible.Trigger>
				<Collapsible.Content class="flex flex-col gap-2 text-sm text-muted-foreground">
					{#if appliesToday}<span>{m.edit_today()}</span>{/if}
					{#if change.goal.minimumQuality !== undefined}<span>
							{m.edit_threshold({ n: change.goal.minimumQuality })}
						</span>{/if}
					{#if editing}<span>{m.edit_original({ dates: range(editing) })}</span>{/if}
					{#if change.replace}
						<span>
							{nl
								? `Je nieuwe doel vervangt het doel dat op ${date(start)} begint.`
								: `This replaces the goal that starts on ${date(start)}.`}
						</span>
					{/if}
					{#if change.shorten}
						<span>
							{m.edit_previous({
								start: date(change.shorten.start),
								end: date(dayOffset(start, -1))
							})}
						</span>
					{/if}
					{#if change.capped}<span>{m.edit_capped({ date: date(change.capped) })}</span>{/if}
				</Collapsible.Content>
			</Collapsible.Root>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => save(reviewToken)} disabled={saving}>
				{enable
					? nl
						? 'Bijhouden inschakelen en opslaan'
						: 'Enable tracking and save'
					: m.goal_save()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
