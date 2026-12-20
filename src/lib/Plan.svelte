<script lang="ts">
	import { resolve } from '$app/paths';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import Download from '@lucide/svelte/icons/download';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { preferences } from '#lib/preferences.js';
	import { clock, name } from './words';
	import type { Workout } from './workout';
	import { calendarEvent, futureStart, localMinute, plannedSeconds, workoutLink } from './calendar';

	let { workout }: { workout: Workout } = $props();
	const id = $props.id();
	const nl = getLocale() === 'nl';
	const label = nl ? 'Plan voor later' : 'Plan for later';
	let title = $state('');
	let date = $state('');
	let time = $state('');
	let today = $state('');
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
		const start = tomorrow
			? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8)
			: new Date(now.getTime() + 3600000);
		[date, time] = localMinute(start).split('T');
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
				class="h-auto min-h-11 min-w-0 flex-1 px-1 whitespace-normal"
			>
				<CalendarPlus data-icon="inline-start" />{label}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		showCloseButton={false}
		class="max-h-[95dvh] grid-cols-1 overflow-y-auto rounded-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] motion-reduce:animate-none max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none"
	>
		<Dialog.Header>
			<Dialog.Title>{label}</Dialog.Title>
			<Dialog.Description>{duration} · {moves}</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-4" onsubmit={download} oninput={resetStatus} novalidate>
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
				<div class="flex flex-wrap gap-3">
					<Field.Field class="flex-1 basis-36" data-invalid={invalid || undefined}>
						<Field.Label for="{id}-date">{nl ? 'Datum' : 'Date'}</Field.Label>
						<Input
							id="{id}-date"
							type="date"
							min={today}
							bind:value={date}
							required
							aria-invalid={invalid}
							class="min-h-11"
						/>
					</Field.Field>
					<Field.Field class="flex-1 basis-28" data-invalid={invalid || undefined}>
						<Field.Label for="{id}-time">{nl ? 'Lokale tijd' : 'Local time'}</Field.Label>
						<Input
							id="{id}-time"
							type="time"
							bind:value={time}
							required
							aria-invalid={invalid}
							class="min-h-11"
						/>
					</Field.Field>
				</div>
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
			<Button type="submit" class="min-h-12 whitespace-normal">
				<Download data-icon="inline-start" />{nl
					? 'Download agendabestand'
					: 'Download calendar event'}
			</Button>
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} type="button" variant="ghost" class="min-h-11">
						{downloaded ? (nl ? 'Klaar' : 'Done') : nl ? 'Annuleren' : 'Cancel'}
					</Button>
				{/snippet}
			</Dialog.Close>
		</form>
	</Dialog.Content>
</Dialog.Root>
