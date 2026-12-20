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
	import { Input } from '#lib/components/ui/input/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { preferences } from '#lib/preferences.js';
	import { clock, name } from './words';
	import type { Workout } from './workout';
	import { calendarEvent, futureStart, localMinute, plannedSeconds, workoutLink } from './calendar';

	let { workout, triggerLabel }: { workout: Workout; triggerLabel?: string } = $props();
	const id = $props.id();
	const nl = getLocale() === 'nl';
	const label = nl ? 'Plan voor later' : 'Plan for later';
	let title = $state('');
	let date = $state('');
	let today = $state('');
	let minutes = $state(480);
	let picking = $state(false);
	let nextMinute = $state(0);
	const earliest = $derived(date === today ? nextMinute : 0);
	const time = $derived(clock(Math.max(earliest, minutes)));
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
	const duration = $derived(
		(estimated ? (nl ? 'Schatting: ' : 'Estimated: ') : '') + clock(seconds)
	);

	function resetStatus() {
		invalid = failed = downloaded = false;
	}

	function choose(tomorrow: boolean) {
		const now = new Date();
		today = localMinute(now).slice(0, 10);
		nextMinute = Math.min(1439, now.getHours() * 60 + now.getMinutes() + 1);
		const start = tomorrow
			? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8)
			: new Date(now.getTime() + 3600000);
		date = localMinute(start).slice(0, 10);
		minutes = start.getHours() * 60 + start.getMinutes();
		picking = false;
		resetStatus();
	}

	function download(event: SubmitEvent) {
		event.preventDefault();
		resetStatus();
		const start = futureStart(`${date}T${time}`, new Date());
		if (!start) {
			invalid = true;
			return;
		}
		try {
			const root = new URL(resolve('/'), location.origin);
			const link = workoutLink(root, workout, $preferences);
			const ics = calendarEvent(
				start,
				seconds,
				title.trim() || 'Alez',
				`${duration} · ${moves}`,
				link
			);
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
		if (open) {
			title = nl ? 'Alez-training' : 'Alez workout';
			choose(true);
		}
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
			<Dialog.Title>{label}</Dialog.Title>
			<Dialog.Description>{duration}</Dialog.Description>
		</Dialog.Header>
		<form
			id="{id}-plan"
			class="overflow-y-auto overscroll-contain px-5 py-4"
			onsubmit={download}
			oninput={resetStatus}
			novalidate
		>
			<Field.Group class="gap-4">
				<Field.Field>
					<Field.Label for="{id}-title">{nl ? 'Titel' : 'Event title'}</Field.Label>
					<Input id="{id}-title" bind:value={title} maxlength={120} class="min-h-11" />
				</Field.Field>
				<div class="flex flex-wrap gap-2">
					<Button
						type="button"
						variant="secondary"
						class="min-h-11 grow"
						onclick={() => choose(false)}
					>
						{nl ? 'Over een uur' : 'In an hour'}
					</Button>
					<Button
						type="button"
						variant="secondary"
						class="min-h-11 grow"
						onclick={() => choose(true)}
					>
						{nl ? 'Morgen' : 'Tomorrow'} 08:00
					</Button>
				</div>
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
								minValue={parseDate(today)}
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
					{earliest}
					max={1439}
					bind:value={
						() => Math.max(earliest, minutes),
						(value: number) => {
							minutes = value;
							resetStatus();
						}
					}
				/>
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
				<p role="status" class="text-muted-foreground">
					{downloaded
						? nl
							? 'Open Alez.ics om de training in je agenda op te slaan.'
							: 'Open Alez.ics to save the workout in your calendar.'
						: nl
							? 'Je kunt de afspraak in je agenda aanpassen. Alez heeft geen toegang tot je agenda nodig.'
							: 'You can edit the event in your calendar. Alez needs no calendar access.'}
				</p>
			</Field.Group>
		</form>
		<Dialog.Footer class="flex-row flex-wrap justify-end border-t px-5 py-4">
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} type="button" variant="ghost" class="min-h-11">
						{downloaded ? (nl ? 'Klaar' : 'Done') : nl ? 'Annuleren' : 'Cancel'}
					</Button>
				{/snippet}
			</Dialog.Close>
			<Button type="submit" form="{id}-plan" class="min-h-12 whitespace-normal">
				<Download data-icon="inline-start" />{nl
					? 'Download agendabestand'
					: 'Download calendar event'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
