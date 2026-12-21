<script lang="ts">
	import { onMount } from 'svelte';
	import { mode, setMode } from 'mode-watcher';
	import { page } from '$app/state';
	import Settings from '@lucide/svelte/icons/settings';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, setLocale } from '#lib/paraglide/runtime.js';
	import Offline from './Offline.svelte';
	import { clearLocalData, recording, setRecording } from './history';
	import { preferences, preferredModel, remember, saving, storageError } from './preferences';
	import type { Model } from './offline';
	import { scenario, scenarios, selectScenario, scenarioLabel, type Scenario } from './scenarios';

	let {
		open = $bindable(false),
		onchange,
		onclear
	}: {
		open?: boolean;
		onchange?: (key: 'camera' | 'sound', value: boolean) => void;
		onclear?: () => void;
	} = $props();
	const nl = getLocale() === 'nl';
	let model = $state<Model>('mediapipe');
	let busy = $state(false);
	const choices = ['camera', 'sound', 'speech'] as const;
	const labels = {
		camera: nl ? 'Cameratracking' : 'Camera tracking',
		sound: m.setup_sound(),
		speech: nl ? 'Gesproken coaching' : 'Spoken coaching'
	};
	async function switchScenario(next?: Scenario) {
		if (busy) return;
		busy = true;
		notice = nl
			? 'Wisselen zodra actieve trainingen zijn afgelopen.'
			: 'Switching when active workouts finish.';
		try {
			await selectScenario(next);
			if (!scenario && next) sessionStorage.setItem('alez.chooseScenario', '1');
			location.reload();
		} catch {
			busy = false;
			notice = '';
			$storageError = true;
		}
	}
	let notice = $state('');
	let confirming = $state(false);
	let cancelButton = $state<HTMLButtonElement | null>(null);
	async function removeData() {
		if (busy) return;
		busy = true;
		try {
			await clearLocalData();
			notice = nl ? 'Lokale gegevens verwijderd.' : 'Local data deleted.';
			onclear?.();
		} catch {
			notice = nl
				? 'Verwijderen mislukt. Probeer het opnieuw.'
				: 'Could not delete local data. Try again.';
		} finally {
			busy = false;
			confirming = false;
		}
	}
	onMount(() => {
		if (scenario && sessionStorage.getItem('alez.chooseScenario')) {
			sessionStorage.removeItem('alez.chooseScenario');
			open = true;
		}
		if (page.url.searchParams.get('model') === 'movenet') model = 'movenet';
		else void preferredModel().then((choice) => (model = choice));
	});
	async function record(value: boolean) {
		busy = true;
		try {
			await setRecording(value);
		} catch {
			$storageError = true;
		} finally {
			$saving = recording();
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open onOpenChange={() => (notice = '')}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon-lg"
				class="size-11"
				aria-label={m.setup_settings()}
			>
				<Settings />
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[min(92vh,92dvh)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md"
	>
		<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
			<Dialog.Title>{m.setup_settings()}</Dialog.Title>
			<Dialog.Description>
				{scenario
					? `${nl ? 'Prototypemodus' : 'Prototyping'} · ${scenarioLabel(scenario, nl)}`
					: nl
						? 'Wijzigingen worden automatisch opgeslagen.'
						: 'Changes are saved automatically.'}
			</Dialog.Description>
		</Dialog.Header>
		<div class="flex flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4">
			<Field.Group class="gap-2">
				<h2 class="font-semibold">{nl ? 'Training' : 'Workout'}</h2>
				{#each choices as key (key)}
					<Field.Field orientation="horizontal">
						<Field.Label class="min-h-11 flex-1" for={key}>{labels[key]}</Field.Label>
						<Switch
							id={key}
							checked={$preferences[key]}
							onCheckedChange={(value: boolean) => {
								remember(key, value);
								if (key !== 'speech') onchange?.(key, value);
							}}
						/>
					</Field.Field>
				{/each}
				<Field.Description>
					{nl
						? 'Coaching vereist geluid en een beschikbare stem.'
						: 'Coaching requires sound cues and an available voice.'}
				</Field.Description>
			</Field.Group>
			<Field.Group class="gap-2">
				<h2 class="font-semibold">{nl ? 'Weergave' : 'Appearance'}</h2>
				<Field.Field orientation="horizontal">
					<Field.Title>{nl ? 'Taal' : 'Language'}</Field.Title>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						value={getLocale()}
						class="ml-auto"
						onValueChange={(v: string) => {
							if (v === 'nl' || v === 'en') void setLocale(v);
						}}
					>
						<ToggleGroup.Item class="size-11" value="en" aria-label={m.english()}>
							EN
						</ToggleGroup.Item>
						<ToggleGroup.Item class="size-11" value="nl" aria-label={m.dutch()}>
							NL
						</ToggleGroup.Item>
					</ToggleGroup.Root>
				</Field.Field>
				<Field.Field orientation="horizontal">
					<Field.Label class="min-h-11 flex-1" for="dark-mode">
						{nl ? 'Donkere modus' : 'Dark mode'}
					</Field.Label>
					<Switch
						id="dark-mode"
						checked={mode.current === 'dark'}
						onCheckedChange={(dark: boolean) => setMode(dark ? 'dark' : 'light')}
					/>
				</Field.Field>
			</Field.Group>
			<Field.Group class="gap-2">
				<h2 class="font-semibold">Privacy</h2>
				<Field.Field orientation="horizontal">
					<Field.Label class="min-h-11 flex-1" for="saving">
						{nl ? 'Workouts lokaal opslaan' : 'Save workouts locally'}
					</Field.Label>
					<Switch id="saving" disabled={busy} checked={$saving} onCheckedChange={record} />
				</Field.Field>
				<Field.Description>
					{nl
						? 'Zonder opslaan blijven eerdere resultaten bewaard, maar tellen nieuwe workouts niet mee voor je doel.'
						: 'Turning saving off keeps earlier results. New workouts won’t update your goal.'}
				</Field.Description>
				{#if $storageError}<Field.Error role="alert">
						{nl ? 'Opslag is niet beschikbaar.' : 'Storage is unavailable.'}
					</Field.Error>{/if}
				<Field.Description>
					{scenario
						? nl
							? 'Geen video-opslag. Demoresultaten worden niet gedeeld.'
							: 'No video is saved. Demo results are never shared.'
						: nl
							? 'Camerahulp start alleen met toestemming. Video wordt niet opgeslagen. GameBus-workouts delen resultaten met GameBus, los van lokaal opslaan.'
							: 'Camera assistance requires permission. Video is never stored. GameBus workouts share results with GameBus independently of local saving.'}
				</Field.Description>
			</Field.Group>
			<h2 class="font-semibold">{nl ? 'Geavanceerd' : 'Advanced'}</h2>
			<Offline {model} />
			<AlertDialog.Root bind:open={confirming}>
				<AlertDialog.Trigger disabled={busy}>
					{#snippet child({ props })}
						<Button {...props} variant="destructive" class="min-h-11 whitespace-normal">
							{nl ? 'Alle lokale gegevens verwijderen' : 'Delete all local data'}
						</Button>
					{/snippet}
				</AlertDialog.Trigger>
				<AlertDialog.Content
					class="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto"
					onOpenAutoFocus={(event: Event) => {
						event.preventDefault();
						cancelButton?.focus();
					}}
				>
					<AlertDialog.Header>
						<AlertDialog.Title>
							{scenario
								? nl
									? 'Demogegevens verwijderen?'
									: 'Delete demo data?'
								: nl
									? 'Alle lokale gegevens verwijderen?'
									: 'Delete all local data?'}
						</AlertDialog.Title>
						<AlertDialog.Description>
							{scenario
								? nl
									? 'Alleen de trainingen, doelen en plannen van deze demo worden verwijderd.'
									: 'Only this demo’s workouts, goals and plans will be deleted.'
								: nl
									? 'Je verwijdert alle trainingen, ook onafgemaakte, doelen en plannen op dit apparaat. Dit kan niet ongedaan worden gemaakt. Je instellingen, offline downloads en GameBus-gegevens blijven behouden.'
									: 'This permanently deletes all workouts, including unfinished sessions, goals and plans on this device. Your settings, offline downloads and GameBus data will be kept.'}
						</AlertDialog.Description>
					</AlertDialog.Header>
					<AlertDialog.Footer>
						<AlertDialog.Cancel bind:ref={cancelButton} class="min-h-11" disabled={busy}>
							{nl ? 'Annuleren' : 'Cancel'}
						</AlertDialog.Cancel>
						<AlertDialog.Action
							class="min-h-11"
							variant="destructive"
							disabled={busy}
							onclick={removeData}
						>
							{nl ? 'Verwijderen' : 'Delete'}
						</AlertDialog.Action>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>
			<p role="status" class="text-sm empty:hidden">{notice}</p>
			<Field.Group class="gap-2">
				<h3 class="font-semibold">{nl ? 'Prototypescenario’s' : 'Prototype scenarios'}</h3>
				<Field.Field orientation="horizontal">
					<Field.Label for="prototype" class="min-h-11 flex-1">
						{nl ? 'Prototypemodus' : 'Prototyping'}
					</Field.Label>
					<Switch
						id="prototype"
						checked={!!scenario}
						disabled={busy}
						onCheckedChange={(value: boolean) => switchScenario(value ? 'first' : undefined)}
					/>
				</Field.Field>
				<Field.Description>
					{nl
						? 'Wisselen herstart alleen de demo. Schakel uit om je eigen gegevens te herstellen.'
						: 'Switching resets only the demo. Turn off to restore your own data.'}
				</Field.Description>
				{#if scenario}
					<ToggleGroup.Root
						type="single"
						disabled={busy}
						orientation="vertical"
						variant="outline"
						value={scenario}
						class="w-full flex-col"
						onValueChange={(value: string) => {
							const next = scenarios.find((item) => item === value);
							if (next) void switchScenario(next);
						}}
					>
						{#each scenarios as item (item)}
							<ToggleGroup.Item class="min-h-11 w-full" value={item}>
								{scenarioLabel(item, nl)}
							</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
				{/if}
			</Field.Group>
		</div>
	</Dialog.Content>
</Dialog.Root>
