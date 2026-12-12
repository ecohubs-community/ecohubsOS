<script lang="ts">
	import Icon from '@iconify/svelte';
	import { authClient } from '$lib/auth-client';
	import StandaloneFrame from '$lib/components/StandaloneFrame.svelte';

	let loading = $state(false);
	let error = $state('');

	async function loginWithAuthentik() {
		loading = true;
		error = '';

		try {
			await authClient.signIn.oauth2({
				providerId: 'authentik',
				callbackURL: '/'
			});
		} catch (err) {
			console.error('Auth error:', err);
			error = err instanceof Error ? err.message : 'Authentication failed';
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Sign in — ecohubsOS</title>
	<meta name="description" content="Sign in to ecohubsOS, the members' space of EcoHubs." />
</svelte:head>

<StandaloneFrame>
	<div class="mx-auto flex max-w-md flex-col px-5 pt-12 pb-16 sm:pt-20">
		<div class="card p-7 sm:p-8">
			<p class="kicker">Members only</p>
			<h1 class="mt-3 font-serif text-[2rem] leading-tight font-medium tracking-tight">
				Sign in to ecohubsOS
			</h1>
			<p class="mt-3 text-[15px] leading-relaxed text-stone-600">
				Use your EcoHubs account. Signing in happens on Authentik, our login service, and brings you
				back here.
			</p>

			{#if error}
				<div
					role="alert"
					class="mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
				>
					<Icon icon="tabler:alert-circle" class="mt-0.5 h-4 w-4 shrink-0" />
					<span>{error}</span>
				</div>
			{/if}

			<button
				type="button"
				onclick={loginWithAuthentik}
				disabled={loading}
				class="btn-primary mt-6 w-full py-3 text-[15px]"
			>
				{#if loading}
					<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
					Taking you to Authentik…
				{:else}
					<Icon icon="tabler:login" class="h-5 w-5" />
					Sign in with Authentik
				{/if}
			</button>
		</div>

		<p class="mt-6 text-center text-sm text-stone-600">
			Not a member yet?
			<a
				href="https://ecohubs.community/join"
				target="_blank"
				rel="noopener noreferrer"
				class="link">Apply on ecohubs.community</a
			>
		</p>
	</div>
</StandaloneFrame>
