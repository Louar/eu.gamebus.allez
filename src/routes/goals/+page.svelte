<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { cn } from '#lib/utils.js';
	import { page } from '$app/state';
	import { liveQuery } from 'dexie';
	import {
		Dumbbell,
		FlaskConical,
		LayoutDashboard,
		ChartNoAxesColumn,
		History as HistoryIcon,
		ShieldCheck,
		ChevronDown,
		Plus,
		Pencil,
		SlidersHorizontal,
		X
	} from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { history, recording, setRecording, removePlan, type HistoryData } from '#lib/history.js';
	import { localDay, validMoment, type Goal } from '#lib/goals.js';
	import { progressIndex, type Slot } from '#lib/progress.js';
	import ProgressView from './ProgressView.svelte';
	import { prepareLaunch } from '#lib/goal-launch.js';
	import {
		full,
		range,
		date,
		frequency,
		requirement,
		form,
		duration,
		exercises,
		reason
	} from './labels';
	import GoalHero from './GoalHero.svelte';
	import Calendar from './Calendar.svelte';
	import History from './History.svelte';
	import Planner from './Planner.svelte';
	import Sessions from './Sessions.svelte';
	import Compare from './Compare.svelte';
	import GoalEditor from './GoalEditor.svelte';

	import { simulateHistory } from '#lib/goal-preview.js';
	let real = $state.raw<HistoryData>();
	let preview = $state(false);
	let simulated = $state.raw<HistoryData['workouts']>([]);
	function switchPreview() {
		simulated = [];
		preview = !preview;
		filter = '';
		pinnedStart = '';
		reviewing = '';
	}
	let enabled = $state(false),
		failed = $state(false),
		now = $state(new Date());
	const today = $derived(localDay(now));
	const sample = $derived(preview ? simulateHistory(today) : undefined);
	const data = $derived(
		sample ? { ...sample, workouts: [...simulated, ...sample.workouts] } : real
	);
	const tabs = [
		{ key: 'overview', label: m.progress_overview, icon: LayoutDashboard },
		{ key: 'progress', label: m.progress_tab, icon: ChartNoAxesColumn },
		{ key: 'history', label: m.progress_history, icon: HistoryIcon }
	] as const;
	const tab = $derived(
		data ? (tabs.find((t) => page.url.hash === `#${t.key}`)?.key ?? 'overview') : 'overview'
	);
	const index = $derived(data ? progressIndex(data, today) : undefined);
	const reports = $derived(index?.reports ?? []);
	let filter = $state(''),
		pinnedStart = $state('');
	let reviewing = $state('');
	const reviewSlot = $derived(index?.days.get(reviewing)?.slot);
	function review(slot: Slot) {
		reviewing = slot.row.start;
		show('review');
	}
	const active = $derived(reports.find((r) => r.rows[0]?.end >= today));
	const row = $derived(active?.rows[0]);
	const upcoming = $derived(data?.goals.filter((g) => g.start > today).reverse() ?? []);
	const next = $derived(upcoming[0]);
	const plan = $derived(
		data?.plan &&
			data.plan.goal === active?.goal.start &&
			data.plan.period === row?.start &&
			data.plan.day <= row.end &&
			validMoment(data.plan.day, data.plan.time, now, row.end)
			? data.plan
			: undefined
	);
	const canPlan = $derived(row && !row.met && validMoment(row.end, '23:59', now, row.end));
	let expired = $state(false);
	type View =
		| 'preview'
		| 'training'
		| 'settings'
		| 'editor'
		| 'compare'
		| 'schedule'
		| 'day'
		| 'review'
		| 'plan'
		| 'start';
	let view = $state<View>('settings'),
		open = $state(false),
		selected = $state('');
	let editing = $state.raw<Goal>();
	let preset = $state.raw<ReturnType<typeof prepareLaunch>>();
	let trigger: HTMLElement | null = null;
	let content = $state<HTMLElement | null>(null);
	function show(name: View) {
		if (!open)
			trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		view = preview && ['editor', 'settings', 'start', 'plan'].includes(name) ? 'preview' : name;
		open = true;
		void tick().then(() => {
			if (content) {
				content.querySelector('.goal-dialog')?.scrollTo(0, 0);
				content.focus({ preventScroll: true });
			}
		});
	}
	function close() {
		open = false;
	}
	function edit(goal?: Goal) {
		editing = goal;
		show('editor');
	}
	function planLater(day = '') {
		selected = day || plan?.day || '';
		show('plan');
	}
	function inspect(day: string) {
		if (!open) reviewing = '';
		if (row && day >= today && day <= row.end && canPlan && !index?.days.get(day)?.workouts.length)
			return planLater(day);
		selected = day;
		show('day');
	}
	async function toggle(value: boolean) {
		try {
			await setRecording(value);
			failed = false;
		} catch {
			failed = true;
		}
		enabled = recording();
	}
	function simulateWorkout(hit: boolean) {
		if (!preview || !active || view !== 'training') return;
		const goal = active.goal;
		const duration = goal.minimumDuration
			? Math.max(30, goal.minimumDuration + (hit ? 120 : -120))
			: 900;
		const exercises = goal.minimumNrOfExercises
			? Math.max(0, goal.minimumNrOfExercises + (hit ? 1 : -2))
			: Math.max(1, Math.round(duration / 75));
		const end = new Date();
		const midnight = Date.parse(`${localDay(end)}T00:00`);
		const start = new Date(Math.max(midnight, +end - duration * 1000));
		simulated = [
			{
				id: -1 - simulated.length,
				workoutTemplateId: 0,
				status: 'completed',
				start,
				end,
				duration,
				exercises,
				quality: Math.max(86, goal.minimumQuality ?? 0),
				activeExerciseTime: duration - Math.max(0, exercises - 1) * 15
			},
			...simulated
		];
		selected = localDay(start);
		reviewing = '';
		show('day');
	}
	function start() {
		if (preview) return show('training');
		if (!active) return;
		preset = prepareLaunch(active.goal);
		enabled = recording();
		if (!preset || preset.adjusted || !enabled) show('start');
		else preset.launch();
	}
	onMount(() => {
		document.documentElement.lang = getLocale();
		function refresh() {
			now = new Date();
			enabled = recording();
			if (preview) return;
			if (data?.plan && !plan) {
				expired = data.plan.period === row?.start && !row.met;
				void removePlan(data.plan).catch(() => (failed = true));
			} else if (plan || !canPlan) expired = false;
		}
		refresh();
		const sub = liveQuery(history).subscribe({
			next: (value) => {
				real = value;
				refresh();
			},
			error: () => (failed = true)
		});
		const timer = setInterval(refresh, 15000);
		window.addEventListener('focus', refresh);
		window.addEventListener('storage', refresh);
		return () => {
			sub.unsubscribe();
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
			window.removeEventListener('storage', refresh);
		};
	});
</script>

<svelte:head><title>{m.goals()} · {m.brand()}</title></svelte:head>
<div class="dashboard">
	<header>
		<nav class="wrap flex items-center gap-2 sm:gap-4">
			<a aria-label={m.brand()} href={resolve('/')}>
				<svg class="size-8 rounded-lg" viewBox="0 0 40 40" aria-hidden="true">
					<rect width="40" height="40" fill="var(--flame)" /><path
						d="M7 29 18 10h7L14 29zm12 0 8-14 6 14h-7l-1-4-2 4z"
						fill="var(--charcoal)"
					/>
				</svg>
			</a>
			<a
				href={resolve('/')}
				class="flex items-center gap-2 border-l pl-3 text-sm font-medium text-muted-foreground max-[560px]:hidden"
			>
				<Dumbbell class="size-4 max-[365px]:hidden" />{m.planner_home()}
			</a>
			<Button
				variant="outline"
				size="sm"
				class="ml-auto"
				aria-pressed={preview}
				onclick={switchPreview}
			>
				<FlaskConical data-icon="inline-start" />{preview
					? m.preview_exit()
					: m.preview_two_years()}
			</Button>
			<Button
				variant="ghost"
				class="px-2"
				aria-label={enabled ? m.dash_saving() : m.dash_off()}
				onclick={() => show('settings')}
			>
				<ShieldCheck data-icon="inline-start" /><span class="max-[700px]:hidden">
					{enabled ? m.dash_saving() : m.dash_off()}
				</span><ChevronDown class="max-[380px]:hidden" data-icon="inline-end" />
			</Button>
		</nav>
	</header>
	<main class="wrap">
		<div class="flex flex-wrap items-center gap-3 pt-6 pb-5 sm:pt-8 sm:pb-6">
			<h1 tabindex="-1">{m.goals()}</h1>
			<nav class="views" aria-label={m.goals()}>
				{#each tabs as item (item.key)}
					<!-- These fragments select views, not scroll destinations. -->
					<span hidden id={item.key}></span>
					<a
						href={resolve(`goals/#${item.key}`)}
						data-sveltekit-noscroll
						aria-current={tab === item.key ? 'page' : undefined}
					>
						<item.icon class="size-4 max-[850px]:hidden" />{item.label()}
					</a>
				{/each}
			</nav>
			<Button
				variant="outline"
				class="ml-auto h-11 rounded-xl"
				disabled={!data}
				onclick={() => edit()}
			>
				<Plus data-icon="inline-start" />{m.goal_new()}
			</Button>
		</div>
		{#if failed}<Alert.Root variant="destructive" class="mb-4">
				<Alert.Title>{m.goal_storage_error()}</Alert.Title>
			</Alert.Root>{/if}
		{#if data}
			{#if preview}<Alert.Root class="mb-4">
					<Alert.Description class="flex flex-row flex-wrap items-center justify-between gap-2">
						{m.preview_note({ years: `${now.getFullYear() - 1}–${now.getFullYear()}` })}
						{#if active}<Button size="sm" onclick={start}>
								<FlaskConical data-icon="inline-start" />{m.preview_train()}
							</Button>{/if}
					</Alert.Description>
				</Alert.Root>
			{:else if !enabled}<Alert.Root class="mb-4" style="background:var(--tint);color:var(--ember)">
					<Alert.Description class="flex flex-row flex-wrap items-center justify-between gap-1">
						{m.dash_warning()}<Button variant="link" size="sm" onclick={() => show('settings')}>
							{m.dash_settings()}
						</Button>
					</Alert.Description>
				</Alert.Root>{/if}
			{#key preview}
				{#if tab === 'history'}
					<History {reports} {today} {data} {inspect} />
				{:else if tab === 'progress' && index}
					<ProgressView {index} {plan} {inspect} {review} bind:filter bind:pinnedStart />
				{:else}
					{#if active && row}
						<GoalHero
							goal={active.goal}
							{row}
							{plan}
							{start}
							planLater={() => planLater()}
							review={() => {
								reviewing = row.start;
								show('review');
							}}
						/>
						{#if expired && canPlan}<Button variant="link" onclick={() => planLater()}>
								{m.dash_expired()}
							</Button>{/if}
					{/if}
					{#if !active}
						<Card.Root class="rounded-[19px]">
							<Card.Header>
								<Card.Title><h2>{m.dash_empty()}</h2></Card.Title><Card.Description>
									{m.goal_hint()}
								</Card.Description>
							</Card.Header><Card.Footer>
								<Button onclick={() => edit()}>{m.goal_new()}</Button>
							</Card.Footer>
						</Card.Root>
					{/if}
					<div class="pair">
						{#if index}{#key today + row?.start}<Calendar
									history={index}
									{today}
									{plan}
									{inspect}
								/>{/key}{/if}
						<Card.Root class="min-w-0 gap-4 rounded-[19px] px-4 py-5 sm:px-6">
							<Card.Header class="flex items-center justify-between px-0">
								<Card.Title><h2>{m.dash_next()}</h2></Card.Title><Button
									variant="ghost"
									size="icon"
									aria-label={next ? m.dash_edit() : m.goal_new()}
									onclick={() => edit(next)}
								>
									{#if next}<Pencil />{:else}<Plus />{/if}
								</Button>
							</Card.Header>
							{#if next}
								<Card.Content class="flex flex-1 items-center gap-4 px-0">
									<div class="leaf" aria-hidden="true">
										<b>{date(next.start, { month: 'short' })}</b>{Number(next.start.slice(-2))}
									</div>
									<div>
										<p class="text-sm text-muted-foreground">{range(next.start, next.end)}</p>
										<h3 class="my-1 text-[1.06rem] font-semibold tracking-tight">
											{frequency(next)}
										</h3>
										<p class="text-sm text-muted-foreground">{requirement(next)} · {form(next)}</p>
									</div>
								</Card.Content>
								<Card.Footer class="flex-wrap justify-between border-t px-0 pt-2">
									<Button variant="link" class="px-0" onclick={() => show('compare')}>
										<SlidersHorizontal data-icon="inline-start" />{m.dash_changes()}
									</Button>{#if upcoming.length > 1}<Button
											variant="link"
											onclick={() => show('schedule')}
										>
											{m.dash_more({ n: upcoming.length - 1 })}
										</Button>{/if}
								</Card.Footer>
							{:else}<Card.Content class="px-0">{m.dash_next_empty()}</Card.Content>{/if}
						</Card.Root>
					</div>
				{/if}
			{/key}
		{/if}
	</main>
</div>

<Dialog.Root bind:open>
	<Dialog.Content
		bind:ref={content}
		tabindex={-1}
		showCloseButton={false}
		class={cn(
			'gap-0 overflow-hidden rounded-2xl p-0 motion-reduce:animate-none sm:max-w-lg',
			view === 'editor' && 'sm:max-w-xl'
		)}
		onCloseAutoFocus={(event: Event) => {
			event.preventDefault();
			(trigger?.isConnected ? trigger : document.querySelector('h1'))?.focus({
				preventScroll: true
			});
		}}
	>
		<div
			class="goal-dialog flex max-h-[min(92dvh,92vh)] min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5"
		>
			{#if data}
				{#if view === 'training' && preview && active}
					<Dialog.Header>
						<Dialog.Title>{m.preview_train()}</Dialog.Title><Dialog.Description>
							{requirement(active.goal)} · {form(active.goal)}
						</Dialog.Description>
					</Dialog.Header>
					<p>{m.preview_choose()}</p>
					<Dialog.Footer>
						<Button variant="outline" onclick={() => simulateWorkout(false)}>
							{m.goal_miss()}
						</Button><Button onclick={() => simulateWorkout(true)}>{m.preview_hit()}</Button>
					</Dialog.Footer>
				{:else if view === 'preview'}
					<Dialog.Header><Dialog.Title>{m.preview_two_years()}</Dialog.Title></Dialog.Header>
					<Dialog.Description>
						{m.preview_note({ years: `${now.getFullYear() - 1}–${now.getFullYear()}` })}
					</Dialog.Description>
					<Dialog.Footer>
						<Button
							onclick={() => {
								close();
								switchPreview();
							}}
						>
							{m.preview_exit()}
						</Button>
					</Dialog.Footer>
				{:else if view === 'settings'}
					<Dialog.Header><Dialog.Title>{m.dash_settings()}</Dialog.Title></Dialog.Header>
					<label
						class="flex cursor-pointer items-center justify-between gap-2 font-semibold"
						for="record"
					>
						{m.goal_record()}<Checkbox id="record" checked={enabled} onCheckedChange={toggle} />
					</label>
					<Dialog.Description>
						{m.goal_privacy()}
						{enabled ? '' : m.dash_warning()}
					</Dialog.Description>
				{:else if view === 'editor'}
					{#key editing?.start}<GoalEditor {data} {today} {editing} {close} />{/key}
				{:else if view === 'compare' && next}<Compare
						{data}
						{today}
						goal={next}
						current={active?.goal}
						edit={() => edit(next)}
					/>
				{:else if view === 'schedule'}<Dialog.Header>
						<Dialog.Title>{m.dash_scheduled()}</Dialog.Title>
					</Dialog.Header>
					{#each upcoming as g (g.start)}<Button
							class="h-auto justify-between whitespace-normal"
							variant="outline"
							onclick={() => edit(g)}
						>
							{range(g.start, g.end)} · {frequency(g)}<Pencil data-icon="inline-end" />
						</Button>{/each}
				{:else if view === 'plan' && active && row}
					{#if canPlan}<Planner
							goal={active.goal}
							{row}
							{plan}
							selected={selected || undefined}
							{now}
							{close}
						/>{:else}<Dialog.Title>{m.dash_invalid()}</Dialog.Title>{/if}
				{:else if view === 'start' && active}
					<Dialog.Header><Dialog.Title>{m.start_workout()}</Dialog.Title></Dialog.Header>
					{#if preset}
						<Dialog.Description>
							{requirement(active.goal)} · {form(active.goal)}
						</Dialog.Description>
						{#if preset.adjusted}<p>
								{m.dash_adjust({
									target: preset.duration ? duration(preset.duration) : exercises(preset.exercises)
								})}
							</p>{/if}
						{#if !enabled}<p>{m.dash_warning()}</p>
							<Dialog.Footer>
								<Button variant="outline" onclick={() => preset?.launch()}>
									{m.dash_keep()}
								</Button><Button
									onclick={async () => {
										await toggle(true);
										if (enabled && !failed) preset?.launch();
									}}
								>
									{m.dash_enable()}
								</Button>
							</Dialog.Footer>
						{:else}<Dialog.Footer>
								<Button onclick={() => preset?.launch()}>{m.start_workout()}</Button>
							</Dialog.Footer>{/if}
					{:else}<Dialog.Description>{m.dash_limit()}</Dialog.Description><Dialog.Footer>
							<Button href={resolve('/')}>
								{m.planner_home()}
							</Button>
						</Dialog.Footer>{/if}
				{:else if view === 'review' && reviewSlot}
					{@const period = reviewSlot.row}
					<Dialog.Header class="border-b pr-8 pb-4 text-left">
						<Dialog.Title>{m.dash_period()}</Dialog.Title><Dialog.Description>
							{range(period.start, period.end)} · {period.count}/{reviewSlot.goal
								.minimumNrOfWorkouts}
						</Dialog.Description>
					</Dialog.Header>
					<div>
						<Sessions
							workouts={period.entries.flatMap((e) => e.attempts.map((a) => a.workout))}
							goals={[reviewSlot.goal]}
							{inspect}
						/>
					</div>
					<Dialog.Footer class="items-center border-t pt-4">
						<p class="text-sm text-muted-foreground">{m.dash_rule()}</p>
					</Dialog.Footer>
				{:else if view === 'day'}
					{@const day = index?.days.get(selected)}
					{@const goal = day?.slot?.goal}
					<Dialog.Header><Dialog.Title>{full(selected)}</Dialog.Title></Dialog.Header>
					{#if !goal}<p>{m.progress_empty_day()}</p>{/if}
					{#if day && selected <= today && day.coverage !== 'known'}<p
							class="text-muted-foreground"
						>
							{day.coverage === 'disabled' ? m.progress_disabled() : m.progress_unknown()}
						</p>{/if}
					{#each day?.workouts ?? [] as w (w.id)}
						<section class="rounded-xl bg-muted p-4">
							<h3 class="mb-2 font-semibold">
								{w.start.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })} · {goal
									? reason(w, goal)
									: m.dash_empty()}
							</h3>
							<dl>
								<dt>{m.goal_minutes()}</dt>
								<dd>
									{duration(w.duration)}{goal?.minimumDuration
										? ` / ${duration(goal.minimumDuration)}`
										: ''}
								</dd>
								<dt>{m.goal_steps()}</dt>
								<dd>
									{w.exercises}{goal?.minimumNrOfExercises ? ` / ${goal.minimumNrOfExercises}` : ''}
								</dd>
								<dt>{m.form_quality()}</dt>
								<dd>
									{w.quality === undefined
										? m.dash_missing()
										: `${w.quality}%`}{goal?.minimumQuality !== undefined
										? ` / ${goal.minimumQuality}%`
										: ''}
								</dd>
							</dl>
						</section>
					{:else}<p>{m.dash_none()}</p>{/each}
					{#if goal}<Dialog.Description>{m.dash_rule()}</Dialog.Description>{/if}
					{#if reviewSlot || (canPlan && row && selected >= today && selected <= row.end)}
						<Dialog.Footer>
							{#if reviewSlot}<Button variant="outline" onclick={() => show('review')}>
									{m.progress_back()}
								</Button>{/if}
							{#if canPlan && row && selected >= today && selected <= row.end}<Button
									onclick={() => planLater(selected)}
								>
									{m.dash_plan()}
								</Button>{/if}
						</Dialog.Footer>{/if}
				{:else}<Dialog.Header>
						<Dialog.Title>{m.dash_empty()}</Dialog.Title>
					</Dialog.Header>{/if}
				{#if failed}<p role="alert">{m.goal_storage_error()}</p>{/if}
			{/if}
		</div>
		<Dialog.Close
			aria-label={m.dash_close()}
			class="absolute top-2 right-2 grid size-10 cursor-pointer place-items-center rounded-lg hover:bg-muted"
		>
			<X size={18} />
		</Dialog.Close>
	</Dialog.Content>
</Dialog.Root>

<style>
	:global(.goal-dialog) {
		isolation: isolate;
	}
	:global(.goal-dialog > *) {
		flex-shrink: 0;
	}
	:global(.goal-dialog > :last-child:not([data-slot='dialog-footer']):not(form)) {
		margin-bottom: 1.25rem;
	}
	:global(.goal-dialog [data-slot='dialog-header']),
	:global(.goal-dialog [data-slot='dialog-footer']) {
		position: sticky;
		z-index: 1;
		margin-inline: -1.25rem;
		padding: 1rem 1.25rem;
		background: color-mix(in srgb, var(--background) 86%, transparent);
		backdrop-filter: blur(10px);
	}
	:global(.goal-dialog [data-slot='dialog-header']) {
		top: 0;
		padding-right: 3.25rem;
		border-bottom: 1px solid var(--border);
		text-align: left;
	}
	:global(.goal-dialog [data-slot='dialog-footer']) {
		bottom: 0;
		border-top: 1px solid var(--border);
	}
	.dashboard {
		--charcoal: #1c2226;
		--flame: #ff763b;
		--glow: #ff9158;
		--ember: #ac3a0c;
		--tint: #fff2e8;
		--paper: #f7f8f6;
		min-height: 100dvh;
		background: var(--paper);
		color: var(--foreground);
		letter-spacing: -0.02em;
		padding-bottom: 40px;
	}
	:global(html:not(.dark)) .dashboard {
		--foreground: var(--charcoal);
		--muted-foreground: #65696f;
		--border: #e1e2e0;
		--muted: #f4f5f4;
	}
	:global(.dark) .dashboard {
		--paper: var(--background);
		--ember: #ffbb90;
		--tint: #432618;
	}
	.wrap {
		width: min(1060px, 100% - 32px);
		margin: auto;
	}
	header {
		background: var(--card);
		border-bottom: 1px solid var(--border);
	}
	header nav {
		min-height: 70px;
	}
	h1 {
		font-size: clamp(1.7rem, 4vw, 2.38rem);
		font-weight: 700;
		line-height: 1.15;
		letter-spacing: -0.057em;
	}
	.dashboard :global([data-slot='card-title'] h2) {
		font-size: 1.19rem;
		letter-spacing: -0.038em;
		font-weight: 650;
		line-height: 1.3;
	}
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1.68fr) minmax(0, 1fr);
		gap: 18px;
		margin: 18px 0;
	}
	.leaf {
		flex: none;
		width: 62px;
		border: 1px solid var(--border);
		border-radius: 13px;
		overflow: hidden;
		text-align: center;
		transform: rotate(-5deg);
		box-shadow:
			0 2px var(--card),
			0 3px var(--border),
			0 5px var(--card),
			0 6px var(--border),
			0 8px 11px #0e101012;
		font-size: 1.94rem;
		font-weight: 630;
		line-height: 46px;
	}
	.leaf b {
		display: block;
		color: var(--charcoal);
		background: linear-gradient(140deg, var(--glow), var(--flame));
		font-size: 0.78rem;
		line-height: 23px;
		text-transform: uppercase;
		letter-spacing: 0.045em;
	}
	.dashboard :global(:focus-visible) {
		outline: 3px solid var(--flame);
		outline-offset: 2px;
	}
	dl {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 8px;
	}
	dd {
		text-align: right;
		font-weight: 550;
	}
	@media (max-width: 810px) {
		.pair {
			grid-template-columns: minmax(0, 1fr);
		}
		header nav {
			min-height: 60px;
		}
	}
	@media (max-width: 500px) {
		.dashboard :global([data-slot='card-title'] h2) {
			font-size: 1.05rem;
		}
	}
	.views {
		display: flex;
		padding: 4px;
		gap: 2px;
		background: color-mix(in srgb, var(--border) 60%, var(--paper));
		border-radius: 12px;
		margin-left: 12px;
	}
	.views a {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		min-height: 36px;
		border-radius: 9px;
		padding: 0 12px;
		font-size: 0.9rem;
		font-weight: 550;
		color: var(--muted-foreground);
	}
	.views a[aria-current] {
		background: var(--card);
		color: var(--foreground);
		box-shadow: 0 1px 5px #17202014;
	}
	.views a:hover {
		color: var(--foreground);
	}
	@media (max-width: 750px) {
		.views {
			order: 3;
			flex: 1 0 100%;
			margin: 0;
		}
		.views a {
			flex: auto;
			padding: 0 3px;
			font-size: clamp(0.75rem, 3.55vw, 0.9rem);
		}
	}
</style>
