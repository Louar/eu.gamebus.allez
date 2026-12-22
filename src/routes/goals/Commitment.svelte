<script lang="ts">
	import { tick } from 'svelte';
	import { evidence, guidance } from '#lib/commitment.js';
	import type { Goal } from '#lib/goals.js';
	import type { HistoryData } from '#lib/history.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { commitment, timeLabel } from './edit-labels.js';
	import { exercises, frequency } from './labels.js';

	let {
		draft,
		data,
		today,
		dates,
		recapSeconds,
		upward,
		apply
	}: {
		draft: Goal;
		data: HistoryData;
		today: string;
		dates: string;
		recapSeconds?: number;
		upward: boolean;
		apply: (value: Goal) => void;
	} = $props();
	const history = $derived(evidence(data, today));
	const advice = $derived(guidance(draft, data, today, recapSeconds, upward, history));
	const heading = $derived(`${commitment(draft)} · ${m[advice.label]()}`);
	const result = $derived(advice.met === undefined ? '' : m.commit_result({ n: advice.met }));
	const number = new Intl.NumberFormat(getLocale());
	function amount(value: number) {
		return draft.minimumDuration
			? timeLabel(Math.round(value))
			: exercises(value).replace(String(value), number.format(value));
	}
	const explanation = $derived.by(() => {
		const { met, starts, typical, anchor, suggestion, demanding } = advice;
		if (met !== undefined && met >= 3) return m.commit_fit();
		if (starts !== undefined && typical !== undefined)
			return (
				m.commit_pattern({
					frequency: frequency({ ...draft, minimumNrOfWorkouts: starts }).replace(
						String(starts),
						number.format(starts)
					),
					amount: amount(typical)
				}) + (suggestion ? '' : ` ${m.commit_tip()}`)
			);
		const target = commitment(draft, true);
		const check = demanding ? m.commit_demand({ target }) : m.commit_busy({ target });
		if (typical !== undefined) return `${m.commit_typical({ amount: amount(typical) })} ${check}`;
		if (anchor && recapSeconds) return m.commit_recap({ amount: amount(anchor) });
		return anchor ? `${m.commit_one({ amount: amount(anchor) })} ${check}` : check;
	});
	// Override only until the next draft change, including dates and unit.
	let action = $derived<{ draft: Goal; undo?: Goal }>({ draft });
	const button = $derived.by(() => {
		if (action.undo) return m.commit_undo();
		const goal = advice.suggestion;
		if (goal)
			return m.commit_try({
				target: `${goal.minimumNrOfWorkouts} × ${amount(goal.minimumDuration ?? goal.minimumNrOfExercises!)}`
			});
	});
	const id = $props.id();
	async function adjust() {
		const before = action;
		apply(before.undo ?? advice.suggestion!);
		await tick();
		if (!before.undo) action = { draft, undo: before.draft };
		await tick();
		document.getElementById(id)?.focus();
	}
	function announce(node: HTMLElement) {
		const text = [heading, explanation, result, button, dates].filter(Boolean).join(' ');
		const timer = setTimeout(() => (node.textContent = text), 450);
		return () => clearTimeout(timer);
	}
</script>

<div class="flex shrink-0 flex-col items-center gap-1 text-center text-sm">
	<span class="text-xs text-muted-foreground">
		{draft.minimumDuration ? m.commit_time() : m.commit_frequency()}
	</span>
	<strong class="tabular-nums">{heading}</strong>
	<p>{explanation}</p>
	{#if result}<p>{result}</p>{/if}
	{#if button}<Button
			{id}
			type="button"
			variant="outline"
			class="h-auto min-h-11 max-w-full whitespace-normal"
			onclick={adjust}
		>
			{button}
		</Button>{/if}
	<span class="text-muted-foreground">{dates}</span>
	<span class="sr-only" aria-live="polite" aria-atomic="true" {@attach announce}></span>
</div>
