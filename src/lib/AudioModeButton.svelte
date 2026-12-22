<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Speech, Volume2, VolumeX } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { onMount } from 'svelte';
	import { coachingVoice } from './workout-audio';
	import { audioMode, preferences, setAudioMode } from './preferences';

	let {
		sound = $bindable(),
		campaign = false,
		selector = false,
		onmodechange
	}: {
		sound?: boolean;
		campaign?: boolean;
		selector?: boolean;
		onmodechange?: (enabled: boolean) => void;
	} = $props();

	const labels = { silent: m.audio_silent(), cues: m.audio_cues(), voice: m.audio_voice() };
	const icons = { silent: VolumeX, cues: Volume2, voice: Speech };
	const items = (['silent', 'cues', 'voice'] as const).map((value) => ({
		value,
		label: labels[value]
	}));
	const id = $props.id();
	let available = $state(false);
	onMount(() => {
		const refresh = () => {
			available = !!coachingVoice(getLocale());
		};
		refresh();
		const synth = window.speechSynthesis;
		synth?.addEventListener?.('voiceschanged', refresh);
		return () => synth?.removeEventListener?.('voiceschanged', refresh);
	});
	const mode = $derived(audioMode(sound ?? $preferences.sound, available && $preferences.speech));
	const next = $derived(
		mode === 'cues' ? 'silent' : mode === 'silent' && available ? 'voice' : 'cues'
	);
	const ModeIcon = $derived(icons[mode]);
	let temporary = $state(false);

	function select(value: string) {
		if (value !== 'silent' && value !== 'cues' && value !== 'voice') return;
		if (value === 'voice' && !available) return;
		const enabled = value !== 'silent';
		onmodechange?.(enabled);
		temporary = !setAudioMode(value, campaign);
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
						<Select.Item
							{value}
							{label}
							disabled={value === 'voice' && !available}
							aria-disabled={value === 'voice' && !available}
							class="min-h-11"
						>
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
		aria-label={`${m.audio_mode()}: ${labels[mode]}`}
		title={m.audio_next({ mode: labels[next] })}
		onclick={() => select(next)}
	>
		<ModeIcon aria-hidden="true" />
	</Button>
{/if}
