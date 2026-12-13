<script module lang="ts">
	export type LocalFile = { name: string; path: string; open: () => Promise<File> };
	type Directory = FileSystemDirectoryHandle & {
		values(): AsyncIterable<FileSystemFileHandle | Directory>;
	};
	type Picker = (options: { mode: 'read'; id: string }) => Promise<Directory>;
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	let { onfiles, disabled = false }: { onfiles: (files: LocalFile[]) => void; disabled?: boolean } =
		$props();
	let folder: HTMLInputElement, files: HTMLInputElement;
	let scanning = $state<AbortController>(),
		error = $state('');
	onDestroy(() => scanning?.abort());
	async function choose() {
		const picker = (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker;
		if (!picker || error) return folder.click();
		const controller = (scanning = new AbortController());
		const entries: LocalFile[] = [];
		async function collect(directory: Directory, path: string) {
			for await (const entry of directory.values()) {
				controller.signal.throwIfAborted();
				const relative = `${path}/${entry.name}`;
				if (entry.kind === 'directory') await collect(entry, relative);
				else entries.push({ name: entry.name, path: relative, open: () => entry.getFile() });
			}
		}
		try {
			const directory = await picker.call(window, { mode: 'read', id: 'allez-clips' });
			await collect(directory, directory.name);
		} catch (cause) {
			if (
				!controller.signal.aborted &&
				!(cause instanceof DOMException && cause.name === 'AbortError')
			)
				error = 'Cannot read this folder. Choose folder again to use the standard browser dialog.';
			return;
		} finally {
			scanning = undefined;
		}
		if (!controller.signal.aborted && !disabled) onfiles(entries);
	}
	function select(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		if (input.files?.length) {
			error = '';
			onfiles(
				Array.from(input.files, (file) => ({
					name: file.name,
					path: file.webkitRelativePath || file.name,
					open: async () => file
				}))
			);
		}
		input.value = '';
	}
</script>

<div class="flex flex-wrap gap-2">
	<input hidden type="file" multiple webkitdirectory bind:this={folder} onchange={select} />
	<input hidden type="file" multiple accept="video/*" bind:this={files} onchange={select} />
	{#if scanning}
		<Button variant="outline" onclick={() => scanning?.abort()}>Cancel folder scan</Button>
	{:else}
		<Button variant="outline" {disabled} onclick={choose}>Choose folder</Button>
		<Button variant="ghost" {disabled} onclick={() => files.click()}>Choose files</Button>
	{/if}
	{#if error}<Alert.Root variant="destructive">
			<Alert.Description>{error}</Alert.Description>
		</Alert.Root>{/if}
</div>
