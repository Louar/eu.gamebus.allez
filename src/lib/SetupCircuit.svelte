<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { workoutDefaults } from './minimal-workout';
	import * as m from '#lib/paraglide/messages.js';
	import QuickCounter from './QuickCounter.svelte';
	import { cn } from '#lib/utils.js';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Check,
		ChevronDown,
		Coffee,
		Copy,
		GripVertical,
		Link2,
		Pencil,
		Play,
		Plus,
		ShieldCheck,
		Shuffle,
		Trash2
	} from '@lucide/svelte';
	import { tick, untrack, type Snippet } from 'svelte';
	import { dragHandle, dragHandleZone, type DndEvent } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import LocalizedSelect from './LocalizedSelect.svelte';
	import ExercisePicker from './ExercisePicker.svelte';
	import TrainerExercisePicker from './TrainerExercisePicker.svelte';
	import Offline from './Offline.svelte';
	import type { ExerciseId } from './motion';
	import { updateLocked } from './offline';
	import { name, groupName } from './words';
	import { duration } from './duration';
	import { filteredExercises, type ExerciseFilter, type Group } from './exercise-categories';
	import { Input } from '#lib/components/ui/input/index.js';
	import { encodeWorkout, parseWorkout, restBefore, type Workout } from './workout';

	let {
		workout,
		studio = false,
		qrCode,
		planner
	}: {
		workout: Workout;
		studio?: boolean;
		qrCode?: Snippet<[string]>;
		planner: { model: 'mediapipe' | 'movenet'; sound: boolean };
	} = $props();
	type Kind = 'reps' | 'duration' | 'hold' | 'rest';
	type Row = {
		id: number;
		exercise: ExerciseId;
		group?: Group;
		filter?: ExerciseFilter;
		kind: Kind;
		value: number | undefined;
	};
	const rowName = (row: Row) =>
		row.kind === 'rest'
			? m.setup_rest()
			: row.filter
				? `${m.picker_custom_random()} (${filteredExercises(row.filter).length})`
				: row.group
					? `${m.picker_random()} · ${groupName(row.group)}`
					: name(row.exercise);
	const seed = untrack(() => workout);
	const builder = $derived(!!qrCode);
	let expanded = $state<number>();
	let serial = 0;
	let rows = $state<Row[]>(
		seed.steps.map((s) => {
			const kind = 'rest' in s ? 'rest' : 'reps' in s ? 'reps' : 'hold' in s ? 'hold' : 'duration';
			return {
				id: ++serial,
				exercise: 'exercise' in s ? s.exercise : 'squat',
				group: 'group' in s ? s.group : undefined,
				filter: 'filter' in s ? s.filter : undefined,
				kind,
				value: 'rest' in s ? s.rest : 'reps' in s ? s.reps : 'hold' in s ? s.hold : s.duration
			};
		})
	);
	let mode = $state<'rounds' | 'duration'>(
		seed.repeat && 'duration' in seed.repeat ? 'duration' : 'rounds'
	);
	let rounds = $state<number | undefined>(
		seed.repeat && 'rounds' in seed.repeat ? seed.repeat.rounds : 1
	);
	let budget = $state<number | undefined>(
		seed.repeat && 'duration' in seed.repeat ? seed.repeat.duration : 180
	);
	const custom = untrack(() => studio) && seed.rest === 0;
	let automatic = $state(!custom);
	let rest = $state<number | undefined>(
		custom ? workoutDefaults.rest : (seed.rest ?? workoutDefaults.rest)
	);
	let separateRounds = $state(seed.roundRest !== undefined);
	let roundRest = $state(seed.roundRest ?? (seed.rest || workoutDefaults.rest));
	let customRows: { row: Row; index: number }[] = [];
	const exerciseCount = $derived(rows.filter((row) => row.kind !== 'rest').length);
	function shuffleRows() {
		const moves = rows.filter((row) => row.kind !== 'rest');
		for (let i = moves.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[moves[i], moves[j]] = [moves[j], moves[i]];
		}
		let next = 0;
		rows = rows.map((row) => (row.kind === 'rest' ? row : moves[next++]));
		clear();
	}
	function toggleRest(enabled: boolean) {
		automatic = enabled;
		if (enabled) {
			customRows = rows.flatMap((row, index) => (row.kind === 'rest' ? [{ row, index }] : []));
			rows = rows.filter((row) => row.kind !== 'rest');
		} else {
			for (const { row, index } of customRows) rows.splice(index, 0, row);
			customRows = [];
		}
		clear();
	}
	let model = $state(untrack(() => planner.model)),
		edit = $state(untrack(() => studio));
	let copied = $state(false),
		manualLink = $state('');
	const sound = untrack(() => planner.sound);
	let invalid = $state(false),
		tooLong = $state(false);
	let form: HTMLFormElement;
	const id = $props.id();
	const isStatic = (id: ExerciseId) => id === 'plank' || id === 'squat-hold';
	const kindName = (kind: Kind) =>
		kind === 'rest'
			? m.setup_rest()
			: kind === 'duration'
				? m.setup_interval()
				: kind === 'hold'
					? m.setup_hold()
					: m.setup_reps();
	const definition = $derived.by(() => {
		try {
			return parseWorkout({
				v: 1,
				...(seed.intensity && { intensity: seed.intensity }),
				steps: rows.map((r) =>
					r.kind === 'rest'
						? { rest: r.value }
						: r.filter
							? { filter: r.filter, duration: r.value }
							: r.group
								? { group: r.group, duration: r.value }
								: { exercise: r.exercise, [r.kind]: r.value }
				),
				rest: automatic ? rest : 0,
				...(separateRounds ? { roundRest } : {}),
				...(seed.repeat || mode === 'duration' || rounds !== 1
					? { repeat: mode === 'duration' ? { duration: budget } : { rounds } }
					: {})
			});
		} catch {
			return;
		}
	});
	const encoded = $derived.by(() => {
		try {
			return definition && encodeWorkout(definition);
		} catch {
			return;
		}
	});
	function validated() {
		const field = edit && form.querySelector<HTMLInputElement>('input:invalid');
		if (field) {
			field.setCustomValidity(m.setup_bad_number({ n: field.min }));
			field.reportValidity();
			return false;
		}
		invalid = !definition;
		tooLong = !!definition && !encoded;
		if (invalid) edit = true;
		return !!encoded;
	}
	function plannerPath(encoded: string) {
		if (builder) return `workouts/${encoded}/` as const;
		const camera = page.url.searchParams.get('camera');
		return `workouts/${encoded}/?model=${model}&sound=${sound ? '1' : '0'}${camera === '0' ? '&camera=0' : ''}` as const;
	}
	function practice() {
		if ($updateLocked || !validated() || !encoded) return;
		void goto(resolve(plannerPath(encoded)));
	}
	const link = $derived(encoded ? new URL(resolve(plannerPath(encoded)), page.url.href).href : '');
	async function share() {
		if (!validated() || !link) return;
		try {
			await navigator.clipboard.writeText(link);
			copied = true;
			manualLink = '';
		} catch {
			manualLink = link;
		}
	}
	async function add(kind: 'reps' | 'rest') {
		const row: Row = { id: ++serial, exercise: 'squat', kind, value: 10 };
		if (builder) expanded = row.id;
		rows.push(row);
		clear();
		await tick();
		focusRow(row.id);
	}
	function focusRow(key: number) {
		const item = form.querySelector<HTMLElement>(`[data-row="${key}"]`);
		(
			item?.querySelector<HTMLElement>('.exercise-picker,input,[role="slider"]') ??
			item?.querySelector<HTMLElement>('button[aria-expanded]')
		)?.focus();
	}
	async function duplicate(index: number) {
		const copy = { ...$state.snapshot(rows[index]), id: ++serial };
		rows.splice(index + 1, 0, copy);
		clear();
		await tick();
		focusRow(copy.id);
	}
	async function remove(i: number) {
		rows.splice(i, 1);
		clear();
		await tick();
		if (rows.length) focusRow(rows[Math.min(i, rows.length - 1)].id);
		else form.querySelector<HTMLButtonElement>('[data-add]')?.focus();
	}
	function clear() {
		copied = false;
		manualLink = '';
		invalid = false;
		tooLong = false;
	}
	function reorder(event: CustomEvent<DndEvent<Row>>) {
		rows = event.detail.items;
		clear();
	}
	function selectRandom(row: Row, selection: Group | ExerciseFilter) {
		clear();
		row.group = typeof selection === 'string' ? selection : undefined;
		row.filter = typeof selection === 'string' ? undefined : selection;
		if (row.kind !== 'duration') row.value = 30;
		row.kind = 'duration';
	}
	function changeExercise(row: Row, id: ExerciseId) {
		clear();
		row.group = undefined;
		row.filter = undefined;
		row.exercise = id;
		if (row.kind !== 'duration' && (row.kind === 'hold') !== isStatic(id)) {
			row.kind = isStatic(id) ? 'hold' : 'reps';
			row.value = isStatic(id) ? 30 : 10;
		}
	}
</script>

<form
	{@attach (element: HTMLFormElement) => {
		form = element;
	}}
	class={cn(
		'grid items-start gap-5',
		builder && 'builder',
		studio
			? 'studio-editor grid-cols-1'
			: 'dashboard max-[740px]:pb-[calc(5rem+env(safe-area-inset-bottom))] min-[741px]:grid-cols-[minmax(0,1.7fr)_minmax(270px,1fr)]'
	)}
	oninput={(e) => {
		if (e.target instanceof HTMLInputElement) e.target.setCustomValidity('');
		clear();
	}}
	onsubmit={(e) => e.preventDefault()}
>
	{#snippet settings()}
		<Field.Group
			class={studio
				? 'mb-3 gap-3'
				: 'mb-3 grid grid-cols-2 items-end gap-2.5 rounded-lg bg-muted p-3.5 min-[521px]:grid-cols-[1fr_1fr_1.4fr]'}
		>
			<Field.Field>
				<Field.Label>{m.setup_repeat()}</Field.Label><LocalizedSelect
					label={m.setup_repeat()}
					value={mode}
					onchange={(v: 'rounds' | 'duration') => {
						mode = v;
						clear();
					}}
					options={[
						{ value: 'rounds', label: m.setup_rounds() },
						{ value: 'duration', label: m.setup_time() }
					] as const}
				/>
			</Field.Field>
			{#if studio}
				{#if mode === 'rounds'}
					<QuickCounter
						label={m.setup_rounds()}
						max={Number.MAX_SAFE_INTEGER}
						bind:value={
							() => rounds ?? 1,
							(v: number) => {
								rounds = v;
								clear();
							}
						}
					/>
				{:else}
					<QuickCounter
						label={m.setup_budget()}
						presets={builder}
						clock="time"
						earliest={1}
						max={Math.max(3600, budget ?? 0)}
						bind:value={
							() => budget ?? 1,
							(v: number) => {
								budget = v;
								clear();
							}
						}
					/>
				{/if}
				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for={`${id}-automatic`}>{m.setup_rest_each()}</Field.Label>
						<Field.Description>{m.setup_custom_hint()}</Field.Description>
					</Field.Content>
					<Switch id={`${id}-automatic`} checked={automatic} onCheckedChange={toggleRest} />
				</Field.Field>
				{#if automatic}
					<QuickCounter
						label={m.setup_auto()}
						earliest={1}
						clock="time"
						max={Math.max(600, rest ?? 0)}
						bind:value={
							() => rest ?? 0,
							(v: number) => {
								rest = v;
								clear();
							}
						}
					/>
				{/if}
				{#if mode === 'duration' || (rounds ?? 1) > 1}
					<Field.Field orientation="horizontal">
						<Field.Content>
							<Field.Label for={`${id}-round-rest`}>{m.setup_separate_rounds()}</Field.Label>
							<Field.Description>{m.setup_round_hint()}</Field.Description>
						</Field.Content>
						<Switch id={`${id}-round-rest`} bind:checked={separateRounds} onCheckedChange={clear} />
					</Field.Field>
					{#if separateRounds}
						<QuickCounter
							label={m.setup_round_rest()}
							clock="time"
							max={Math.max(600, roundRest)}
							bind:value={
								() => roundRest,
								(v: number) => {
									roundRest = v;
									clear();
								}
							}
						/>
					{/if}
				{/if}
			{:else}
				{@render numericSettings()}
			{/if}
		</Field.Group>
	{/snippet}
	{#if qrCode}
		<Card.Root size="sm" class="min-w-0">
			<Card.Content>{@render settings()}</Card.Content>
		</Card.Root>
		<aside class="sharing min-w-0" aria-label={m.planner_qr()}>
			<Card.Root size="sm">
				<Card.Content class="flex flex-col gap-4">
					{#if link}
						{@render qrCode(link)}
					{:else}
						<p role="status">{definition ? m.setup_too_long() : m.setup_invalid()}</p>
					{/if}
				</Card.Content>
			</Card.Root>
		</aside>
	{/if}
	{#snippet numericSettings()}
		{#if mode === 'rounds'}<Field.Field>
				<Field.Label for={`${id}-rounds`}>{m.setup_rounds()}</Field.Label><InputGroup.Root>
					<InputGroup.Input
						id={`${id}-rounds`}
						type="number"
						min="1"
						required
						bind:value={rounds}
					/>
					<InputGroup.Addon align="inline-end">
						<InputGroup.Text>×</InputGroup.Text>
					</InputGroup.Addon>
				</InputGroup.Root>
			</Field.Field>{:else}<Field.Field>
				<Field.Label for={`${id}-budget`}>{m.setup_budget()}</Field.Label><InputGroup.Root>
					<InputGroup.Input
						id={`${id}-budget`}
						type="number"
						min="1"
						required
						bind:value={budget}
					/>
					<InputGroup.Addon align="inline-end">
						<InputGroup.Text>{m.studio_s()}</InputGroup.Text>
					</InputGroup.Addon>
				</InputGroup.Root>
			</Field.Field>{/if}
		<Field.Field class="max-[520px]:col-span-2">
			<Field.Label for={`${id}-rest`}>{m.setup_auto()}</Field.Label><InputGroup.Root>
				<InputGroup.Input id={`${id}-rest`} type="number" min="0" required bind:value={rest} />
				<InputGroup.Addon align="inline-end">
					<InputGroup.Text>{m.studio_s()}</InputGroup.Text>
				</InputGroup.Addon>
			</InputGroup.Root>
		</Field.Field>
	{/snippet}
	<div class={builder ? 'circuit flex min-w-0 flex-col gap-4' : 'contents'}>
		<Card.Root class="min-w-0" role="region" aria-labelledby={`${id}-circuit-title`}>
			<Card.Header class={studio && !builder ? 'sr-only' : undefined}>
				<Card.Title>
					<h2 id={`${id}-circuit-title`}>{builder ? m.setup_circuit() : m.setup_program()}</h2>
				</Card.Title>
				{#if builder}
					<Card.Action>
						<Button variant="outline" disabled={exerciseCount < 2} onclick={shuffleRows}>
							<Shuffle data-icon="inline-start" />{m.home_shuffle()}
						</Button>
					</Card.Action>
				{:else if !studio}<Card.Action>
						<Button
							variant="outline"
							size="sm"
							aria-expanded={edit}
							onclick={() => {
								clear();
								if (!edit || validated()) edit = !edit;
							}}
						>
							{#if edit}<Check data-icon="inline-start" />{m.setup_done()}{:else}<Pencil
									data-icon="inline-start"
								/>{m.setup_edit()}{/if}
						</Button>
					</Card.Action>{/if}
			</Card.Header>
			<Card.Content>
				{#if edit}
					{#if !builder}{@render settings()}{/if}
				{:else}
					<dl
						class="mb-3 grid grid-cols-[1fr_1fr_1.4fr] divide-x divide-border rounded-lg bg-muted py-4"
					>
						<div class="flex flex-col-reverse items-start gap-1 px-[clamp(8px,1.5vw,20px)]">
							<dt class="text-xs text-muted-foreground">{m.setup_steps()}</dt>
							<dd
								class="m-0 font-mono text-[clamp(1.1rem,2vw,1.45rem)] leading-tight font-semibold tracking-tight"
							>
								{String(rows.length).padStart(2, '0')}
							</dd>
						</div>
						<div class="flex flex-col-reverse items-start gap-1 px-[clamp(8px,1.5vw,20px)]">
							<dt class="text-xs text-muted-foreground">
								{mode === 'duration' ? m.setup_time() : m.setup_rounds()}
							</dt>
							<dd
								class="m-0 font-mono text-[clamp(1.1rem,2vw,1.45rem)] leading-tight font-semibold tracking-tight"
							>
								{mode === 'duration' ? duration(budget ?? 0) : `${String(rounds).padStart(2, '0')}`}
							</dd>
						</div>
						<div class="flex flex-col-reverse items-start gap-1 px-[clamp(8px,1.5vw,20px)]">
							<dt class="text-xs text-muted-foreground">{m.setup_auto_short()}</dt>
							<dd
								class="m-0 font-mono text-[clamp(1.1rem,2vw,1.45rem)] leading-tight font-semibold tracking-tight"
							>
								{duration(rest ?? 0)}
							</dd>
						</div>
					</dl>

					<div
						class="flex flex-col items-stretch gap-2 max-[740px]:fixed max-[740px]:inset-x-0 max-[740px]:bottom-0 max-[740px]:z-10 max-[740px]:rounded-none max-[740px]:border-t max-[740px]:bg-background max-[740px]:px-4 max-[740px]:pt-3 max-[740px]:pb-[calc(0.75rem+env(safe-area-inset-bottom))] min-[741px]:mb-4"
						data-testid="planner-start"
					>
						<Button
							size="lg"
							class="h-14 w-full gap-3 border-none text-lg font-bold shadow-md"
							disabled={$updateLocked}
							onclick={practice}
						>
							<Play data-icon="inline-start" class="size-5" aria-hidden="true" />
							{m.start_workout()}
						</Button>
						<div role="status" class="text-sm leading-relaxed empty:hidden">
							{#if tooLong}{m.setup_too_long()}{/if}
						</div>
					</div>
				{/if}
				<ol
					class="m-0 list-none divide-y divide-border p-0"
					aria-label={m.setup_circuit()}
					use:dragHandleZone={{
						items: rows,
						dragDisabled: !edit,
						zoneTabIndex: edit ? 0 : -1,
						flipDurationMs: 150,
						dropFromOthersDisabled: true,
						dropTargetStyle: {}
					}}
					onconsider={reorder}
					onfinalize={reorder}
				>
					{#each rows as row, i (row.id)}
						<li
							animate:flip={{ duration: 150 }}
							class={cn(
								builder
									? 'circuit-row flex flex-wrap items-center gap-1 bg-card py-1.5 sm:gap-2'
									: 'flex min-h-[66px] items-center gap-2.5 px-1 py-2.5 min-[521px]:gap-3.5',
								edit && !builder && 'max-[520px]:items-start'
							)}
							data-row={row.id}
							aria-label={rowName(row)}
						>
							{#if edit}<div
									role="button"
									tabindex="0"
									use:dragHandle
									class="grid size-8 shrink-0 cursor-grab place-items-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing [&_svg]:size-4"
									aria-label={m.setup_reorder_label({ n: i + 1 })}
								>
									<GripVertical />
								</div>{/if}
							<span
								class={cn(
									'grid size-[30px] shrink-0 place-items-center rounded-lg border font-mono text-xs font-semibold min-[521px]:size-[34px]',
									studio && 'max-sm:hidden',
									row.kind === 'rest'
										? 'border-border bg-muted text-muted-foreground'
										: 'border-primary/30 bg-primary/15 text-(--step-foreground)'
								)}
								aria-hidden="true"
							>
								{String(i + 1).padStart(2, '0')}
							</span>
							{#if edit}
								{#if builder}
									<Button
										variant="ghost"
										class="grid h-auto min-h-11 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_1rem] gap-3 px-2 text-left whitespace-normal"
										aria-expanded={expanded === row.id}
										aria-controls={expanded === row.id ? `${id}-edit-${row.id}` : undefined}
										onclick={() => (expanded = expanded === row.id ? undefined : row.id)}
									>
										<span class="min-w-0 wrap-anywhere">{rowName(row)}</span>
										<span class="text-right whitespace-nowrap tabular-nums">
											{row.kind === 'reps' ? `${row.value} ×` : duration(row.value ?? 0)}
										</span>
										{#if expanded === row.id}<Check data-icon="inline-end" />{:else}<Pencil
												data-icon="inline-end"
											/>{/if}
									</Button>
								{:else}{@render controls()}{/if}
								{#snippet controls()}
									<Field.Group
										class={studio
											? 'grid min-w-0 flex-1 grid-cols-1 items-center gap-2 sm:grid-cols-2'
											: 'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_62px] items-center gap-1.5 min-[521px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_70px] min-[741px]:grid-cols-[minmax(0,1fr)_80px] min-[941px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(64px,0.55fr)]'}
									>
										{#if row.kind === 'rest'}{#if !builder}<strong>
													{m.setup_rest()}
												</strong>{/if}{:else}
											<Field.Field
												class={studio
													? 'min-w-0'
													: 'col-span-2 min-[521px]:col-span-1 min-[741px]:col-span-2 min-[941px]:col-span-1'}
											>
												{@const picker = {
													label: m.setup_exercise_label({ n: i + 1 }),
													value: row.exercise,
													random: row.group,
													onrandom: (group: Group) => selectRandom(row, group),
													onchange: (v: ExerciseId) => changeExercise(row, v)
												}}
												{#if builder || row.filter}
													<TrainerExercisePicker
														{...picker}
														filter={row.filter}
														onfilter={(filter: ExerciseFilter) => selectRandom(row, filter)}
													/>
												{:else}
													<ExercisePicker {...picker} />
												{/if}
											</Field.Field>
											<Field.Field>
												{#if row.group || row.filter}<span class="text-sm text-muted-foreground">
														{m.setup_interval()}
													</span>{:else}<LocalizedSelect
														label={m.setup_type_label({ n: i + 1 })}
														value={row.kind}
														onchange={(v: Kind) => {
															row.kind = v;
															clear();
														}}
														options={[
															isStatic(row.exercise)
																? { value: 'hold', label: m.setup_hold() }
																: { value: 'reps', label: m.setup_reps() },
															{ value: 'duration', label: m.setup_interval() }
														] as const}
													/>{/if}
											</Field.Field>
										{/if}
										{#if studio}
											<div class="col-span-full flex justify-center">
												<QuickCounter
													inline={row.kind === 'reps'}
													clock={row.kind === 'reps' ? false : 'time'}
													earliest={1}
													max={Math.max(3600, row.value ?? 0)}
													label={builder ? kindName(row.kind) : m.setup_target_label({ n: i + 1 })}
													bind:value={
														() => row.value ?? 1,
														(v: number) => {
															row.value = v;
															clear();
														}
													}
												/>
											</div>
										{:else}<Field.Field>
												<InputGroup.Root>
													<InputGroup.Input
														aria-label={m.setup_target_label({ n: i + 1 })}
														type="number"
														min="1"
														required
														bind:value={row.value}
													/>
													<InputGroup.Addon align="inline-end">
														<InputGroup.Text>
															{row.kind === 'reps' ? '×' : m.studio_s()}
														</InputGroup.Text>
													</InputGroup.Addon>
												</InputGroup.Root>
											</Field.Field>{/if}
									</Field.Group>
								{/snippet}
								{#if builder}
									<Button
										variant="ghost"
										size="icon"
										aria-label={m.setup_copy_label({ n: i + 1 })}
										onclick={() => duplicate(i)}
									>
										<Copy />
									</Button>
								{/if}
								<Button
									variant="ghost"
									size="icon"
									aria-label={m.setup_remove_label({ n: i + 1 })}
									onclick={() => remove(i)}
								>
									<Trash2 />
								</Button>
								{#if builder && expanded === row.id}
									<div
										id="{id}-edit-{row.id}"
										class="min-w-0 basis-full rounded-xl border bg-muted/40 p-3"
									>
										{@render controls()}
									</div>
								{/if}
							{:else}
								<div class="grid min-w-0 gap-0.5">
									<strong
										class={cn(
											'text-base font-semibold tracking-tight',
											row.kind === 'rest' && 'text-sm text-muted-foreground'
										)}
									>
										{rowName(row)}
									</strong>{#if row.kind !== 'rest'}<small class="text-xs text-muted-foreground">
											{kindName(row.kind)}
										</small>{/if}
								</div>
								<Badge variant="secondary" class="ml-auto shrink-0">
									{#if row.kind === 'rest'}<Coffee data-icon="inline-start" />{/if}{row.kind ===
									'reps'
										? `${row.value} ×`
										: duration(row.value ?? 0)}
								</Badge>
							{/if}
							{#if builder && definition}
								{@const boundary = i === rows.length - 1}
								{@const pause =
									boundary && mode === 'rounds' && rounds === 1
										? 0
										: restBefore(definition, boundary ? 0 : i + 1)}
								{#if pause > 0}
									<div
										class="auto-rest flex basis-full items-center justify-center gap-2 rounded-lg bg-muted px-2 py-1.5 text-xs text-muted-foreground"
									>
										<Coffee class="size-4" aria-hidden="true" />
										{boundary ? m.setup_round_rest() : m.setup_rest()}
										<span class="font-semibold tabular-nums">{duration(pause)}</span>
									</div>
								{/if}
							{/if}
						</li>
					{/each}
				</ol>
			</Card.Content>
			{#if edit || invalid}<Card.Footer class="flex-col items-start gap-3">
					{#if edit}<div class="flex flex-wrap gap-2">
							<Button variant="outline" data-add size="sm" onclick={() => add('reps')}>
								<Plus data-icon="inline-start" />{m.setup_add()}
							</Button>{#if !studio || !automatic}<Button
									variant="outline"
									size="sm"
									onclick={() => add('rest')}
								>
									<Coffee data-icon="inline-start" />{m.setup_add_rest()}
								</Button>{/if}
						</div>{/if}
					{#if invalid}<Alert.Root variant="destructive">
							<Alert.Description>{m.setup_invalid()}</Alert.Description>
						</Alert.Root>{/if}
				</Card.Footer>{/if}
		</Card.Root>
		{#if builder}
			<Button size="lg" disabled={$updateLocked || !encoded} onclick={practice}>
				<Play data-icon="inline-start" />{m.start_workout()}
			</Button>
		{:else}
			<aside class="min-w-0" aria-labelledby={`${id}-settings-title`}>
				<Card.Root>
					<h2 id={`${id}-settings-title`} class="sr-only">{m.setup_settings()}</h2>
					<Card.Content class="flex flex-col gap-5">
						{#if edit && !studio}<Button size="lg" disabled={$updateLocked} onclick={practice}>
								<Play data-icon="inline-start" />{m.start_workout()}
							</Button>{/if}
						<Button variant="outline" onclick={share}>
							<Link2 data-icon="inline-start" />{copied ? m.planner_copied() : m.planner_copy()}
						</Button>
						{#if manualLink}<Input
								readonly
								aria-label={m.planner_copy()}
								value={manualLink}
								onfocus={(e: FocusEvent) => {
									if (e.currentTarget instanceof HTMLInputElement) e.currentTarget.select();
								}}
							/>{/if}
						{#if edit && tooLong}<p role="alert">{m.setup_too_long()}</p>{/if}
						<div class="contents">
							{#snippet modelSettings()}
								<Field.Group class="gap-4">
									<Field.Field>
										<Field.Label>{m.setup_model()}</Field.Label><LocalizedSelect
											label={m.setup_model()}
											value={model}
											onchange={(v: 'mediapipe' | 'movenet') => {
												model = v;
												clear();
												if (studio) return;
												const url = new URL(location.href);
												url.searchParams.set('model', v);
												void goto(url, { shallow: true, replace: true, state: page.state });
											}}
											options={[
												{ value: 'mediapipe', label: m.setup_mp() },
												{ value: 'movenet', label: m.setup_mn() }
											] as const}
										/>
									</Field.Field>
								</Field.Group>
								<Offline {model} />
							{/snippet}
							{#if studio}
								<Collapsible.Root>
									<Collapsible.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="secondary"
												class="group min-h-11 w-full justify-between"
											>
												{m.settings_advanced()}<ChevronDown
													data-icon="inline-end"
													class="transition-transform group-aria-expanded:rotate-180"
												/>
											</Button>
										{/snippet}
									</Collapsible.Trigger>
									<Collapsible.Content class="flex flex-col gap-4 pt-4">
										{@render modelSettings()}
									</Collapsible.Content>
								</Collapsible.Root>
								<Button size="lg" disabled={$updateLocked} onclick={practice}>
									<Check data-icon="inline-start" />{m.setup_done()}
								</Button>
							{:else}
								{@render modelSettings()}
								<Alert.Root
									role="note"
									class="[--card-foreground:var(--privacy-foreground)] [--card:var(--privacy-background)] [--muted-foreground:var(--privacy-foreground)]"
								>
									<ShieldCheck />
									<Alert.Title>{m.setup_privacy_title()}</Alert.Title>
									<Alert.Description>{m.setup_privacy()}</Alert.Description>
								</Alert.Root>
							{/if}
						</div>
					</Card.Content>
				</Card.Root>
			</aside>
		{/if}
	</div>
</form>

<style>
	.studio-editor {
		--step-foreground: var(--primary);
	}
	.sharing {
		order: 1;
	}
	@media (orientation: landscape) and (min-width: 840px) {
		.builder {
			grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
			grid-template-rows: auto 1fr;
		}
		.circuit {
			grid-column: 2;
			grid-row: 1 / 3;
		}
		.sharing {
			grid-column: 1;
			grid-row: 2;
		}
	}
	.circuit-row:global(#dnd-action-dragged-el) {
		--step-foreground: var(--primary);
		/* The drag library copies the source row's computed styles inline. */
		padding: 0.75rem !important;
		height: auto !important;
		border: 1px solid var(--border) !important;
		border-radius: calc(var(--radius) + 0.375rem) !important;
		background-color: var(--card);
		color: var(--card-foreground);
		box-shadow: var(--shadow-xl);
	}
	.circuit-row:global(#dnd-action-dragged-el) .auto-rest {
		display: none;
	}
	.dashboard {
		--step-foreground: #92400e;
		--privacy-background: #f0f2ea;
		--privacy-foreground: #465343;
	}
</style>
