<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Goal } from '#lib/goals.js';
	import { criteria, date } from './edit-labels.js';
	import type { history } from '#lib/history.js';
	import { simulate } from '#lib/goal-edit.js';
	import { clock } from '#lib/words.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	let {
		data,
		today,
		goal
	}: { data: Awaited<ReturnType<typeof history>>; today: string; goal: Goal } = $props();
	const result = $derived(simulate(goal, today, data.workouts, data.coverage));
	const target = $derived(goal.minimumNrOfWorkouts);
	const stamp = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
</script>

<section class="flex min-w-0 flex-col gap-2 rounded-2xl bg-studio-paper p-4 text-sm">
	<div aria-live="polite" class="flex flex-col gap-2">
		<div class="flex flex-wrap items-baseline justify-between gap-2">
			<h3 class="font-semibold">{m.edit_try()}</h3>
			{#if result.complete || result.sessions.length}<strong class="tabular-nums">
					{result.count} / {target}
				</strong>{/if}
		</div>
		<p>{date(result.start)} – {date(result.end)}</p>
		{#if result.complete || result.sessions.length}
			<Progress value={Math.min(target, result.count)} max={target} aria-label={m.edit_try()} />
		{/if}
		<p>
			{m.edit_counts({ count: result.count, total: result.sessions.length })}
			{#if result.complete}
				{result.count >= target ? m.edit_met() : m.edit_short({ n: target - result.count })}
			{/if}
		</p>
		{#if !result.complete}
			<p>{criteria(goal).join(' · ')}</p>
			{#if result.unknown}<p>{m.edit_unknown()}</p>{/if}
			{#each result.disabled as gap (gap)}
				<p>{m.edit_disabled({ from: stamp.format(gap.start), to: stamp.format(gap.end) })}</p>
			{/each}
			{#if result.missing}<p>{m.edit_missing()}</p>{/if}
		{/if}
	</div>
	{#if result.sessions.length}
		<details>
			<summary class="cursor-pointer py-2 font-medium">{m.edit_detail()}</summary>
			{#each result.sessions as { workout, missing, matches, gaps } (workout)}
				<div class="flex flex-wrap items-center justify-between gap-2 border-t py-2">
					<div>
						{stamp.format(workout.start)}
						<p class="text-muted-foreground">
							{#if goal.minimumDuration && Number.isFinite(workout.duration)}{clock(
									workout.duration
								)}
							{:else if goal.minimumNrOfExercises && Number.isFinite(workout.exercises)}{m.edit_exercises(
									{ n: workout.exercises }
								)}{/if}
							{#if Number.isFinite(workout.quality)}
								· {workout.quality}%{/if}
						</p>
					</div>
					<div class="font-medium">
						{#if matches}{m.goal_hit()}{/if}
						{#if missing}<p>{m.edit_unavailable()}</p>{/if}
						{#if gaps.seconds}<p>{m.edit_time_gap({ time: clock(gaps.seconds) })}</p>{/if}
						{#if gaps.exercises}<p>{m.edit_count_gap({ n: gaps.exercises })}</p>{/if}
						{#if gaps.quality && Number.isFinite(workout.quality)}<p>
								{m.edit_quality_gap({ n: goal.minimumQuality! })}
							</p>{/if}
					</div>
				</div>
			{/each}
		</details>
	{/if}
	<p class="text-muted-foreground">{m.edit_history()}</p>
</section>
