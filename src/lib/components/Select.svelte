<!--
	A designed single-choice select: the browser's own <select> can't show a
	description and a value beside each option.

	ARIA "select-only combobox": focus stays on the button and the highlighted
	option is tracked with aria-activedescendant, so keys work open or closed.
	Only Enter, Space, Alt+Up or a click choose; Escape and Tab close without
	changing anything, so arrowing past an option and tabbing away can't change
	what a task pays.
-->
<script lang="ts" module>
	export interface SelectOption<T extends string = string> {
		/** Must be unique within one select. */
		value: T;
		/** The option's name, e.g. "Medium". Type-ahead matches on it. */
		label: string;
		/** One line under the name, e.g. "One to four hours". */
		description?: string;
		/** Right-hand text, already formatted, e.g. "250 ECO · 375 XP". */
		detail?: string;
		/** Grayed out, skipped by the keys and not clickable. */
		disabled?: boolean;
	}

	const TYPEAHEAD_MS = 500;
</script>

<script lang="ts" generics="T extends string">
	let {
		options,
		value = $bindable(null),
		label,
		placeholder = 'Pick one',
		hint,
		error,
		name,
		compact = false,
		disabled = false,
		onchange
	}: {
		options: readonly SelectOption<T>[];
		value?: T | null;
		/** Visible label; also the accessible name of the button and the list. */
		label: string;
		placeholder?: string;
		hint?: string;
		/** Shown under the button, which turns red; announced with it. */
		error?: string;
		/** Adds a hidden input so a plain form post carries the value. */
		name?: string;
		/** Closed, show only the chosen option's name. */
		compact?: boolean;
		disabled?: boolean;
		/** Called when the member picks a different option. */
		onchange?: (value: T) => void;
	} = $props();

	const uid = $props.id();
	const buttonId = `${uid}-button`;
	const labelId = `${uid}-label`;
	const listId = `${uid}-list`;
	const hintId = `${uid}-hint`;
	const errorId = `${uid}-error`;
	const optionId = (i: number) => `${uid}-option-${i}`;

	// Opened by assignment; recomputes to closed whenever `disabled` changes, so
	// a form that disables the select mid-choice (e.g. while sending) closes it.
	let open = $derived.by(() => {
		void disabled;
		return false;
	});
	/** Highlighted option while open; -1 when none. */
	let active = $state(-1);

	// Type-ahead buffer. Not state: nothing renders from it.
	let typed = '';
	let typedAt = 0;

	const selectedIndex = $derived(options.findIndex((o) => o.value === value));
	const selected = $derived(selectedIndex >= 0 ? options[selectedIndex] : undefined);
	// Guarded so a list that changed while open never points at a missing option.
	const activeId = $derived(open && isEnabled(active) ? optionId(active) : undefined);
	const describedBy = $derived(
		[error ? errorId : '', hint ? hintId : ''].filter(Boolean).join(' ') || undefined
	);

	function isEnabled(i: number): boolean {
		return i >= 0 && i < options.length && !options[i].disabled;
	}

	/** Next enabled option from `from` in `dir`, or `from` itself at the end. */
	function step(from: number, dir: 1 | -1): number {
		for (let i = from + dir; i >= 0 && i < options.length; i += dir) {
			if (isEnabled(i)) return i;
		}
		return from;
	}

	const firstEnabled = () => step(-1, 1);
	const lastEnabled = () => step(options.length, -1);

	function openList(at?: number) {
		if (disabled || options.length === 0) return;
		open = true;
		active = at ?? (isEnabled(selectedIndex) ? selectedIndex : firstEnabled());
	}

	function close() {
		open = false;
		active = -1;
		typed = '';
	}

	function choose(i: number) {
		if (disabled || !isEnabled(i)) return;
		const next = options[i].value;
		close();
		document.getElementById(buttonId)?.focus();
		if (next !== value) {
			value = next;
			onchange?.(next);
		}
	}

	function isTyping(): boolean {
		return typed !== '' && Date.now() - typedAt <= TYPEAHEAD_MS;
	}

	function typeahead(char: string) {
		const now = Date.now();
		typed = now - typedAt > TYPEAHEAD_MS ? char : typed + char;
		typedAt = now;

		const query = typed.toLowerCase();
		// "eee" cycles through names starting with "e", as a native select does.
		const search = [...query].every((c) => c === query[0]) ? query[0] : query;
		const current = open ? active : selectedIndex;
		// One letter moves on from the current option; a longer search may stay on it.
		const start = current < 0 ? 0 : current + (search.length === 1 ? 1 : 0);

		for (let k = 0; k < options.length; k++) {
			const i = (start + k) % options.length;
			if (isEnabled(i) && options[i].label.toLowerCase().startsWith(search)) {
				if (open) active = i;
				else openList(i);
				return;
			}
		}
	}

	function onkeydown(e: KeyboardEvent) {
		const { key } = e;

		if (key === ' ' && isTyping()) {
			e.preventDefault();
			typeahead(' ');
			return;
		}

		if (!open) {
			switch (key) {
				case 'ArrowDown':
				case 'ArrowUp':
				case 'Enter':
				case ' ':
					e.preventDefault();
					openList();
					return;
				case 'Home':
					e.preventDefault();
					openList(firstEnabled());
					return;
				case 'End':
					e.preventDefault();
					openList(lastEnabled());
					return;
			}
		} else {
			switch (key) {
				case 'ArrowDown':
					e.preventDefault();
					if (!e.altKey) active = step(active, 1);
					return;
				case 'ArrowUp':
					e.preventDefault();
					if (e.altKey) choose(active);
					else active = step(active, -1);
					return;
				case 'Home':
					e.preventDefault();
					active = firstEnabled();
					return;
				case 'End':
					e.preventDefault();
					active = lastEnabled();
					return;
				case 'Enter':
				case ' ':
					e.preventDefault();
					choose(active);
					return;
				case 'Escape':
					// Don't let an enclosing window or dialog close as well.
					e.preventDefault();
					e.stopPropagation();
					close();
					return;
				case 'Tab':
					close();
					return;
			}
		}

		if (key.length === 1 && key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			typeahead(key);
		}
	}

	// A button fires click on Space keyup; keydown already handled it.
	function onkeyup(e: KeyboardEvent) {
		if (e.key === ' ') e.preventDefault();
	}

	/** Closes the list on a press anywhere outside the select. */
	function closeOnOutsidePress(wrapper: HTMLElement) {
		const onPointerDown = (e: PointerEvent) => {
			if (open && !wrapper.contains(e.target as Node)) close();
		};
		window.addEventListener('pointerdown', onPointerDown);
		return () => window.removeEventListener('pointerdown', onPointerDown);
	}

	// Safari doesn't focus a clicked button, so this alone wouldn't cover clicks.
	function onfocusout(e: FocusEvent & { currentTarget: HTMLElement }) {
		if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) close();
	}

	/** Keeps the highlighted option in view as the keys move through a long list. */
	function scrollWhenActive(i: number) {
		return (el: HTMLElement) => {
			if (open && i === active) el.scrollIntoView({ block: 'nearest' });
		};
	}
</script>

<div {@attach closeOnOutsidePress} {onfocusout}>
	<label id={labelId} for={buttonId} class="mb-1.5 block text-sm font-semibold text-ecohubs-text"
		>{label}</label
	>

	<div class="relative">
		<button
			id={buttonId}
			type="button"
			role="combobox"
			aria-haspopup="listbox"
			aria-expanded={open}
			aria-controls={listId}
			aria-labelledby={labelId}
			aria-describedby={describedBy}
			aria-invalid={error ? true : undefined}
			aria-activedescendant={activeId}
			{disabled}
			{onkeydown}
			{onkeyup}
			onclick={() => (open ? close() : openList())}
			class="flex min-h-13 w-full items-center gap-3 rounded-xl border bg-white px-3.5 py-2 text-left text-[15px] text-ecohubs-text transition-colors focus:outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50 {error
				? 'border-rose-700 ring-1 ring-rose-700 focus-visible:ring-rose-700/30'
				: `focus-visible:border-ecohubs-dark focus-visible:ring-ecohubs-primary/30 ${open ? 'border-ecohubs-dark' : 'border-stone-300 hover:border-stone-400'}`}"
		>
			<span class="min-w-0 flex-1">
				{#if selected}
					<strong class="font-semibold">{selected.label}</strong>
					{#if !compact && selected.description}
						<span class="text-stone-600">· {selected.description}</span>
					{/if}
				{:else}
					<span class="text-stone-600">{placeholder}</span>
				{/if}
			</span>
			{#if selected?.detail && !compact}
				<span class="font-mono text-[12.5px] whitespace-nowrap text-ecohubs-dark"
					>{selected.detail}</span
				>
			{/if}
			<svg
				class="h-4 w-4 shrink-0 text-stone-600 transition-transform {open ? 'rotate-180' : ''}"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg
			>
		</button>

		<!-- Always in the DOM so aria-controls points at something; hidden while closed.
		     mousedown is cancelled so a click on an option never takes focus off the button. -->
		<ul
			id={listId}
			role="listbox"
			aria-labelledby={labelId}
			hidden={!open}
			onmousedown={(e) => e.preventDefault()}
			class="absolute inset-x-0 top-[calc(100%+6px)] z-20 m-0 max-h-80 list-none overflow-y-auto rounded-2xl border border-stone-200 bg-white p-1.5 shadow-[0_18px_40px_-18px_rgba(28,25,23,0.25)]"
		>
			{#each options as option, i (option.value)}
				{@const isSelected = i === selectedIndex}
				<li
					id={optionId(i)}
					role="option"
					tabindex="-1"
					aria-selected={isSelected}
					aria-disabled={option.disabled ? true : undefined}
					onclick={() => choose(i)}
					{onkeydown}
					{@attach scrollWhenActive(i)}
					onpointermove={(e) => {
						// Only a pointer that really moved: a list scrolling under a still
						// pointer must not pull the keyboard highlight back to it.
						if ((e.movementX || e.movementY) && isEnabled(i)) active = i;
					}}
					class="flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 text-[15px] {isSelected
						? 'bg-ecohubs-ivory'
						: option.disabled
							? ''
							: 'hover:bg-stone-50'} {i === active
						? 'outline-2 -outline-offset-2 outline-ecohubs-primary'
						: ''} {option.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}"
				>
					<span class="min-w-0 flex-1">
						<span class="block font-semibold">{option.label}</span>
						{#if option.description}
							<span class="block text-[13.5px] text-stone-600">{option.description}</span>
						{/if}
					</span>
					{#if option.detail}
						<span class="font-mono text-[12.5px] whitespace-nowrap text-ecohubs-dark"
							>{option.detail}</span
						>
					{/if}
					<span class="w-[18px] shrink-0 text-ecohubs-dark" aria-hidden="true">
						{#if isSelected}
							<svg
								class="h-[18px] w-[18px]"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg
							>
						{/if}
					</span>
				</li>
			{/each}
		</ul>
	</div>

	{#if error}
		<p id={errorId} class="mt-1.5 text-[13.5px] text-rose-800">{error}</p>
	{/if}
	{#if hint}
		<p id={hintId} class="mt-1.5 text-[13px] text-ecohubs-muted">{hint}</p>
	{/if}

	{#if name}
		<input type="hidden" {name} value={selected?.value ?? ''} />
	{/if}
</div>
