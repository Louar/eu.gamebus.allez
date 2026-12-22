<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Check, ChevronDown, ChevronLeft, ChevronRight, Trash2 } from '@lucide/svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { saving } from '#lib/preferences.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { deleteWorkout, recording, setRecording, type HistoryData } from '#lib/history.js';
	import { localDay, meets } from '#lib/goals.js';
	import { exercises } from '#lib/motion.js';
	import { name } from '#lib/words.js';
	import { firstProgressVisit, workoutArchive, type ProgressIndex } from '#lib/progress.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import SessionDetail from './goals/SessionDetail.svelte';
	import { axisLabel, date, recap, elapsed } from './goals/labels';

	let {
		index,
		data,
		goalPrompt,
		upcomingGoalHref,
		refresh
	}: {
		index: ProgressIndex;
		data: HistoryData;
		goalPrompt?: Snippet;
		upcomingGoalHref?: string;
		refresh: () => void;
	} = $props();
	let deleting = $state(false);
	let failed = $state<number>();
	async function remove(id: number) {
		if (deleting) return;
		deleting = true;
		failed = undefined;
		try {
			await deleteWorkout(id);
			refresh();
		} catch {
			failed = id;
		} finally {
			deleting = false;
		}
	}
	const nl = getLocale() === 'nl';
	const firstVisit = $derived(firstProgressVisit(data, $saving));
	const summary = $derived(index.summary);
	const period = $derived(
		(nl
			? ['week', 'twee weken', 'drie weken', 'vier weken']
			: ['week', 'two weeks', 'three weeks', 'four weeks'])[summary.weeks - 1]
	);
	let enabling = $state(false);
	let enableFailed = $state(false);
	async function enableTracking() {
		if (enabling) return;
		enabling = true;
		enableFailed = false;
		try {
			await setRecording(true);
			refresh();
		} catch {
			enableFailed = true;
		} finally {
			$saving = recording();
			enabling = false;
		}
	}
	const medium = new Intl.DateTimeFormat(nl ? 'nl-NL' : 'en-GB', {
		dateStyle: 'medium',
		timeZone: 'UTC'
	});
	const cadence = {
		weekly: m.goal_weekly,
		daily: m.goal_daily,
		monthly: m.goal_monthly,
		biweekly: m.goal_biweekly
	};
	let width = $state(0);
	let offset = $state(0);
	const archive = $derived(workoutArchive(data.workouts, index.today));
	const longest = $derived(
		Math.round(data.workouts.reduce((max, w) => Math.max(max, w.preciseDuration ?? w.duration), 0))
	);
	const periods = $derived(index.periods);
	const size = $derived(Math.max(1, Math.floor(width / 52)));
	const end = $derived(Math.max(1, periods.length - offset));
	const visible = $derived(periods.slice(Math.max(0, end - size), end));
	const groups = $derived.by(() => {
		const result: { goal: (typeof visible)[number]['goal']; length: number }[] = [];
		for (const { goal } of visible) {
			const last = result.at(-1);
			if (last?.goal.start === goal.start) last.length++;
			else result.push({ goal, length: 1 });
		}
		return result;
	});
	const scale = $derived(
		visible.reduce((max, { row, goal }) => Math.max(max, row.count / goal.minimumNrOfWorkouts), 1.2)
	);
	const onlyRecent = $derived(
		!visible.length && !archive.recent.length && !goalPrompt && !upcomingGoalHref
	);
</script>

{#snippet enable()}
	<Button class="min-h-11 whitespace-normal" disabled={enabling} onclick={enableTracking}>
		{nl ? 'Voortgang bijhouden inschakelen' : 'Enable progress tracking'}
	</Button>
	{#if enableFailed}<p role="alert">{m.goal_storage_error()}</p>{/if}
{/snippet}

{#snippet goalAction()}
	{#if upcomingGoalHref}
		<Button variant="ghost" class="min-h-11" href={upcomingGoalHref}>
			{nl ? 'Doel bewerken' : 'Edit goal'}
		</Button>
	{:else}
		{@render goalPrompt?.()}
	{/if}
{/snippet}

{#if firstVisit}
	<section class="flex flex-col gap-3 py-3 text-center">
		<h2 class="text-xl font-semibold tracking-tight">
			{nl ? 'Volg je voortgang' : 'Follow your progress'}
		</h2>
		<p class="mb-2 text-sm text-muted-foreground">
			{nl
				? 'Bekijk wanneer je traint en hoe je activiteit zich in de loop van de tijd ontwikkelt.'
				: 'See when you exercise and how your activity develops over time.'}
		</p>
		{@render enable()}
		{@render goalAction()}
	</section>
{:else if archive.recent.length}
	<div class="grid grid-cols-2 gap-3">
		<div class="min-w-0 rounded-2xl bg-studio-paper p-4">
			<strong class="text-3xl tracking-tight break-words tabular-nums">
				{summary.count}
				{nl
					? summary.count === 1
						? 'actieve dag'
						: 'actieve dagen'
					: summary.count === 1
						? 'active day'
						: 'active days'}
			</strong>
			<p class="text-sm text-muted-foreground">
				{nl ? `In de afgelopen ${period}` : `In the past ${period}`}
			</p>
			{#if summary.more}
				<p class="mt-1 text-sm font-medium">
					{nl
						? `${summary.more} meer dan in de vorige ${period}.`
						: `${summary.more} more than the previous ${period}.`}
				</p>
			{/if}
		</div>
		<div class="min-w-0 rounded-2xl bg-studio-paper p-4">
			<strong class="text-3xl tracking-tight break-words tabular-nums">{elapsed(longest)}</strong>
			<p class="text-sm text-muted-foreground">
				{nl ? 'Langste training ooit' : 'Longest workout ever'}
			</p>
		</div>
	</div>
{/if}
{#if visible.length}
	<section class="timeline flex min-w-0 flex-col gap-4" aria-label={m.timeline_title()}>
		<header class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
			<h2 class="text-lg font-semibold tracking-tight">{m.timeline_title()}</h2>
			{@render goalAction()}
			<p class="w-full text-sm text-muted-foreground" aria-live="polite">
				{medium.formatRange(
					new Date(visible[0].row.start),
					new Date(visible[visible.length - 1].row.end)
				)}
			</p>
		</header>
		<div
			class="plot"
			bind:clientWidth={width}
			style:--target={`${100 / scale}%`}
			style:--height={`${Math.min(11, 5 * scale)}rem`}
			style:--columns={visible.length}
		>
			{#each groups as group (group.goal.start)}
				{@const label = cadence[group.goal.period]()}
				<div
					class="cadence min-w-0 text-xs text-muted-foreground"
					style:grid-column={`span ${group.length}`}
				>
					<span class="truncate" title={label}>{label}</span>
				</div>
			{/each}
			{#each visible as slot, i (slot.index)}
				{@const { goal, row } = slot}
				{@const target = goal.minimumNrOfWorkouts}
				{@const step = 100 / scale / target}
				{@const pending = !row.met && row.effectiveEnd >= index.today}
				{@const status = row.met
					? m.timeline_met()
					: pending
						? m.timeline_open()
						: m.timeline_below()}
				<div
					class="pillar"
					class:boundary={i > 0 && visible[i - 1].goal.start !== goal.start}
					class:pending
					class:below={!row.met && !pending}
					role="img"
					aria-label={m.timeline_summary({
						range: medium.formatRange(new Date(row.start), new Date(row.end)),
						count: row.count,
						target,
						status
					})}
				>
					<div class="well">
						<div class="stack">
							{#if step >= 8}
								{#each Array(Math.max(target, row.count)).keys() as unit (unit)}
									<span
										class="segment"
										class:fill={unit < row.count}
										style:bottom={`${unit * step}%`}
										style:height={`calc(${step}% - var(--segment-gap))`}
										style:--delay={`${unit * 32}ms`}
									></span>
								{/each}
							{:else}
								<span class="track" style:height={`${target * step}%`}></span>
								<span class="fill" style:height={`${row.count * step}%`}></span>
							{/if}
						</div>
					</div>
					<span class="text-xs">{axisLabel(slot, index.today)}</span>
				</div>
			{/each}
		</div>
		<footer class="flex flex-wrap items-center justify-between gap-3 border-y py-3">
			<div class="legend flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
				<span><i class="fill"></i>{m.timeline_met()}</span>
				<span class="below"><i class="fill"></i>{m.timeline_below()}</span>
				<span class="pending"><i class="fill"></i>{m.timeline_open()}</span>
			</div>
			{#if periods.length > size || offset}
				<div class="ml-auto flex gap-2">
					<Button
						class="size-11"
						size="icon-lg"
						variant="outline"
						aria-label={m.timeline_older()}
						disabled={end <= size}
						onclick={() => (offset += size)}
					>
						<ChevronLeft />
					</Button>
					<Button
						class="size-11"
						size="icon-lg"
						variant="outline"
						aria-label={m.timeline_newer()}
						disabled={!offset}
						onclick={() => (offset = Math.max(0, offset - size))}
					>
						<ChevronRight />
					</Button>
				</div>
			{/if}
		</footer>
	</section>
{:else if !firstVisit}
	{@render goalAction()}
{/if}
{#if !firstVisit}
	{#if (!visible.length || !archive.recent.length) && !onlyRecent}<Separator />{/if}
	<section class="flex flex-col gap-3">
		<h2 class="font-semibold">{nl ? 'Recente trainingen' : 'Recent workouts'}</h2>
		{#if !archive.recent.length}
			<p
				class="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
			>
				{nl ? 'Opgeslagen trainingen verschijnen hier.' : 'Saved workouts will appear here.'}
			</p>
		{/if}
		{#if !$saving}
			{@render enable()}
		{/if}
		{#if archive.recent.length}
			{#snippet rows(entries: HistoryData['workouts'])}
				<Item.Group class="gap-2">
					{#each entries as entry (entry.id)}
						{@const day = localDay(entry.start)}
						{@const goal = index.days.get(day)?.slot?.goal}
						{@const rounds = entry.completedRounds}
						<Item.Root variant="outline" class="overflow-hidden p-0">
							<Collapsible.Root class="w-full min-w-0">
								<Collapsible.Trigger
									class="group flex w-full items-center gap-2 p-3 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
								>
									<span class="flex-1">
										<strong>{date(day, { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
										<span class="block text-muted-foreground">
											{recap(entry)}{#if rounds !== undefined}
												{` · ${rounds}`}
												{nl
													? rounds === 1
														? 'ronde'
														: 'rondes'
													: rounds === 1
														? 'round'
														: 'rounds'}{/if}
										</span>
									</span>
									{#if goal && meets(entry, goal)}<Check aria-hidden="true" class="size-5" /><span
											class="sr-only"
										>
											{m.goal_hit()}
										</span>{/if}
									<ChevronDown
										class="size-4 group-aria-expanded:rotate-180 motion-safe:transition-transform"
									/>
								</Collapsible.Trigger>
								<Collapsible.Content>
									<div class="flex flex-col gap-3 border-t p-3 text-sm">
										<SessionDetail {entry} {goal} today={index.today} compact />
										{#if entry.completedSteps?.length}
											<ol class="divide-y">
												{#each entry.completedSteps as step, i (i)}
													{@const exercise = exercises.find((id) => id === step.exercise)}
													<li class="py-2">
														{#if step.round && step.round !== entry.completedSteps[i - 1]?.round}<h4
																class="mb-1 font-semibold"
															>
																{nl ? 'Ronde' : 'Round'}
																{step.round}
															</h4>{/if}
														<span>{exercise ? name(exercise) : step.exercise}</span>
														<p class="text-muted-foreground">
															{elapsed(step.duration)}{#if step.repetitions !== undefined}
																{` · ${step.repetitions}`}
																{nl
																	? step.repetitions === 1
																		? 'herhaling'
																		: 'herhalingen'
																	: step.repetitions === 1
																		? 'rep'
																		: 'reps'}{/if}{#if step.quality !== undefined && step.quality >= 0 && step.quality <= 100}
																{nl ? ' · Techniek' : ' · Technique'}
																{step.quality.toLocaleString(getLocale())}%{/if}
														</p>
													</li>
												{/each}
											</ol>
										{:else if entry.exercises}
											<p class="text-muted-foreground">
												{nl
													? 'Geen oefeningsdetails opgeslagen.'
													: 'Individual exercises were not recorded.'}
											</p>
										{/if}
										{#if entry.id !== undefined}
											{@const id = entry.id}
											{#if failed === id}<p role="alert">
													{nl
														? 'Verwijderen mislukt. Probeer het opnieuw.'
														: 'Could not delete the workout. Try again.'}
												</p>{/if}
											<AlertDialog.Root>
												<AlertDialog.Trigger>
													{#snippet child({ props })}
														<Button
															{...props}
															variant="destructive"
															class="min-h-11"
															disabled={deleting}
														>
															<Trash2 data-icon="inline-start" />{nl
																? 'Training verwijderen'
																: 'Delete workout'}
														</Button>
													{/snippet}
												</AlertDialog.Trigger>
												<AlertDialog.Content>
													<AlertDialog.Header>
														<AlertDialog.Title>
															{nl ? 'Training verwijderen?' : 'Delete workout?'}
														</AlertDialog.Title>
														<AlertDialog.Description>
															<strong class="block">
																{entry.start.toLocaleString(getLocale(), {
																	dateStyle: 'medium',
																	timeStyle: 'short'
																})} · {elapsed(entry.duration)}
															</strong>
															{nl
																? 'Deze training en de oefenresultaten worden definitief van dit apparaat verwijderd. Je lokale voortgang wordt bijgewerkt.'
																: 'This permanently removes the workout and its exercise results from this device. Your local progress will be updated.'}
														</AlertDialog.Description>
													</AlertDialog.Header>
													<AlertDialog.Footer>
														<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
														<AlertDialog.Action
															variant="destructive"
															disabled={deleting}
															onclick={() => remove(id)}
														>
															{nl ? 'Training verwijderen' : 'Delete workout'}
														</AlertDialog.Action>
													</AlertDialog.Footer>
												</AlertDialog.Content>
											</AlertDialog.Root>
										{/if}
									</div>
								</Collapsible.Content>
							</Collapsible.Root>
						</Item.Root>
					{/each}
				</Item.Group>
			{/snippet}
			{@render rows(archive.recent)}
			<h2 class="mt-3 font-semibold">{nl ? 'Trainingsgeschiedenis' : 'Workout history'}</h2>
			{#each archive.months as [month, group] (month)}
				<Collapsible.Root>
					<Collapsible.Trigger
						class="group flex min-h-11 w-full items-center gap-2 border-t py-2 text-left text-sm"
					>
						<span class="flex flex-1 flex-wrap items-baseline justify-between gap-x-3">
							<strong>{date(`${month}-01`, { month: 'long', year: 'numeric' })}</strong>
							<span class="text-muted-foreground">
								{group.entries.length}
								{nl
									? group.entries.length === 1
										? 'training'
										: 'trainingen'
									: group.entries.length === 1
										? 'workout'
										: 'workouts'} · {elapsed(Math.round(group.seconds))}
							</span>
						</span>
						<ChevronDown class="size-4 group-aria-expanded:rotate-180" />
					</Collapsible.Trigger>
					<Collapsible.Content>{@render rows(group.entries)}</Collapsible.Content>
				</Collapsible.Root>
			{/each}
		{/if}
	</section>
{/if}

<style>
	.timeline {
		container-type: inline-size;
	}
	@container (width < 22rem) {
		.legend {
			flex-direction: column;
		}
	}
	.plot {
		--segment-gap: 2px;
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		grid-template-rows: auto var(--height) auto;
		row-gap: 8px;
		font-variant-numeric: tabular-nums;
	}
	.cadence {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		font-weight: 500;
		text-align: center;
	}
	.cadence::before,
	.cadence::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}
	.cadence + .cadence,
	.boundary {
		position: relative;
	}
	.cadence + .cadence {
		background: linear-gradient(var(--border), var(--border)) left bottom / 1px 50% no-repeat;
	}
	.boundary::before {
		content: '';
		position: absolute;
		inset: -8px auto -1rem 0;
		width: 1px;
		background: var(--border);
	}
	.pillar {
		display: grid;
		grid-row: 2 / 4;
		grid-template-rows: subgrid;
		text-align: center;
		font-weight: 500;
		color: var(--muted-foreground);
		overflow-wrap: anywhere;
	}
	.well {
		position: relative;
		margin-bottom: 2px;
	}
	.well::after {
		content: '';
		position: absolute;
		inset: auto 0 -2px;
		border-bottom: 1px solid var(--border);
	}
	.well::before {
		content: '';
		position: absolute;
		inset: auto 0 calc(var(--target) - var(--segment-gap) / 2);
		transform: translateY(50%);
		border-top: 1px dashed color-mix(in srgb, var(--muted-foreground) 55%, transparent);
	}
	.stack {
		width: min(58%, 2rem);
		height: 100%;
		margin: auto;
		position: relative;
	}
	.stack :where(span) {
		position: absolute;
		inset: auto 0 0;
		border-radius: 4px;
	}
	.stack span:not(.fill) {
		background: var(--muted);
	}
	.stack .fill {
		box-shadow:
			inset 0 1px 0 #ffffff30,
			inset 0 -1px 0 #0000000a;
	}
	.pending .stack span:not(.fill) {
		background: color-mix(in srgb, var(--color-studio-orange) 12%, var(--card));
		border: 1px dashed color-mix(in srgb, var(--color-studio-orange) 65%, transparent);
	}
	@media (prefers-reduced-motion: no-preference) {
		.plot {
			transition: grid-template-rows 320ms ease;
		}
		.stack .fill {
			animation: rise 260ms ease-out var(--delay, 0ms) backwards;
			transition: height 320ms ease;
			transform-origin: bottom;
		}
		@keyframes rise {
			from {
				transform: scaleY(0);
			}
			to {
				transform: scaleY(1);
			}
		}
	}
	.fill {
		background: linear-gradient(155deg, #ffa463, #f57436);
	}
	.below .fill {
		background: linear-gradient(155deg, #b3bdc1, #89969c);
	}
	.pending .fill {
		background: repeating-linear-gradient(130deg, #ff9756 0 4px, #c66534 4px 7px);
	}
	.legend span {
		display: flex;
		align-items: center;
		gap: 5px;
	}
	.legend i {
		width: 12px;
		height: 12px;
		border-radius: 3px;
	}
</style>
