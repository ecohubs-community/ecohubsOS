/**
 * The ledger: the only place ECO and XP change.
 *
 * Every change is one `ledger_entries` row plus the matching update to
 * `user.eco` / `user.xp`, in one synchronous better-sqlite3 transaction, so the
 * cached totals can never drift from the rows. (The Offcoin importer is the one
 * other writer; it rebuilds the cache from sums when it is done.)
 *
 * Idempotency lives in the database. A row's source is the event that caused
 * it — the grant row, the watch row, the exit's membership event — and the
 * unique index on (kind, source_type, source_id, user_id) turns a repeated event
 * into a no-op that returns the existing row. So a retried request, a second
 * tab or a re-run sweep cannot pay twice, whatever the calling code does.
 *
 * Each writer has two forms:
 *
 * - `creditTx(tx, …)` and friends run inside the caller's transaction, for
 *   writes that must land together with the caller's own row (a grant, a
 *   watch claim, a boost). Promotion is the caller's job afterwards — see
 *   {@link promoteAfterCredit}.
 * - `credit(…)` and friends open their own transaction and start promotion
 *   once it has committed.
 *
 * Bad amounts are programmer errors and throw `RangeError`.
 */

import { db } from '$lib/server/db';
import { ledgerEntries, user as userTable, type LedgerKind } from '$lib/server/db/schema';
import { and, eq, gte, sql } from 'drizzle-orm';
import { getLevel, toBalances, type Balances } from '$lib/utils/balances.utils';
import { promoteIfEligible, type PromotionOutcome } from '$lib/server/promotion';

/** A synchronous Drizzle transaction on the app database. */
export type LedgerTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type LedgerEntry = typeof ledgerEntries.$inferSelect;

/** The event that caused a change. Never just the thing it was about. */
export interface LedgerSource {
	type: string;
	id: string;
}

export interface LedgerInput {
	eco?: number;
	xp?: number;
	kind: LedgerKind;
	source: LedgerSource;
	actorId?: string | null;
	reason?: string | null;
	/** When it happened. Defaults to now. */
	at?: Date;
}

export interface Totals {
	eco: number;
	xp: number;
}

export interface LedgerResult {
	entry: LedgerEntry;
	/** True when the source had already been applied; nothing changed. */
	duplicate: boolean;
	before: Totals;
	after: Totals;
}

export interface CreditResult extends LedgerResult {
	/** Started after commit when the credit added XP; null otherwise. */
	promotion: Promise<PromotionOutcome> | null;
}

/** A spend that the balance does not cover. Rolls back the caller's transaction. */
export class InsufficientBalanceError extends Error {
	constructor(
		readonly userId: string,
		readonly needed: number,
		readonly available: number
	) {
		super(`Not enough ECO: needs ${needed}, has ${available}`);
		this.name = 'InsufficientBalanceError';
	}

	/** For the person who tried to give more than they have. */
	get memberMessage(): string {
		return `You have ${this.available} ECO, so you can't give ${this.needed}.`;
	}
}

function amount(value: number | undefined, label: string): number {
	const n = value ?? 0;
	if (!Number.isSafeInteger(n) || n < 0) {
		throw new RangeError(`${label} must be a non-negative whole number, got ${value}`);
	}
	return n;
}

function readTotals(tx: LedgerTx, userId: string): Totals {
	const row = tx
		.select({ eco: userTable.eco, xp: userTable.xp })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.get();
	if (!row) throw new Error(`Ledger: no user ${userId}`);
	return row;
}

/**
 * Insert the row unless its source was already applied. Returns the existing
 * row on a conflict, so callers can tell a duplicate from a fresh write.
 */
function insertEntry(
	tx: LedgerTx,
	userId: string,
	input: LedgerInput,
	eco: number,
	xp: number
): { entry: LedgerEntry; duplicate: boolean } {
	const [inserted] = tx
		.insert(ledgerEntries)
		.values({
			userId,
			eco,
			xp,
			kind: input.kind,
			sourceType: input.source.type,
			sourceId: input.source.id,
			actorId: input.actorId ?? null,
			reason: input.reason ?? null,
			createdAt: input.at ?? new Date()
		})
		.onConflictDoNothing()
		.returning()
		.all();
	if (inserted) return { entry: inserted, duplicate: false };

	const existing = tx
		.select()
		.from(ledgerEntries)
		.where(
			and(
				eq(ledgerEntries.kind, input.kind),
				eq(ledgerEntries.sourceType, input.source.type),
				eq(ledgerEntries.sourceId, input.source.id),
				eq(ledgerEntries.userId, userId)
			)
		)
		.get();
	// Unreachable unless the index is missing: a conflict means the row exists.
	if (!existing) throw new Error('Ledger: conflict without an existing row');
	return { entry: existing, duplicate: true };
}

/** Apply a signed change to the cached totals. Throws for an unknown user. */
function applyTotals(tx: LedgerTx, userId: string, eco: number, xp: number): Totals {
	const after = tx
		.update(userTable)
		.set({
			eco: sql`${userTable.eco} + ${eco}`,
			xp: sql`${userTable.xp} + ${xp}`,
			updatedAt: new Date()
		})
		.where(eq(userTable.id, userId))
		.returning({ eco: userTable.eco, xp: userTable.xp })
		.get();
	if (!after) throw new Error(`Ledger: no user ${userId}`);
	return after;
}

/**
 * Add ECO and/or XP. Both amounts are non-negative and at least one positive.
 * Runs inside the caller's transaction; call {@link promoteAfterCredit} once
 * that has committed.
 */
export function creditTx(tx: LedgerTx, userId: string, input: LedgerInput): LedgerResult {
	const eco = amount(input.eco, 'eco');
	const xp = amount(input.xp, 'xp');
	if (eco === 0 && xp === 0) throw new RangeError('A credit must add ECO or XP');

	const before = readTotals(tx, userId);
	const { entry, duplicate } = insertEntry(tx, userId, input, eco, xp);
	if (duplicate) return { entry, duplicate, before, after: before };
	return { entry, duplicate, before, after: applyTotals(tx, userId, eco, xp) };
}

/**
 * Take ECO and/or XP for a penalty or correction. Never goes below zero: takes
 * at most what the member has, and the row records what was actually taken.
 * A debit against an empty balance still writes its (zero) row, so the same
 * event cannot be applied again later.
 */
export function debitTx(tx: LedgerTx, userId: string, input: LedgerInput): LedgerResult {
	const eco = amount(input.eco, 'eco');
	const xp = amount(input.xp, 'xp');

	const before = readTotals(tx, userId);
	const takeEco = Math.min(eco, Math.max(before.eco, 0));
	const takeXp = Math.min(xp, Math.max(before.xp, 0));
	const { entry, duplicate } = insertEntry(tx, userId, input, -takeEco, -takeXp);
	if (duplicate) return { entry, duplicate, before, after: before };
	return { entry, duplicate, before, after: applyTotals(tx, userId, -takeEco, -takeXp) };
}

/**
 * Spend ECO the member chose to give (a boost, thanks). Refuses — by throwing
 * {@link InsufficientBalanceError}, which rolls back the caller's transaction
 * with its own row — when the balance does not cover it. The take is a
 * conditional UPDATE, so two spends at once can never exceed the balance.
 * Spending never touches XP.
 */
export function spendTx(
	tx: LedgerTx,
	userId: string,
	input: Omit<LedgerInput, 'xp'>
): LedgerResult {
	const eco = amount(input.eco, 'eco');
	if (eco === 0) throw new RangeError('A spend must take some ECO');

	const before = readTotals(tx, userId);
	const { entry, duplicate } = insertEntry(tx, userId, input, -eco, 0);
	if (duplicate) return { entry, duplicate, before, after: before };

	const after = tx
		.update(userTable)
		.set({ eco: sql`${userTable.eco} - ${eco}`, updatedAt: new Date() })
		.where(and(eq(userTable.id, userId), gte(userTable.eco, eco)))
		.returning({ eco: userTable.eco, xp: userTable.xp })
		.get();
	if (!after) throw new InsufficientBalanceError(userId, eco, before.eco);
	return { entry, duplicate, before, after };
}

/** Bring ECO and XP to zero with one `adjustment` row (a membership ending). */
export function zeroBalancesTx(
	tx: LedgerTx,
	userId: string,
	input: Omit<LedgerInput, 'eco' | 'xp' | 'kind'>
): LedgerResult {
	const current = readTotals(tx, userId);
	return debitTx(tx, userId, {
		...input,
		kind: 'adjustment',
		eco: Math.max(current.eco, 0),
		xp: Math.max(current.xp, 0)
	});
}

/**
 * Start promotion for a credit that has committed. Only a fresh credit that
 * added XP can move a level, so everything else returns null without a read.
 */
export function promoteAfterCredit(result: LedgerResult): Promise<PromotionOutcome> | null {
	if (result.duplicate || result.entry.xp <= 0) return null;
	return promoteIfEligible(result.entry.userId);
}

/** {@link creditTx} in its own transaction, with promotion after commit. */
export function credit(userId: string, input: LedgerInput): CreditResult {
	const result = db.transaction((tx) => creditTx(tx, userId, input));
	return { ...result, promotion: promoteAfterCredit(result) };
}

/** {@link debitTx} in its own transaction. */
export function debit(userId: string, input: LedgerInput): LedgerResult {
	return db.transaction((tx) => debitTx(tx, userId, input));
}

/** {@link spendTx} in its own transaction. */
export function spend(userId: string, input: Omit<LedgerInput, 'xp'>): LedgerResult {
	return db.transaction((tx) => spendTx(tx, userId, input));
}

/** {@link zeroBalancesTx} in its own transaction. */
export function zeroBalances(
	userId: string,
	input: Omit<LedgerInput, 'eco' | 'xp' | 'kind'>
): LedgerResult {
	return db.transaction((tx) => zeroBalancesTx(tx, userId, input));
}

/**
 * A member's ECO, XP, level and progress, for every display. Null for an
 * unknown user. Pages that already hold the user row use `toBalances` instead.
 */
export function balances(userId: string): Balances | null {
	const row = db
		.select({ eco: userTable.eco, xp: userTable.xp })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.get();
	return row ? toBalances(row) : null;
}

/** Whether a change from `before` to `after` crossed a level boundary. */
export function levelChange(before: Totals, after: Totals): { from: number; to: number } {
	return { from: getLevel(before.xp), to: getLevel(after.xp) };
}
