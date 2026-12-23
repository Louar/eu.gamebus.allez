<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { Download, Moon, Share2, Sun } from '@lucide/svelte';
	import { mode, setMode } from 'mode-watcher';
	import { encode } from 'uqr';
	import SetupCircuit from '#lib/SetupCircuit.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { rememberAppearance } from '#lib/device-preferences.ts';
	import { launchSettings } from '#lib/embed.js';
	import * as m from '#lib/paraglide/messages.js';

	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const launch = $derived.by(() => {
		if (!ready) return;
		const params = page.url.searchParams;
		return launchSettings(params, page.params.workout ?? params.get('workout'), {});
	});
	const dark = $derived(mode.current === 'dark');
	function toggleTheme() {
		const next = dark ? 'light' : 'dark';
		setMode(next);
		rememberAppearance(next);
	}

	function createQR(link: string) {
		try {
			const { data, size } = encode(link, { border: 4, boostEcc: true });
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = size * 8;
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			ctx.scale(8, 8);
			ctx.fillStyle = 'white';
			ctx.fillRect(0, 0, size, size);
			ctx.fillStyle = 'black';
			data.forEach((row, y) =>
				row.forEach((black, x) => {
					if (black) ctx.fillRect(x, y, 1, 1);
				})
			);
			const src = canvas.toDataURL();
			const bytes = Uint8Array.from(atob(src.split(',')[1]), (c) => c.charCodeAt(0));
			const files = [new File([bytes], 'workout.png', { type: 'image/png' })];
			return { src, files };
		} catch {
			return;
		}
	}

	let failed = $state('');
	async function share(link: string, files?: File[]) {
		failed = '';
		try {
			await navigator.share(files ? { files } : { url: link });
		} catch (error) {
			if (!(error instanceof DOMException && error.name === 'AbortError')) failed = link;
		}
	}
</script>

<svelte:head><title>{m.planner_create()} | {m.brand()}</title></svelte:head>

{#snippet qrCode(link: string)}
	{@const qr = createQR(link)}
	{#if qr}
		<img class="mx-auto w-full max-w-sm" src={qr.src} alt={m.planner_qr()} />
	{:else}
		<p role="alert">{m.planner_qr_error()}</p>
	{/if}
	<div class="flex flex-wrap justify-center gap-2">
		{#if typeof navigator.share === 'function'}
			<Button variant="outline" onclick={() => share(link)}>
				<Share2 data-icon="inline-start" />{m.planner_share_link()}
			</Button>
		{/if}
		{#if qr}
			<Button variant="outline" href={qr.src} download="workout.png">
				<Download data-icon="inline-start" />{m.planner_download()}
			</Button>
			{#if navigator.canShare?.({ files: qr.files })}
				<Button variant="outline" onclick={() => share(link, qr.files)}>
					<Share2 data-icon="inline-start" />{m.planner_share_qr()}
				</Button>
			{/if}
		{/if}
	</div>
	{#if failed === link}<p role="alert">{m.planner_share_error()}</p>{/if}
{/snippet}

<main class="mx-auto flex max-w-3xl flex-col gap-5 px-3 py-5 sm:px-5">
	<header class="flex items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">{m.planner_create()}</h1>
		<Button
			variant="outline"
			size="icon"
			aria-label={dark ? m.settings_light() : m.settings_dark()}
			onclick={toggleTheme}
		>
			{#if dark}<Sun />{:else}<Moon />{/if}
		</Button>
	</header>
	{#if launch}
		{#if launch.error}
			<Alert.Root variant="destructive">
				<Alert.Description>{m.setup_bad_link()}</Alert.Description>
			</Alert.Root>
		{/if}
		{#key launch}
			<SetupCircuit studio workout={launch.workout} planner={launch.planner} {qrCode} />
		{/key}
	{/if}
</main>
