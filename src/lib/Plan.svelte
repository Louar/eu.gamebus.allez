<script lang="ts">
	import { resolve } from '$app/paths';
	import { parseDate, type DateValue } from '@internationalized/date';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import Download from '@lucide/svelte/icons/download';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import QuickCounter from './QuickCounter.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { history } from './history';
	import { localDay, nextPeriodBounds, type Goal } from './goals';
	import { shortcuts, within, type Activity, type Bounds, type Shortcut } from './planning';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { preferences } from '#lib/preferences.js';
	import { clock, name } from './words';
	import type { Workout } from './workout';
	import {
		calendarEvent,
		futureStart,
		localMinute,
		plannedSeconds,
		workoutLink,
		workoutTitle
	} from './calendar';

	let {
		workout,
		triggerLabel,
		workouts,
		nextPeriod,
		day
	}: {
		workout: Workout;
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
	let downloaded = $state(false);
	const seconds = $derived(plannedSeconds(workout));
	const moves = $derived(
		[
			...new Set(workout.steps.flatMap((step) => ('exercise' in step ? [name(step.exercise)] : [])))
		].join(', ')
	);
	const estimated = $derived(workout.steps.some((step) => 'reps' in step));
	const title = $derived(
		(estimated ? (nl ? 'Schatting: ' : 'Estimated: ') : '') + workoutTitle(seconds, nl)
	);

	function resetStatus() {
		invalid = failed = downloaded = false;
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
		const today = localDay(now);
		range = nextPeriod ? nextPeriodBounds(nextPeriod, today) : { start: today };
		const requested = day && within(day, range) ? { start: day, end: day } : range;
		options = shortcuts(now, workouts ?? [], requested);
		if (!options.length) options = shortcuts(now, workouts ?? [], range);
		choose(localMinute(options[0].start));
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

	function download(event: SubmitEvent) {
		event.preventDefault();
		resetStatus();
		const now = new Date();
		const start =
			selected === 'custom'
				? futureStart(`${date}T${time}`, now)
				: options.find((option) => localMinute(option.start) === selected)?.start;
		if (!start || start <= now || !within(localDay(start), range)) {
			invalid = true;
			return;
		}
		try {
			const root = new URL(resolve('/'), location.origin);
			const link = workoutLink(root, workout, $preferences);
			const ics = calendarEvent(start, seconds, `Alez · ${title}`, `${title} · ${moves}`, link);
			const a = document.createElement('a');
			a.download = 'Alez.ics';
			a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 30000);
			downloaded = true;
		} catch {
			failed = true;
		}
	}
</script>

<Dialog.Root
	onOpenChange={(open) => {
		if (open) initialize();
	}}
>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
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
			<Dialog.Title>{question}</Dialog.Title>
			<Dialog.Description>{title}</Dialog.Description>
		</Dialog.Header>
		<form
			id="{id}-plan"
			class="overflow-y-auto overscroll-contain px-5 py-4"
			onsubmit={download}
			oninput={resetStatus}
			novalidate
		>
			<Field.Group class="gap-4">
				<ToggleGroup.Root
					type="single"
					orientation="vertical"
					variant="outline"
					spacing={2}
					class="w-full"
					aria-label={question}
					bind:value={() => selected, choose}
				>
					{#each options as option (option.start.getTime())}
						<ToggleGroup.Item
							value={localMinute(option.start)}
							class="h-auto min-h-11 whitespace-normal"
						>
							{caption(option)}
						</ToggleGroup.Item>
					{/each}
					<ToggleGroup.Item value="custom" class="h-auto min-h-11 whitespace-normal">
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
						{new Date(date).toLocaleDateString(getLocale(), { dateStyle: 'long', timeZone: 'UTC' })} ·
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
						{nl ? 'Kan dit agendabestand niet maken.' : 'Could not create this calendar file.'}
					</p>
				{/if}
				<!-- <p role="status" class="text-muted-foreground">
					{downloaded
						? nl
							? 'Open Alez.ics om de training in je agenda op te slaan.'
							: 'Open Alez.ics to save the workout in your calendar.'
						: nl
							? 'Open het bestand om de training in je agenda toe te voegen of aan te passen. Geen toegang tot je agenda nodig.'
							: 'Open the file to add or edit the workout in your calendar. No calendar access required.'}
				</p> -->
			</Field.Group>
		</form>
		<Dialog.Footer class="flex-row flex-wrap justify-end border-t px-5 py-4">
			<!-- <Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} type="button" variant="ghost" class="min-h-11">
						{downloaded ? (nl ? 'Klaar' : 'Done') : nl ? 'Annuleren' : 'Cancel'}
					</Button>
				{/snippet}
			</Dialog.Close> -->
			<Button type="submit" form="{id}-plan" class="min-h-12 w-full whitespace-normal">
				<Download data-icon="inline-start" />{nl
					? 'Download agendabestand'
					: 'Download calendar event'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
