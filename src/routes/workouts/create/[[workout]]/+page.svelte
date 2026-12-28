<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { Copy, Download, Moon, Redo2, Share2, Sun, Undo2 } from '@lucide/svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { encode } from 'uqr';
	import CircuitEditor from '#lib/CircuitEditor.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { decodeWorkout } from '#lib/workout.js';
	import * as m from '#lib/paraglide/messages.js';

	let ready = $state(false);
	let editor = $state<{ canUndo(): boolean; canRedo(): boolean; undo(): void; redo(): void }>();
	function handleHistory(event: KeyboardEvent) {
		if (
			!editor ||
			event.defaultPrevented ||
			event.isComposing ||
			event.altKey ||
			!(event.metaKey || event.ctrlKey) ||
			event.key.toLowerCase() !== 'z'
		)
			return;
		const target = event.target;
		if (
			target instanceof HTMLElement &&
			(target.isContentEditable ||
				target.closest('input, textarea, [role="dialog"], [role="alertdialog"]'))
		)
			return;
		if (event.shiftKey ? !editor.canRedo() : !editor.canUndo()) return;
		event.preventDefault();
		if (event.shiftKey) editor.redo();
		else editor.undo();
	}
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
	const source = $derived(page.params.workout ?? page.url.searchParams.get('workout'));
	const launch = $derived.by(() => {
		if (!ready) return;
		try {
			return { workout: source ? decodeWorkout(source, () => 0) : undefined, error: false };
		} catch {
			return { error: true, workout: undefined };
		}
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
					feedback = { link, message: m.creator_shared() };
					return;
				}
			}
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') {
				feedback = { link, message: m.creator_cancelled() };
				return;
			}
		}
		if (!qr) return copyLink(link);
		const download = document.createElement('a');
		download.href = qr;
		download.download = 'workout.png';
		download.click();
		feedback = { link, message: m.planner_share_download() };
	}
</script>

<svelte:window onkeydown={handleHistory} />
<svelte:head><title>{m.planner_create()} | {m.brand()}</title></svelte:head>

{#snippet qrCode(link: string)}
	{@const qr = createQR(link)}
	{@const actionClass =
		'h-auto min-h-8 justify-start rounded-none border-0 px-2 whitespace-normal shadow-none first:rounded-t-lg last:rounded-b-lg not-last:border-b'}
	<div class="grid min-w-0 grid-cols-1 items-center gap-2">
		{#if qr}
			<img class="mx-auto w-full max-w-80 rounded-lg" src={qr} alt={m.planner_qr()} />
		{:else}
			<p role="alert">{m.planner_qr_error()}</p>
		{/if}
		<div class="grid min-w-0 self-stretch rounded-lg border shadow-xs">
			<Button variant="outline" class={actionClass} onclick={() => copyLink(link)}>
				<Copy data-icon="inline-start" />{m.planner_copy()}
			</Button>
			<Button variant="outline" class={actionClass} onclick={() => share(link)}>
				<Share2 data-icon="inline-start" />{m.planner_share_link()}
			</Button>
			<Button variant="outline" class={actionClass} disabled={!qr} onclick={() => share(link, qr)}>
				<Share2 data-icon="inline-start" />{m.planner_share_qr()}
			</Button>
			<Button variant="outline" class={actionClass} disabled={!qr} href={qr} download="workout.png">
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
	class="mx-auto flex max-w-3xl flex-col gap-4 px-3 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5"
>
	<header class="flex items-center gap-2 sm:gap-3">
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
		<Separator orientation="vertical" class="h-6 data-vertical:self-center" />
		<h1 class="flex-1 text-lg leading-tight font-semibold tracking-tight sm:text-2xl">
			{m.planner_create()}
		</h1>
		<div role="group" aria-label={m.planner_history()} class="flex">
			<Button
				variant="outline"
				size="icon"
				class="rounded-r-none"
				aria-label={m.commit_undo()}
				title={m.commit_undo()}
				aria-keyshortcuts="Meta+Z Control+Z"
				disabled={!editor?.canUndo()}
				onclick={() => editor?.undo()}
			>
				<Undo2 />
			</Button>
			<Button
				variant="outline"
				size="icon"
				class="-ml-px rounded-l-none"
				aria-label={m.planner_redo()}
				title={m.planner_redo()}
				aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
				disabled={!editor?.canRedo()}
				onclick={() => editor?.redo()}
			>
				<Redo2 />
			</Button>
		</div>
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
			<CircuitEditor bind:this={editor} workout={launch.workout} {qrCode} />
		{/key}
	{/if}
</main>
