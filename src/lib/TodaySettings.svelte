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

	let {
		onchange,
		onclear,
		simulation,
		onSimulationChange
	}: {
		onchange?: (key: 'camera' | 'sound', value: boolean) => void;
		onclear?: () => void;
		simulation?: boolean;
		onSimulationChange?: (enabled: boolean) => void;
	} = $props();
	const nl = getLocale() === 'nl';
	let model = $state<Model>('mediapipe');
	let busy = $state(false);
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
		if (!onchange) return;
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

<Dialog.Root onOpenChange={() => (notice = '')}>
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
				{nl ? 'Wijzigingen worden automatisch opgeslagen.' : 'Changes are saved automatically.'}
			</Dialog.Description>
		</Dialog.Header>
		<div class="flex flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4">
			<Field.Group class="gap-2">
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
				{#if onchange}
					{#each ['camera', 'sound'] as key (key)}
						<Field.Field orientation="horizontal">
							<Field.Label class="min-h-11 flex-1" for={key}>
								{key === 'camera' ? (nl ? 'Camerahulp' : 'Camera assistance') : m.setup_sound()}
							</Field.Label>
							<Switch
								id={key}
								checked={key === 'camera' ? $preferences.camera : $preferences.sound}
								onCheckedChange={(value: boolean) => {
									const setting = key === 'camera' ? 'camera' : 'sound';
									remember(setting, value);
									onchange?.(setting, value);
								}}
							/>
						</Field.Field>
					{/each}
				{:else}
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
				{/if}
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
				{#if onSimulationChange}
					<Field.Field orientation="horizontal">
						<Field.Label class="min-h-11 flex-1" for="simulation">
							{m.preview_two_years()}
						</Field.Label>
						<Switch id="simulation" checked={simulation} onCheckedChange={onSimulationChange} />
					</Field.Field>
				{/if}
			</Field.Group>
			{#if onchange}
				<section class="grid gap-1 text-sm">
					<h2 class="font-semibold">{m.setup_privacy_title()}</h2>
					<p class="text-muted-foreground">
						{nl
							? 'Camerahulp start alleen met toestemming. Video wordt niet opgeslagen. GameBus-workouts delen resultaten met GameBus, los van lokaal opslaan.'
							: 'Camera assistance requires permission. Video is never stored. GameBus workouts share results with GameBus independently of local saving.'}
					</p>
				</section>
				<Offline {model} />
			{/if}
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
							{nl ? 'Alle lokale gegevens verwijderen?' : 'Delete all local data?'}
						</AlertDialog.Title>
						<AlertDialog.Description>
							{nl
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
		</div>
	</Dialog.Content>
</Dialog.Root>
