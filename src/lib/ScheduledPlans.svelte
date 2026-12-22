<script lang="ts">
	import { ChevronDown, Download, Play, Trash2 } from '@lucide/svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { removePlan } from './history';
	import { planTitle, scheduledIntent, type Plan } from './planning';
	import { workoutDefaults } from './minimal-workout';
	import { exportPlan } from './export-plan';
	import { startWorkout } from './start';
	import { updateLocked } from './offline';
	import { name, reps } from './words';
	import Editor from './Plan.svelte';

	let { plans, today, now }: { plans: Plan[]; today: string; now: Date } = $props();
	const nl = getLocale() === 'nl';
	const month = new Intl.DateTimeFormat(getLocale(), { month: 'short' });
	const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: 'long' });
	const removeLabel = nl ? 'Planning verwijderen' : 'Remove plan';
	let failed = $state('');
	async function act(action: () => unknown, exporting = false) {
		failed = '';
		try {
			await action();
		} catch {
			failed = exporting
				? nl
					? 'Het exporteren is mislukt. Je planning blijft opgeslagen.'
					: 'Calendar export failed. Your plan is still saved.'
				: m.goal_storage_error();
		}
	}
</script>

{#if failed}<p role="alert">{failed}</p>{/if}
{#each plans as plan (plan.id)}
	{@const workout = plan.routine.workout}
	{@const title = planTitle(plan, nl)}
	{@const date = plan.scheduledAt.toLocaleDateString(getLocale(), { dateStyle: 'medium' })}
	<article
		class="flex min-w-0 flex-col gap-3 rounded-2xl bg-studio-paper p-3 sm:p-4"
		data-testid="scheduled-workout"
	>
		<div class="flex items-center gap-2 sm:gap-3">
			<time
				datetime={plan.day}
				class="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl border bg-card shadow-xs"
				aria-label={date}
			>
				<span class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
					{month.format(plan.scheduledAt)}
				</span>
				<span class="text-xl leading-none font-bold tabular-nums">
					{plan.scheduledAt.getDate()}
				</span>
			</time>
			<div class="min-w-0 flex-1">
				<strong class="block text-base leading-tight tabular-nums first-letter:uppercase">
					{plan.day === today ? (nl ? 'Vandaag' : 'Today') : weekday.format(plan.scheduledAt)} · {plan.time}
				</strong>
				<p class="text-sm text-muted-foreground">{title}</p>
			</div>
			<AlertDialog.Root>
				<AlertDialog.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon-lg"
							class="size-11"
							aria-label={removeLabel}
							title={removeLabel}
						>
							<Trash2 />
						</Button>
					{/snippet}
				</AlertDialog.Trigger>
				<AlertDialog.Content>
					<AlertDialog.Header>
						<AlertDialog.Title>
							{nl ? 'Geplande training verwijderen?' : 'Remove scheduled workout?'}
						</AlertDialog.Title>
						<AlertDialog.Description>
							<span class="block font-medium text-foreground">{date} · {plan.time} · {title}</span>
							{#if plan.exportedAt}{nl
									? 'Verwijder de afspraak ook uit je agenda als je die hebt toegevoegd.'
									: 'If you added this event to your calendar, remove it there separately.'}{/if}
						</AlertDialog.Description>
					</AlertDialog.Header>
					<AlertDialog.Footer>
						<AlertDialog.Cancel class="min-h-11">
							{nl ? 'Behouden' : 'Keep plan'}
						</AlertDialog.Cancel>
						<AlertDialog.Action
							variant="destructive"
							class="min-h-11"
							onclick={() => act(() => removePlan(plan))}
						>
							{removeLabel}
						</AlertDialog.Action>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>
		</div>
		{#if plan.cue}<p class="wrap-anywhere">{plan.cue}</p>{/if}
		{#if plan.scheduledAt < now}<p class="text-sm text-muted-foreground">
				{m.schedule_overdue()}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			<Button
				class="start-workout h-auto min-h-11 flex-1 whitespace-normal"
				disabled={$updateLocked}
				onclick={() =>
					act(() =>
						startWorkout(
							workout,
							plan.id,
							plan.routine.timerOnly || !plan.routine.preferences.camera,
							scheduledIntent(plan)
						)
					)}
			>
				<Play fill="currentColor" data-icon="inline-start" />{m.schedule_start()}
			</Button>
			<Editor {workout} editing={plan} triggerLabel={m.schedule_change()} />
		</div>
		<Collapsible.Root>
			<Collapsible.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" class="group w-full justify-between">
						{m.schedule_details()}
						<ChevronDown
							data-icon="inline-end"
							class="transition-transform group-aria-expanded:rotate-180"
						/>
					</Button>
				{/snippet}
			</Collapsible.Trigger>
			<Collapsible.Content class="flex flex-col gap-3 pt-2">
				<div class="rounded-xl border bg-card px-3 text-sm">
					<p class="border-b py-2 text-muted-foreground">
						{#if workout.repeat && 'rounds' in workout.repeat}{m.setup_rounds()}: {workout.repeat
								.rounds} ·
						{/if}
						{m.setup_auto_short()}: {m.setup_s({ n: workout.rest ?? workoutDefaults.rest })}
					</p>
					<ol class="max-h-60 divide-y overflow-y-auto tabular-nums">
						{#each workout.steps as step, i (i)}
							<li class="flex items-baseline gap-2 py-2">
								<span class="w-5 shrink-0 text-xs text-muted-foreground">{i + 1}.</span>
								<span class="min-w-0 flex-1">
									{'exercise' in step ? name(step.exercise) : m.rest_title()}
								</span>
								<span class="text-muted-foreground">
									{'reps' in step
										? reps(step.reps)
										: m.setup_s({
												n: 'hold' in step ? step.hold : 'rest' in step ? step.rest : step.duration
											})}
								</span>
							</li>
						{/each}
					</ol>
				</div>
				<Button
					variant="outline"
					class="h-auto min-h-11 whitespace-normal"
					onclick={() => act(() => exportPlan(plan), true)}
				>
					<Download data-icon="inline-start" />{nl
						? 'Download agendabestand'
						: 'Download calendar event'}
				</Button>
				<p class="text-sm text-muted-foreground">{m.schedule_external()}</p>
			</Collapsible.Content>
		</Collapsible.Root>
	</article>
{/each}
