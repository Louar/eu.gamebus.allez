<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { recording, setRecording } from './history';
	import { saving } from './preferences';

	let { busy = $bindable(false) }: { busy?: boolean } = $props();
	const id = $props.id();
	const nl = getLocale() === 'nl';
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
		{nl ? 'Workouts lokaal opslaan' : 'Save workouts locally'}
	</Field.Label>
	<Switch
		{id}
		aria-describedby="{id}-description"
		disabled={busy}
		bind:checked={() => $saving, record}
	/>
</Field.Field>
<Field.Description id="{id}-description">
	{nl
		? 'Zonder opslaan blijven eerdere resultaten bewaard, maar tellen nieuwe workouts niet mee voor je doel.'
		: 'Turning saving off keeps earlier results. New workouts won’t update your goal.'}
</Field.Description>
{#if failed}
	<Field.Error role="alert">
		{nl
			? 'Lokaal opslaan wijzigen is mislukt. Controleer je browseropslag en probeer opnieuw.'
			: 'Could not update local saving. Check browser storage and try again.'}
	</Field.Error>
{/if}
