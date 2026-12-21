<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import QuickCounter from '#lib/QuickCounter.svelte';
	import { clock } from '#lib/words.js';
	import * as m from '#lib/paraglide/messages.js';
	import { localDay, validMoment, type Goal, type Plan, type Period } from '#lib/goals.js';
	import { removePlan, savePlan, reschedulePlan } from '#lib/history.js';
	import { currentChoices, prepareToday } from '#lib/today.js';
	import { preferences } from '#lib/preferences.js';
	import { futureStart } from '#lib/calendar.js';
	import { schedule } from '#lib/planning.js';
	import { full, date, requirement } from './labels';
	let {
		goal,
		row,
		plan,
		selected,
		now,
		close
	}: { goal: Goal; row: Period; plan?: Plan; selected?: string; now: Date; close: () => void } =
		$props();
	const options = $derived(
		row.entries.filter(({ day }) => validMoment(day, '23:59', now, row.end))
	);
	let day = $state(
		untrack(() => options.find((o) => o.day === (selected ?? plan?.day))?.day ?? options[0]?.day)
	);
	const earliest = $derived(day === localDay(now) ? now.getHours() * 60 + now.getMinutes() + 1 : 0);
	let minutes = $state(
		untrack(() => {
			if (plan) return Number(plan.time.slice(0, 2)) * 60 + Number(plan.time.slice(-2));
			return day === localDay(now)
				? Math.min(1439, Math.max(1080, now.getHours() * 60 + now.getMinutes() + 15))
				: 1080;
		})
	);
	let cue = $state(untrack(() => plan?.cue ?? ''));
	let failed = $state(false);
	let busy = $state(false);
	const time = $derived(clock(Math.max(earliest, minutes)));
	const valid = $derived(day && validMoment(day, time, now, row.end));
	async function commit(remove = false) {
		if (busy) return;
		busy = true;
		try {
			if (remove && plan) await removePlan(plan);
			else {
				const start = valid && futureStart(`${day}T${time}`, new Date());
				if (!start) throw new Error('invalid-plan');
				if (plan) await reschedulePlan(plan, start, cue.trim());
				else {
					const choices = currentChoices();
					const { workout } = prepareToday({ goals: [goal], workouts: [] }, day, choices);
					await savePlan(schedule(start, workout, $preferences, choices, goal.start, cue.trim()));
				}
			}
			close();
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Header><Dialog.Title>{m.dash_plan()}</Dialog.Title></Dialog.Header>
<Field.Group class="gap-4">
	<Field.Field>
		<Field.Label for="plan-day">{m.dash_day()}</Field.Label>
		<Select.Root
			type="single"
			value={day}
			onValueChange={(v: string) => {
				if (v) day = v;
			}}
		>
			<Select.Trigger id="plan-day" class="w-full">
				{day ? full(day) : m.dash_invalid()}
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					{#each options as option (option.day)}<Select.Item
							value={option.day}
							label={full(option.day)}
						>
							{full(option.day)}
						</Select.Item>{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	</Field.Field>
	<QuickCounter
		label={m.dash_time()}
		clock="time"
		{earliest}
		max={1439}
		bind:value={() => Math.max(minutes, earliest), (v: number) => (minutes = v)}
	/>
	<Field.Field>
		<Field.Label for="cue">{m.dash_cue()}</Field.Label><Input
			id="cue"
			placeholder={m.dash_example()}
			maxlength={64}
			bind:value={cue}
		/>
	</Field.Field>
</Field.Group>
<p class="rounded-xl bg-muted p-4 wrap-anywhere" aria-live="polite">
	{valid
		? m.dash_commit({
				day: date(day, { weekday: 'long' }),
				time,
				cue: cue.trim() ? `, ${cue.trim()}` : '',
				target: requirement(goal)
			})
		: m.dash_invalid()}
</p>
<Dialog.Description>
	{m.dash_note()}
	{plan?.exportedAt ? m.schedule_external() : ''}
</Dialog.Description>
{#if failed}<p role="alert">{m.goal_storage_error()}</p>{/if}
<Dialog.Footer>
	{#if plan}<Button variant="outline" onclick={() => commit(true)}>
			{m.dash_remove()}
		</Button>{/if}<Button disabled={busy || !valid} onclick={() => commit()}>
		{m.dash_save()}
	</Button>
</Dialog.Footer>
