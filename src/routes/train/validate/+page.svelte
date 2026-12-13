<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import ExercisePicker from '#lib/ExercisePicker.svelte';
	import LocalizedSelect from '#lib/LocalizedSelect.svelte';
	import { cn } from '#lib/utils.js';
	import { exercises, type ExerciseId } from '#lib/motion.js';
	import LocalPicker, { type LocalFile } from '#lib/train/LocalPicker.svelte';
	import { isHold, models, parseClip, qualities, type Model } from '#lib/train/clips.js';
	import { measure } from '#lib/train/analyze.js';
	import { summarize, within, type Result } from '#lib/train/metrics.js';

	let files = $state.raw<LocalFile[]>([]);
	let exercise = $state<ExerciseId>(exercises[0]);
	let model = $state<Model>('mediapipe');
	let gender = $state('all');
	let people = $state('any');
	let quality = $state('all');
	let reps = $state(1);
	let percent = $state(5);
	const uid = $props.id();
	const hold = $derived(isHold(exercise));
	const tolerance = $derived(hold ? percent : reps);
	const invalid = $derived(
		!Number.isFinite(tolerance) || tolerance < 0 || (!hold && !Number.isInteger(tolerance))
	);
	const clips = $derived(
		files.flatMap((file) => {
			const clip = parseClip(file.name);
			return clip ? [{ file, clip }] : [];
		})
	);
	const selected = $derived(
		clips.filter(
			({ clip }) =>
				clip.exercise === exercise &&
				(gender === 'all' || (gender === 'male' ? clip.males : clip.females) > 0) &&
				(people === 'any' || clip.males + clip.females === 1) &&
				(quality === 'all' || (clip.quality ?? 'unspecified') === quality)
		)
	);

	let controller = $state<AbortController>();
	let cancelled = $state(false);
	let fraction = $state(0);
	let results = $state<Result[]>([]);
	const errors = $derived(results.filter((result) => 'error' in result).length);
	const rows = $derived(summarize(results, tolerance));
	const progress = $derived((100 * (results.length + fraction)) / selected.length);

	onDestroy(() => controller?.abort());

	function reset() {
		results = [];
		cancelled = false;
		fraction = 0;
	}

	function onfiles(input: LocalFile[]) {
		reset();
		files = input;
		if (!clips.some(({ clip }) => clip.exercise === exercise) && clips.length) {
			exercise = clips[0].clip.exercise;
		}
	}

	async function start() {
		if (controller || !selected.length || invalid) return;
		reset();
		controller = new AbortController();
		const { signal } = controller;
		try {
			for (const { file, clip } of selected) {
				if (signal.aborted) break;
				const filename = file.path;
				const expected = clip.unit === 's' ? Math.round(clip.value * 1000) : clip.value;
				const started = performance.now();
				try {
					if (hold === (clip.unit === 'x'))
						throw new Error(
							`Expected ${hold ? 'duration' : 'repetition'} label, found ${clip.unit}`
						);
					const video = await file.open();
					signal.throwIfAborted();
					const measurement = await measure(video, model, exercise, signal, (value) => {
						if (!signal.aborted) fraction = Math.min(1, Math.max(0, value));
					});
					if (signal.aborted) break;
					results.push({
						filename,
						clip,
						expected,
						...measurement,
						processingMs: performance.now() - started
					});
				} catch (error) {
					if (signal.aborted) break;
					results.push({
						filename,
						clip,
						expected,
						error: error instanceof Error ? error.message : String(error),
						processingMs: performance.now() - started
					});
				}
				fraction = 0;
			}
		} finally {
			cancelled = signal.aborted;
			controller = undefined;
		}
	}

	function signed(value: number) {
		return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
	}

	function rate(count: number, n: number) {
		return `${count} (${((100 * count) / n).toFixed(1)}%)`;
	}
</script>

<svelte:head><title>Validate exercises | Allez</title></svelte:head>

<h1 class="text-3xl font-bold tracking-tight">Validate exercises</h1>

<Card.Root>
	<Card.Header>
		<Card.Title>Validation settings</Card.Title><Card.Description>
			Detect repetitions and holds in exported clips and score them against their filenames.
		</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-col gap-4">
		<LocalPicker kind="validation" {onfiles} disabled={!!controller} />
		<Field.FieldSet disabled={!!controller} class="grid grid-cols-2 items-end gap-3 md:grid-cols-3">
			<Field.FieldLegend class="sr-only">Validation settings</Field.FieldLegend>
			<Field.Field>
				<Field.Label>Exercise</Field.Label><ExercisePicker
					label="Exercise"
					value={exercise}
					onchange={(id: ExerciseId) => {
						exercise = id;
						reset();
					}}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label>Model</Field.Label><LocalizedSelect
					label="Model"
					value={model}
					onchange={(v: Model) => {
						model = v;
						reset();
					}}
					options={Object.entries(models).map(([value, label]) => ({
						value: value as Model,
						label
					}))}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label>Gender</Field.Label><LocalizedSelect
					label="Gender"
					value={gender}
					onchange={(v: string) => {
						gender = v;
						reset();
					}}
					options={[
						{ value: 'all', label: 'All' },
						{ value: 'male', label: 'Male' },
						{ value: 'female', label: 'Female' }
					]}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label>People</Field.Label><LocalizedSelect
					label="People"
					value={people}
					onchange={(v: string) => {
						people = v;
						reset();
					}}
					options={[
						{ value: 'any', label: 'Any' },
						{ value: 'one', label: '1' }
					]}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label>Quality</Field.Label><LocalizedSelect
					label="Quality"
					value={quality}
					onchange={(v: string) => {
						quality = v;
						reset();
					}}
					options={[
						{ value: 'all', label: 'All' },
						...qualities.map((q) => ({ value: q, label: q.charAt(0).toUpperCase() + q.slice(1) })),
						{ value: 'unspecified', label: 'Unspecified' }
					]}
				/>
			</Field.Field>
			{#if hold}
				<Field.Field>
					<Field.Label for={`${uid}-tolerance`}>
						Tolerance (% of expected duration)
					</Field.Label><InputGroup.Root>
						<InputGroup.Input
							id={`${uid}-tolerance`}
							type="number"
							min="0"
							step="any"
							required
							bind:value={percent}
						/>
						<InputGroup.Addon align="inline-end">
							<InputGroup.Text>%</InputGroup.Text>
						</InputGroup.Addon>
					</InputGroup.Root>
				</Field.Field>
			{:else}
				<Field.Field>
					<Field.Label for={`${uid}-tolerance`}>Tolerance (reps)</Field.Label><InputGroup.Root>
						<InputGroup.Input
							id={`${uid}-tolerance`}
							type="number"
							min="0"
							step="1"
							required
							bind:value={reps}
						/>
						<InputGroup.Addon align="inline-end">
							<InputGroup.Text>reps</InputGroup.Text>
						</InputGroup.Addon>
					</InputGroup.Root>
				</Field.Field>
			{/if}
		</Field.FieldSet>
		<div class="flex flex-col gap-3">
			<p class="text-muted-foreground">
				{selected.length} of {clips.length} clips match. Mixed clips match either gender.
				{#if files.length > clips.length}{files.length - clips.length} unrecognized files skipped.{/if}
			</p>
			{#if files.length > clips.length}
				<details>
					<summary class="cursor-pointer font-medium">Unrecognized filenames</summary>
					{#each files.filter((f) => !parseClip(f.name)) as f (f.path)}<p class="break-all">
							{f.path}
						</p>{/each}
				</details>
			{/if}
			{#if controller}
				<div class="flex items-center gap-3">
					<Progress aria-label="Validation progress" value={progress} />
					<span class="tabular-nums">{Math.floor(progress)}%</span>
					<Button
						variant="outline"
						disabled={cancelled}
						onclick={() => {
							cancelled = true;
							controller?.abort();
						}}
					>
						{cancelled ? 'Cancelling...' : 'Cancel'}
					</Button>
				</div>
			{:else}
				<Button size="lg" disabled={!selected.length || invalid} onclick={start}>
					Start validation
				</Button>
			{/if}
			<p role="status" class="break-all">
				{#if controller || cancelled || results.length}
					{controller ? 'Validating' : cancelled ? 'Cancelled' : 'Complete'}: {results.length}/{selected.length}
					processed, {errors} errors.
					{#if controller}{selected[results.length]?.file.name ?? ''}{/if}
				{/if}
			</p>
		</div>
	</Card.Content>
	<Card.Footer class="border-t text-xs text-muted-foreground">
		Local processing only. Videos stay on this device.
	</Card.Footer>
</Card.Root>

{#if rows.length}
	<Card.Root>
		<Card.Header>
			<Card.Title role="heading" aria-level={2} class="text-lg font-semibold">
				Accuracy ({hold ? 'ms' : 'reps'})
			</Card.Title><Card.Description>
				n excludes errors. MAE is mean absolute error. Bias is the mean detected minus expected
				value. Time ratio is total processing time divided by total video time.
			</Card.Description>
		</Card.Header>
		<Card.Content class="min-w-0">
			<Table.Root
				aria-label="Overall accuracy and breakdowns"
				class="tabular-nums [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right"
			>
				<Table.Header>
					<Table.Row>
						<Table.Head>Group</Table.Head><Table.Head>n</Table.Head><Table.Head>
							Exact
						</Table.Head><Table.Head>
							Within {invalid ? '-' : tolerance}{hold ? '%' : ' reps'}
						</Table.Head><Table.Head>MAE</Table.Head><Table.Head>Bias</Table.Head><Table.Head>
							Processing
						</Table.Head><Table.Head>Video</Table.Head><Table.Head>Time ratio</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each rows as [label, row] (label)}
						<Table.Row class={cn(label === 'Overall' && 'bg-muted font-semibold')}>
							<Table.Head scope="row">{label}</Table.Head><Table.Cell>
								{row.n}
							</Table.Cell><Table.Cell>
								{rate(row.exact, row.n)}
							</Table.Cell><Table.Cell>
								{invalid ? '-' : rate(row.within, row.n)}
							</Table.Cell>
							<Table.Cell>{(row.absolute / row.n).toFixed(2)}</Table.Cell><Table.Cell>
								{signed(row.signed / row.n)}
							</Table.Cell>
							<Table.Cell>{(row.processingMs / 1000).toFixed(2)} s</Table.Cell><Table.Cell>
								{(row.durationMs / 1000).toFixed(2)} s
							</Table.Cell>
							<Table.Cell>
								{row.durationMs ? (row.processingMs / row.durationMs).toFixed(2) + 'x' : '-'}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Content>
	</Card.Root>
{/if}

{#if results.length}
	<Card.Root>
		<Card.Header>
			<Card.Title role="heading" aria-level={2} class="text-lg font-semibold">
				Files ({hold ? 'ms' : 'reps'})
			</Card.Title>
		</Card.Header>
		<Card.Content class="min-w-0">
			<Table.Root
				aria-label="Per-file results"
				class="tabular-nums [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right"
			>
				<Table.Header>
					<Table.Row>
						<Table.Head>File</Table.Head><Table.Head>Expected</Table.Head><Table.Head>
							Detected
						</Table.Head><Table.Head>Difference</Table.Head><Table.Head>
							Video
						</Table.Head><Table.Head>Processing</Table.Head><Table.Head>Result</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each results as result (result.filename)}
						<Table.Row>
							<Table.Head scope="row" class="min-w-48 break-all whitespace-normal">
								{result.filename}
							</Table.Head><Table.Cell>{result.expected}</Table.Cell>
							{#if 'error' in result}
								<Table.Cell colspan={3}>-</Table.Cell>
							{:else}
								<Table.Cell>{result.detected}</Table.Cell><Table.Cell>
									{signed(result.detected - result.expected)}
								</Table.Cell><Table.Cell>
									{(result.durationMs / 1000).toFixed(2)} s
								</Table.Cell>
							{/if}
							<Table.Cell>{(result.processingMs / 1000).toFixed(2)} s</Table.Cell>
							{#if 'error' in result}
								<Table.Cell class="min-w-40 text-right whitespace-normal text-destructive">
									Error: {result.error}
								</Table.Cell>
							{:else}
								<Table.Cell>
									{#if result.detected === result.expected}
										<Badge>Exact</Badge>
									{:else if invalid}
										-
									{:else if within(result, tolerance)}
										<Badge variant="secondary">Within tolerance</Badge>
									{:else}
										<Badge variant="outline">Outside tolerance</Badge>
									{/if}
								</Table.Cell>
							{/if}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Content>
	</Card.Root>
{/if}
