<script lang="ts">
	import { onMount } from 'svelte';
	import { ChevronDown, Download, Play, Trash2 } from '@lucide/svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { openPlans, removePlan } from './history';
	import { pendingPlans, type Scheduled, type Plan } from './planning';
	import { localDay } from './goals';
	import { plannedSeconds, workoutTitle } from './calendar';
	import { exportPlan } from './export-plan';
	import { startWorkout } from './start';
	import { updateLocked } from './offline';
	import { name, reps } from './words';
	import Editor from './Plan.svelte';

	let { hasToday = $bindable(false) }: { hasToday?: boolean } = $props();
	const nl = getLocale() === 'nl';
	const month = new Intl.DateTimeFormat(getLocale(), { month: 'short' });
	const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: 'long' });
	const removeLabel = nl ? 'Planning verwijderen' : 'Remove plan';
	let appointments = $state.raw<Scheduled[]>([]);
	let now = $state.raw(new Date());
	let failed = $state(false);
	const plans = $derived(pendingPlans(appointments, now));
	const today = $derived(localDay(now));
	$effect(() => {
		hasToday = plans[0]?.day === today;
	});
	onMount(() => {
		const subscription = openPlans.subscribe({
			next: (value) => (appointments = value),
			error: () => (failed = true)
		});
		const refresh = () => (now = new Date());
		const timer = setInterval(refresh, 30000);
		window.addEventListener('focus', refresh);
		return () => {
			subscription.unsubscribe();
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
		};
	});
	async function act(action: () => unknown) {
		failed = false;
		try {
			await action();
		} catch {
			failed = true;
		}
	}
</script>

{#snippet appointment(plan: Plan)}
	{@const workout = plan.routine.workout}
	{@const title = workoutTitle(plannedSeconds(workout), nl)}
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
				onclick={() => act(() => startWorkout(workout, plan.id))}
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
						{m.setup_auto_short()}: {m.setup_s({ n: workout.rest ?? 0 })}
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
					onclick={() => act(() => exportPlan(plan))}
				>
					<Download data-icon="inline-start" />{nl
						? 'Download agendabestand'
						: 'Download calendar event'}
				</Button>
			</Collapsible.Content>
		</Collapsible.Root>
	</article>
{/snippet}

{#if failed}<p role="alert">{m.goal_storage_error()}</p>{/if}
{#if plans.length}
	{#key plans[0].id}{@render appointment(plans[0])}{/key}
	{#if plans.length > 1}
		<Collapsible.Root>
			<Collapsible.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="secondary" class="group min-h-11 w-full justify-between">
						{m.schedule_others({ count: plans.length - 1 })}
						<ChevronDown
							data-icon="inline-end"
							class="transition-transform group-aria-expanded:rotate-180"
						/>
					</Button>
				{/snippet}
			</Collapsible.Trigger>
			<Collapsible.Content class="flex flex-col gap-3 pt-3">
				{#each plans.slice(1) as plan (plan.id)}{@render appointment(plan)}{/each}
			</Collapsible.Content>
		</Collapsible.Root>
	{/if}
{/if}
