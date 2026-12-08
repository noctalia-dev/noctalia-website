<script lang="ts">
	import ReleasePage from '../../[tag]/+page.svelte';

	let { data } = $props();
</script>

<ReleasePage {data} />
