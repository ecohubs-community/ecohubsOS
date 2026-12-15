/**
 * The admin list of ECO and XP transactions: filters, paging, totals, and
 * turning ledger rows into lines a person can read. Reads only.
 */

import { db } from '$lib/server/db';
import {
	ledgerEntries,
	rewardGrants,
	taskBoosts,
	taskEvents,
	tasks,
	thanks,
	user as userTable
} from '$lib/server/db/schema';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, lte, or, sum } from 'drizzle-orm';
import { isListed } from '$lib/contact';
import { FORMER_MEMBER } from '$lib/members';
import { shownName } from '$lib/server/directory';
import type { LedgerEntry } from '$lib/server/ledger';
import {
	isKind,
	type TransactionFilter,
	type TransactionRow,
	type TransactionTotals
} from '$lib/transactions';
import {
	IMPORTED_ECO,
	IMPORTED_XP,
	MATCH_MS,
	UNKNOWN_XP,
	importedTask,
	isUnexplainedXp,
	matchImportedXp
} from './imported';

export const PAGE_SIZE = 50;

/** Rows described at once, so no `IN` list outgrows SQLite's variable limit. */
const BATCH = 500;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

/** The day as given, or null when it isn't a real one ("2026-02-30"). */
function day(value: string | null): string | null {
	if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}

function hasTransactions(userId: string): boolean {
	return !!db
		.select({ id: ledgerEntries.id })
		.from(ledgerEntries)
		.where(eq(ledgerEntries.userId, userId))
		.limit(1)
		.get();
}

/**
 * The filter in a URL. What can't be used is left out, so the totals always
 * belong to what the controls on the page say.
 */
export function parseFilter(params: URLSearchParams): TransactionFilter {
	const member = params.get('member');
	const type = params.get('type');
	return {
		member: member && hasTransactions(member) ? member : null,
		type: type && isKind(type) ? type : null,
		from: day(params.get('from')),
		to: day(params.get('to'))
	};
}

function matching(filter: TransactionFilter) {
	return and(
		filter.member ? eq(ledgerEntries.userId, filter.member) : undefined,
		filter.type ? eq(ledgerEntries.kind, filter.type) : undefined,
		filter.from ? gte(ledgerEntries.createdAt, new Date(`${filter.from}T00:00:00Z`)) : undefined,
		filter.to
			? lt(ledgerEntries.createdAt, new Date(Date.parse(`${filter.to}T00:00:00Z`) + DAY_MS))
			: undefined
	);
}

/** Everyone with at least one transaction, for the filter. */
export function membersWithTransactions(): { id: string; name: string }[] {
	const people = db
		.select({
			id: userTable.id,
			name: userTable.name,
			displayName: userTable.displayName,
			email: userTable.email
		})
		.from(userTable)
		.where(
			inArray(userTable.id, db.selectDistinct({ id: ledgerEntries.userId }).from(ledgerEntries))
		)
		.all()
		.map((u) => ({ id: u.id, name: shownName(u), email: u.email }));

	const seen = new Map<string, number>();
	for (const p of people) seen.set(p.name, (seen.get(p.name) ?? 0) + 1);
	return people
		.map((p) => ({ id: p.id, name: seen.get(p.name)! > 1 ? `${p.name} (${p.email})` : p.name }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function totalsFor(filter: TransactionFilter): TransactionTotals {
	const row = db
		.select({ count: count(), eco: sum(ledgerEntries.eco), xp: sum(ledgerEntries.xp) })
		.from(ledgerEntries)
		.where(matching(filter))
		.get();
	return { count: row?.count ?? 0, eco: Number(row?.eco ?? 0), xp: Number(row?.xp ?? 0) };
}

/** Newest first. Whole seconds repeat, so the id makes the order total. */
function entries(filter: TransactionFilter) {
	return db
		.select()
		.from(ledgerEntries)
		.where(matching(filter))
		.orderBy(desc(ledgerEntries.createdAt), asc(ledgerEntries.userId), asc(ledgerEntries.id));
}

export interface TransactionPage {
	rows: TransactionRow[];
	totals: TransactionTotals;
	page: number;
	pages: number;
}

/** One page of the filter. `page` is whatever the URL says. */
export function listTransactions(filter: TransactionFilter, page: string | null): TransactionPage {
	const totals = totalsFor(filter);
	const pages = Math.max(1, Math.ceil(totals.count / PAGE_SIZE));
	const asked = /^\d+$/.test(page ?? '') ? Number(page) : 1;
	const current = Math.min(Math.max(asked, 1), pages);
	const rows = entries(filter)
		.limit(PAGE_SIZE)
		.offset((current - 1) * PAGE_SIZE)
		.all();
	return { rows: describeRows(rows), totals, page: current, pages };
}

/** Every row of the filter, for the download. */
export function allTransactions(filter: TransactionFilter): TransactionRow[] {
	const rows = entries(filter).all();
	const out: TransactionRow[] = [];
	for (let i = 0; i < rows.length; i += BATCH) out.push(...describeRows(rows.slice(i, i + BATCH)));
	return out;
}

// ---------------------------------------------------------------------------
// Making rows readable
// ---------------------------------------------------------------------------

const unique = (ids: Iterable<string | null | undefined>) => [
	...new Set([...ids].filter((id): id is string => !!id))
];

/** The imported rows around each XP row without a reason, on any page. */
function importedNearby(rows: LedgerEntry[]): LedgerEntry[] {
	const unexplained = rows.filter((r) => r.kind === 'import' && isUnexplainedXp(r));
	if (unexplained.length === 0) return [];
	const times = unexplained.map((r) => r.createdAt.getTime());
	// Twice the distance: once to reach a payment, once more to see who else claims it.
	return db
		.select()
		.from(ledgerEntries)
		.where(
			and(
				inArray(ledgerEntries.userId, unique(unexplained.map((r) => r.userId))),
				eq(ledgerEntries.kind, 'import'),
				gte(ledgerEntries.createdAt, new Date(Math.min(...times) - 2 * MATCH_MS)),
				lte(ledgerEntries.createdAt, new Date(Math.max(...times) + 2 * MATCH_MS))
			)
		)
		.all();
}

/** Grants by the Offcoin transaction id of their ECO and of their XP. */
function grantsFor(rows: LedgerEntry[]) {
	const ids = (type: string) =>
		unique(rows.filter((r) => r.kind === 'import' && r.sourceType === type).map((r) => r.sourceId));
	const eco = ids(IMPORTED_ECO);
	const xp = ids(IMPORTED_XP);
	const found = new Map<string, { actorId: string; reason: string }>();
	if (eco.length === 0 && xp.length === 0) return found;
	const grants = db
		.select({
			ecoTx: rewardGrants.offcoinEcoTxId,
			xpTx: rewardGrants.offcoinXpTxId,
			actorId: rewardGrants.actorUserId,
			reason: rewardGrants.reason
		})
		.from(rewardGrants)
		.where(or(inArray(rewardGrants.offcoinEcoTxId, eco), inArray(rewardGrants.offcoinXpTxId, xp)))
		.all();
	for (const g of grants) {
		if (g.ecoTx) found.set(`${IMPORTED_ECO}:${g.ecoTx}`, g);
		if (g.xpTx) found.set(`${IMPORTED_XP}:${g.xpTx}`, g);
	}
	return found;
}

/** The task behind each source that has one, as `type:id` → task id. */
function tasksBySource(rows: LedgerEntry[]): Map<string, string> {
	const ids = (type: string) =>
		unique(rows.filter((r) => r.sourceType === type).map((r) => r.sourceId));
	const found = new Map<string, string>();

	const events = ids('task_event');
	if (events.length > 0) {
		for (const e of db
			.select({ id: taskEvents.id, taskId: taskEvents.taskId })
			.from(taskEvents)
			.where(inArray(taskEvents.id, events))
			.all())
			found.set(`task_event:${e.id}`, e.taskId);
	}
	const boosts = ids('task_boost');
	if (boosts.length > 0) {
		for (const b of db
			.select({ id: taskBoosts.id, taskId: taskBoosts.taskId })
			.from(taskBoosts)
			.where(inArray(taskBoosts.id, boosts))
			.all())
			found.set(`task_boost:${b.id}`, b.taskId);
	}
	const notes = ids('thanks');
	if (notes.length > 0) {
		for (const t of db
			.select({ id: thanks.id, taskId: thanks.taskId })
			.from(thanks)
			.where(and(inArray(thanks.id, notes), isNotNull(thanks.taskId)))
			.all())
			found.set(`thanks:${t.id}`, t.taskId!);
	}
	// A task with steps has no page of its own; its first step stands for it.
	const groups = ids('task_group');
	if (groups.length > 0) {
		for (const t of db
			.select({ id: tasks.id, groupId: tasks.groupId })
			.from(tasks)
			.where(inArray(tasks.groupId, groups))
			.orderBy(desc(tasks.stepIndex))
			.all())
			found.set(`task_group:${t.groupId}`, t.id);
	}
	return found;
}

function tasksByPuckstackId(reasons: (string | null)[]) {
	const ids = unique(reasons.map((r) => importedTask(r)?.puckstackId));
	if (ids.length === 0) return new Map<string, { id: string; title: string }>();
	return new Map(
		db
			.select({ id: tasks.id, title: tasks.title, puckstackId: tasks.legacyPuckstackId })
			.from(tasks)
			.where(inArray(tasks.legacyPuckstackId, ids))
			.all()
			.map((t) => [t.puckstackId!, { id: t.id, title: t.title }])
	);
}

function peopleById(ids: string[]) {
	if (ids.length === 0) return new Map<string, { name: string; hasProfile: boolean }>();
	return new Map(
		db
			.select({
				id: userTable.id,
				name: userTable.name,
				displayName: userTable.displayName,
				membershipStatus: userTable.membershipStatus,
				onboardingCompletedAt: userTable.onboardingCompletedAt
			})
			.from(userTable)
			.where(inArray(userTable.id, ids))
			.all()
			.map((u) => [u.id, { name: shownName(u), hasProfile: isListed(u) }])
	);
}

/**
 * Ledger rows as lines to read. One query per table the rows point to, however
 * many rows there are. Nothing is written back.
 */
function describeRows(rows: LedgerEntry[]): TransactionRow[] {
	const paymentFor = matchImportedXp(importedNearby(rows));
	const grants = grantsFor(rows);
	const taskOf = tasksBySource(rows);
	const puckstackTasks = tasksByPuckstackId(
		rows.filter((r) => r.kind === 'import').map((r) => (paymentFor.get(r.id) ?? r).reason)
	);
	const people = peopleById(
		unique([
			...rows.flatMap((r) => [r.userId, r.actorId]),
			...[...grants.values()].map((g) => g.actorId)
		])
	);

	/** An imported reason, with the task's title in place of its Puckstack id. */
	function importedReason(reason: string | null): Pick<TransactionRow, 'reason' | 'taskId'> {
		const named = importedTask(reason);
		const task = named && puckstackTasks.get(named.puckstackId);
		if (task) return { reason: `${named.phrase}: ${task.title}`, taskId: task.id };
		return { reason: reason?.trim() || 'No reason recorded', taskId: null };
	}

	return rows.map((r) => {
		const source = `${r.sourceType}:${r.sourceId}`;
		const grant = r.kind === 'import' ? grants.get(source) : undefined;

		let told: Pick<TransactionRow, 'reason' | 'taskId'>;
		if (r.kind !== 'import') {
			told = {
				reason: r.reason?.trim() || 'No reason recorded',
				taskId: taskOf.get(source) ?? null
			};
		} else if (isUnexplainedXp(r)) {
			const payment = paymentFor.get(r.id);
			if (grant) told = { reason: grant.reason, taskId: null };
			else if (payment) told = importedReason(payment.reason);
			else told = { reason: UNKNOWN_XP, taskId: null };
		} else {
			told = importedReason(r.reason);
		}

		const actorId = r.actorId ?? grant?.actorId;
		const member = people.get(r.userId);
		return {
			id: r.id,
			at: r.createdAt.toISOString(),
			member: {
				id: r.userId,
				name: member?.name ?? FORMER_MEMBER,
				hasProfile: member?.hasProfile ?? false
			},
			eco: r.eco,
			xp: r.xp,
			kind: r.kind,
			...told,
			actor: (actorId && people.get(actorId)?.name) || null
		};
	});
}
