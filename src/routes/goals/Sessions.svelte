<script lang="ts">
	import type { Entry, Goal } from '#lib/goals.js';
	import { localDay, meets } from '#lib/goals.js';
	import * as m from '#lib/paraglide/messages.js';
	import { Check } from '@lucide/svelte';
	import { date, recap } from './labels';
	let {
		workouts,
		goals,
		inspect
	}: { workouts: Entry[]; goals: Goal[]; inspect: (day: string, entry?: Entry) => void } = $props();
</script>

{#each workouts as w (w)}
	{@const day = localDay(w.start)}
	{@const goal = goals.find((g) => g.start <= day && (!g.end || day <= g.end))}
	<button
		class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-3 text-left text-sm transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4"
		onclick={() => inspect(day, w)}
	>
		<span>
			<strong>{date(day, { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
			<span class="block text-muted-foreground">{recap(w)}</span>
		</span>
		{#if goal && meets(w, goal)}
			<Check aria-hidden="true" class="size-5 shrink-0" /><span class="sr-only">
				{m.goal_hit()}
			</span>
		{/if}
	</button>
{:else}<p class="py-2 text-sm text-muted-foreground">{m.dash_none()}</p>{/each}
