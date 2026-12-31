<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, setLocale } from '#lib/paraglide/runtime.js';
	import { page } from '$app/state';
	import Monitor from '@lucide/svelte/icons/monitor';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Moon from '@lucide/svelte/icons/moon';
	import Settings from '@lucide/svelte/icons/settings';
	import Sun from '@lucide/svelte/icons/sun';
	import { resetMode, setMode, userPrefersMode } from 'mode-watcher';
	import { onMount } from 'svelte';
	import Offline from './Offline.svelte';
	import AudioModeButton from './AudioModeButton.svelte';
	import { clearLocalData } from './history';
	import WorkoutSaving from './WorkoutSaving.svelte';
	import type { Model } from './offline';
	import { preferences, preferredModel, remember, rememberModel } from './preferences';
	import { rememberAppearance } from './device-preferences.ts';
	import { scenarioLabel } from './words';
	import { scenario, scenarios, selectScenario, tabOnly, type Scenario } from './scenarios';

	let {
		open = $bindable(false),
		hideAudioShortcut = false,
		toolbar = false,
		cameraEnabled,
		sound,
		campaign = false,
		workoutModel,
		onmodelchange,
		onchange,
		onclear
	}: {
		open?: boolean;
		hideAudioShortcut?: boolean;
		toolbar?: boolean;
		cameraEnabled?: boolean;
		sound?: boolean;
		campaign?: boolean;
		workoutModel?: Model;
		onmodelchange?: (model: Model) => void;
		onchange?: (key: 'camera' | 'sound', value: boolean) => void;
		onclear?: () => void;
	} = $props();
	const themes = [
		{ value: 'light', label: m.settings_light(), Icon: Sun },
		{ value: 'dark', label: m.settings_dark(), Icon: Moon },
		{ value: 'system', label: m.settings_system(), Icon: Monitor }
	];
	let revealScenarios = false;
	let scenarioError = $state('');
	let temporary = $state(false);
	let advanced = $state(false);
	function changeSound(value: boolean) {
		onchange?.('sound', value);
	}
	let selectedModel = $state<Model>();
	const model = $derived(workoutModel ?? selectedModel ?? 'mediapipe');
	let modelTemporary = $state(false);
	function selectModel(value: string) {
		if (value !== 'mediapipe' && value !== 'movenet') return;
		selectedModel = value;
		if (!campaign) modelTemporary = !rememberModel(value);
		onmodelchange?.(value);
	}
	let busy = $state(false);
	const revealKey = 'alez.chooseScenario';
	async function switchScenario(next?: Scenario) {
		if (busy) return;
		busy = true;
		scenarioError = '';
		notice = m.settings_switching();
		try {
			await selectScenario(next);
		} catch (error) {
			busy = false;
			notice = '';
			scenarioError = error instanceof Error ? error.name : m.settings_error();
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
			notice = m.settings_deleted();
			onclear?.();
		} catch {
			notice = m.settings_delete_failed();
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
				advanced = true;
				open = true;
			}
		} catch {
			// The selector remains available through Settings.
		}
		if (workoutModel) return;
		const override = page.url.searchParams.get('model');
		if (override === 'mediapipe' || override === 'movenet') selectedModel = override;
		else void preferredModel().then((choice) => (selectedModel ??= choice));
	});
</script>

<Dialog.Root
	bind:open
	onOpenChange={(show: boolean) => {
		notice = '';
		if (show && !revealScenarios) advanced = false;
	}}
>
	<div class={toolbar ? 'contents' : 'flex flex-wrap items-center justify-end gap-1'}>
		{#if !hideAudioShortcut}<AudioModeButton {campaign} {sound} onmodechange={changeSound} />{/if}
		<Dialog.Trigger>
			{#snippet child({ props })}
				{#if toolbar}
					<button {...props} class="soft-btn" aria-label={m.setup_settings()}>
						<Settings />{m.setup_settings()}
					</button>
				{:else}
					<Button
						{...props}
						variant="secondary"
						size="icon-lg"
						class="size-11"
						aria-label={m.setup_settings()}
					>
						<Settings />
					</Button>
				{/if}
			{/snippet}
		</Dialog.Trigger>
	</div>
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
				{scenario ? `${m.prototype_mode()} · ${scenarioLabel(scenario)}` : m.settings_auto_save()}
			</Dialog.Description>
		</Dialog.Header>
		<Field.Group class="min-h-0 gap-4 overflow-y-auto overscroll-contain px-5 py-4">
			<Field.Group class="gap-2">
				<h2 class="font-semibold">{m.live()}</h2>
				<Field.Description>{campaign ? m.home_temporary() : m.device_scope()}</Field.Description>
				<Field.Field orientation="horizontal">
					<Field.Label class="min-h-11 flex-1" for="camera">
						{m.settings_camera()}
					</Field.Label>
					<Switch
						id="camera"
						checked={cameraEnabled ?? $preferences.camera}
						onCheckedChange={(value: boolean) => {
							if (campaign) preferences.update((current) => ({ ...current, camera: value }));
							else temporary = !remember('camera', value);
							onchange?.('camera', value);
						}}
					/>
				</Field.Field>
				{#if temporary}<Field.Error role="alert">{m.settings_temporary()}</Field.Error>{/if}
				<Field.Description>
					{scenario ? m.settings_demo_video() : m.settings_video()}
				</Field.Description>
				<AudioModeButton selector {campaign} {sound} onmodechange={changeSound} />
			</Field.Group>
			<Field.Group class="gap-2">
				<h2 class="font-semibold">{m.settings_appearance()}</h2>
				<Field.Field orientation="horizontal">
					<Field.Title>{m.settings_language()}</Field.Title>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						value={getLocale()}
						aria-label={m.settings_language()}
						class="ml-auto"
						onValueChange={(v: string) => {
							if (v === 'nl' || v === 'en') void setLocale(v);
						}}
					>
						<ToggleGroup.Item class="size-11" value="en" aria-label={m.english()}>
							{m.settings_en()}
						</ToggleGroup.Item>
						<ToggleGroup.Item class="size-11" value="nl" aria-label={m.dutch()}>
							{m.settings_nl()}
						</ToggleGroup.Item>
					</ToggleGroup.Root>
				</Field.Field>
				<Field.Field orientation="horizontal">
					<Field.Title id="theme-label">{m.settings_theme()}</Field.Title>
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
								else return;
								temporary = !rememberAppearance(value);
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
				<h2 class="font-semibold">{m.settings_privacy()}</h2>
				<WorkoutSaving bind:busy />
			</Field.Group>
			<Collapsible.Root bind:open={advanced}>
				<Collapsible.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="secondary" class="group min-h-11 w-full">
							{m.settings_advanced()}
							<ChevronDown
								data-icon="inline-end"
								class="ml-auto group-data-[state=open]:rotate-180"
							/>
						</Button>
					{/snippet}
				</Collapsible.Trigger>
				<Collapsible.Content class="flex flex-col gap-4 pt-4">
					<AlertDialog.Root bind:open={confirming}>
						<AlertDialog.Trigger disabled={busy}>
							{#snippet child({ props })}
								<Button {...props} variant="destructive" class="min-h-11 whitespace-normal">
									{m.settings_delete_data()}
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
									{scenario ? m.settings_confirm_demo() : m.settings_confirm_delete()}
								</AlertDialog.Title>
								<AlertDialog.Description>
									{scenario ? m.settings_demo_warning() : m.settings_delete_warning()}
								</AlertDialog.Description>
							</AlertDialog.Header>
							<AlertDialog.Footer>
								<AlertDialog.Cancel bind:ref={cancelButton} class="min-h-11" disabled={busy}>
									{m.edit_cancel()}
								</AlertDialog.Cancel>
								<AlertDialog.Action
									class="min-h-11"
									variant="destructive"
									disabled={busy}
									onclick={removeData}
								>
									{m.settings_delete()}
								</AlertDialog.Action>
							</AlertDialog.Footer>
						</AlertDialog.Content>
					</AlertDialog.Root>
					<p role="status" class="text-sm empty:hidden">{notice}</p>
					<Field.Group class="gap-2">
						<h3 class="font-semibold">{m.settings_recognition()}</h3>
						<Field.Field orientation="horizontal">
							<Field.Label for="classification-model" class="flex-1">
								{m.settings_model()}
							</Field.Label>
							<Select.Root type="single" disabled={busy} bind:value={() => model, selectModel}>
								<Select.Trigger id="classification-model" class="min-h-11">
									{model === 'mediapipe' ? m.settings_mediapipe() : m.settings_movenet()}
								</Select.Trigger>
								<Select.Content align="end" class="w-72 max-w-[90vw]">
									<Select.Group>
										<Select.Item value="mediapipe" label={m.settings_mediapipe()}>
											<span>
												{m.settings_mediapipe()}<span class="block text-sm text-muted-foreground">
													{m.settings_mediapipe_description()}
												</span>
											</span>
										</Select.Item>
										<Select.Item value="movenet" label={m.settings_movenet()}>
											<span>
												{m.settings_movenet()}<span class="block text-sm text-muted-foreground">
													{m.settings_movenet_description()}
												</span>
											</span>
										</Select.Item>
									</Select.Group>
								</Select.Content>
							</Select.Root>
						</Field.Field>
						{#if modelTemporary}<Field.Error role="alert">
								{m.settings_temporary()}
							</Field.Error>{/if}
						<Offline {model} />
					</Field.Group>
					<Field.Group class="gap-2">
						<h3 class="font-semibold">{m.settings_scenarios()}</h3>
						<Field.Field orientation="horizontal">
							<Field.Label for="prototype" class="min-h-11 flex-1">
								{m.prototype_mode()}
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
							{m.settings_demo_reset()}
						</Field.Description>
						{#if scenarioError}
							<Field.Error role="alert">
								{m.settings_demo_error({ error: scenarioError })}
							</Field.Error>
						{/if}
						{#if scenario}
							{#if tabOnly}
								<Field.Description>
									{m.settings_demo_tab()}
								</Field.Description>
							{/if}
							<ToggleGroup.Root
								id="scenario-options"
								aria-label={m.settings_scenarios()}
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
										{scenarioLabel(item)}
									</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
						{/if}
					</Field.Group>
				</Collapsible.Content>
			</Collapsible.Root>
		</Field.Group>
	</Dialog.Content>
</Dialog.Root>
