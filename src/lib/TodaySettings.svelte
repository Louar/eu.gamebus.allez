<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Settings from '@lucide/svelte/icons/settings';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, setLocale } from '#lib/paraglide/runtime.js';
	import Offline from './Offline.svelte';
	import { recording, setRecording } from './history';
	import { preferences, preferredModel, remember, saving, storageError } from './preferences';
	import type { Model } from './offline';

	let { onchange }: { onchange?: (key: 'camera' | 'sound', value: boolean) => void } = $props();
	const nl = getLocale() === 'nl';
	let model = $state<Model>('mediapipe');
	let busy = $state(false);
	onMount(() => {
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

<Dialog.Root>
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
		class="max-h-[min(92vh,92dvh)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md"
	>
		<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
			<Dialog.Title>{m.setup_settings()}</Dialog.Title>
			<Dialog.Description>
				{nl ? 'Voorkeuren op dit apparaat' : 'Preferences on this device'}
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
				{#each ['camera', 'sound'] as key (key)}
					<Field.Field orientation="horizontal">
						<Field.Label class="min-h-11 flex-1" for={key}>
							{key === 'camera' ? (nl ? 'Camerahulp' : 'Camera assistance') : m.setup_sound()}
						</Field.Label>
						<Checkbox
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
				<Field.Field orientation="horizontal">
					<Field.Label class="min-h-11 flex-1" for="saving">
						{nl ? 'Workouts lokaal opslaan' : 'Save workouts locally'}
					</Field.Label>
					<Checkbox id="saving" disabled={busy} checked={$saving} onCheckedChange={record} />
				</Field.Field>
				<Field.Description>
					{nl
						? 'Zonder opslaan blijven eerdere resultaten bewaard, maar tellen nieuwe workouts niet mee voor je doel.'
						: 'Turning saving off keeps earlier results. New workouts won’t update your goal.'}
				</Field.Description>
				{#if $storageError}<Field.Error role="alert">
						{nl ? 'Opslag is niet beschikbaar.' : 'Storage is unavailable.'}
					</Field.Error>{/if}
			</Field.Group>
			<section class="grid gap-1 text-sm">
				<h2 class="font-semibold">{m.setup_privacy_title()}</h2>
				<p class="text-muted-foreground">
					{nl
						? 'Camerahulp start alleen met toestemming. Video wordt niet opgeslagen. GameBus-workouts delen resultaten met GameBus, los van lokaal opslaan.'
						: 'Camera assistance requires permission. Video is never stored. GameBus workouts share results with GameBus independently of local saving.'}
				</p>
			</section>
			<Offline {model} />
		</div>
		<Dialog.Footer class="border-t px-5 py-4">
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} class="min-h-11">{nl ? 'Klaar' : 'Done'}</Button>
				{/snippet}
			</Dialog.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
