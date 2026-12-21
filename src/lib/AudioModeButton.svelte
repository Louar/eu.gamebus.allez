<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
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
	const mode = $derived(audioMode(sound ?? $preferences.sound, $preferences.speech));
	const next = $derived(mode === 'voice' ? 'cues' : mode === 'cues' ? 'silent' : 'voice');
	let temporary = $state(false);

	function select(value: string) {
		if (value !== 'silent' && value !== 'cues' && value !== 'voice') return;
		const enabled = value !== 'silent';
		onmodechange?.(enabled);
		temporary = !setAudioMode(value, campaign);
		if (sound !== undefined && sound !== enabled) sound = enabled;
	}
</script>

{#if selector}
	<Field.Field>
		<Field.Title>{m.audio_mode()}</Field.Title>
		<ToggleGroup.Root
			type="single"
			variant="outline"
			aria-label={m.audio_mode()}
			class="w-full"
			bind:value={() => mode, select}
		>
			{#each Object.entries(labels) as [value, label] (value)}
				<ToggleGroup.Item {value} class="h-auto min-h-11 min-w-0 flex-1 px-1 whitespace-normal">
					{label}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
		{#if mode === 'voice'}<Field.Description>{m.audio_voice_hint()}</Field.Description>{/if}
	</Field.Field>
{:else}
	<Button
		variant="outline"
		size="sm"
		class="min-h-11"
		aria-label={`${m.audio_mode()}: ${labels[mode]}`}
		title={m.audio_next({ mode: labels[next] })}
		onclick={() => select(next)}
	>
		<span aria-live="polite">{labels[mode]}</span>
	</Button>
{/if}
{#if temporary}
	<Field.Error role="alert">{m.settings_temporary()}</Field.Error>
{/if}
