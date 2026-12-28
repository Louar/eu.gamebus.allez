<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Volume2, VolumeX } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { preferences, setAudioMode } from './preferences';

	let {
		sound = $bindable(),
		campaign = false,
		localOnly = false,
		selector = false,
		onmodechange
	}: {
		sound?: boolean;
		campaign?: boolean;
		localOnly?: boolean;
		selector?: boolean;
		onmodechange?: (enabled: boolean) => void;
	} = $props();

	const labels = { silent: m.audio_silent(), voice: m.audio_voice() };
	const icons = { silent: VolumeX, voice: Volume2 };
	const items = (['silent', 'voice'] as const).map((value) => ({
		value,
		label: labels[value]
	}));
	const id = $props.id();
	const mode = $derived((sound ?? $preferences.sound) ? 'voice' : 'silent');
	const next = $derived(mode === 'silent' ? 'voice' : 'silent');
	const ModeIcon = $derived(icons[mode]);
	let temporary = $state(false);
	const scope = $derived(
		temporary
			? m.settings_temporary()
			: campaign || localOnly
				? m.home_temporary()
				: m.device_scope()
	);

	function select(value: string) {
		if (value !== 'silent' && value !== 'voice') return;
		const enabled = value === 'voice';
		onmodechange?.(enabled);
		if (!localOnly) temporary = !setAudioMode(enabled, campaign);
		if (sound !== undefined && sound !== enabled) sound = enabled;
	}
</script>

{#if selector}
	<Field.Field orientation="horizontal">
		<Field.Label for={id} class="flex-1">{m.audio_mode()}</Field.Label>
		<Select.Root type="single" {items} value={mode} onValueChange={select}>
			<Select.Trigger {id} aria-label={m.audio_mode()} class="min-h-11 max-w-[68%] min-w-0">
				<ModeIcon aria-hidden="true" />
				<span class="sr-only">{labels[mode]}</span>
			</Select.Trigger>
			<Select.Content align="end" class="w-72 max-w-[90vw]">
				<Select.Group>
					{#each items as { value, label } (value)}
						{@const Icon = icons[value]}
						<Select.Item {value} {label} class="min-h-11">
							<Icon aria-hidden="true" />{label}
						</Select.Item>
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	</Field.Field>
	{#if temporary}<Field.Error role="alert">{m.settings_temporary()}</Field.Error>{/if}
{:else}
	<Button
		variant="outline"
		size="icon-lg"
		class="size-11"
		aria-label={m.settings_audio_current({ mode: labels[mode] })}
		title={`${m.audio_next({ mode: labels[next] })}. ${scope}`}
		onclick={() => select(next)}
	>
		<ModeIcon aria-hidden="true" />
	</Button>
{/if}
