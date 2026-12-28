<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { Copy, Download, Moon, Share2, Sun } from '@lucide/svelte';
	import { encode } from 'uqr';
	import SetupCircuit from '#lib/SetupCircuit.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { launchSettings } from '#lib/embed.js';
	import * as m from '#lib/paraglide/messages.js';

	let ready = $state(false);
	let dark = $state(false);
	onMount(() => {
		const root = document.documentElement;
		const original = root.classList.contains('dark');
		const scheme = root.style.colorScheme;
		dark = original;
		ready = true;
		return () => {
			root.classList.toggle('dark', original);
			root.style.colorScheme = scheme;
		};
	});
	const launch = $derived.by(() => {
		if (!ready) return;
		const params = page.url.searchParams;
		const source = page.params.workout ?? params.get('workout');
		return launchSettings(params, source || null, {});
	});
	function toggleTheme() {
		dark = document.documentElement.classList.toggle('dark');
		document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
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
			return canvas.toDataURL();
		} catch {
			return;
		}
	}

	let feedback = $state<{ link: string; message: string; manual?: boolean }>();
	async function copyLink(link: string) {
		feedback = undefined;
		try {
			await navigator.clipboard.writeText(link);
			feedback = { link, message: m.planner_copied() };
		} catch {
			feedback = { link, message: m.planner_copy_manual(), manual: true };
		}
	}

	async function share(link: string, qr?: string) {
		feedback = undefined;
		try {
			if (typeof navigator.share === 'function') {
				let data: ShareData = { url: link };
				if (qr) {
					const bytes = Uint8Array.from(atob(qr.split(',')[1]), (c) => c.charCodeAt(0));
					data = { files: [new File([bytes], 'workout.png', { type: 'image/png' })] };
				}
				if (navigator.canShare?.(data) ?? !qr) {
					await navigator.share(data);
					return;
				}
			}
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') return;
		}
		if (!qr) return copyLink(link);
		const download = document.createElement('a');
		download.href = qr;
		download.download = 'workout.png';
		download.click();
		feedback = { link, message: m.planner_share_download() };
	}
</script>

<svelte:head><title>{m.planner_create()} | {m.brand()}</title></svelte:head>

{#snippet qrCode(link: string)}
	{@const qr = createQR(link)}
	<div class="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3">
		{#if qr}
			<img class="mx-auto w-full max-w-40 rounded-lg" src={qr} alt={m.planner_qr()} />
		{:else}
			<p role="alert">{m.planner_qr_error()}</p>
		{/if}
		<div
			class="flex min-w-0 flex-col gap-2 [&>[data-slot=button]]:h-auto [&>[data-slot=button]]:min-h-9 [&>[data-slot=button]]:justify-start [&>[data-slot=button]]:px-2 [&>[data-slot=button]]:whitespace-normal"
		>
			<Button variant="outline" onclick={() => copyLink(link)}>
				<Copy data-icon="inline-start" />{m.planner_copy()}
			</Button>
			<Button variant="outline" onclick={() => share(link)}>
				<Share2 data-icon="inline-start" />{m.planner_share_link()}
			</Button>
			<Button variant="outline" disabled={!qr} onclick={() => share(link, qr)}>
				<Share2 data-icon="inline-start" />{m.planner_share_qr()}
			</Button>
			<Button variant="outline" disabled={!qr} href={qr} download="workout.png">
				<Download data-icon="inline-start" />{m.planner_download()}
			</Button>
		</div>
		<div role="status" class="col-span-full text-center text-sm empty:hidden">
			{#if feedback?.link === link}
				{feedback.message}
				{#if feedback.manual}<p class="break-all select-all">{link}</p>{/if}
			{/if}
		</div>
	</div>
{/snippet}

<main
	class="mx-auto flex max-w-3xl flex-col gap-4 px-3 py-4 sm:px-5 landscape:min-[840px]:max-w-7xl"
>
	<header class="flex items-center gap-3 border-b pb-3">
		<a
			href={resolve('/')}
			aria-label={m.planner_back_home()}
			class="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-muted"
		>
			<svg class="size-8 rounded-md" viewBox="0 0 40 40" aria-hidden="true">
				<rect width="40" height="40" fill="#f3713c" />
				<path d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z" fill="#172025" />
			</svg>
		</a>
		<h1 class="flex-1 text-xl font-semibold tracking-tight sm:text-2xl">{m.planner_create()}</h1>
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
