<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, setLocale } from '#lib/paraglide/runtime.js';
	import Setup from '#lib/Setup.svelte';
	import QuickSetup from '#lib/QuickSetup.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Target from '@lucide/svelte/icons/target';
	let { editor = false }: { editor?: boolean } = $props();
	let custom = $state(false);
	import { example, type Workout } from '#lib/workout.js';
	import { getEmbed, launchSettings } from '#lib/embed.js';
	import { onMount } from 'svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	let workout = $state<Workout>(example),
		error = $state(false),
		ready = $state(false);
	let model = $state<'mediapipe' | 'movenet'>('mediapipe'),
		sound = $state(true);
	let locale = $state<'nl' | 'en'>('en');
	const { settings } = getEmbed();
	onMount(() => {
		locale = getLocale();
		document.documentElement.lang = locale;
		const params = new URL(location.href).searchParams;
		return settings.subscribe(({ variables }) => {
			const encoded = page.params.workout ?? params.get('workout');
			custom =
				editor ||
				encoded !== null ||
				['workout', 'steps', 'rounds', 'rest'].some((key) => key in variables);
			const launch = launchSettings(params, encoded, variables);
			workout = launch.workout;
			({ model, sound } = launch.planner);
			error = launch.error;
			ready = true;
		});
	});
</script>

<svelte:head>
	<title>{m.page_title()}</title><meta name="theme-color" content="#f8f8f4" />
</svelte:head>
<main class="mx-auto max-w-302 px-[clamp(1rem,3vw,2rem)] py-4 sm:py-6">
	<div class="mb-4 flex items-center justify-between">
		<Card.Root class="size-8 gap-0 overflow-hidden rounded-md p-0 shadow-none">
			<svg class="size-full" viewBox="0 0 40 40" role="img" aria-label={m.brand()}>
				<rect width="40" height="40" fill="#f3713c" />
				<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
			</svg>
		</Card.Root>
		<Button variant="ghost" class="mr-2 ml-auto" href={resolve('/goals')}>
			<Target data-icon="inline-start" />{m.goals()}
		</Button>
		<ToggleGroup.Root
			type="single"
			variant="outline"
			size="sm"
			value={locale}
			aria-label={m.settings_language()}
			onValueChange={(value: string) => {
				if (value === 'en' || value === 'nl') void setLocale(value);
			}}
		>
			<ToggleGroup.Item value="en" aria-label={m.english()}>{m.settings_en()}</ToggleGroup.Item>
			<ToggleGroup.Item value="nl" aria-label={m.dutch()}>{m.settings_nl()}</ToggleGroup.Item>
		</ToggleGroup.Root>
	</div>
	{#if ready}
		{#if custom}
			{#if editor}<Button
					variant="ghost"
					class="mb-4"
					href={resolve(`/?model=${model}&sound=${sound ? '1' : '0'}`)}
				>
					<ArrowLeft data-icon="inline-start" />{m.planner_home()}
				</Button>{/if}
			<Setup {workout} {error} planner={{ model, sound }} />
		{:else}
			<QuickSetup planner={{ model, sound }} />
		{/if}
	{/if}
</main>
