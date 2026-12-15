/**
 * Making sense of the rows imported from Offcoin. Pure.
 *
 * Offcoin kept only a short reason text. Puckstack wrote a task's id into it,
 * and sent many XP amounts with no reason at all, which Offcoin stored as
 * "API: addXp". The stored rows are history and never change; these rules only
 * say how to show them.
 */

import { xpFromEco } from '$lib/policy';

export const IMPORTED_ECO = 'offcoin_token_tx';
export const IMPORTED_XP = 'offcoin_xp_tx';

/** What Offcoin stored when no reason was sent with the XP. */
const NO_XP_REASON = 'API: addXp';

/** Shown when it is not certain which payment the XP belongs to. */
export const UNKNOWN_XP = 'Imported XP';

/** How far apart the ECO and the XP of one payment can be. */
export const MATCH_MS = 2_000;

// Every phrase Puckstack has put before a task id.
const TASK_REASON =
	/^(Task completed|Task completed \(dispute resolved\)|Released task|Abandoned task|Task taken over): (\S+)$/;
const PAYMENT_REASON =
	/^(Task completed|Task completed \(dispute resolved\)|Quest completed bonus): /;

/** The phrase and the Puckstack task id in an imported reason. */
export function importedTask(
	reason: string | null
): { phrase: string; puckstackId: string } | null {
	const match = reason?.match(TASK_REASON);
	return match ? { phrase: match[1], puckstackId: match[2] } : null;
}

export interface ImportedRow {
	id: string;
	userId: string;
	sourceType: string;
	eco: number;
	xp: number;
	reason: string | null;
	createdAt: Date;
}

/** XP that Offcoin stored without saying what it was for. */
export const isUnexplainedXp = (row: Pick<ImportedRow, 'sourceType' | 'reason'>) =>
	row.sourceType === IMPORTED_XP && row.reason === NO_XP_REASON;

/** A task payment or quest bonus: what an XP amount without a reason can belong to. */
const isPayment = (row: ImportedRow) =>
	row.sourceType === IMPORTED_ECO && row.eco > 0 && PAYMENT_REASON.test(row.reason ?? '');

function belongTogether(xp: ImportedRow, payment: ImportedRow): boolean {
	return (
		xp.userId === payment.userId &&
		xp.xp === xpFromEco(payment.eco) &&
		Math.abs(xp.createdAt.getTime() - payment.createdAt.getTime()) <= MATCH_MS
	);
}

/**
 * Which payment each XP row without a reason belongs to, by row id.
 *
 * A pair counts only when it is the only option on both sides: two equal
 * payments in one second, or one payment near two equal XP rows, could be
 * paired either way, and a wrong task is worse than none. `rows` must hold
 * everything within twice {@link MATCH_MS} of the rows being asked about, or a
 * second claim on a payment goes unseen.
 */
export function matchImportedXp<T extends ImportedRow>(rows: readonly T[]): Map<string, T> {
	const payments = rows.filter(isPayment);
	const unexplained = rows.filter(isUnexplainedXp);
	const matches = new Map<string, T>();
	for (const xp of unexplained) {
		const fits = payments.filter((p) => belongTogether(xp, p));
		if (fits.length !== 1) continue;
		const claims = unexplained.filter((other) => belongTogether(other, fits[0]));
		if (claims.length === 1) matches.set(xp.id, fits[0]);
	}
	return matches;
}
