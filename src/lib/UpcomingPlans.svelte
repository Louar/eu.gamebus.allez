<script lang="ts">
	import { page } from '$app/state';
	import { CalendarClock, ChevronRight } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { localDay } from './goals';
	import { pendingPlans, type Scheduled } from './planning';
	import ScheduledPlans from './ScheduledPlans.svelte';

	let { plans, now }: { plans: Scheduled[]; now: Date } = $props();
	const nl = getLocale() === 'nl';
	const pending = $derived(pendingPlans(plans, now));
	const today = $derived(localDay(now));
	const multiple = $derived(pending.length > 1);
	const linked = $derived(
		page.url.hash === '#scheduled' || page.url.searchParams.get('tab') === 'scheduled'
	);
	let open = $derived(multiple && linked);
</script>

{#if pending.length}
	<section
		id="scheduled"
		aria-label={nl ? 'Geplande trainingen' : 'Upcoming workouts'}
		{@attach (element: HTMLElement) => {
			if (linked && !multiple) element.scrollIntoView({ block: 'nearest' });
		}}
	>
		{#if multiple}
			<Dialog.Root bind:open>
				<Dialog.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="outline" class="h-auto min-h-11 w-full whitespace-normal">
							<CalendarClock data-icon="inline-start" />
							{pending.length}
							{nl ? 'geplande trainingen' : 'upcoming workouts'}
							<ChevronRight data-icon="inline-end" class="ml-auto" />
						</Button>
					{/snippet}
				</Dialog.Trigger>
				<Dialog.Content
					class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-2xl p-0"
				>
					<Dialog.Header class="border-b py-4 pr-13 pl-5 text-left">
						<Dialog.Title>{nl ? 'Geplande trainingen' : 'Upcoming workouts'}</Dialog.Title>
					</Dialog.Header>
					<div class="flex flex-col gap-3 overflow-y-auto overscroll-contain p-3">
						<ScheduledPlans plans={pending} {today} {now} />
					</div>
				</Dialog.Content>
			</Dialog.Root>
		{:else}
			<ScheduledPlans plans={pending} {today} {now} />
		{/if}
	</section>
{/if}
