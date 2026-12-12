<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';

	interface LogEntry {
		level: number;
		time: number;
		pid: number;
		hostname: string;
		module?: string;
		msg: string;
		[key: string]: any;
	}

	let logs: LogEntry[] = $state([]);
	let isLoading = $state(true);
	let error = $state<string | null>(null);

	onMount(async () => {
		await fetchLogs();
	});

	async function fetchLogs() {
		isLoading = true;
		error = null;
		try {
			const res = await fetch('/api/admin/logs');
			if (!res.ok) {
				if (res.status === 403) throw new Error('Only admins can see the system logs.');
				throw new Error('Could not load the logs.');
			}
			const data = await res.json();
			logs = data.logs;
		} catch (e) {
			console.error(e);
			error = e instanceof Error ? e.message : 'Unknown error';
		} finally {
			isLoading = false;
		}
	}

	function getLevelLabel(level: number) {
		if (level >= 60) return 'FATAL';
		if (level >= 50) return 'ERROR';
		if (level >= 40) return 'WARN';
		if (level >= 30) return 'INFO';
		if (level >= 20) return 'DEBUG';
		return 'TRACE';
	}

	function getLevelColor(level: number) {
		if (level >= 50) return 'bg-rose-100 text-rose-800';
		if (level >= 40) return 'bg-amber-100 text-amber-900';
		if (level >= 30) return 'bg-emerald-100 text-ecohubs-dark';
		return 'bg-stone-200 text-stone-700';
	}

	const BASE_KEYS = ['level', 'time', 'pid', 'hostname', 'module', 'msg', 'v'];

	/** Whatever the entry carries beyond the standard pino fields. */
	function extraFields(log: LogEntry): string | null {
		const extra = Object.entries(log).filter(([k]) => !BASE_KEYS.includes(k));
		return extra.length > 0 ? JSON.stringify(Object.fromEntries(extra)) : null;
	}

	function formatDate(timestamp: number) {
		return new Date(timestamp).toLocaleString();
	}
</script>

{#if isLoading && logs.length === 0}
	<div class="flex items-center gap-2 py-10 text-stone-600">
		<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
		Loading logs...
	</div>
{:else if error}
	<div
		class="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
		role="alert"
	>
		<Icon icon="tabler:alert-triangle" class="h-5 w-5 shrink-0" />
		{error}
	</div>
{:else}
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<p class="font-mono text-[12px] tracking-wider text-stone-600 uppercase">
			{logs.length}
			{logs.length === 1 ? 'entry' : 'entries'}
		</p>
		<button type="button" onclick={fetchLogs} class="btn-secondary" disabled={isLoading}>
			<Icon icon="tabler:refresh" class="h-4 w-4 {isLoading ? 'animate-spin' : ''}" />
			Refresh
		</button>
	</div>

	{#if logs.length === 0}
		<div class="card px-6 py-10 text-center text-stone-600">No log entries.</div>
	{:else}
		<ol
			class="divide-y divide-stone-200/70 rounded-2xl border border-stone-200 bg-stone-50 font-mono text-[12.5px] leading-relaxed"
		>
			{#each logs as log, i (i)}
				{@const extra = extraFields(log)}
				<li
					class="grid gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-white sm:grid-cols-[11rem_4.5rem_8rem_minmax(0,1fr)]"
				>
					<span class="whitespace-nowrap text-stone-500">{formatDate(log.time)}</span>
					<span><span class="tag {getLevelColor(log.level)}">{getLevelLabel(log.level)}</span></span
					>
					<span class="truncate text-stone-600" title={log.module}>{log.module || '-'}</span>
					<span class="min-w-0 break-words text-ecohubs-text">
						{log.msg}
						{#if extra}
							<span class="mt-1 block text-[11.5px] break-all text-stone-500">{extra}</span>
						{/if}
					</span>
				</li>
			{/each}
		</ol>
	{/if}
{/if}
