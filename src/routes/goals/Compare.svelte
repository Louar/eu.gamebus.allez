<script lang="ts">
	import type { history } from '#lib/history.js';
	import type { Goal } from '#lib/goals.js';
	import { samePace } from '#lib/goal-edit.js';
	import * as m from '#lib/paraglide/messages.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Simulation from './Simulation.svelte';
	import { criteria, date, range } from './edit-labels.js';
	let {
		data,
		today,
		goal,
		current,
		edit,
		close
	}: {
		data: Awaited<ReturnType<typeof history>>;
		today: string;
		goal: Goal;
		current?: Goal;
		edit: () => void;
		close: () => void;
	} = $props();
</script>

<Dialog.Header>
	<Dialog.Title>{m.edit_compare({ date: date(goal.start) })}</Dialog.Title>
	<Dialog.Description>{range(goal)}</Dialog.Description>
</Dialog.Header>
<div class="grid min-w-0 gap-3 text-sm min-[390px]:grid-cols-2">
	{#each current ? [current, goal] : [goal] as item (item.start)}
		<div class="flex flex-col gap-2">
			<h3 class="text-muted-foreground">{item === current ? m.edit_now() : m.edit_next()}</h3>
			{#each criteria(item) as line (line)}<p class:font-semibold={item === goal}>{line}</p>{/each}
		</div>
	{/each}
</div>
{#if current}
	<p class="text-sm">
		{#if samePace(current, goal)}<strong>{m.edit_same()}</strong>{/if}
		{#if current.minimumDuration && goal.minimumNrOfExercises}{m.edit_switch()}
		{:else if current.minimumNrOfExercises && goal.minimumDuration}{m.edit_reverse()}{/if}
		{#if current.minimumQuality !== goal.minimumQuality}{m.edit_threshold_change()}{/if}
	</p>
{/if}
<Simulation {data} {today} {goal} />
<Dialog.Footer>
	<Button variant="outline" onclick={edit}>{m.edit_action()}</Button>
	<Button onclick={close}>{m.edit_done()}</Button>
</Dialog.Footer>
