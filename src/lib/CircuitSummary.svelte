<script lang="ts">
	import Info from '@lucide/svelte/icons/info';
	import Play from '@lucide/svelte/icons/play';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { circuitSummary } from './circuit-summary';
	import Demo from './Demo.svelte';
	import type { ExerciseId } from './motion';
	import { intensityName, name, groupName } from './words';
	import type { Workout } from './workout';

	let { workout, detailed = false }: { workout: Workout; detailed?: boolean } = $props();
	const s = $derived(circuitSummary(workout));
	const labels = {
		...intensityName,
		mixed: m.summary_mixed,
		varies: m.summary_varies,
		unavailable: m.summary_unavailable
	};
	const traits: Record<string, () => string> = {
		standing: m.picker_standing,
		floor: m.picker_floor,
		seated: m.phase_seated,
		wall: m.home_wall,
		chair: m.picker_chair,
		jumping: m.summary_jumping
	};
	const possible = $derived([...s.possible].filter((key) => !s.required.has(key)));
	const requirements = $derived.by(() => {
		const items = [...s.required].map((key) => traits[key]());
		if (!s.possible.has('wall') && !s.possible.has('chair')) items.push(m.summary_no_equipment());
		if (!s.possible.has('jumping')) items.push(m.home_quiet());
		return items.join(' · ');
	});
	function clock(seconds: bigint) {
		return `${seconds / 60n}:${String(seconds % 60n).padStart(2, '0')}`;
	}
	function target(seconds: bigint, reps: bigint) {
		const count = reps === 1n ? m.rep_one() : m.rep_many({ n: String(reps) });
		return reps ? (seconds ? `${clock(seconds)} + ${count}` : count) : clock(seconds);
	}
</script>

{#snippet demo(id: ExerciseId)}
	<Popover.Root>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					type="button"
					variant="outline"
					size="sm"
					class="h-auto max-w-full text-left whitespace-normal"
					aria-label={m.summary_demo({ exercise: name(id) })}
				>
					<Play data-icon="inline-start" />{name(id)}
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-64 max-w-[90vw]">
			<Popover.Title>{name(id)}</Popover.Title>
			<Demo exercise={id} />
		</Popover.Content>
	</Popover.Root>
{/snippet}

<div data-circuit-summary class="flex min-w-0 flex-col gap-2 text-sm wrap-anywhere tabular-nums">
	{#if detailed && workout.trainer}
		{#if workout.trainer.name}<h3 class="text-lg font-semibold">{workout.trainer.name}</h3>{/if}
		{#if workout.trainer.message}<p class="whitespace-pre-line">{workout.trainer.message}</p>{/if}
	{/if}
	{#if !s.count}
		<p>{m.summary_empty()}</p>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-2">
			<strong class="text-base">
				{s.cap === null ? m.home_total_time() : m.summary_limit()}: {target(
					s.total,
					s.cap === null ? s.reps : 0n
				)}
			</strong>
			<Popover.Root>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="secondary" size="sm">
							{m.home_intensity()}: {labels[s.intensity]()}
							<Info data-icon="inline-end" />
						</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content class="max-h-[70dvh] max-w-[90vw] overflow-auto wrap-anywhere">
					<Popover.Title>{m.home_intensity()}: {labels[s.intensity]()}</Popover.Title>
					<p>{m.summary_rule()}</p>
					{#if s.uncertain}<p>{m.summary_targets()}</p>{/if}
					<ul>
						{#each s.breakdown as item (item.band)}
							<li>
								{intensityName[item.band]()}:
								{#if item.min !== item.max}{clock(item.min)}–{/if}{target(item.max, item.reps)}
							</li>
						{/each}
					</ul>
					<p>{m.summary_range()}</p>
					<p>{m.summary_pace()}</p>
				</Popover.Content>
			</Popover.Root>
		</div>
		<p>
			{m.summary_count({ n: s.count })} · {s.cap === null
				? `${m.setup_rounds()}: ${s.rounds} · `
				: ''}{s.uncertain ? m.summary_targets() : m.summary_intervals({ n: String(s.intervals) })}
		</p>
		<p>
			{m.summary_work()}: {target(s.work, s.reps)}{#if s.hold > 0n}
				({m.summary_hold()}: {clock(s.hold)}){/if} · {m.rest_title()}: {clock(s.rest)}
		</p>
		{#if s.possible.size}
			{#if requirements}<p class="text-muted-foreground">{requirements}</p>{/if}
			{#if possible.length}<p>
					{m.summary_possible({ items: possible.map((key) => traits[key]()).join(', ') })}
				</p>{/if}
		{/if}
		{#if s.conflict}<p class="text-destructive">{m.summary_conflict()}</p>{/if}
		{#if s.skipped}<p>{m.summary_skipped({ n: s.skipped })}</p>{/if}
		{#if s.uncertain}<p>{m.summary_cap_pace()}</p>
		{:else if s.cutoff}<p>
				{s.cutoff === 'work' ? m.summary_cut_work() : m.summary_cut_rest()}
			</p>{/if}
		{#if detailed}
			<h4 class="font-semibold">{m.summary_sequence()}</h4>
			<ol class="flex flex-col gap-2">
				{#each s.rows as row, i (i)}
					<li class="flex flex-col gap-1 border-t pt-2">
						{#if row.before > 0n}<p class="text-muted-foreground">
								{m.rest_title()}: {clock(row.before)}
							</p>{/if}
						{#if 'rest' in row.step}
							<p>{m.rest_title()}: {clock(row.seconds)}</p>
						{:else}
							<div class="flex flex-wrap items-center gap-2">
								{#if row.random}
									<strong>
										{m.picker_random()}{#if 'group' in row.step && row.step.group}
											· {groupName(row.step.group)}{/if}
									</strong>
								{:else if row.pool.length}
									{@render demo(row.step.exercise)}
								{:else}{name(row.step.exercise)}{/if}
								{#if 'hold' in row.step}{m.summary_hold()}{/if}
								{target(row.seconds, 'reps' in row.step ? BigInt(row.step.reps) : 0n)}
							</div>
							{#if !row.pool.length}<p class="text-destructive">{m.summary_conflict()}</p>
							{:else if row.random}
								<Collapsible.Root>
									<Collapsible.Trigger type="button" class="flex items-center gap-1">
										{m.summary_possible({ items: String(row.pool.length) })}
										<ChevronDown class="size-4" />
									</Collapsible.Trigger>
									<Collapsible.Content class="flex flex-wrap gap-1 py-2">
										{#each row.pool as id (id)}{@render demo(id)}{/each}
									</Collapsible.Content>
								</Collapsible.Root>
							{/if}
						{/if}
						{#if s.cap !== null && row.start >= s.cap}<p>{m.summary_skipped()}</p>{/if}
					</li>
				{/each}
			</ol>
			{#if s.repeats}<p>{m.setup_round_rest()}: {clock(s.between)}</p>{/if}
		{/if}
	{/if}
</div>
