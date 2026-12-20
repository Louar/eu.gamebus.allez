<script lang="ts">
	import type { Entry, Goal } from '#lib/goals.js';
	import { localDay, meets } from '#lib/goals.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { ChevronRight } from '@lucide/svelte';
	import { full, recap } from './labels';
	let {
		workouts,
		goals,
		inspect
	}: { workouts: Entry[]; goals: Goal[]; inspect: (day: string) => void } = $props();
</script>

{#each workouts as w (w)}
	{@const day = localDay(w.start)}
	{@const goal = goals.find((g) => g.start <= day && (!g.end || day <= g.end))}
	<button
		class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-3 text-left text-sm transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4"
		onclick={() => inspect(day)}
	>
		<span>
			{full(day)} · {w.start.toLocaleTimeString(getLocale(), {
				hour: '2-digit',
				minute: '2-digit'
			})}<span class="block text-muted-foreground">{recap(w)}</span>
		</span>
		<span class="flex items-center gap-1 text-right">
			{goal ? (meets(w, goal) ? m.goal_hit() : m.goal_miss()) : m.dash_empty()}<ChevronRight
				class="size-4 shrink-0"
			/>
		</span>
	</button>
{:else}<p class="py-2 text-sm text-muted-foreground">{m.dash_none()}</p>{/each}
