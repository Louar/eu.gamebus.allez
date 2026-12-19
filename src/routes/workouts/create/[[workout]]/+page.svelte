<script lang="ts">
	import PlannerPage from '#lib/PlannerPage.svelte';
	import { page } from '$app/state';
</script>

{#key page.params.workout}<PlannerPage editor />{/key}
