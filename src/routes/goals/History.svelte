<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { History, ChevronDown } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages.js';
	import type { HistoryData } from '#lib/history.js';
	import { closed, form, frequency, range, requirement, type Report } from './labels';
	import Sessions from './Sessions.svelte';
	let {
		reports,
		data,
		today,
		inspect
	}: { reports: Report[]; data: HistoryData; today: string; inspect: (day: string) => void } =
		$props();
	let mode = $state('goals');
	let expanded = $state<Record<string, boolean>>({});
	let limits = $state<Record<string, number>>({});
	let limit = $state(20);
</script>

<Card.Root class="min-w-0 gap-3 rounded-[19px] px-3 pt-5 pb-2 min-[701px]:px-6">
	<Card.Header class="flex flex-wrap items-center justify-between gap-2 px-0">
		<Card.Title>
			<h2 class="flex items-center gap-2">
				<History class="size-5 max-sm:hidden" />{m.dash_history()}
			</h2>
		</Card.Title>
		<div class="segment" class:logs={mode === 'workouts'}>
			<ToggleGroup.Root
				type="single"
				value={mode}
				onValueChange={(v: string) => {
					if (v) mode = v;
				}}
				class="grid w-full grid-cols-2"
			>
				<ToggleGroup.Item value="goals">{m.dash_goals()}</ToggleGroup.Item><ToggleGroup.Item
					value="workouts"
				>
					{m.dash_workouts()}
				</ToggleGroup.Item>
			</ToggleGroup.Root>
		</div>
	</Card.Header>
	<Card.Content class="px-0">
		{#if mode === 'workouts'}
			<Sessions workouts={data.workouts.slice(0, limit)} goals={data.goals} {inspect} />
			{#if data.workouts.length > limit}<Button variant="ghost" onclick={() => (limit += 20)}>
					{m.dash_more({ n: data.workouts.length - limit })}
				</Button>{/if}
		{:else}
			{#each reports as report (report.goal.start)}
				{@const { goal, rows } = report}
				{@const active = rows[0].effectiveEnd >= today}
				{@const n = limits[goal.start] ?? 6}
				<button
					class="record"
					aria-expanded={!!expanded[goal.start]}
					onclick={() => (expanded[goal.start] = !expanded[goal.start])}
				>
					<span>
						<span class="flex flex-wrap items-center gap-2 font-semibold">
							{frequency(goal)}
							{#if active}<Badge variant="secondary">{m.dash_active()}</Badge>{/if}
						</span>
						<span class="mt-1 block text-sm text-muted-foreground">
							{range(goal.start, goal.end)} · {requirement(goal)} · {form(goal)}
						</span>
					</span>
					<span class="strip" aria-hidden="true">
						{#each rows
							.slice(0, 35)
							.reverse()
							.flatMap((r) => r.entries)
							.slice(-35) as e (e.day)}<i
								class:now={e.day === today}
								class:hit={e.hits > 0}
								class:some={!e.hits && !!e.attempts.length}
							></i>{/each}
					</span>
					<span class="text-right text-sm tabular-nums">
						{closed(report, today)}{#if active}<span class="block text-muted-foreground">
								{m.dash_open()} · {rows[0].count}/{goal.minimumNrOfWorkouts}
							</span>{/if}
					</span><ChevronDown size={17} />
				</button>
				{#if expanded[goal.start]}
					{#each rows.slice(0, n) as row (row.start)}
						<div class="mb-2 rounded-xl bg-muted p-4 text-sm">
							<div class="mb-2 flex justify-between gap-1 font-semibold">
								<span>
									{range(row.start, row.end)}{row.effectiveEnd >= today
										? ` · ${m.dash_open()}`
										: ''}
								</span><span>{row.count}/{goal.minimumNrOfWorkouts}</span>
							</div>
							<Sessions
								workouts={row.entries.flatMap((e) => e.attempts.map((a) => a.workout))}
								goals={[goal]}
								{inspect}
							/>
						</div>
					{/each}
					{#if rows.length > n}<Button
							variant="ghost"
							onclick={() => (limits[goal.start] = n + 12)}
						>
							{m.goal_more()}
						</Button>{/if}
				{/if}
			{:else}<p class="py-3 text-sm text-muted-foreground">{m.dash_empty()}</p>{/each}
		{/if}
	</Card.Content>
</Card.Root>

<style>
	.segment {
		position: relative;
		isolation: isolate;
		background: var(--muted);
		padding: 3px;
		border-radius: 10px;
	}
	.segment:before {
		content: '';
		position: absolute;
		inset: 3px 50% 3px 3px;
		background: var(--card);
		border-radius: 8px;
		box-shadow: 0 1px 4px #0002;
		z-index: -1;
	}
	.segment.logs:before {
		transform: translateX(100%);
	}
	.segment :global(button) {
		background: transparent !important;
		width: 100%;
	}
	.record {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 30% 23% 18px;
		align-items: center;
		gap: 16px;
		text-align: left;
		min-height: 80px;
		padding: 12px 16px;
		border-radius: 12px;
		cursor: pointer;
	}
	.record:is(:hover, :focus-visible) {
		background: var(--muted);
	}
	.record[aria-expanded='true'] :global(svg) {
		transform: rotate(180deg);
	}
	.strip {
		display: flex;
		gap: clamp(1px, 0.27vw, 4px);
	}
	i {
		height: 24px;
		width: 6px;
		background: var(--border);
		border-radius: 2px;
	}
	i:nth-child(7n + 8) {
		margin-left: 3px;
	}
	i.now {
		background: var(--flame);
	}
	i.hit {
		background: var(--primary);
	}
	i.some {
		background: repeating-linear-gradient(135deg, #999fa1, #999fa1 2px, #eee 2px, #eee 4px);
	}
	@media (prefers-reduced-motion: no-preference) {
		.segment:before,
		i {
			transition: transform 0.24s;
		}
		.record:hover i.hit {
			transform: scaleY(1.2);
		}
	}
	@media (max-width: 700px) {
		.strip {
			display: none;
		}
		.record {
			padding-inline: 10px;
			grid-template-columns: 1fr 30% 16px;
			gap: 6px;
			font-size: 0.9rem;
		}
	}
</style>
