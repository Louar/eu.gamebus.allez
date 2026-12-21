<script lang="ts">
	import { onMount } from 'svelte';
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
	<article
		class="flex min-w-0 flex-col gap-2 rounded-2xl border bg-card p-4"
		data-testid="scheduled-workout"
	>
		<strong>
			{plan.scheduledAt.toLocaleDateString(getLocale(), { dateStyle: 'medium' })} · {plan.time} · {workoutTitle(
				plannedSeconds(workout),
				nl
			)}
		</strong>
		{#if plan.cue}<p class="wrap-anywhere">{plan.cue}</p>{/if}
		{#if plan.scheduledAt < now}<p class="text-sm text-muted-foreground">
				{m.schedule_overdue()}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			<Button
				class="min-h-11 flex-1"
				disabled={$updateLocked}
				onclick={() => act(() => startWorkout(workout, plan.id))}
			>
				{m.schedule_start()}
			</Button>
			<Editor {workout} editing={plan} triggerLabel={m.schedule_change()} />
		</div>
		<details>
			<summary class="cursor-pointer py-2 text-sm">{m.schedule_details()}</summary>
			<p>
				{workout.repeat && 'duration' in workout.repeat
					? m.setup_s({ n: workout.repeat.duration })
					: `${m.setup_rounds()}: ${workout.repeat?.rounds ?? 1}`} · {m.setup_auto_short()}: {m.setup_s(
					{ n: workout.rest ?? 0 }
				)}
			</p>
			<ol class="list-inside list-decimal text-sm">
				{#each workout.steps as step, i (i)}
					<li>
						{'exercise' in step ? name(step.exercise) : m.rest_title()} · {'reps' in step
							? reps(step.reps)
							: m.setup_s({
									n: 'hold' in step ? step.hold : 'rest' in step ? step.rest : step.duration
								})}
					</li>
				{/each}
			</ol>
			<p class="my-2 text-sm text-muted-foreground">{m.schedule_external()}</p>
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" onclick={() => act(() => exportPlan(plan))}>
					{nl ? 'Download agendabestand' : 'Download calendar event'}
				</Button>
				<Button variant="ghost" onclick={() => act(() => removePlan(plan))}>
					{m.schedule_cancel()}
				</Button>
			</div>
		</details>
	</article>
{/snippet}

{#if failed}<p role="alert">{m.goal_storage_error()}</p>{/if}
{#if plans.length}
	{#key plans[0].id}{@render appointment(plans[0])}{/key}
	{#if plans.length > 1}
		<details>
			<summary class="cursor-pointer py-2">
				{m.schedule_others({ count: plans.length - 1 })}
			</summary>
			{#each plans.slice(1) as plan (plan.id)}{@render appointment(plan)}{/each}
		</details>
	{/if}
{/if}
