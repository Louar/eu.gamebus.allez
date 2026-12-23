<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { recording, setRecording } from './history';
	import { saving } from './preferences';

	let { busy = $bindable(false) }: { busy?: boolean } = $props();
	const id = $props.id();
	let failed = $state(false);

	async function record(value: boolean) {
		busy = true;
		failed = false;
		try {
			await setRecording(value);
		} catch {
			failed = true;
		} finally {
			$saving = recording();
			busy = false;
		}
	}
</script>

<Field.Field orientation="horizontal">
	<Field.Label class="min-h-11 flex-1" for={id}>
		{m.studio_saving()}
	</Field.Label>
	<Switch
		{id}
		aria-describedby="{id}-description"
		disabled={busy}
		bind:checked={() => $saving, record}
	/>
</Field.Field>
<Field.Description id="{id}-description">
	{m.studio_saving_off()}
</Field.Description>
{#if failed}
	<Field.Error role="alert">
		{m.studio_saving_error()}
	</Field.Error>
{/if}
