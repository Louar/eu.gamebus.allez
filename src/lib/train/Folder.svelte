<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	let { onfiles, disabled = false }: { onfiles: (files: File[]) => void; disabled?: boolean } =
		$props();
	let folder: HTMLInputElement, files: HTMLInputElement;
	function select(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		if (input.files?.length) onfiles(Array.from(input.files));
		input.value = '';
	}
</script>

<div class="flex flex-wrap gap-2">
	<input hidden type="file" multiple webkitdirectory bind:this={folder} onchange={select} />
	<input hidden type="file" multiple accept="video/*" bind:this={files} onchange={select} />
	<Button variant="outline" {disabled} onclick={() => folder.click()}>Choose folder</Button>
	<Button variant="ghost" {disabled} onclick={() => files.click()}>Choose files</Button>
</div>
