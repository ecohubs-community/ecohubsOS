<script lang="ts">
	let { role, label }: { role: string; label: string } = $props();
</script>

<span
	class={[
		'tag self-start',
		role === 'steward' || role === 'admin'
			? 'bg-ecohubs-dark text-white'
			: role === 'trial'
				? 'bg-amber-100 text-amber-900'
				: 'bg-emerald-100 text-ecohubs-dark'
	]}>{label}</span
>
