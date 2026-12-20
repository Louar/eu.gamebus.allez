<script lang="ts">
	import { untrack } from 'svelte';
	import { dayOffset, periods, type Goal } from '#lib/goals.js';
	import { saveGoal, type history } from '#lib/history.js';
	import { goalChange, suggestedStart, validDate } from '#lib/goal-edit.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import GoalDate from './GoalDate.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Timer, Check, ListOrdered } from '@lucide/svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import Simulation from './Simulation.svelte';
	import { date, labels, range } from './edit-labels.js';

	let {
		data,
		today,
		editing,
		close
	}: {
		data: Awaited<ReturnType<typeof history>>;
		today: string;
		editing?: Goal;
		close: () => void;
	} = $props();
	const initial = untrack(
		() => editing ?? data.goals.find((g) => g.start <= today && (!g.end || g.end >= today))
	);
	const createdAt = new Date();
	let start = $state(untrack(() => editing?.start ?? suggestedStart(data.goals, today)));
	let end = $state(untrack(() => editing?.end ?? ''));
	let period = $state<Goal['period']>(initial?.period ?? 'weekly');
	let frequency = $state(initial?.minimumNrOfWorkouts ?? 3);
	let byTime = $state(!initial?.minimumNrOfExercises);
	let minutes = $state((initial?.minimumDuration ?? 600) / 60);
	let exercises = $state(initial?.minimumNrOfExercises ?? 5);
	let quality = $state(initial?.minimumQuality);
	let saving = $state(false);
	let error = $state('');
	const invalidStart = $derived(!validDate(start));
	const invalidEnd = $derived(!!end && (!validDate(end) || end < start));
	const invalidQuality = $derived(
		quality != null && (!Number.isInteger(quality) || quality < 0 || quality > 100)
	);
	const draft = $derived<Goal>({
		start,
		end: end || undefined,
		period,
		createdAt,
		minimumNrOfWorkouts: frequency,
		minimumQuality: quality ?? undefined,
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
		try {
			if (await saveGoal(draft, editing, change.token)) close();
			else error = m.edit_changed();
		} catch {
			error = m.goal_storage_error();
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Header>
	<Dialog.Title>{editing ? m.edit_title() : m.goal_new()}</Dialog.Title>
	<Dialog.Description>{m.goal_hint()}</Dialog.Description>
</Dialog.Header>
<form onsubmit={submit} class="flex min-w-0 flex-col gap-5">
	<Field.Group class="gap-5">
		<Field.Group class="grid min-w-0 items-center gap-3 sm:grid-cols-2">
			<QuickCounter label={m.goal_count()} bind:value={frequency} max={Number.MAX_SAFE_INTEGER} />
			<Field.Field>
				<Field.Title>{m.edit_repeat()}</Field.Title>
				<LocalizedSelect
					label={m.edit_repeat()}
					value={period}
					options={periods.map((value) => ({ value, label: labels[value]() }))}
					onchange={(v: Goal['period']) => (period = v)}
				/>
			</Field.Field>
		</Field.Group>
		<Field.Set class="gap-3">
			<Field.Legend>{m.goal_per()}</Field.Legend>
			<ToggleGroup.Root
				type="single"
				spacing={1}
				class="w-full rounded-xl bg-muted p-1"
				aria-label={m.edit_measure()}
				value={byTime ? 'minutes' : 'steps'}
				onValueChange={(v: string) => {
					if (v) byTime = v === 'minutes';
				}}
			>
				<ToggleGroup.Item
					class="h-11 flex-1 rounded-lg data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:shadow-sm"
					value="steps"
				>
					{#if !byTime}<Check />{:else}<ListOrdered />{/if}{getLocale() === 'nl'
						? 'Oefeningen'
						: 'Exercises'}
				</ToggleGroup.Item>
				<ToggleGroup.Item
					class="h-11 flex-1 rounded-lg data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:shadow-sm"
					value="minutes"
				>
					{#if byTime}<Check />{:else}<Timer />{/if}{m.edit_duration()}
				</ToggleGroup.Item>
			</ToggleGroup.Root>
			{#if byTime}
				<QuickCounter
					clock="minutes"
					label={m.goal_minutes()}
					bind:value={minutes}
					max={Math.floor(Number.MAX_SAFE_INTEGER / 60)}
				/>
			{:else}
				<QuickCounter label={m.goal_steps()} bind:value={exercises} max={Number.MAX_SAFE_INTEGER} />
			{/if}
		</Field.Set>
		<Field.Field data-invalid={invalidQuality || undefined}>
			<Field.Label for="edit-quality">{m.edit_form()}</Field.Label>
			<Input
				id="edit-quality"
				type="number"
				min={0}
				max={100}
				placeholder={m.edit_none()}
				aria-invalid={invalidQuality}
				bind:value={quality}
			/>
			{#if invalidQuality}<Field.Error>{m.edit_quality_error()}</Field.Error>{/if}
		</Field.Field>
		<Field.Group class="grid gap-3 sm:grid-cols-2">
			<GoalDate label={m.goal_start()} bind:value={start} invalid={invalidStart} />
			<GoalDate label={m.goal_end()} bind:value={end} invalid={invalidEnd} min={start} />
		</Field.Group>
		{#if invalidStart || invalidEnd}
			<Field.Error>{m.edit_dates()}</Field.Error>
		{:else if change}
			<p class="text-sm" aria-live="polite">{preview}</p>
			<Simulation {data} {today} goal={change.goal} />
		{:else if !invalidQuality}
			<Field.Error>{m.edit_changed()}</Field.Error>
		{/if}
		{#if error}<Field.Error>{error}</Field.Error>{/if}
	</Field.Group>
	<Dialog.Footer class="flex-row justify-end">
		<Button variant="outline" type="button" disabled={saving} onclick={close}>
			{m.edit_cancel()}
		</Button>
		<Button type="submit" disabled={!change || saving}>
			{change?.review ? m.edit_review() : m.goal_save()}
		</Button>
	</Dialog.Footer>
</form>
