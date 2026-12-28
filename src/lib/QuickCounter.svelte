<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { clock as formatTime } from '#lib/words.js';
	import { duration, liveClock } from '#lib/duration.js';
	import { Minus, Plus } from '@lucide/svelte';
	import { onDestroy } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';

	let {
		label,
		inline = false,
		presets = false,
		value = $bindable(),
		clock = false,
		valueText,
		earliest = 0,
		max = 420
	}: {
		label: string;
		inline?: boolean;
		presets?: boolean;
		value: number;
		clock?: boolean | 'rest' | 'time' | 'goal';
		valueText?: string;
		earliest?: number;
		max?: number;
	} = $props();
	const id = $props.id();
	const min = $derived(clock === 'time' ? earliest : clock === 'rest' ? 0 : clock ? 30 : 1);
	const step = $derived(clock === 'goal' ? 30 : clock === true ? 5 : 1);
	const minuteRuler = $derived(clock === 'goal' || clock === 'time');
	const scale = $derived(minuteRuler ? 16 / step : clock ? 10 / step : 14);
	const labelInterval = $derived(
		clock === 'goal' ? 120 : clock === 'time' ? 5 : clock === 'rest' ? 10 : 60
	);
	const display = $derived(clock ? formatTime(value) : String(value).padStart(inline ? 1 : 2, '0'));
	const ticks = $derived.by(() => {
		if (!clock) return [];
		// Render only nearby minute marks for open-ended goal durations.
		const center = Math.round(value / step) * step;
		const first = minuteRuler ? Math.max(min, center - 24 * step) : min;
		const last = minuteRuler ? Math.min(max, center + 24 * step) : max;
		return Array.from({ length: (last - first) / step + 1 }, (_, i) => first + i * step);
	});
	let direction = $state(1);
	let position = $state<number | null>(null);
	let drag:
		| { id: number; start: number; origin: number; last: number; time: number; speed: number }
		| undefined;
	let timer: ReturnType<typeof setTimeout>;
	let repeated = false;

	function clamp(n: number) {
		return Math.max(min, Math.min(max, n));
	}
	function set(n: number) {
		const next = clamp(Math.round(n / step) * step);
		if (next === value) return;
		direction = Math.sign(next - value);
		value = next;
	}
	function stop() {
		clearTimeout(timer);
	}
	onDestroy(stop);
	function hold(event: PointerEvent, delta: number) {
		if (event.button !== 0 || !event.isPrimary) return;
		stop();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		repeated = false;
		const start = performance.now();
		function repeat() {
			repeated = true;
			set(value + delta);
			if (clamp(value + delta) !== value)
				timer = setTimeout(repeat, performance.now() - start > 900 ? 55 : 100);
		}
		timer = setTimeout(repeat, 380);
	}
	function coordinate(e: PointerEvent) {
		return clock ? e.clientX : e.clientY;
	}
	function begin(e: PointerEvent) {
		if (!e.isPrimary || e.button !== 0) return;
		const el = e.currentTarget as HTMLElement;
		el.setPointerCapture(e.pointerId);
		if (clock) el.focus({ preventScroll: true });
		const start = coordinate(e);
		drag = { id: e.pointerId, start, origin: value, last: start, time: e.timeStamp, speed: 0 };
		position = value;
	}
	function move(e: PointerEvent) {
		if (!drag || drag.id !== e.pointerId) return;
		const point = coordinate(e);
		drag.speed = (drag.last - point) / scale / Math.max(8, e.timeStamp - drag.time);
		drag.last = point;
		drag.time = e.timeStamp;
		position = clamp(drag.origin + (drag.start - point) / scale);
		set(position);
	}
	function end(e: PointerEvent) {
		if (!drag || drag.id !== e.pointerId) return;
		if (e.type === 'pointerup') {
			if (clock && Math.abs(drag.start - drag.last) < 3) {
				const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
				set(drag.origin + (e.clientX - rect.left - rect.width / 2) / scale);
			} else if (e.timeStamp - drag.time < 70 && !prefersReducedMotion.current) {
				const limit = clock ? 12 * step : 4;
				set((position ?? value) + Math.max(-limit, Math.min(limit, drag.speed * 85)));
			}
		}
		drag = undefined;
		position = null;
	}
	function key(e: KeyboardEvent) {
		const targets: Record<string, number> = {
			Home: min,
			End: max,
			ArrowUp: value + step,
			ArrowRight: value + step,
			ArrowDown: value - step,
			ArrowLeft: value - step,
			PageUp: value + 60,
			PageDown: value - 60
		};
		if (!Object.hasOwn(targets, e.key)) return;
		e.preventDefault();
		set(targets[e.key]);
	}
</script>

{#snippet button(delta: number)}
	<Button
		variant="secondary"
		size="icon"
		class="size-10 touch-manipulation rounded-xl shadow-xs motion-safe:active:scale-90 max-[375px]:w-8"
		aria-label={delta < 0 ? m.home_decrease({ label }) : m.home_increase({ label })}
		disabled={clamp(value + delta) === value}
		onpointerdown={(e: PointerEvent) => hold(e, delta)}
		onlostpointercapture={stop}
		onpointerup={stop}
		onpointercancel={stop}
		onblur={stop}
		onclick={(e: MouseEvent) => {
			if (!repeated || !e.detail) set(value + delta);
			repeated = false;
		}}
	>
		{#if delta < 0}<Minus />{:else}<Plus />{/if}
	</Button>
{/snippet}

{#snippet digits()}
	<span class="digits" aria-hidden="true">
		{#each display.split('') as char, i (display.length - i)}
			{@const place = display.length - i - 1}
			<span class:colon={char === ':'} class="window">
				{#key char}
					<span
						in:fly={{
							y: direction * 42,
							duration: prefersReducedMotion.current ? 0 : 220,
							delay: prefersReducedMotion.current ? 0 : place * 30
						}}
						out:fly={{ y: -direction * 42, duration: prefersReducedMotion.current ? 0 : 150 }}
					>
						{char}
					</span>
				{/key}
			</span>
		{/each}
	</span>
{/snippet}

<Field.Field
	class={cn(
		'min-w-0 items-center justify-center gap-2 rounded-[20px] bg-studio-paper px-2 py-5',
		clock && 'col-span-2 gap-0 px-4 py-4',
		inline && 'flex-none gap-0 bg-transparent p-0',
		inline && !clock && 'w-auto'
	)}
>
	<Field.Title {id} class={inline ? 'sr-only' : 'justify-center'}>
		<span class="text-muted-foreground">{label}</span>
	</Field.Title>
	<div class="control" class:clock class:inline>
		{#if clock}
			{#if !inline}
				{#if clock === 'time'}{@render digits()}
				{:else}<strong class="text-xl tabular-nums" aria-hidden="true">
						{duration(value)}
					</strong>{/if}
			{/if}
			<div
				role="slider"
				tabindex="0"
				aria-labelledby={id}
				aria-valuenow={value}
				aria-valuemin={min}
				aria-valuemax={max}
				aria-valuetext={valueText ?? (clock === 'time' ? display : duration(value))}
				class="ruler"
				class:dragging={position !== null}
				onpointerdown={begin}
				onpointermove={move}
				onpointerup={end}
				onlostpointercapture={end}
				onkeydown={key}
			>
				<div
					class="track"
					aria-hidden="true"
					style:transform={`translateX(${-scale * (position ?? value)}px)`}
				>
					{#each ticks as tick (tick)}
						<span
							style:left={`${tick * scale}px`}
							class:major={tick % labelInterval === 0 || tick === min}
							class:quarter={tick % (clock === 'rest' ? 5 : clock === 'goal' ? 60 : 15) === 0}
						>
							{#if tick % labelInterval === 0 || (tick === min && clock !== 'time')}<small>
									{clock === 'time' ? formatTime(tick) : liveClock(tick)}
								</small>{/if}
						</span>
					{/each}
				</div>
			</div>
		{:else}
			{@render button(-1)}
			<output
				class="number"
				aria-labelledby={id}
				onpointerdown={begin}
				onpointermove={move}
				onpointerup={end}
				onlostpointercapture={end}
			>
				<span class="sr-only">{value}</span>
				{@render digits()}
			</output>
			{@render button(1)}
		{/if}
	</div>
	{#if presets}
		<ToggleGroup.Root
			type="single"
			variant="outline"
			spacing={1}
			class="workout-modes mt-2 grid w-full grid-cols-3"
			aria-label={m.home_quick_choices()}
			bind:value={
				() => String(value),
				(v: string) => {
					if (v) value = Number(v);
				}
			}
		>
			{#each [30, 60, 90, 120, 300, 600].filter((n) => n >= min && n <= max) as time (time)}
				<ToggleGroup.Item class="h-11 min-w-0 bg-card px-0 whitespace-normal" value={String(time)}>
					{duration(time)}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	{/if}
</Field.Field>

<style>
	/*! Adapted from Bencho's Rolling Counter and Time Scrubber (MIT).
	 * Copyright (c) 2026 Lorenzo Cabra
	 * Permission is hereby granted, free of charge, to any person obtaining a copy
	 * of this software and associated documentation files (the "Software"), to deal
	 * in the Software without restriction, including without limitation the rights
	 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
	 * copies of the Software, and to permit persons to whom the Software is
	 * furnished to do so, subject to the following conditions:
	 * The above copyright notice and this permission notice shall be included in all
	 * copies or substantial portions of the Software.
	 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
	 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
	 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
	 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
	 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
	 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
	 * SOFTWARE.
	 */
	.control {
		--secondary: var(--card);
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 12px;
		user-select: none;
		-webkit-user-select: none;
	}
	.number {
		cursor: ns-resize;
		touch-action: none;
		flex: 1;
		max-width: 5rem;
	}
	.inline .number {
		flex: none;
		min-width: 3rem;
	}
	.inline .digits {
		font-size: 1.5rem;
	}
	.digits {
		display: flex;
		justify-content: center;
		font-size: clamp(26px, 8vw, 32px);
		font-weight: 500;
		line-height: 46px;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.03em;
		mask-image: linear-gradient(transparent, black 23%, black 77%, transparent);
	}
	.window {
		display: grid;
		width: 0.64em;
		height: 46px;
		text-align: center;
	}
	.window > span {
		grid-area: 1/1;
	}
	.colon {
		width: 0.3em;
	}
	.clock {
		width: 100%;
		max-width: 24rem;
		flex-direction: column;
		gap: 4px;
	}
	.ruler:focus-visible:not(.dragging) {
		outline: 2px solid var(--ring);
		outline-offset: -2px;
		border-radius: 8px;
	}
	.ruler {
		position: relative;
		width: 100%;
		height: 58px;
		overflow: hidden;
		cursor: grab;
		outline: none !important;
		-webkit-tap-highlight-color: transparent;
		touch-action: pan-y;
		mask-image: linear-gradient(90deg, transparent, black 22%, black 78%, transparent);
	}
	.dragging {
		cursor: grabbing;
	}
	.track {
		position: absolute;
		left: 50%;
		top: 8px;
		pointer-events: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.ruler:not(.dragging) .track {
			transition: transform 300ms cubic-bezier(0.18, 0.86, 0.27, 1.08);
		}
	}
	.track span {
		position: absolute;
		width: 2px;
		height: 10px;
		border-radius: 2px;
		background: currentColor;
		margin-left: -1px;
	}
	.track .quarter {
		height: 17px;
	}
	.track .major {
		height: 25px;
	}
	small {
		position: absolute;
		top: 30px;
		left: 50%;
		transform: translateX(-50%);
		color: var(--muted-foreground);
		font-size: 11px;
		font-variant-numeric: tabular-nums;
	}
	.ruler::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 2px;
		width: 3px;
		height: 32px;
		transform: translateX(-50%);
		background: var(--destructive);
		border-radius: 2px;
	}
	.ruler:focus::after {
		width: 5px;
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--destructive) 18%, transparent);
	}
</style>
