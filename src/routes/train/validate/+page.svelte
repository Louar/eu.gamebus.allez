<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { exercises, type ExerciseId } from '#lib/motion.js';
	import { name } from '#lib/words.js';
	import Folder from '#lib/train/Folder.svelte';
	import { isHold, models, parseClip, qualities, type Model } from '#lib/train/clips.js';
	import { measure } from '#lib/train/analyze.js';
	import { summarize, within, type Result } from '#lib/train/metrics.js';

	let files = $state.raw<File[]>([]);
	let exercise = $state<ExerciseId>(exercises[0]);
	let model = $state<Model>('mediapipe');
	let gender = $state('all');
	let people = $state('any');
	let quality = $state('all');
	let reps = $state(1);
	let percent = $state(5);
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

	function onfiles(input: File[]) {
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
				const filename = file.webkitRelativePath || file.name;
				const expected = clip.unit === 's' ? Math.round(clip.value * 1000) : clip.value;
				const started = performance.now();
				try {
					if (hold === (clip.unit === 'x'))
						throw new Error(
							`Expected ${hold ? 'duration' : 'repetition'} label, found ${clip.unit}`
						);
					const measurement = await measure(file, model, exercise, signal, (value) => {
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

<h1 class="text-2xl font-semibold">Validate exercises</h1>

<Folder {onfiles} disabled={!!controller} />

<fieldset disabled={!!controller} class="grid grid-cols-2 gap-3 md:grid-cols-3">
	<legend class="sr-only">Validation settings</legend>
	<label>
		Exercise
		<select bind:value={exercise} onchange={reset}>
			{#each exercises as id}<option value={id}>{name(id)}</option>{/each}
		</select>
	</label>
	<label>
		Model
		<select bind:value={model} onchange={reset}>
			{#each Object.entries(models) as [id, label]}<option value={id}>{label}</option>{/each}
		</select>
	</label>
	<label>
		Gender
		<select bind:value={gender} onchange={reset}>
			<option value="all">All</option><option value="male">Male</option><option value="female">
				Female
			</option>
		</select>
	</label>
	<label>
		People
		<select bind:value={people} onchange={reset}>
			<option value="any">Any</option><option value="one">1</option>
		</select>
	</label>
	<label>
		Quality
		<select bind:value={quality} onchange={reset}>
			<option value="all">All</option>
			{#each qualities as q}<option value={q}>
					{q.charAt(0).toUpperCase() + q.slice(1)}
				</option>{/each}
			<option value="unspecified">Unspecified</option>
		</select>
	</label>
	{#if hold}
		<label>
			Tolerance (% of expected duration)<input
				type="number"
				min="0"
				step="any"
				required
				bind:value={percent}
			/>
		</label>
	{:else}
		<label>
			Tolerance (reps)<input type="number" min="0" step="1" required bind:value={reps} />
		</label>
	{/if}
</fieldset>

<section class="flex flex-col gap-3">
	<p class="text-muted-foreground">
		{selected.length} of {clips.length} clips match. Mixed clips match either gender.
		{#if files.length > clips.length}{files.length - clips.length} unrecognized files skipped.{/if}
	</p>
	{#if files.length > clips.length}
		<details>
			<summary>Unrecognized filenames</summary>
			{#each files.filter((f) => !parseClip(f.name)) as f}<p class="break-all">
					{f.webkitRelativePath || f.name}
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
</section>

{#if rows.length}
	<section class="flex min-w-0 flex-col gap-2">
		<h2 class="text-lg font-semibold">Accuracy ({hold ? 'ms' : 'reps'})</h2>
		<p class="text-muted-foreground">
			n excludes errors. MAE is mean absolute error. Bias is the mean detected minus expected value.
			Time ratio is total processing time divided by total video time.
		</p>
		<div class="overflow-x-auto">
			<table aria-label="Overall accuracy and breakdowns">
				<thead>
					<tr>
						<th>Group</th><th>n</th><th>Exact</th><th>
							Within {invalid ? '-' : tolerance}{hold ? '%' : ' reps'}
						</th><th>MAE</th><th>Bias</th><th>Processing</th><th>Video</th><th>Time ratio</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as [label, row]}
						<tr class={label === 'Overall' ? 'bg-muted font-semibold' : ''}>
							<th scope="row">{label}</th><td>{row.n}</td><td>{rate(row.exact, row.n)}</td><td>
								{invalid ? '-' : rate(row.within, row.n)}
							</td>
							<td>{(row.absolute / row.n).toFixed(2)}</td><td>{signed(row.signed / row.n)}</td>
							<td>{(row.processingMs / 1000).toFixed(2)} s</td><td>
								{(row.durationMs / 1000).toFixed(2)} s
							</td>
							<td>{row.durationMs ? (row.processingMs / row.durationMs).toFixed(2) + 'x' : '-'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

{#if results.length}
	<section class="flex min-w-0 flex-col gap-2">
		<h2 class="text-lg font-semibold">Files ({hold ? 'ms' : 'reps'})</h2>
		<div class="overflow-x-auto">
			<table aria-label="Per-file results">
				<thead>
					<tr>
						<th>File</th><th>Expected</th><th>Detected</th><th>Difference</th><th>Video</th><th>
							Processing
						</th><th>Result</th>
					</tr>
				</thead>
				<tbody>
					{#each results as result}
						<tr>
							<th scope="row" class="min-w-48 break-all whitespace-normal">
								{result.filename}
							</th><td>{result.expected}</td>
							{#if 'error' in result}
								<td colspan="3">-</td>
							{:else}
								<td>{result.detected}</td><td>{signed(result.detected - result.expected)}</td><td>
									{(result.durationMs / 1000).toFixed(2)} s
								</td>
							{/if}
							<td>{(result.processingMs / 1000).toFixed(2)} s</td>
							{#if 'error' in result}
								<td class="min-w-40 whitespace-normal text-destructive">Error: {result.error}</td>
							{:else}
								<td>
									{result.detected === result.expected
										? 'Exact'
										: invalid
											? '-'
											: within(result, tolerance)
												? 'Within tolerance'
												: 'Outside tolerance'}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	table {
		width: 100%;
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		padding: 0.5rem;
		border-bottom: 1px solid var(--border);
	}
	th:first-child {
		text-align: left;
	}
</style>
