<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { exportPlan } from './export-plan';
	import { currentChoices, type Choices } from './today';
	import type { WorkoutIntent } from './intent';
	import { tick } from 'svelte';
	import { parseDate, type DateValue } from '@internationalized/date';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import Download from '@lucide/svelte/icons/download';
	import Check from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import QuickCounter from './QuickCounter.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { history, savePlan, reschedulePlan } from './history';
	import { localDay, nextPeriodBounds, type Goal } from './goals';
	import {
		schedule,
		planTitle,
		scheduledIntent,
		shortcuts,
		within,
		type Scheduled,
		type Activity,
		type Bounds,
		type Shortcut
	} from './planning';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { preferences } from '#lib/preferences.js';
	import { clock } from './words';
	import type { Workout } from './workout';
	import { futureStart, localMinute } from './calendar';

	let {
		workout,
		choices,
		intent,
		timerOnly,
		editing,
		triggerLabel,
		workouts,
		nextPeriod,
		day
	}: {
		workout: Workout;
		choices?: Choices;
		intent?: WorkoutIntent;
		timerOnly?: boolean;
		editing?: Scheduled;
		triggerLabel?: string;
		workouts?: readonly Activity[];
		nextPeriod?: Goal;
		day?: string;
	} = $props();
	const id = $props.id();
	const nl = getLocale() === 'nl';
	const labels = nl
		? {
				daily: 'Plan voor morgen',
				weekly: 'Plan volgende week',
				biweekly: 'Plan de volgende twee weken',
				monthly: 'Plan volgende maand'
			}
		: {
				daily: 'Plan tomorrow',
				weekly: 'Plan next week',
				biweekly: 'Plan next fortnight',
				monthly: 'Plan next month'
			};
	const label = $derived(
		nextPeriod ? labels[nextPeriod.period] : nl ? 'Plan voor later' : 'Plan for later'
	);
	const question = nl ? 'Wanneer ga je trainen?' : 'When will you exercise?';
	let range = $state.raw<Bounds>({ start: '' });
	let options = $state.raw<Shortcut[]>([]);
	let selected = $state('');
	let date = $state('');
	let minutes = $state(480);
	let picking = $state(false);
	const time = $derived(clock(minutes));
	let invalid = $state(false);
	let failed = $state(false);
	let saved = $state.raw<Scheduled>();
	let draft = $state.raw<Scheduled>();
	let busy = $state(false);
	let open = $state(false);
	function confirmation(plan: Scheduled) {
		const start = plan.scheduledAt;
		const day =
			localDay(start) === localDay(new Date())
				? nl
					? 'Vandaag'
					: 'Today'
				: start.toLocaleDateString(getLocale(), { dateStyle: 'medium' });
		const { seconds } = scheduledIntent(plan);
		const duration = new Intl.NumberFormat(getLocale(), {
			style: 'unit',
			unit: seconds % 60 ? 'second' : 'minute',
			unitDisplay: 'long'
		}).format(seconds % 60 ? seconds : seconds / 60);
		const estimated = plan.routine.workout.steps.some((step) => 'reps' in step);
		return `${day} ${nl ? 'om' : 'at'} ${localMinute(start).slice(11)} · ${estimated ? '≈ ' : ''}${duration}`;
	}

	function resetStatus() {
		invalid = failed = false;
		saved = undefined;
	}

	function choose(value: string) {
		if (!value) return;
		selected = value;
		const start = options.find((option) => localMinute(option.start) === value)?.start;
		if (start) {
			date = localDay(start);
			minutes = start.getHours() * 60 + start.getMinutes();
		}
		picking = false;
		resetStatus();
	}

	function initialize() {
		const now = new Date();
		draft =
			editing ??
			schedule(
				now,
				workout,
				$preferences,
				choices ?? currentChoices(),
				nextPeriod?.start,
				'',
				intent,
				timerOnly
			);
		const today = localDay(now);
		range = nextPeriod ? nextPeriodBounds(nextPeriod, today) : { start: today };
		const requested = day && within(day, range) ? { start: day, end: day } : range;
		options = shortcuts(now, workouts ?? [], requested);
		if (!options.length) options = shortcuts(now, workouts ?? [], range);
		choose(localMinute(options[0].start));
		if (editing && editing.scheduledAt > now) {
			choose('custom');
			date = localDay(editing.scheduledAt);
			minutes = editing.scheduledAt.getHours() * 60 + editing.scheduledAt.getMinutes();
		}
		if (!workouts && !day) {
			// Recap may not have loaded history. Never replace a choice already made.
			const initial = options;
			void history()
				.then((data) => {
					if (options !== initial || selected === 'custom') return;
					const updated = shortcuts(now, data.workouts, range);
					if (updated.some((item) => localMinute(item.start) === selected)) options = updated;
				})
				.catch(() => {
					/* Keep generic shortcuts when storage is unavailable. */
				});
		}
	}

	function caption({ kind, start }: Shortcut) {
		if (kind === 'hour') return nl ? 'Over een uur' : 'In an hour';
		const when =
			kind === 'tomorrow'
				? nl
					? 'Morgen'
					: 'Tomorrow'
				: start.toLocaleDateString(getLocale(), { weekday: 'long' });
		const usual =
			kind === 'usual'
				? nl
					? ' · Je gebruikelijke trainingstijd'
					: ' · Your usual workout time'
				: '';
		return `${when} ${nl ? 'om' : 'at'} ${localMinute(start).slice(11)}${usual}`;
	}

	async function commit() {
		if (busy || saved || !draft) return;
		invalid = failed = false;
		const now = new Date();
		const start =
			selected === 'custom'
				? futureStart(`${date}T${time}`, now)
				: options.find((option) => localMinute(option.start) === selected)?.start;
		if (!start || start <= now || !within(localDay(start), range)) {
			invalid = true;
			return;
		}
		busy = true;
		try {
			if (editing) {
				await reschedulePlan(draft, start);
				open = false;
				return;
			}
			const plan = { ...draft, scheduledAt: start, createdAt: now, updatedAt: now };
			await savePlan(plan);
			saved = plan;
			await tick();
			document.getElementById(`${id}-done`)?.focus();
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}

	async function download() {
		if (!saved || busy) return;
		busy = true;
		failed = false;
		try {
			await exportPlan(saved);
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(open) => {
		if (open) initialize();
	}}
>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				disabled={busy}
				type="button"
				variant="outline"
				class="h-auto min-h-11 w-full min-w-0 flex-1 px-1 whitespace-normal"
			>
				<CalendarPlus data-icon="inline-start" />{triggerLabel ?? label}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0"
	>
		<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
			<Dialog.Title>
				{saved ? (nl ? 'Training gepland' : 'Workout planned') : question}
			</Dialog.Title>
			<Dialog.Description>
				{saved ? confirmation(saved) : draft ? planTitle(draft, nl) : ''}
			</Dialog.Description>
		</Dialog.Header>
		{#if saved}
			<div class="flex flex-col gap-3 overflow-y-auto px-5 py-4">
				<p role="status">{m.schedule_saved()}</p>
				<p>
					{nl
						? 'Alez stuurt geen herinnering. Voeg deze training toe aan je agenda als je een herinnering wilt.'
						: 'Alez won’t send a reminder. Add this workout to your calendar if you’d like one.'}
				</p>
				<p class="text-sm text-muted-foreground">{m.schedule_external()}</p>
				{#if failed}<p role="alert" class="text-destructive">
						{nl
							? 'Het exporteren is mislukt. Probeer het opnieuw.'
							: 'Calendar export failed. Try again.'}
					</p>{/if}
			</div>
		{:else}
			<form
				id="{id}-plan"
				inert={busy}
				class="overflow-y-auto overscroll-contain px-5 py-4"
				onsubmit={(event) => {
					event.preventDefault();
					void commit();
				}}
				oninput={resetStatus}
				novalidate
			>
				<Field.Group class="gap-4">
					<ToggleGroup.Root
						type="single"
						orientation="vertical"
						variant="outline"
						class="w-full flex-col"
						aria-label={question}
						bind:value={() => selected, choose}
					>
						{#each options as option (option.start.getTime())}
							<ToggleGroup.Item
								value={localMinute(option.start)}
								class="h-auto min-h-11 w-full whitespace-normal"
							>
								{caption(option)}
							</ToggleGroup.Item>
						{/each}
						<ToggleGroup.Item value="custom" class="h-auto min-h-11 w-full whitespace-normal">
							{nl ? 'Kies een ander tijdstip' : 'Choose another time'}
						</ToggleGroup.Item>
					</ToggleGroup.Root>
					{#if selected === 'custom'}
						<Field.Field data-invalid={invalid || undefined}>
							<Field.Label for="{id}-date">{nl ? 'Datum' : 'Date'}</Field.Label>
							<Popover.Root bind:open={picking}>
								<Popover.Trigger id="{id}-date">
									{#snippet child({ props })}
										<Button
											{...props}
											type="button"
											variant="outline"
											aria-invalid={invalid}
											class="min-h-11 w-full justify-start"
										>
											<CalendarDays data-icon="inline-start" />
											{new Date(date).toLocaleDateString(getLocale(), {
												dateStyle: 'long',
												timeZone: 'UTC'
											})}
											<ChevronDown class="ml-auto" data-icon="inline-end" />
										</Button>
									{/snippet}
								</Popover.Trigger>
								<Popover.Content
									class="max-h-[var(--bits-popover-content-available-height)] w-auto overflow-y-auto p-0"
									collisionPadding={8}
								>
									<Calendar
										type="single"
										locale={getLocale()}
										weekStartsOn={1}
										initialFocus
										captionLayout="dropdown"
										value={parseDate(date)}
										minValue={parseDate(range.start)}
										maxValue={range.end ? parseDate(range.end) : undefined}
										preventDeselect
										onValueChange={(day?: DateValue) => {
											if (day) date = day.toString();
											picking = false;
											resetStatus();
										}}
									/>
								</Popover.Content>
							</Popover.Root>
						</Field.Field>
						<QuickCounter
							label={nl ? 'Lokale tijd' : 'Local time'}
							clock="time"
							max={1439}
							bind:value={
								() => minutes,
								(value: number) => {
									minutes = value;
									resetStatus();
								}
							}
						/>
					{:else if date}
						<p aria-live="polite" class="text-center">
							{new Date(date).toLocaleDateString(getLocale(), {
								dateStyle: 'long',
								timeZone: 'UTC'
							})} ·
							{time}
						</p>
					{/if}
					{#if invalid}
						<p role="alert" class="text-destructive">
							{nl
								? 'Kies een geldige datum en tijd in de toekomst.'
								: 'Choose a valid future date and time.'}
						</p>
					{:else if failed}
						<p role="alert" class="text-destructive">
							{nl
								? 'Je plan is niet opgeslagen. Probeer het opnieuw.'
								: 'Your plan wasn’t saved. Try again.'}
						</p>
					{/if}
					<p role="status" class="text-sm text-muted-foreground">
						{m.dash_note()}
						{#if editing?.exportedAt}{m.schedule_external()}{/if}
					</p>
				</Field.Group>
			</form>
		{/if}
		<Dialog.Footer class="flex-row flex-wrap justify-end border-t px-5 py-4">
			{#if saved}
				<Button id="{id}-done" class="min-h-11 w-full" onclick={() => (open = false)}>
					<Check data-icon="inline-start" />{nl ? 'Klaar' : 'Done'}
				</Button>
				<Button
					variant="outline"
					disabled={busy}
					class="min-h-11 w-full whitespace-normal"
					onclick={download}
				>
					<Download data-icon="inline-start" />{nl ? 'Toevoegen aan agenda' : 'Add to calendar'}
				</Button>
			{:else}
				<Button
					disabled={busy}
					type="submit"
					form="{id}-plan"
					class="min-h-11 w-full whitespace-normal"
				>
					{editing ? m.schedule_change() : m.dash_save()}
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
