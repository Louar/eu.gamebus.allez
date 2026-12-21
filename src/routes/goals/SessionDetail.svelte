<script lang="ts">
	import type { Entry, Goal } from '#lib/goals.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { elapsed, exercises, reason } from './labels';

	let {
		entry,
		goal,
		today,
		compact = false
	}: { entry: Entry; goal?: Goal; today: string; compact?: boolean } = $props();
	const nl = getLocale() === 'nl';
</script>

<section class="flex flex-col gap-1">
	{#if !compact}
		<h3 class="text-lg font-semibold">
			{elapsed(entry.duration)}
			{nl ? 'bewogen' : 'of exercise'}
		</h3>
		<p>{exercises(entry.exercises)} {nl ? 'voltooid' : 'completed'}</p>
	{/if}
	{#if entry.quality !== undefined && entry.quality >= 0 && entry.quality <= 100}
		<p>{nl ? 'Techniek' : 'Technique'} {entry.quality.toLocaleString(getLocale())}%</p>
	{/if}
	{#if !compact}
		<time class="text-sm text-muted-foreground" datetime={entry.start.toISOString()}>
			{entry.start.toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'long' })}
		</time>
	{/if}
	<p class="mt-2">{goal ? reason(entry, goal, today) : m.progress_empty_day()}</p>
</section>
