<script lang="ts">
	import Icon from '@iconify/svelte';
	import { resolve } from '$app/paths';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
	import {
		KINDS,
		KIND_LABEL,
		filterQuery,
		isFiltered,
		signed,
		transactionDay,
		transactionTime,
		type TransactionRow
	} from '$lib/transactions';

	let { data } = $props();

	// What is being picked. Falls back to what is applied whenever the page loads
	// new data, so the controls never claim a filter that isn't in force.
	let member = $derived(data.filter.member ?? '');
	let type = $derived<string>(data.filter.type ?? '');
	let from = $derived(data.filter.from ?? '');
	let to = $derived(data.filter.to ?? '');

	const filtered = $derived(isFiltered(data.filter));
	const countLabel = $derived(
		`${data.totals.count.toLocaleString('en-US')} ${data.totals.count === 1 ? 'transaction' : 'transactions'}`
	);

	function amountColor(amount: number): string {
		if (amount === 0) return 'text-stone-500';
		return amount > 0 ? 'text-ecohubs-dark' : 'text-rose-800';
	}
</script>

<svelte:head><title>Transactions · ecohubsOS</title></svelte:head>

{#snippet amount(value: number)}
	<span class={amountColor(value)}>{signed(value)}</span>
{/snippet}

{#snippet memberName(t: TransactionRow)}
	{#if t.member.hasProfile}
		<a
			href={resolve('/(app)/members/[id]', { id: t.member.id })}
			class="underline decoration-stone-300 underline-offset-[3px] hover:decoration-ecohubs-dark"
			>{t.member.name}</a
		>
	{:else}
		{t.member.name}
	{/if}
{/snippet}

{#snippet reason(t: TransactionRow)}
	{#if t.taskId}
		<a
			href={resolve('/(app)/tasks/[id]', { id: t.taskId })}
			class="text-ecohubs-dark underline decoration-ecohubs-dark/40 underline-offset-[3px] hover:decoration-ecohubs-dark"
			>{t.reason}</a
		>
	{:else}
		{t.reason}
	{/if}
{/snippet}

<PageHeader
	kicker="EcoHubs Organization · Admins"
	title="Transactions"
	intro="Every change to a member's ECO and XP, newest first. Nothing can be changed here. Dates and times are in UTC."
/>

<form
	method="GET"
	action={resolve('/org/transactions')}
	class="grid max-w-4xl grid-cols-2 gap-3 xl:grid-cols-[1fr_1fr_10rem_10rem]"
>
	<label
		class="col-span-2 flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-stone-700 sm:col-span-1"
	>
		Member
		<select name="member" bind:value={member} class="field truncate rounded-full pr-9">
			<option value="">Everyone</option>
			{#each data.members as m (m.id)}
				<option value={m.id}>{m.name}</option>
			{/each}
		</select>
	</label>
	<label
		class="col-span-2 flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-stone-700 sm:col-span-1"
	>
		Type
		<select name="type" bind:value={type} class="field truncate rounded-full pr-9">
			<option value="">All types</option>
			{#each KINDS as kind (kind)}
				<option value={kind}>{KIND_LABEL[kind]}</option>
			{/each}
		</select>
	</label>
	<label
		class="col-span-2 flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-stone-700 min-[360px]:col-span-1"
	>
		First day
		<input type="date" name="from" bind:value={from} class="field rounded-full" />
	</label>
	<label
		class="col-span-2 flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-stone-700 min-[360px]:col-span-1"
	>
		Last day
		<input type="date" name="to" bind:value={to} class="field rounded-full" />
	</label>
	<div class="col-span-full flex flex-wrap gap-2">
		<button type="submit" class="btn-primary min-h-11">Filter</button>
		{#if filtered && data.totals.count > 0}
			<a href={resolve('/org/transactions')} class="btn-secondary min-h-11">Clear</a>
		{/if}
	</div>
</form>

{#if data.totals.count === 0}
	<div class="card mt-7 px-6 py-10 text-center">
		{#if filtered}
			<p class="text-stone-600">No transactions match this filter.</p>
			<a href={resolve('/org/transactions')} class="btn-secondary mt-4">Clear the filter</a>
		{:else}
			<p class="text-stone-600">There are no transactions yet.</p>
		{/if}
	</div>
{:else}
	<div class="mt-7 mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
		<dl class="flex flex-wrap gap-x-8 gap-y-3">
			<div>
				<dt class="text-[13px] text-stone-600">{filtered ? 'Matching' : 'In total'}</dt>
				<dd class="font-serif text-xl font-medium">{countLabel}</dd>
			</div>
			<div>
				<dt class="text-[13px] text-stone-600">ECO added up</dt>
				<dd class="font-serif text-xl font-medium">{signed(data.totals.eco)} ECO</dd>
			</div>
			<div>
				<dt class="text-[13px] text-stone-600">XP added up</dt>
				<dd class="font-serif text-xl font-medium">{signed(data.totals.xp)} XP</dd>
			</div>
		</dl>
		<a
			href="{resolve('/api/admin/transactions/csv')}{filterQuery(data.filter)}"
			download
			data-sveltekit-reload
			class="btn-secondary"
		>
			<Icon icon="tabler:download" class="h-4 w-4" />
			Download CSV
		</a>
	</div>

	<!-- Wide screens: a table -->
	<div class="card hidden overflow-x-auto md:block">
		<table class="w-full min-w-[820px] border-collapse text-left text-sm">
			<thead>
				<tr
					class="border-b border-stone-200 bg-stone-50 font-mono text-[12px] tracking-wider text-stone-600 uppercase"
				>
					<th scope="col" class="px-5 py-3 font-medium">Date</th>
					<th scope="col" class="px-3 py-3 font-medium">Member</th>
					<th scope="col" class="px-3 py-3 text-right font-medium">ECO</th>
					<th scope="col" class="px-3 py-3 text-right font-medium">XP</th>
					<th scope="col" class="px-3 py-3 font-medium">Type</th>
					<th scope="col" class="px-3 py-3 font-medium">Reason</th>
					<th scope="col" class="px-5 py-3 font-medium">Caused by</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-stone-100">
				{#each data.rows as t (t.id)}
					<tr class="align-top hover:bg-stone-50">
						<td class="px-5 py-3 whitespace-nowrap text-stone-800">
							{transactionDay(t.at)}
							<span class="block font-mono text-[12px] text-stone-500">{transactionTime(t.at)}</span
							>
						</td>
						<td class="px-3 py-3 font-medium text-ecohubs-text">{@render memberName(t)}</td>
						<td class="px-3 py-3 text-right font-mono text-[13px] whitespace-nowrap"
							>{@render amount(t.eco)}</td
						>
						<td class="px-3 py-3 text-right font-mono text-[13px] whitespace-nowrap"
							>{@render amount(t.xp)}</td
						>
						<td class="px-3 py-3 text-stone-700">{KIND_LABEL[t.kind]}</td>
						<td class="max-w-sm px-3 py-3 [overflow-wrap:anywhere] text-stone-800"
							>{@render reason(t)}</td
						>
						<td class="px-5 py-3 text-stone-700">{t.actor ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<!-- Phones: a list of cards -->
	<ul class="space-y-3 md:hidden">
		{#each data.rows as t (t.id)}
			<li class="card flex flex-col gap-2 p-4 text-sm">
				<div class="flex items-start justify-between gap-3">
					<span class="min-w-0 text-[15px] font-semibold text-ecohubs-text"
						>{@render memberName(t)}</span
					>
					<span class="shrink-0 text-right font-mono text-[13px]">
						{#if t.eco !== 0 || t.xp === 0}
							<span class="block">{@render amount(t.eco)} ECO</span>
						{/if}
						{#if t.xp !== 0}
							<span class="block">{@render amount(t.xp)} XP</span>
						{/if}
					</span>
				</div>
				<p class="[overflow-wrap:anywhere] text-stone-800">{@render reason(t)}</p>
				<p class="text-[13px] text-stone-600">
					{KIND_LABEL[t.kind]}{t.actor ? ` · by ${t.actor}` : ''}
				</p>
				<p class="text-[13px] text-stone-500">
					{transactionDay(t.at)}, {transactionTime(t.at)}
				</p>
			</li>
		{/each}
	</ul>

	{#if data.pages > 1}
		<nav aria-label="Pages" class="mt-5 flex flex-wrap items-center justify-between gap-3">
			<p class="text-[13.5px] text-stone-600">Page {data.page} of {data.pages}</p>
			<div class="flex gap-2">
				{#if data.page > 1}
					<a
						href="{resolve('/org/transactions')}{filterQuery(data.filter, data.page - 1)}"
						class="btn-secondary min-h-11">Newer</a
					>
				{/if}
				{#if data.page < data.pages}
					<a
						href="{resolve('/org/transactions')}{filterQuery(data.filter, data.page + 1)}"
						class="btn-secondary min-h-11">Older</a
					>
				{/if}
			</div>
		</nav>
	{/if}
{/if}
