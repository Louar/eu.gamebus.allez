<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { exercises, type ExerciseId } from '#lib/motion';
	import {
		formatClip,
		parseClip,
		sourceName,
		models,
		qualities,
		isHold,
		type Annotation,
		type Model
	} from '#lib/train/clips';
	import { project } from '#lib/train/drafts';
	import { stepFrame } from '#lib/train/step';
	import { propose } from '#lib/train/analyze';
	import { exportClip } from '#lib/train/export';
	import Folder from '#lib/train/Folder.svelte';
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
	let active = $state<AbortController>(),
		progress = $state(0),
		message = $state(''),
		storage = $state(''),
		loading = $state(false);
	let selectedModels = $state<Model[]>(['mediapipe']),
		selectedIds = $state<ExerciseId[]>(['push-up']);
	const all = $derived([...clips, ...imported.filter((c) => c.sourceId === sourceId)]);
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
	const validSource = $derived(!!sourceId.trim() && !/[\\/:*?"<>|]/.test(sourceId));
	const filename = $derived(nameOf(draft));
	const wrongUnit = $derived(isHold(draft.exercise) === (draft.unit === 'x'));
	const valid = $derived(
		validSource &&
			!wrongUnit &&
			draft.start >= 0 &&
			draft.end <= duration &&
			draft.value >= 0 &&
			draft.males !== undefined &&
			draft.females !== undefined &&
			draft.males + draft.females > 0 &&
			!!parseClip(filename)
	);
	const editing = $derived(clips.find((c) => c.id === draft.id));
	function blank(start: number, end: number): Annotation {
		return { id: '', status: 'verified', exercise: 'push-up', start, end, unit: 'x', value: 1 };
	}
	function nameOf(c: Annotation) {
		return formatClip({ ...c, sourceId, males: c.males!, females: c.females! });
	}
	function storageError() {
		storage = 'IndexedDB unavailable. Changes are only kept in this tab.';
	}
	$effect(() => {
		if (file && !loading && duration) {
			const snapshot = $state.snapshot({ sourceId, clips, draft });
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
		sourceId = saved?.sourceId ?? sourceName(next.name);
		clips = saved?.clips ?? [];
		draft = saved?.draft ?? blank(0, duration);
		loading = false;
	}
	function readFolder(files: File[]) {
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
		const clip: Annotation = { ...draft, id: draft.id || crypto.randomUUID(), status: 'verified' };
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
			(e.target as HTMLElement)?.closest('input,select,textarea,video')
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
			Reopen the same file to resume your annotations on this device.
		</Card.Description>
	</Card.Header>
	<Card.Content class="grid items-end gap-4 md:grid-cols-3">
		<label>
			Video<input
				type="file"
				accept="video/*"
				class="w-full text-sm file:mr-2 file:rounded-md file:border file:bg-muted file:p-2"
				disabled={!!active || loading}
				onchange={(e) => open(e.currentTarget.files?.[0])}
			/>
		</label>
		{#if file}
			<label>
				Source ID<input type="text" bind:value={sourceId} disabled={!!active || loading} />
			</label>
			<div class="flex flex-col gap-1">
				Previous exports ({all.length - clips.length} matching)<Folder
					onfiles={readFolder}
					disabled={!!active}
				/>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
{#if storage}<p role="alert">{storage}</p>{/if}
{#if message}<p role="status" class="font-medium">{message}</p>{/if}
{#if active}<div class="flex items-center gap-3">
		<progress value={progress} max="1"></progress>{Math.floor(progress * 100)}%<Button
			variant="outline"
			onclick={() => active?.abort()}
		>
			Cancel
		</Button>
	</div>{/if}
{#if file}
	<div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
		<div class="flex min-w-0 flex-col gap-3">
			<video
				class="max-h-[48vh] w-full rounded-xl bg-primary"
				bind:this={video}
				bind:paused
				src={url}
				muted
				playsinline
				controls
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
				<div class="flex flex-wrap items-center gap-2">
					<Button size="sm" onclick={play}>Play / pause</Button>
					<Button variant="outline" size="sm" onclick={() => step(-1)}>
						Previous frame
					</Button><Button variant="outline" size="sm" onclick={() => step(1)}>Next frame</Button>
					<div>
						<select
							aria-label="Playback speed"
							bind:value={speed}
							onchange={(e) => (video.playbackRate = Number(e.currentTarget.value))}
						>
							{#each [0.25, 0.5, 0.75, 1, 1.5, 2] as rate}<option value={rate}>
									{rate}x
								</option>{/each}
						</select>
					</div>
					<label><input type="checkbox" bind:checked={loop} /> Loop clip</label>
				</div>
				<Timeline clips={all} bind:draft {duration} {now} {select} {seek} />
				<p class="text-xs text-muted-foreground">
					Space: play / pause · , / .: step frame · I / O: mark in / out · S: verify and save
				</p>
				<details class="rounded-xl border bg-card p-4">
					<summary class="cursor-pointer font-semibold">Analyze video</summary>
					<fieldset disabled={!!active} class="mt-3 flex flex-col gap-3">
						<legend>Models</legend>
						<div class="flex gap-4">
							{#each Object.entries(models) as [id, name]}<label>
									<input type="checkbox" value={id} bind:group={selectedModels} />
									{name}
								</label>{/each}
						</div>
						Exercises
						<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
							{#each exercises as id}<label>
									<input type="checkbox" value={id} bind:group={selectedIds} />
									{id}
								</label>{/each}
						</div>
						<p class="text-xs text-muted-foreground">
							Review suggested bouts from each tracker. Pose confidence measures landmark visibility
							on credited frames, not exercise certainty. Verify boundaries, counts and quality
							manually.
						</p>
						<Button
							disabled={!selectedIds.length || !selectedModels.length || !!active}
							onclick={() => run('Analyze')}
						>
							Analyze video
						</Button>
					</fieldset>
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
					<fieldset
						class="grid grid-cols-2 gap-3"
						disabled={!!active || draft.status === 'exported'}
					>
						<label>Start (ms)<input type="number" min="0" bind:value={draft.start} /></label><label>
							End (ms)<input type="number" min="1" max={duration} bind:value={draft.end} />
						</label>
						<Button variant="outline" onclick={() => mark('start')}>Mark in</Button><Button
							variant="outline"
							onclick={() => mark('end')}
						>
							Mark out
						</Button>
						<label class="col-span-2">
							Exercise<select
								bind:value={draft.exercise}
								onchange={(e) =>
									(draft.unit = isHold(e.currentTarget.value as ExerciseId) ? 'ms' : 'x')}
							>
								{#each exercises as id}<option value={id}>{id}</option>{/each}
							</select>
						</label>
						<label>
							Value<input
								type="number"
								min="0"
								step={draft.unit === 's' ? 0.001 : 1}
								bind:value={draft.value}
							/>
						</label>
						<label>
							Unit<select bind:value={draft.unit}>
								<option value="x">x · reps</option><option value="s">s · seconds</option><option
									value="ms"
								>
									ms · milliseconds
								</option>
							</select>
						</label>
						<label>Males<input type="number" min="0" bind:value={draft.males} /></label><label>
							Females<input type="number" min="0" bind:value={draft.females} />
						</label>
						<label class="col-span-2">
							Execution quality<select bind:value={draft.quality}>
								<option value={undefined}>Unspecified</option>{#each qualities as q}<option
										value={q}
									>
										{q}
									</option>{/each}
							</select>
						</label>
					</fieldset>
					{#if wrongUnit}<p role="alert">
							{isHold(draft.exercise)
								? 'Choose seconds or milliseconds for this hold.'
								: 'Choose repetitions for this exercise.'}
						</p>{/if}
					{#if conflicts.length}<p role="alert" class="text-studio-rust">
							{duplicate
								? 'Duplicate interval and exercise'
								: `Overlaps ${conflicts.length} other interval(s)`}
						</p>{/if}
					<p class="text-xs break-all text-muted-foreground">
						{valid
							? filename
							: !validSource
								? 'Enter a valid filename-safe source ID.'
								: 'Check boundaries, value and both participant counts. Enter 0 for none.'}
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
				<div class="flex flex-wrap items-center gap-2 border-t pt-2">
					<button
						class="flex flex-1 flex-wrap items-center gap-3 text-left"
						onclick={() => select(c)}
					>
						<strong class="capitalize" class:text-studio-rust={c.status === 'proposed'}>
							{c.status}
						</strong><span class="font-mono">{c.start}–{c.end} ms</span>{c.exercise} · {c.value}{c.unit}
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
