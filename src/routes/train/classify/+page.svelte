<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Slider } from '#lib/components/ui/slider/index.js';
	import { Play, Pause, Volume2, VolumeX } from '@lucide/svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import ExercisePicker from '#lib/ExercisePicker.svelte';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import { exercises, type ExerciseId } from '#lib/motion.js';
	import {
		formatClip,
		parseClip,
		sourceName,
		models,
		qualities,
		isHold,
		type Annotation,
		type Model
	} from '#lib/train/clips.js';
	import { project } from '#lib/train/drafts.js';
	import { stepFrame } from '#lib/train/step.js';
	import { propose } from '#lib/train/analyze.js';
	import { exportClip } from '#lib/train/export.js';
	import LocalPicker, { type LocalFile } from '#lib/train/LocalPicker.svelte';
	import Timeline from '#lib/train/Timeline.svelte';

	let file = $state<File>(),
		url = $state(''),
		sourceId = $state(''),
		duration = $state(0),
		now = $state(0);
	let video = $state<HTMLVideoElement>()!,
		loop = $state(false),
		speed = $state(1);
	let clips = $state<Annotation[]>([]),
		imported = $state<Annotation[]>([]);
	let draft = $state<Annotation>(blank(0, 0));
	let cuts = $state<number[]>([]);
	let active = $state<AbortController>(),
		progress = $state(0),
		message = $state(''),
		storage = $state(''),
		loading = $state(false);
	let selectedModels = $state<Model[]>(['mediapipe']),
		selectedIds = $state<ExerciseId[]>(['push-up']);
	const uid = $props.id();
	const original = $derived(file ? parseClip(file.name) : null);
	const offset = $derived(original?.start ?? 0);
	// Files use source timestamps; the editor and decoder use clip-local time.
	const previous = $derived(
		imported.flatMap((c) => {
			if (c.sourceId !== sourceId || !duration) return [];
			const start = Math.max(0, c.start - offset);
			const end = Math.min(duration, c.end - offset);
			return end > start ? [{ ...c, start, end }] : [];
		})
	);
	const all = $derived([...clips, ...previous]);
	const verified = $derived(clips.filter((c) => c.status === 'verified'));
	const conflicts = $derived(
		all.filter((c) => c.id !== draft.id && draft.start < c.end && draft.end > c.start)
	);
	const duplicate = $derived(
		conflicts.some(
			(c) =>
				(c.status === 'verified' ||
					(c.status === 'exported' && (!draft.id || draft.status === 'proposed'))) &&
				c.exercise === draft.exercise &&
				c.start === draft.start &&
				c.end === draft.end
		)
	);
	const unprefixed = $derived(original !== null && !original.sourceId && sourceId === '');
	const validSource = $derived(unprefixed || (!!sourceId.trim() && !/[\\/:*?"<>|]/.test(sourceId)));
	const filename = $derived(nameOf(draft));
	const wrongUnit = $derived(isHold(draft.exercise) === (draft.unit === 'x'));
	const valid = $derived(
		validSource &&
			!wrongUnit &&
			Number.isSafeInteger(draft.start) &&
			draft.start >= 0 &&
			Number.isSafeInteger(draft.end) &&
			draft.end > draft.start &&
			draft.end <= duration &&
			draft.value >= 0 &&
			!!parseClip(filename)
	);
	const editing = $derived(clips.find((c) => c.id === draft.id));
	function blank(start: number, end: number): Annotation {
		return { id: '', status: 'verified', exercise: 'push-up', start, end, unit: 'x', value: 1 };
	}
	function nameOf(c: Annotation) {
		return formatClip({
			...c,
			sourceId: sourceId || undefined,
			start: offset + c.start,
			end: c.end === duration && original?.end !== undefined ? original.end : offset + c.end
		});
	}
	function storageError() {
		storage = 'IndexedDB unavailable. Changes are only kept in this tab.';
	}
	function pickExercise(id: ExerciseId) {
		draft.exercise = id;
		draft.unit = isHold(id) ? 'ms' : 'x';
	}
	function toggleModel(id: Model, on: boolean) {
		selectedModels = on ? [...selectedModels, id] : selectedModels.filter((m) => m !== id);
	}
	function toggleExercise(id: ExerciseId, on: boolean) {
		selectedIds = on ? [...selectedIds, id] : selectedIds.filter((e) => e !== id);
	}
	$effect(() => {
		if (file && !loading && duration) {
			const snapshot = $state.snapshot({ sourceId, clips, draft, cuts });
			void project(file, snapshot).catch(storageError);
		}
	});
	onDestroy(() => {
		active?.abort();
		if (url) URL.revokeObjectURL(url);
	});

	async function open(next?: File) {
		if (!next) return;
		loading = true;
		duration = now = 0;
		message = storage = '';
		loop = false;
		speed = 1;
		if (url) URL.revokeObjectURL(url);
		file = next;
		url = URL.createObjectURL(next);
		const saved = await project(next).catch(() => {
			storageError();
			return undefined;
		});
		sourceId = saved?.sourceId ?? (original ? (original.sourceId ?? '') : sourceName(next.name));
		clips = saved?.clips ?? [];
		cuts = saved?.cuts ?? [];
		draft = saved?.draft ?? { ...blank(0, duration), ...original, start: 0, end: duration };
		loading = false;
	}
	function readFolder(files: LocalFile[]) {
		imported = [];
		for (const item of files) {
			const c = parseClip(item.name);
			if (c?.sourceId && c.start !== undefined && c.end !== undefined)
				imported.push({
					...c,
					start: c.start,
					end: c.end,
					status: 'exported',
					id: crypto.randomUUID()
				});
		}
	}
	function seek(ms: number) {
		if (Number.isFinite(ms)) video.currentTime = (now = Math.min(duration, Math.max(0, ms))) / 1000;
	}
	function tick() {
		now = Math.round(video.currentTime * 1000);
		if (loop && draft.end > draft.start && now >= draft.end && (!video.paused || video.ended)) {
			seek(draft.start);
			void video.play();
		}
	}
	function mark(boundary: 'start' | 'end') {
		if (draft.status !== 'exported') draft[boundary] = Math.round(video.currentTime * 1000);
	}
	let paused = $state(true);
	let muted = $state(true);
	$effect(() => {
		if (!video || paused) return;
		let token: number;
		function update() {
			if (video && !video.paused) tick();
			token = requestAnimationFrame(update);
		}
		token = requestAnimationFrame(update);
		return () => cancelAnimationFrame(token);
	});
	function play() {
		if (video.paused) {
			if (loop && (now < draft.start || now >= draft.end)) seek(draft.start);
			void video.play();
		} else video.pause();
	}
	async function step(direction: number) {
		if (!file) return;
		video.pause();
		const current = file;
		try {
			const t = await stepFrame(current, video.currentTime, direction);
			if (file === current) seek(Math.ceil(t * 1000));
		} catch {
			message = 'Frame timing unavailable. Using approximate 33 ms steps.';
			seek(now + direction * 33);
		}
	}
	function select(c: Annotation) {
		video.pause();
		draft = { ...c };
		seek(c.start);
	}
	function reset() {
		draft = blank(Math.min(now, duration - 1), duration);
	}
	function save() {
		if (!valid || duplicate || draft.status === 'exported' || active) return;
		// A saved interval supplies its own edges. Don't leave phantom cuts when resized.
		cuts = cuts.filter((t) => t < draft.start || t > draft.end);
		const clip: Annotation = {
			...draft,
			males: draft.males ?? 0,
			females: draft.females ?? 0,
			id: draft.id || crypto.randomUUID(),
			status: 'verified'
		};
		if (editing) clips[clips.indexOf(editing)] = clip;
		else clips.push(clip);
		draft = { ...clip };
		message = 'Verified annotation saved.';
	}
	function key(e: KeyboardEvent) {
		if (
			!duration ||
			loading ||
			active ||
			e.ctrlKey ||
			e.altKey ||
			e.metaKey ||
			(e.target as HTMLElement)?.closest(
				'input,select,textarea,video,[role="combobox"],[role="option"]'
			)
		)
			return;
		switch (e.key.toLowerCase()) {
			case ' ':
				if ((e.target as HTMLElement)?.closest('button')) return;
				play();
				break;
			case 'i':
				mark('start');
				break;
			case 'o':
				mark('end');
				break;
			case 's':
				save();
				break;
			case ',':
				void step(-1);
				break;
			case '.':
				void step(1);
				break;
			default:
				return;
		}
		e.preventDefault();
	}
	async function run(kind: 'Analyze' | 'Export', batch: Annotation[] = []) {
		if (!file || active) return;
		video.pause();
		progress = 0;
		const controller = (active = new AbortController());
		const { signal } = controller;
		const source = file,
			total = kind === 'Analyze' ? selectedModels.length : batch.length;
		try {
			for (let i = 0; i < total; i++) {
				signal.throwIfAborted();
				const report = (fraction: number) => (progress = (i + fraction) / total);
				if (kind === 'Analyze') {
					const model = selectedModels[i];
					message = `Analyzing with ${models[model]} (${i + 1}/${total})`;
					await propose(source, model, selectedIds, signal, report, (c) => {
						if (
							!clips.some(
								(old) =>
									old.model === model &&
									old.start === c.start &&
									old.end === c.end &&
									old.exercise === c.exercise
							)
						)
							clips.push(c);
					});
				} else {
					const clip = batch[i];
					message = `Exporting ${i + 1}/${total}: ${clip.exercise}`;
					const blob = await exportClip(source, clip.start, clip.end, signal, report);
					const link = document.createElement('a');
					link.download = nameOf(clip);
					link.href = URL.createObjectURL(blob);
					link.click();
					setTimeout(() => URL.revokeObjectURL(link.href), 30000);
				}
			}
			message =
				kind === 'Analyze'
					? `Analysis complete. ${clips.filter((c) => c.status === 'proposed').length} proposals to review.`
					: `Requested ${total} MP4 download(s). Allow multiple downloads for batches.`;
		} catch (error) {
			message = signal.aborted ? 'Cancelled. Completed work retained.' : String(error);
		} finally {
			active = undefined;
		}
	}
</script>

<svelte:head><title>Classify clips | Allez</title></svelte:head>
<svelte:window onkeydown={key} />
<h1 class="text-3xl font-bold tracking-tight">Classify clips</h1>
<Card.Root>
	<Card.Header>
		<Card.Title>Local workout video</Card.Title><Card.Description>
			Resume your last selection on this device. Your browser may ask for access again.
		</Card.Description>
	</Card.Header>
	<Card.Content class="grid items-end gap-4 md:grid-cols-3">
		<Field.Field>
			<Field.Title>Video</Field.Title><LocalPicker
				kind="video"
				onvideo={open}
				disabled={!!active || loading}
			/>
		</Field.Field>
		{#if file}
			<Field.Field>
				<Field.Label for={`${uid}-source`}>Source ID</Field.Label><Input
					id={`${uid}-source`}
					type="text"
					bind:value={sourceId}
					disabled={!!active || loading}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Title>Previous exports ({previous.length} matching)</Field.Title><LocalPicker
					kind="exports"
					onfiles={readFolder}
					disabled={!!active}
				/>
			</Field.Field>
		{/if}
	</Card.Content>
	<Card.Footer class="border-t text-xs text-muted-foreground">
		Local processing only. Videos stay on this device.
	</Card.Footer>
</Card.Root>
{#if storage}
	<Alert.Root variant="destructive">
		<Alert.Description>{storage}</Alert.Description>
	</Alert.Root>
{/if}
{#if message}<p role="status" class="font-medium">{message}</p>{/if}
{#if active}<div class="flex items-center gap-3">
		<Progress class="flex-1" value={progress * 100} aria-label="Processing progress" /><span
			class="tabular-nums"
		>
			{Math.floor(progress * 100)}%
		</span><Button variant="outline" onclick={() => active?.abort()}>Cancel</Button>
	</div>{/if}
{#if file}
	<div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
		<div class="flex min-w-0 flex-col gap-3">
			<div class="overflow-hidden rounded-xl border bg-card shadow-xs">
				<video
					class="block max-h-[48vh] w-full bg-primary"
					bind:this={video}
					bind:paused
					src={url}
					bind:muted
					playsinline
					ontimeupdate={tick}
					onended={tick}
					onloadedmetadata={() => {
						if (!Number.isFinite(video.duration)) {
							message = 'Cannot determine video duration.';
							return;
						}
						duration = Math.round(video.duration * 1000);
						if (!draft.end) draft.end = duration;
					}}
					onerror={() => (message = 'Unable to play this video in your browser.')}
				></video>
				{#if duration && !loading}
					<div
						role="group"
						aria-label="Video controls"
						class="flex items-center gap-1 py-1.5 pr-5 pl-2"
					>
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={paused ? 'Play' : 'Pause'}
							onclick={play}
						>
							{#if paused}<Play />{:else}<Pause />{/if}
						</Button>
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={muted ? 'Unmute' : 'Mute'}
							onclick={() => (muted = !muted)}
						>
							{#if muted}<VolumeX />{:else}<Volume2 />{/if}
						</Button>
						<Slider
							class="ml-2 h-8 min-w-0 flex-1"
							type="single"
							aria-label="Video position"
							value={now}
							max={duration}
							step={1}
							onValueChange={seek}
						/>
					</div>
				{/if}
			</div>
			{#if duration && !loading}
				<Timeline
					clips={all}
					bind:draft
					bind:cuts
					bind:loop
					{duration}
					{now}
					{select}
					{seek}
					{step}
					{blank}
					disabled={!!active}
					pause={() => video.pause()}
				>
					<LocalizedSelect
						label="Playback speed"
						value={String(speed)}
						options={[0.25, 0.5, 0.75, 1, 1.5, 2].map((rate) => ({
							value: String(rate),
							label: `${rate}x`
						}))}
						onchange={(v: string) => {
							speed = Number(v);
							video.playbackRate = speed;
						}}
					/>
				</Timeline>
				<p class="text-xs text-muted-foreground">
					Seek on the ruler and split uncategorized footage. Drag either edge to trim a slice.
					Space: play / pause · , / .: step frame · I / O: mark in / out · S: verify and save
				</p>
				<details class="rounded-xl border bg-card p-4">
					<summary class="cursor-pointer font-semibold">Analyze video</summary>
					<Field.FieldSet disabled={!!active} class="mt-3 gap-4">
						<Field.FieldSet class="gap-2">
							<Field.FieldLegend variant="label">Models</Field.FieldLegend>
							<div class="flex flex-wrap gap-x-4 gap-y-2">
								{#each Object.entries(models) as [id, label] (id)}
									<Field.Field orientation="horizontal">
										<Checkbox
											id={`${uid}-model-${id}`}
											checked={selectedModels.includes(id as Model)}
											onCheckedChange={(c) => toggleModel(id as Model, c === true)}
										/><Field.Label for={`${uid}-model-${id}`}>{label}</Field.Label>
									</Field.Field>
								{/each}
							</div>
						</Field.FieldSet>
						<Field.FieldSet class="gap-2">
							<Field.FieldLegend variant="label">Exercises</Field.FieldLegend>
							<div class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
								{#each exercises as id (id)}
									<Field.Field orientation="horizontal">
										<Checkbox
											id={`${uid}-exercise-${id}`}
											checked={selectedIds.includes(id)}
											onCheckedChange={(c) => toggleExercise(id, c === true)}
										/><Field.Label for={`${uid}-exercise-${id}`}>{id}</Field.Label>
									</Field.Field>
								{/each}
							</div>
						</Field.FieldSet>
						<Field.Description class="text-xs">
							Review suggested bouts from each tracker. Pose confidence measures landmark visibility
							on credited frames, not exercise certainty. Verify boundaries, counts and quality
							manually.
						</Field.Description>
						<Button
							class="self-start"
							disabled={!selectedIds.length || !selectedModels.length || !!active}
							onclick={() => run('Analyze')}
						>
							Analyze video
						</Button>
					</Field.FieldSet>
				</details>
			{/if}
		</div>
		{#if duration && !loading}
			<Card.Root>
				<Card.Header>
					<Card.Title>
						{draft.id
							? draft.status === 'proposed'
								? 'Review proposal'
								: draft.status === 'exported'
									? 'Previous export'
									: 'Edit annotation'
							: 'New annotation'}
					</Card.Title>
					{#if draft.model}<Card.Description>
							{models[draft.model]} · Pose confidence {draft.confidence ?? 'n/a'}% · Form {draft.form ??
								'n/a'}/100
						</Card.Description>{/if}
				</Card.Header>
				<Card.Content class="flex flex-col gap-3">
					<Field.FieldSet
						disabled={!!active || draft.status === 'exported'}
						class="grid grid-cols-2 items-end gap-3"
					>
						<Field.Field>
							<Field.Label for={`${uid}-start`}>Start (ms)</Field.Label><Input
								id={`${uid}-start`}
								type="number"
								min="0"
								bind:value={draft.start}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for={`${uid}-end`}>End (ms)</Field.Label><Input
								id={`${uid}-end`}
								type="number"
								min="1"
								max={duration}
								bind:value={draft.end}
							/>
						</Field.Field>
						<Button variant="outline" onclick={() => mark('start')}>Mark in</Button><Button
							variant="outline"
							onclick={() => mark('end')}
						>
							Mark out
						</Button>
						<Field.Field class="col-span-2">
							<Field.Label>Exercise</Field.Label><ExercisePicker
								label="Exercise"
								value={draft.exercise}
								onchange={pickExercise}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for={`${uid}-value`}>Value</Field.Label><Input
								id={`${uid}-value`}
								type="number"
								min="0"
								step={draft.unit === 's' ? 0.001 : 1}
								bind:value={draft.value}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label>Unit</Field.Label><LocalizedSelect
								label="Unit"
								value={draft.unit}
								onchange={(v: 'x' | 's' | 'ms') => (draft.unit = v)}
								options={[
									{ value: 'x', label: 'x · reps' },
									{ value: 's', label: 's · seconds' },
									{ value: 'ms', label: 'ms · milliseconds' }
								]}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for={`${uid}-males`}>Males</Field.Label><Input
								id={`${uid}-males`}
								type="number"
								min="0"
								bind:value={draft.males}
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for={`${uid}-females`}>Females</Field.Label><Input
								id={`${uid}-females`}
								type="number"
								min="0"
								bind:value={draft.females}
							/>
						</Field.Field>
						<Field.Field class="col-span-2">
							<Field.Label>Execution quality</Field.Label><LocalizedSelect
								label="Execution quality"
								value={draft.quality ?? ''}
								onchange={(v: string) =>
									(draft.quality = v ? (v as Annotation['quality']) : undefined)}
								options={[
									{ value: '', label: 'Unspecified' },
									...qualities.map((q) => ({
										value: q,
										label: q.charAt(0).toUpperCase() + q.slice(1)
									}))
								]}
							/>
						</Field.Field>
					</Field.FieldSet>
					{#if wrongUnit}
						<Alert.Root variant="destructive">
							<Alert.Description>
								{isHold(draft.exercise)
									? 'Choose seconds or milliseconds for this hold.'
									: 'Choose repetitions for this exercise.'}
							</Alert.Description>
						</Alert.Root>
					{/if}
					{#if conflicts.length}
						<Alert.Root variant="destructive">
							<Alert.Description>
								{duplicate
									? 'Duplicate interval and exercise'
									: `Overlaps ${conflicts.length} other interval(s)`}
							</Alert.Description>
						</Alert.Root>
					{/if}
					<p class="text-xs break-all text-muted-foreground">
						{valid
							? filename
							: !validSource
								? 'Enter a valid filename-safe source ID.'
								: 'Check boundaries and value. Enter at least one participant. Blank counts mean zero.'}
					</p>
					{#if draft.status !== 'exported'}
						<Button disabled={!valid || duplicate || !!active} onclick={save}>
							{draft.status === 'proposed' ? 'Accept and verify' : 'Verify and save'}
						</Button>
					{/if}
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" onclick={reset}>New clip</Button>
						{#if editing}<Button
								disabled={!!active}
								variant="ghost"
								onclick={() => {
									clips = clips.filter((c) => c.id !== draft.id);
									reset();
								}}
							>
								{draft.status === 'proposed' ? 'Reject' : 'Delete'}
							</Button>{/if}
					</div>
				</Card.Content>
			</Card.Root>
		{/if}
	</div>
	<Card.Root>
		<Card.Header>
			<Card.Title>Intervals ({all.length})</Card.Title><Card.Description>
				Export uses saved, verified annotations only. Allow multiple downloads for batches.
			</Card.Description>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3">
			<Button
				class="self-start"
				disabled={!verified.length || !!active || !validSource}
				onclick={() => run('Export', verified)}
			>
				Export verified ({verified.length})
			</Button>
			{#each [...all].sort((a, b) => a.start - b.start) as c (c.id)}
				<Separator />
				<div class="flex flex-wrap items-center gap-2">
					<button
						class="flex flex-1 flex-wrap items-center gap-3 text-left"
						onclick={() => select(c)}
					>
						<Badge
							variant={c.status === 'proposed'
								? 'destructive'
								: c.status === 'exported'
									? 'outline'
									: 'secondary'}
							class="capitalize"
						>
							{c.status}
						</Badge><span class="font-mono">{c.start}–{c.end} ms</span>{c.exercise} · {c.value}{c.unit}
						{c.model ? models[c.model] : ''}
						{c.confidence !== undefined ? `· ${c.confidence}% pose` : ''}
					</button>
					{#if c.status === 'verified'}<Button
							size="sm"
							variant="outline"
							disabled={!!active || !validSource}
							onclick={() => run('Export', [c])}
						>
							Export
						</Button>{/if}
				</div>
			{/each}
		</Card.Content>
	</Card.Root>
{/if}
