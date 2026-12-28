<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		ArrowDown,
		ArrowUp,
		ChevronDown,
		Coffee,
		Copy,
		Ellipsis,
		FilePlus2,
		GripVertical,
		History,
		Pencil,
		Plus,
		Share2,
		Shuffle,
		Play,
		SlidersHorizontal,
		Timer,
		Trash2
	} from '@lucide/svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { dragHandle, dragHandleZone, type DndEvent } from 'svelte-dnd-action';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { name, groupName, clock } from './words';
	import { updateLocked } from './offline';
	import { poolFor, encodeWorkout, normalizeFilter, type Workout, type Step } from './workout';
	import {
		Library,
		circuit,
		row,
		reuse,
		defaultWork,
		prescription,
		type Circuit,
		type Row
	} from './trainer-draft';
	import QuickCounter from './QuickCounter.svelte';
	import LocalizedSelect from './LocalizedSelect.svelte';
	import BatchPicker from './BatchPicker.svelte';
	import CircuitSummary from './CircuitSummary.svelte';

	let { workout, qrCode }: { workout?: Workout; qrCode: Snippet<[string]> } = $props();
	const library = new Library();
	let session = $state(untrack(() => library.open(page.state.trainerDraft, workout)));
	let plan = $state<Circuit>(untrack(() => JSON.parse(session.entries[session.cursor]) as Circuit));
	let recent = $state.raw(library.recent);
	let failed = $state(library.failed);
	const previous = $derived(recent.filter((d) => d.id !== session.id && d.plan.rows.length));
	const definition = $derived(prescription(plan));
	const rules = $derived(plan.trainer.restrictions);
	const populated = $derived(plan.rows.some((r) => 'exercise' in r.step));
	const conflict = $derived(
		plan.rows.some((r) => 'exercise' in r.step && !poolFor(r.step, rules).length)
	);
	const encoded = $derived.by(() => {
		if (!populated || conflict) return;
		try {
			return encodeWorkout(definition);
		} catch {
			return;
		}
	});
	const path = $derived(resolve(`workouts/${encoded}/`));
	const link = $derived(new URL(path, page.url.href).href);
	function sync() {
		recent = library.recent;
		failed = library.failed;
	}
	function rememberDraft(preview = false) {
		const suffix =
			(page.params.workout ? `${page.params.workout}/` : '') + page.url.search + page.url.hash;
		return goto(resolve(`workouts/create/${suffix}`), {
			shallow: true,
			replace: !preview,
			persistState: true,
			state: { trainerDraft: session.id, trainerPreview: preview }
		});
	}
	function save() {
		const snapshot = $state.snapshot(session);
		library.save(snapshot);
		session.id = snapshot.id;
		session.edited = snapshot.edited;
		sync();
		if (page.state.trainerDraft !== session.id) void rememberDraft();
	}
	onMount(() => {
		if (!session.edited) save();
		else if (!page.state.trainerDraft) void rememberDraft();
	});
	function start(next: Circuit) {
		plan = next;
		session = { id: crypto.randomUUID(), edited: 0, entries: [JSON.stringify(next)], cursor: 0 };
		save();
		close();
	}
	function example() {
		const next = circuit();
		next.trainer.name = m.creator_desk();
		next.rows = (['march-in-place', 'squat', 'side-steps'] as const).map((exercise) =>
			row({ exercise, duration: 30, inherit: true })
		);
		plan = next;
		commit();
	}
	let gesture = false,
		merged = false;
	function begin() {
		gesture = true;
		merged = false;
	}
	function end() {
		gesture = false;
		merged = false;
	}
	function commit() {
		for (const { step } of plan.rows)
			if ('filter' in step || 'group' in step) {
				const first = poolFor(step, plan.trainer.restrictions)[0];
				if (first) step.exercise = first;
			}
		const next = JSON.stringify(plan);
		if (next === session.entries[session.cursor]) return;
		if (gesture && merged) session.entries[session.cursor] = next;
		else {
			session.entries = [
				...session.entries.slice(Math.max(0, session.cursor - 99), session.cursor + 1),
				next
			];
			session.cursor = session.entries.length - 1;
		}
		merged = gesture;
		save();
	}
	export function canUndo() {
		return session.cursor > 0;
	}
	export function canRedo() {
		return session.cursor + 1 < session.entries.length;
	}
	function restore(cursor: number) {
		end();
		session.cursor = cursor;
		plan = JSON.parse(session.entries[cursor]) as Circuit;
		save();
	}
	export function undo() {
		if (canUndo()) restore(session.cursor - 1);
	}
	export function redo() {
		if (canRedo()) restore(session.cursor + 1);
	}
	type Panel = 'target' | 'rest' | 'previous' | 'swap' | 'name';
	let rulesOpen = $state(false);
	let panel = $state<Panel>();
	let picker = $state(false);
	let index = $state(-1);
	let proposed = $state<Step>();
	let trigger: HTMLElement | null = null;
	const step = $derived(plan.rows[index]?.step);
	const preview = $derived(!!page.state.trainerPreview);
	function remember() {
		trigger = document.activeElement as HTMLElement;
	}
	function open(which: Panel, i = -1) {
		if (!panel && !picker) remember();
		index = i;
		panel = which;
	}
	function pick(i = -1) {
		remember();
		index = i;
		picker = true;
	}
	function close() {
		panel = undefined;
		picker = false;
		end();
		void tick().then(() => trigger?.focus({ preventScroll: true }));
	}
	function change() {
		commit();
		close();
	}
	function previewWorkout() {
		remember();
		commit();
		void rememberDraft(true);
	}
	async function test() {
		if (!encoded || $updateLocked) return;
		await rememberDraft();
		await goto(path, { state: { trainerTest: true } });
	}
	const fixedHold = (id: string) => id === 'plank' || id === 'squat-hold';
	function title(s: Step) {
		return 'rest' in s
			? m.setup_rest()
			: 'filter' in s
				? `${m.picker_custom_random()} (${poolFor(s, rules).length})`
				: 'group' in s && s.group
					? `${m.picker_random()} · ${groupName(s.group)}`
					: name(s.exercise);
	}
	function target(s: Step) {
		return 'reps' in s
			? m.rep_many({ n: s.reps })
			: 'hold' in s
				? m.creator_hold({ n: s.hold })
				: m.setup_s({ n: 'rest' in s ? s.rest : s.duration });
	}
	function accept(steps: Step[]) {
		if (index < 0) {
			for (const s of steps)
				plan.rows.push(
					row('duration' in s ? { ...s, duration: plan.trainer.work, inherit: true } : s)
				);
			change();
			return;
		}
		const replacement = steps[0];
		if (!step || !('exercise' in step) || !('exercise' in replacement)) return;
		const after = step.after === undefined ? {} : { after: step.after };
		if ('duration' in step) {
			plan.rows[index].step = {
				...replacement,
				...after,
				duration: step.duration,
				...(step.inherit ? { inherit: true } : {})
			};
			change();
			return;
		}
		if (
			!('filter' in replacement || 'group' in replacement) &&
			fixedHold(replacement.exercise) === 'hold' in step
		) {
			step.exercise = replacement.exercise;
			change();
			return;
		}
		proposed = { ...replacement, ...after, duration: plan.trainer.work, inherit: true };
		open('swap', index);
		picker = false;
	}
	function move(from: number, delta: number) {
		const [entry] = plan.rows.splice(from, 1);
		plan.rows.splice(from + delta, 0, entry);
		commit();
	}
	function shuffle() {
		const moves = plan.rows.filter((r) => 'exercise' in r.step);
		for (let i = moves.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[moves[i], moves[j]] = [moves[j], moves[i]];
		}
		let i = 0;
		plan.rows = plan.rows.map((r) => ('exercise' in r.step ? moves[i++] : r));
		commit();
	}
	function reorder(event: CustomEvent<DndEvent<Row>>) {
		plan.rows = event.detail.items;
		if (event.type === 'finalize') commit();
	}
	function setKind(kind: string) {
		if (!step || !('exercise' in step)) return;
		const base = {
			exercise: step.exercise,
			...(step.after === undefined ? {} : { after: step.after })
		};
		plan.rows[index].step =
			kind === 'duration'
				? { ...base, duration: plan.trainer.work, inherit: true }
				: kind === 'hold'
					? { ...base, hold: 30 }
					: { ...base, reps: 10 };
		commit();
	}
	const switches = [
		['standing', m.home_standing],
		['quiet', m.home_quiet],
		['easy', m.home_easy],
		['wall', m.home_wall_available],
		['chair', m.home_chair_available]
	] as const;
	const labels = {
		target: m.setup_target_label,
		rest: m.creator_after,
		previous: m.creator_previous,
		swap: m.setup_edit,
		name: m.creator_rename
	};
</script>

<svelte:window onpointerdowncapture={begin} onpointerup={end} onpointercancel={end} onblur={end} />
{#if failed}<p role="alert">{m.creator_storage()}</p>{/if}
{#snippet add()}
	<Button variant={populated ? 'outline' : 'default'} size="lg" onclick={() => pick()} data-add>
		<Plus data-icon="inline-start" />{m.creator_add()}
	</Button>
{/snippet}
{#snippet restrictions(icon: boolean)}
	<DropdownMenu.Root bind:open={rulesOpen}>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant={icon ? 'ghost' : 'link'}
					size={icon ? 'icon' : 'default'}
					aria-label={m.creator_rules()}
				>
					{#if icon}<Pencil />{:else}{m.creator_rules()}{/if}
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content
			align={icon ? 'end' : 'center'}
			class="w-[min(17rem,92vw)]"
			aria-label={m.creator_rules()}
		>
			<DropdownMenu.Group>
				{#each switches as [key, label], i (key)}
					{#if i === 3}<DropdownMenu.Separator />{/if}
					<DropdownMenu.CheckboxItem
						checked={rules?.[key] ?? (key === 'chair' || key === 'wall')}
						onCheckedChange={(v: boolean) => {
							plan.trainer.restrictions = normalizeFilter({
								wall: true,
								chair: true,
								...rules,
								[key]: v
							});
							commit();
						}}
					>
						{label()}
					</DropdownMenu.CheckboxItem>
				{/each}
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}
{#if !plan.rows.length}
	<section class="flex flex-col items-center gap-4 rounded-2xl border px-3 py-12 text-center">
		<h2 class="text-xl font-semibold">{m.creator_begin()}</h2>
		{@render add()}
		{#if previous.length}<Button
				variant="outline"
				class="h-auto whitespace-normal"
				onclick={() => open('previous')}
			>
				{m.creator_previous()}
			</Button>{/if}
		<Button variant="ghost" onclick={example}>{m.creator_example()}</Button>
		{@render restrictions(false)}
	</section>
{:else}
	<section class="grid min-w-0 gap-3">
		<Card.Root size="sm">
			<Card.Header class="flex items-center justify-between gap-1">
				<Card.Title class="min-w-0">
					<Button
						class="h-auto min-w-0 whitespace-normal"
						variant="ghost"
						onclick={() => open('name')}
					>
						<span class="text-xl font-semibold wrap-anywhere">
							{plan.trainer.name || m.setup_circuit()}
						</span><Pencil data-icon="inline-end" />
					</Button>
				</Card.Title>
				<Card.Action class="flex shrink-0" role="group" aria-label={m.setup_circuit()}>
					<Button
						class="rounded-r-none"
						variant="outline"
						size="icon"
						aria-label={m.creator_new()}
						title={m.creator_new()}
						onclick={() => start(circuit())}
					>
						<FilePlus2 />
					</Button>
					<Button
						data-testid="trainer-preview"
						variant="outline"
						size="icon"
						class="-ml-px rounded-none"
						aria-label={m.creator_preview()}
						title={m.creator_preview()}
						disabled={!encoded}
						onclick={previewWorkout}
					>
						<Play />
					</Button>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger disabled={!encoded}>
							{#snippet child({ props })}
								<Button
									{...props}
									size="icon"
									class="-ml-px rounded-l-none"
									aria-label={m.creator_share()}
									title={m.creator_share()}
								>
									<Share2 />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content
							align="end"
							class="w-[min(22rem,92vw)] p-2"
							aria-label={m.creator_share()}
						>
							{@render qrCode(link)}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</Card.Action>
			</Card.Header>
			{#if populated}
				<Card.Content>
					<CircuitSummary workout={definition} />
					{#if !conflict && !encoded}<p role="alert">{m.setup_too_long()}</p>{/if}
				</Card.Content>
			{/if}
		</Card.Root>
		<Card.Root size="sm" class="gap-2">
			<Card.Content class="grid min-w-0 gap-3">
				<Card.Root size="sm" class="gap-2 py-2 shadow-none">
					<Card.Header class="flex items-center justify-between gap-2">
						<Card.Title class="flex items-center gap-2">
							<SlidersHorizontal class="size-4" />{m.creator_rules()}
						</Card.Title>
						<Card.Action>{@render restrictions(true)}</Card.Action>
					</Card.Header>
					<Card.Content class="text-muted-foreground">
						{switches
							.filter(([key]) => rules?.[key] ?? (key === 'chair' || key === 'wall'))
							.map(([, label]) => label())
							.concat(
								rules && !rules.wall ? [m.batch_no_wall()] : [],
								rules && !rules.chair ? [m.batch_no_chair()] : []
							)
							.join(' · ')}
					</Card.Content>
				</Card.Root>
				<Collapsible.Root>
					<Collapsible.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								data-timing
								class="group h-auto w-full justify-start py-2 text-left whitespace-normal"
								variant="secondary"
							>
								<Timer data-icon="inline-start" /><span class="flex-1">
									{'rounds' in plan.repeat
										? plan.repeat.rounds === 1
											? m.creator_round()
											: m.dashboard_rounds({ n: plan.repeat.rounds })
										: clock(plan.repeat.duration)} · {m.creator_timing({
										work: plan.trainer.work,
										rest: plan.rest
									})}
								</span><ChevronDown data-icon="inline-end" class="group-aria-expanded:rotate-180" />
							</Button>
						{/snippet}
					</Collapsible.Trigger>
					<Collapsible.Content>
						<div class="grid min-w-0 gap-4 py-3">{@render timing()}</div>
					</Collapsible.Content>
				</Collapsible.Root>
			</Card.Content>
		</Card.Root>
		<Card.Root size="sm">
			<Card.Content class="px-2 sm:px-4">
				<div
					class="grid min-w-0 divide-y"
					use:dragHandleZone={{ items: plan.rows, flipDurationMs: 0 }}
					onconsider={reorder}
					onfinalize={reorder}
				>
					{#each plan.rows as r, i (r.id)}
						{@const s = r.step}
						<div
							data-row={r.id}
							class="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-1 px-1 py-2 sm:gap-3 sm:px-3"
						>
							<button
								use:dragHandle
								class="flex cursor-grab flex-col items-center text-xs text-muted-foreground"
								aria-label={m.setup_reorder_label({ n: i + 1 })}
							>
								<GripVertical class="size-4" />{String(i + 1).padStart(2, '0')}
							</button>
							<button
								class="min-h-11 text-left font-medium wrap-anywhere hover:underline"
								data-movement
								onclick={() => ('rest' in s ? open('target', i) : pick(i))}
							>
								{title(s)}
							</button>
							<Button
								variant="outline"
								data-target
								class="h-auto max-w-28 whitespace-normal"
								onclick={() => open('target', i)}
							>
								{target(s)}
							</Button>
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											size="icon"
											variant="ghost"
											aria-label={m.creator_actions({ n: i + 1 })}
										>
											<Ellipsis />
										</Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content
									align="end"
									class="w-max max-w-[90vw]"
									onCloseAutoFocus={(event: Event) => {
										if (panel === 'rest') event.preventDefault();
									}}
								>
									<DropdownMenu.Group>
										{#if 'exercise' in s}<DropdownMenu.Item
												onSelect={() => {
													open('rest', i);
													trigger = document.querySelector(
														`[data-row="${r.id}"] [aria-haspopup="menu"]`
													);
												}}
											>
												<Coffee />{m.creator_after()}
											</DropdownMenu.Item>{/if}
										<DropdownMenu.Item disabled={i === 0} onSelect={() => move(i, -1)}>
											<ArrowUp />{m.creator_up()}
										</DropdownMenu.Item>
										<DropdownMenu.Item
											disabled={i === plan.rows.length - 1}
											onSelect={() => move(i, 1)}
										>
											<ArrowDown />{m.creator_down()}
										</DropdownMenu.Item>
										<DropdownMenu.Item
											onSelect={() => {
												plan.rows.splice(i + 1, 0, row($state.snapshot(s)));
												commit();
											}}
										>
											<Copy />{m.creator_duplicate()}
										</DropdownMenu.Item>
									</DropdownMenu.Group>
									<DropdownMenu.Separator />
									<DropdownMenu.Group>
										<DropdownMenu.Item
											variant="destructive"
											onSelect={() => {
												plan.rows.splice(i, 1);
												commit();
											}}
										>
											<Trash2 />{m.planner_remove()}
										</DropdownMenu.Item>
									</DropdownMenu.Group>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
							{#if 'exercise' in s && s.after !== undefined && plan.rows[i + 1] && 'exercise' in plan.rows[i + 1].step}<button
									class="col-span-3 col-start-2 text-left text-sm text-muted-foreground"
									onclick={() => open('rest', i)}
								>
									{m.setup_rest()} · {m.setup_s({ n: s.after })}
								</button>{/if}
							{#if 'exercise' in s && !poolFor(s, rules).length}<button
									class="col-span-3 col-start-2 text-left text-sm text-destructive underline"
									onclick={() => (rulesOpen = true)}
								>
									{m.creator_conflict()}
								</button>{/if}
						</div>
					{/each}
				</div>
			</Card.Content>
			<Card.Footer class="flex-wrap gap-2">
				{@render add()}
				<Button
					variant="outline"
					size="lg"
					onclick={() => {
						plan.rows.push(row({ rest: 15 }));
						commit();
						open('target', plan.rows.length - 1);
					}}
				>
					<Coffee data-icon="inline-start" />{m.setup_add_rest()}
				</Button>
			</Card.Footer>
		</Card.Root>
	</section>
{/if}
{#if picker}<BatchPicker
		replace={step}
		restrictions={rules}
		onaccept={accept}
		oncancel={close}
	/>{/if}

{#snippet ruler(
	label: string,
	value: number,
	set: (n: number) => void,
	min = 1,
	max = 3600,
	presets = false
)}
	<QuickCounter
		{label}
		clock="time"
		{presets}
		earliest={min}
		max={Math.max(max, value)}
		bind:value={
			() => value,
			(n: number) => {
				set(n);
				commit();
			}
		}
	/>
{/snippet}
{#snippet fields()}
	<Field.Field>
		<Field.Label for="title">{m.creator_name()}</Field.Label><Input
			id="title"
			maxlength={80}
			value={plan.trainer.name}
			oninput={(e: Event & { currentTarget: HTMLInputElement }) => {
				plan.trainer.name = e.currentTarget.value;
				commit();
			}}
		/>
	</Field.Field>
	<Field.Field>
		<Field.Label for="message">{m.creator_message()}</Field.Label><Textarea
			id="message"
			maxlength={280}
			value={plan.trainer.message}
			oninput={(e: Event & { currentTarget: HTMLTextAreaElement }) => {
				plan.trainer.message = e.currentTarget.value;
				commit();
			}}
		/><Field.Description>{m.creator_public()}</Field.Description>
	</Field.Field>
{/snippet}
{#snippet timing()}
	<LocalizedSelect
		label={m.setup_repeat()}
		options={[
			{ value: 'rounds', label: m.setup_rounds() },
			{ value: 'duration', label: m.setup_time() }
		]}
		value={'rounds' in plan.repeat ? 'rounds' : 'duration'}
		onchange={(v) => {
			plan.repeat = v === 'rounds' ? { rounds: 1 } : { duration: 120 };
			commit();
		}}
	/>
	{#if 'rounds' in plan.repeat}<QuickCounter
			label={m.setup_rounds()}
			max={Number.MAX_SAFE_INTEGER}
			bind:value={
				() => ('rounds' in plan.repeat ? plan.repeat.rounds : 1),
				(rounds: number) => {
					plan.repeat = { rounds };
					commit();
				}
			}
		/>
	{:else}{@render ruler(
			m.setup_time(),
			plan.repeat.duration,
			(duration) => (plan.repeat = { duration }),
			1,
			3600,
			true
		)}{/if}
	{@render ruler(m.creator_work(), plan.trainer.work, (n) => defaultWork(plan, n))}
	{@render ruler(m.setup_auto(), plan.rest, (n) => (plan.rest = n), 0, 600)}
	{#if 'duration' in plan.repeat || plan.repeat.rounds > 1}{@render ruler(
			m.setup_round_rest(),
			plan.roundRest ?? plan.rest,
			(n) => (plan.roundRest = n),
			0,
			600
		)}{/if}
{/snippet}
<Dialog.Root
	open={!!panel || preview}
	onOpenChange={(v) => {
		if (!v) {
			if (preview) history.back();
			else close();
		}
	}}
>
	<Dialog.Content
		class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto p-4 sm:p-6"
		onCloseAutoFocus={(e: Event) => {
			e.preventDefault();
			trigger?.focus({ preventScroll: true });
		}}
	>
		<Dialog.Title class="pr-8">
			{preview ? m.creator_preview() : panel ? labels[panel]({ n: index + 1 }) : ''}
		</Dialog.Title>
		{#if preview}
			<Button variant="outline" onclick={() => history.back()}>{m.creator_back()}</Button>
			<CircuitSummary workout={definition} detailed />
			<Button data-testid="trainer-test" disabled={$updateLocked || !encoded} onclick={test}>
				<Play data-icon="inline-start" />{m.planner_test()}
			</Button>
		{:else if panel === 'target' && step}
			{#if 'exercise' in step && !('filter' in step || 'group' in step)}
				<LocalizedSelect
					label={m.setup_type_label({ n: index + 1 })}
					options={[
						{ value: 'duration', label: m.setup_interval() },
						fixedHold(step.exercise)
							? { value: 'hold', label: m.setup_hold() }
							: { value: 'reps', label: m.setup_reps() }
					]}
					value={'duration' in step ? 'duration' : 'hold' in step ? 'hold' : 'reps'}
					onchange={setKind}
				/>
			{/if}
			{#if 'reps' in step}<QuickCounter
					inline
					max={Math.max(3600, step.reps)}
					label={m.setup_reps()}
					bind:value={
						() => (step && 'reps' in step ? step.reps : 1),
						(v: number) => {
							if (step && 'reps' in step) step.reps = v;
							commit();
						}
					}
				/>
			{:else if 'duration' in step}
				{@render ruler(m.setup_interval(), step.duration, (n) => {
					if (step && 'duration' in step) {
						step.duration = n;
						delete step.inherit;
					}
				})}
				<Button
					variant="outline"
					onclick={() => {
						if (step && 'duration' in step) {
							if (step.inherit) delete step.inherit;
							else {
								step.inherit = true;
								step.duration = plan.trainer.work;
							}
							change();
						}
					}}
				>
					{step.inherit ? m.creator_pin() : m.creator_default()}
				</Button>
			{:else if 'hold' in step}{@render ruler(m.setup_hold(), step.hold, (n) => {
					if (step && 'hold' in step) step.hold = n;
				})}
			{:else}{@render ruler(m.setup_rest(), step.rest, (n) => {
					if (step && 'rest' in step) step.rest = n;
				})}{/if}
		{:else if panel === 'rest' && step && 'exercise' in step}
			{@render ruler(
				m.creator_after(),
				step.after ?? plan.rest,
				(n) => {
					if (step && 'exercise' in step) step.after = n;
				},
				0,
				600
			)}
			<Button
				variant="outline"
				onclick={() => {
					if (step && 'exercise' in step) delete step.after;
					change();
				}}
			>
				{m.creator_default()}
			</Button>
		{:else if panel === 'swap' && proposed}
			<p>{m.creator_change({ target: target(proposed) })}</p>
			<Button
				onclick={() => {
					if (proposed) plan.rows[index].step = proposed;
					change();
				}}
			>
				{m.home_apply()}
			</Button><Button variant="ghost" onclick={close}>{m.edit_cancel()}</Button>
		{:else if panel === 'previous'}
			{#each previous as d (d.id)}
				<div class="grid min-w-0 gap-2 border-b pb-3">
					<Button
						class="h-auto justify-start whitespace-normal"
						variant="secondary"
						onclick={() => start(reuse(d.plan))}
					>
						{d.plan.trainer.name || m.setup_circuit()} · {new Date(d.edited).toLocaleDateString()}
					</Button>
					<CircuitSummary workout={prescription(d.plan)} />
					<Input
						aria-label={m.creator_rename()}
						value={d.plan.trainer.name}
						maxlength={80}
						onchange={(e: Event & { currentTarget: HTMLInputElement }) => {
							library.rename(d, e.currentTarget.value);
							sync();
						}}
					/>
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" onclick={() => start(reuse(d.plan))}>
							{m.creator_duplicate()}
						</Button><Button
							variant="ghost"
							onclick={() => {
								library.remove(d);
								sync();
							}}
						>
							{m.planner_remove()}
						</Button>
					</div>
				</div>
			{/each}
		{:else if panel === 'name'}
			{@render fields()}
		{/if}
		{#if panel && ['name', 'target', 'rest'].includes(panel)}<Button onclick={close}>
				{m.setup_done()}
			</Button>{/if}
	</Dialog.Content>
</Dialog.Root>

<style>
	[data-row]:global(#dnd-action-dragged-el) {
		/* The drag library copies the source row's computed styles inline. */
		background: var(--card) !important;
		color: var(--card-foreground);
		border: 1px solid var(--border) !important;
		border-radius: var(--radius) !important;
		box-shadow: var(--shadow-lg, 0 10px 24px rgb(0 0 0 / 20%));
	}
</style>
