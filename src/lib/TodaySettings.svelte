<script lang="ts">
	import { onMount } from 'svelte';
	import { userPrefersMode, resetMode, setMode } from 'mode-watcher';
	import Sun from '@lucide/svelte/icons/sun';
	import Moon from '@lucide/svelte/icons/moon';
	import Monitor from '@lucide/svelte/icons/monitor';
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
	import { preferences, preferredModel, remember, saving } from './preferences';
	import type { Model } from './offline';
	import {
		scenario,
		scenarios,
		selectScenario,
		scenarioLabel,
		tabOnly,
		type Scenario
	} from './scenarios';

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
	const themes = [
		{ value: 'light', label: nl ? 'Licht' : 'Light', Icon: Sun },
		{ value: 'dark', label: nl ? 'Donker' : 'Dark', Icon: Moon },
		{ value: 'system', label: nl ? 'Systeem' : 'System', Icon: Monitor }
	];
	let revealScenarios = false;
	let scenarioError = $state('');
	let recordingError = $state(false);
	let temporary = $state<Partial<Record<keyof typeof labels, boolean>>>({});
	let model = $state<Model>('mediapipe');
	let busy = $state(false);
	const choices = ['camera', 'sound', 'speech'] as const;
	const labels = {
		camera: nl ? 'Cameratracking' : 'Camera tracking',
		sound: m.setup_sound(),
		speech: nl ? 'Gesproken coaching' : 'Spoken coaching'
	};
	const revealKey = 'alez.chooseScenario';
	async function switchScenario(next?: Scenario) {
		if (busy) return;
		busy = true;
		scenarioError = '';
		notice = nl
			? 'Wisselen zodra actieve trainingen zijn afgelopen.'
			: 'Switching when active workouts finish.';
		try {
			await selectScenario(next);
		} catch (error) {
			busy = false;
			notice = '';
			scenarioError = error instanceof Error ? error.name : 'Error';
			return;
		}
		if (!scenario && next) {
			try {
				sessionStorage.setItem(revealKey, '1');
			} catch {
				// Session storage is optional; the demo switch already succeeded.
			}
		}
		location.reload();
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
		try {
			if (scenario && sessionStorage.getItem(revealKey)) {
				sessionStorage.removeItem(revealKey);
				revealScenarios = true;
				open = true;
			}
		} catch {
			// The selector remains available through Settings.
		}
		if (page.url.searchParams.get('model') === 'movenet') model = 'movenet';
		else void preferredModel().then((choice) => (model = choice));
	});
	async function record(value: boolean) {
		busy = true;
		recordingError = false;
		try {
			await setRecording(value);
		} catch {
			recordingError = true;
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
				variant="secondary"
				size="icon-lg"
				class="size-11"
				aria-label={m.setup_settings()}
			>
				<Settings />
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		onOpenAutoFocus={(event: Event) => {
			if (!revealScenarios) return;
			revealScenarios = false;
			const group = document.getElementById('scenario-options');
			const selected = group?.querySelector<HTMLElement>('[aria-checked="true"]');
			if (!selected) return;
			event.preventDefault();
			selected.focus();
			group?.scrollIntoView({ block: 'center' });
		}}
		class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md [&>[data-slot=dialog-close]]:top-2 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:size-10"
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
		<Field.Group class="min-h-0 gap-4 overflow-y-auto overscroll-contain px-5 py-4">
			<Field.Group class="gap-2">
				<h2 class="font-semibold">{nl ? 'Training' : 'Workout'}</h2>
				{#each choices as key (key)}
					<Field.Field orientation="horizontal">
						<Field.Label class="min-h-11 flex-1" for={key}>{labels[key]}</Field.Label>
						<Switch
							id={key}
							checked={$preferences[key]}
							onCheckedChange={(value: boolean) => {
								temporary[key] = !remember(key, value);
								if (key !== 'speech') onchange?.(key, value);
							}}
						/>
					</Field.Field>
					{#if temporary[key]}
						<Field.Error role="alert">
							{nl
								? 'Deze wijziging geldt alleen voor deze sessie.'
								: 'This change applies only to this session.'}
						</Field.Error>
					{/if}
					{#if key === 'camera'}
						<Field.Description>
							{scenario
								? nl
									? 'Geen video-opslag. Demoresultaten worden niet gedeeld.'
									: 'No video is saved. Demo results are never shared.'
								: nl
									? 'Cameratracking start alleen met toestemming. Video wordt niet opgeslagen. GameBus-workouts delen resultaten met GameBus, los van lokaal opslaan.'
									: 'Camera tracking requires permission. Video is never stored. GameBus workouts share results with GameBus independently of local saving.'}
						</Field.Description>
					{/if}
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
					<Field.Title id="theme-label">{nl ? 'Thema' : 'Theme'}</Field.Title>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						aria-labelledby="theme-label"
						class="ml-auto"
						bind:value={
							() => userPrefersMode.current,
							(value: string) => {
								if (value === 'system') resetMode();
								else if (value === 'light' || value === 'dark') setMode(value);
							}
						}
					>
						{#each themes as { value, label, Icon } (value)}
							<ToggleGroup.Item {value} class="group size-11" aria-label={label} title={label}>
								<Icon
									class="motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-aria-checked:scale-110 motion-safe:group-aria-checked:-rotate-12"
								/>
							</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
				</Field.Field>
			</Field.Group>
			<Field.Group class="gap-2">
				<h2 class="font-semibold">Privacy</h2>
				<Field.Field orientation="horizontal">
					<Field.Label class="min-h-11 flex-1" for="saving">
						{nl ? 'Workouts lokaal opslaan' : 'Save workouts locally'}
					</Field.Label>
					<Switch id="saving" disabled={busy} bind:checked={() => $saving, record} />
				</Field.Field>
				<Field.Description>
					{nl
						? 'Zonder opslaan blijven eerdere resultaten bewaard, maar tellen nieuwe workouts niet mee voor je doel.'
						: 'Turning saving off keeps earlier results. New workouts won’t update your goal.'}
				</Field.Description>
				{#if recordingError}
					<Field.Error role="alert">
						{nl
							? 'Lokaal opslaan wijzigen is mislukt. Controleer je browseropslag en probeer opnieuw.'
							: 'Could not update local saving. Check browser storage and try again.'}
					</Field.Error>
				{/if}
			</Field.Group>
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
			<h2 class="font-semibold">{nl ? 'Geavanceerd' : 'Advanced'}</h2>
			<Offline {model} />
			<Field.Group class="gap-2">
				<h3 class="font-semibold">{nl ? 'Prototypescenario’s' : 'Prototype scenarios'}</h3>
				<Field.Field orientation="horizontal">
					<Field.Label for="prototype" class="min-h-11 flex-1">
						{nl ? 'Prototypemodus' : 'Prototyping'}
					</Field.Label>
					<Switch
						id="prototype"
						disabled={busy}
						bind:checked={
							() => !!scenario, (value: boolean) => switchScenario(value ? 'first' : undefined)
						}
					/>
				</Field.Field>
				<Field.Description>
					{nl
						? 'Wisselen herstart alleen de demo. Schakel uit om je eigen gegevens te herstellen.'
						: 'Switching resets only the demo. Turn off to restore your own data.'}
				</Field.Description>
				{#if tabOnly}
					<Field.Description>
						{nl
							? 'Dit prototype is alleen actief in dit tabblad.'
							: 'This demo is active only in this tab.'}
					</Field.Description>
				{/if}
				{#if scenarioError}
					<Field.Error role="alert">
						{nl
							? 'Open Alez rechtstreeks in je browser en sta websitegegevens toe.'
							: 'Open Alez directly in your browser and allow site data.'} ({scenarioError})
					</Field.Error>
				{/if}
				{#if scenario}
					<ToggleGroup.Root
						id="scenario-options"
						aria-label={nl ? 'Prototypescenario’s' : 'Prototype scenarios'}
						type="single"
						disabled={busy}
						orientation="vertical"
						variant="outline"
						class="w-full flex-col"
						bind:value={
							() => scenario ?? '',
							(value: string) => {
								const next = scenarios.find((item) => item === value);
								if (next) void switchScenario(next);
							}
						}
					>
						{#each scenarios as item (item)}
							<ToggleGroup.Item class="h-auto min-h-11 w-full whitespace-normal" value={item}>
								{scenarioLabel(item, nl)}
							</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
				{/if}
			</Field.Group>
		</Field.Group>
	</Dialog.Content>
</Dialog.Root>
