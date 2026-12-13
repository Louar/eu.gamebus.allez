<script module lang="ts">
	import { recent, type Recent, type Slot } from './drafts.js';
	export type LocalFile = { name: string; path: string; open: () => Promise<File> };
	type Directory = FileSystemDirectoryHandle & {
		values(): AsyncIterable<FileSystemFileHandle | Directory>;
	};
	type Browser = Window & {
		showDirectoryPicker?: (options: { mode: 'read'; id: string }) => Promise<Directory>;
		showOpenFilePicker?: (options: {
			id: string;
			multiple: false;
			types: { description: string; accept: Record<string, string[]> }[];
		}) => Promise<FileSystemFileHandle[]>;
	};
	type Readable = FileSystemHandle & {
		queryPermission(): Promise<PermissionState>;
		requestPermission(): Promise<PermissionState>;
	};
	// Input-based browsers can reuse File references within this tab, not across reloads.
	const session = new Map<Slot, File[]>();
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	let {
		kind,
		disabled = false,
		onfiles,
		onvideo
	}: {
		kind: Slot;
		disabled?: boolean;
		onfiles?: (files: LocalFile[]) => void;
		onvideo?: (video: File) => void;
	} = $props();
	const video = $derived(kind === 'video');
	let folder: HTMLInputElement, files: HTMLInputElement;
	let last = $state.raw<Recent>(),
		connected = $state(false),
		busy = $state<AbortController>(),
		error = $state('');
	let fallback = $state(false);

	onMount(() => {
		const token = (busy = new AbortController());
		void restore(token);
		return () => busy?.abort();
	});
	async function restore(token: AbortController) {
		try {
			const saved = await recent(kind);
			if (token.signal.aborted || !saved) return;
			last = saved;
			if (saved.handle) {
				if ((await (saved.handle as Readable).queryPermission()) === 'granted')
					await load(saved.handle, token);
			} else {
				const selection = session.get(kind);
				if (selection) useFiles(selection);
			}
		} catch {
			error = 'Could not restore the last selection. Choose it again.';
		} finally {
			busy = undefined;
		}
	}
	function remember(value?: Recent) {
		last = value;
		void recent(kind, value ?? null).catch(
			() => (error = 'The browser could not save this selection.')
		);
	}
	function useFiles(selection: File[]) {
		if (disabled) return;
		if (video) onvideo?.(selection[0]);
		else
			onfiles?.(
				selection.map((file) => ({
					name: file.name,
					path: file.webkitRelativePath || file.name,
					open: async () => file
				}))
			);
		connected = true;
	}
	function select(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const selection = Array.from(input.files ?? []);
		input.value = '';
		if (!selection.length) return;
		error = '';
		const first = selection[0];
		session.set(kind, selection);
		remember({ name: first.webkitRelativePath.split('/')[0] || first.name });
		useFiles(selection);
	}
	async function load(handle: FileSystemHandle, token: AbortController) {
		const entries: LocalFile[] = [];
		async function collect(directory: Directory, path: string) {
			for await (const entry of directory.values()) {
				token.signal.throwIfAborted();
				const relative = `${path}/${entry.name}`;
				if (entry.kind === 'directory') await collect(entry, relative);
				else entries.push({ name: entry.name, path: relative, open: () => entry.getFile() });
			}
		}
		token.signal.throwIfAborted();
		const file = video ? await (handle as FileSystemFileHandle).getFile() : undefined;
		if (!video) await collect(handle as Directory, handle.name);
		token.signal.throwIfAborted();
		if (disabled) return;
		if (file) onvideo?.(file);
		else onfiles?.(entries);
		connected = true;
		session.delete(kind);
		remember({ name: handle.name, handle });
	}
	async function choose(handle?: FileSystemHandle) {
		const browser = window as Browser;
		error = '';
		if (
			!handle &&
			(fallback || !(video ? browser.showOpenFilePicker : browser.showDirectoryPicker))
		)
			return (video ? files : folder).click();
		const token = (busy = new AbortController());
		const id = `allez-${kind}`;
		try {
			if (handle) {
				if ((await (handle as Readable).requestPermission()) !== 'granted') return;
			} else if (video) {
				[handle] = await browser.showOpenFilePicker!({
					id,
					multiple: false,
					types: [
						{
							description: 'Workout video',
							accept: { 'video/*': ['.mp4', '.webm', '.mov', '.m4v', '.mkv'] }
						}
					]
				});
			} else handle = await browser.showDirectoryPicker!({ mode: 'read', id });
			await load(handle, token);
		} catch (cause) {
			if (
				!token.signal.aborted &&
				!(cause instanceof DOMException && cause.name === 'AbortError')
			) {
				fallback = true;
				error = 'Unable to open the selection. Choose again to use the standard browser dialog.';
			}
		} finally {
			busy = undefined;
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-1">
	<input hidden type="file" multiple webkitdirectory bind:this={folder} onchange={select} />
	<input
		hidden
		type="file"
		multiple={!video}
		accept="video/*"
		bind:this={files}
		onchange={select}
	/>
	<div class="flex flex-wrap items-center gap-2">
		{#if busy}
			<Button variant="outline" onclick={() => busy?.abort()}><Spinner />Cancel</Button>
		{:else}
			<Button variant="outline" {disabled} onclick={() => choose()}>
				{video ? 'Choose video' : 'Choose folder'}
			</Button>
			{#if !video}<Button variant="ghost" {disabled} onclick={() => files.click()}>
					Choose files
				</Button>{/if}
			{#if last?.handle && !connected}<Button {disabled} onclick={() => choose(last?.handle)}>
					Reconnect
				</Button>{/if}
		{/if}
	</div>
	{#if last}
		<div class="flex min-w-0 items-center gap-1">
			<span class="truncate text-xs text-muted-foreground" title={last.name}>
				{connected ? '' : 'Last: '}{last.name}
			</span>
			<Button
				size="xs"
				variant="ghost"
				disabled={!!busy || disabled}
				onclick={() => {
					session.delete(kind);
					remember();
				}}
			>
				Forget
			</Button>
		</div>
	{/if}
	{#if error}<Alert.Root variant="destructive">
			<Alert.Description>{error}</Alert.Description>
		</Alert.Root>{/if}
</div>
