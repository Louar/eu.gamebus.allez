<script lang="ts">
	import './layout.css';
	import { ModeWatcher } from 'mode-watcher';
	import { appearanceCache } from '#lib/device-preferences.ts';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import { resolve } from '$app/paths';
	import Pwa from '#lib/Pwa.svelte';
	import { onMount } from 'svelte';
	import { writable } from 'svelte/store';
	import { connectGameBus } from '#lib/gamebus.js';
	import { setEmbed, type HostSettings } from '#lib/embed.js';
	import type { ActivityListener } from '#lib/lifecycle.js';
	import { holdScenario, scenario, scopeChanged, storageKey } from '#lib/scenarios.js';
	import { scenarioLabel } from '#lib/words.js';
	import * as m from '#lib/paraglide/messages.js';
	import { overwriteGetLocale, overwriteSetLocale } from '#lib/paraglide/runtime.js';
	import { workoutBusy } from '#lib/offline.js';

	if (scenario) {
		const key = storageKey('locale');
		const locale = localStorage.getItem(key);
		if (locale === 'en' || locale === 'nl') overwriteGetLocale(() => locale);
		overwriteSetLocale((value, options) => {
			localStorage.setItem(key, value);
			if (options?.reload !== false) location.reload();
		});
	}
	const modeCache = appearanceCache();

	let { children }: LayoutProps = $props();
	const settings = writable<HostSettings>({ variables: {}, taskReceived: false });
	let bridge: ReturnType<typeof connectGameBus> | undefined;
	let reportingError = $state('');
	const report: ActivityListener = (event, snapshot) => {
		if (event === 'start') {
			reportingError = '';
			bridge?.start();
		} else if (event === 'finish') bridge?.finish(snapshot);
	};
	setEmbed({
		settings,
		onactivity:
			!scenario && typeof window !== 'undefined' && window.parent !== window ? report : undefined
	});
	onMount(() => {
		bridge = connectGameBus(
			(variables, source) =>
				settings.update(({ taskReceived }) => ({
					variables,
					taskReceived: taskReceived || source === 'TASK'
				})),
			(error) => (reportingError = error)
		);
		// A switch in another tab must not reset a timer or move its draft.
		function sync() {
			if (!$workoutBusy && scopeChanged()) location.reload();
		}
		let release: (() => void) | undefined;
		const unsubscribe = workoutBusy.subscribe((busy) => {
			if (busy) release = holdScenario();
			else {
				release?.();
				queueMicrotask(sync);
			}
		});
		window.addEventListener('storage', sync);
		window.addEventListener('pageshow', sync);
		return () => {
			release?.();
			unsubscribe();
			window.removeEventListener('storage', sync);
			window.removeEventListener('pageshow', sync);
			bridge?.destroy();
		};
	});
</script>

<!-- ModeWatcher migrates and removes its default keys when given custom keys.
     Keep real preferences off those defaults so a demo cannot consume them. -->
<ModeWatcher
	defaultMode="system"
	disableTransitions={false}
	modeStorageKey={modeCache}
	themeStorageKey={storageKey('alez.theme')}
/>
<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="manifest" href={`${resolve('/')}manifest.webmanifest`} />
	<link rel="apple-touch-icon" href={`${resolve('/')}icons/icon-192.png`} />
</svelte:head>

{#if scenario}
	<div
		class="sticky top-0 z-30 flex h-6 items-center justify-center bg-primary px-2 text-xs font-medium text-primary-foreground"
	>
		<p role="status" class="truncate">
			{m.prototype_mode()} · {scenarioLabel(scenario)}
		</p>
		<div id="prototype-action" class="shrink-0"></div>
	</div>
{/if}
{@render children()}
{#if reportingError}<p role="alert">{reportingError}</p>{/if}
<Pwa />
