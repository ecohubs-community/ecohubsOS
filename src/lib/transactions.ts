/**
 * Words and types for the admin list of ECO and XP transactions. Isomorphic:
 * the page, its server load and the CSV download say the same thing.
 */

import type { LedgerKind } from '$lib/server/db/schema';

/** What each kind of ledger row is called, in the order the filter lists them. */
export const KIND_LABEL: Record<LedgerKind, string> = {
	task_reward: 'Task payment',
	task_penalty: 'Late task penalty',
	group_bonus: 'Bonus for finishing all steps',
	grant: 'Reward',
	video: 'Video reward',
	boost: 'Boost given',
	boost_payout: 'Boost received',
	boost_refund: 'Boost returned',
	thanks: 'Thanks',
	import: 'Imported from Offcoin',
	adjustment: 'Balance correction'
};

export const KINDS = Object.keys(KIND_LABEL) as LedgerKind[];

export function isKind(value: string): value is LedgerKind {
	return Object.hasOwn(KIND_LABEL, value);
}

/** What is applied. Days are `YYYY-MM-DD` in UTC, both included. */
export interface TransactionFilter {
	member: string | null;
	type: LedgerKind | null;
	from: string | null;
	to: string | null;
}

export interface TransactionRow {
	id: string;
	/** ISO timestamp. */
	at: string;
	member: { id: string; name: string; hasProfile: boolean };
	eco: number;
	xp: number;
	kind: LedgerKind;
	reason: string;
	/** The task the reason links to. */
	taskId: string | null;
	/** Who caused it, when that is recorded. */
	actor: string | null;
}

export interface TransactionTotals {
	count: number;
	eco: number;
	xp: number;
}

/** `?member=…&type=…&page=2`, or an empty string when nothing is set. */
export function filterQuery(filter: TransactionFilter, page = 1): string {
	const params = new URLSearchParams();
	for (const key of ['member', 'type', 'from', 'to'] as const) {
		const value = filter[key];
		if (value) params.set(key, value);
	}
	if (page > 1) params.set('page', String(page));
	const query = params.toString();
	return query ? `?${query}` : '';
}

export function isFiltered(filter: TransactionFilter): boolean {
	return filterQuery(filter) !== '';
}

/** "+1,200", "−10", "0". */
export function signed(amount: number): string {
	const digits = Math.abs(amount).toLocaleString('en-US');
	if (amount === 0) return digits;
	return amount > 0 ? `+${digits}` : `−${digits}`;
}

const DAY = new Intl.DateTimeFormat('en-US', {
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	timeZone: 'UTC'
});

/** "Dec 14, 2026". UTC, like every date the server and the browser both render. */
export function transactionDay(at: string): string {
	return DAY.format(new Date(at));
}

/** "18:02:05". */
export function transactionTime(at: string): string {
	return new Date(at).toISOString().slice(11, 19);
}
