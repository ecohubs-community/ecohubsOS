/**
 * One-time import of Offcoin's ECO and XP history into the local ledger.
 *
 * Run by `scripts/import-offcoin.ts` on cutover night, after Offcoin is frozen
 * and `drizzle/0007_ledger.sql` is applied, before the ledger PR merges. Plain
 * Node (type stripping) on raw better-sqlite3, so no SvelteKit aliases here.
 *
 * Everything happens in one transaction on the target. A dry run executes the
 * exact same steps and rolls them back, so its report is the real one.
 *
 * Sources (see the design, D4): each Offcoin transaction becomes one `import`
 * row sourced from its id; a balance the transactions do not explain becomes
 * one `adjustment` sourced from the Offcoin member; an exited member is
 * brought back to zero by one `adjustment` sourced from their user id. The
 * ledger's unique source index makes a second run add nothing.
 */
import type { Database } from 'better-sqlite3';
import { createResolver, type Resolution, type TargetUser } from './identity.ts';

export interface ImportOptions {
	offcoin: Database;
	target: Database;
	/** Offcoin tenant slug; ecohubsOS runs in the `ecohubs` tenant. */
	tenantSlug: string;
	/** Our Puckstack workspace id, for scoped aliases. */
	workspaceId: string;
	/** Puckstack database, for the email fallback. Optional. */
	puckstack?: Database;
	dryRun: boolean;
	/** Unix seconds for the rows the importer writes itself. */
	now?: number;
}

export interface Figures {
	eco: number;
	xp: number;
}

export interface MatchedMember {
	memberId: string;
	name: string;
	userId: string;
	email: string;
	via: 'puckstack_id' | 'email';
	offcoin: Figures;
	/** The user's balance after the import (cache, verified equal to the ledger). */
	ledger: Figures;
	exited: boolean;
}

export interface UnmatchedMember {
	memberId: string;
	name: string;
	puckstackUserId: string | null;
	reason: string;
	offcoin: Figures;
	/** Holds points, so it needs a manual match before cutover. */
	hasPoints: boolean;
}

export interface Correction extends Figures {
	memberId: string;
	userId: string;
}

export interface ExitedZeroed extends Figures {
	userId: string;
	email: string;
}

export interface MissingTxLink {
	table: 'reward_grants' | 'wayfinder_watches';
	rowId: string;
	txId: string;
}

export interface LinkedTenant {
	slug: string;
	mode: string | null;
	members: number;
	/** Members of the linked tenant itself who hold points (not imported). */
	membersWithPoints: number;
}

export interface HeldItem {
	memberId: string;
	userId: string | null;
	email: string | null;
	key: string;
	name: string;
	/** Unix seconds. */
	at: number;
}

export interface ImportReport {
	dryRun: boolean;
	tenant: { slug: string; id: string; linkedTo: string | null; mode: string | null };
	linkedTenants: LinkedTenant[];
	rows: { inserted: number; alreadyPresent: number };
	matched: MatchedMember[];
	unmatched: UnmatchedMember[];
	corrections: Correction[];
	exitedZeroed: ExitedZeroed[];
	missingTxLinks: MissingTxLink[];
	exports: { achievements: HeldItem[]; permissions: HeldItem[] };
	/** Anything here fails verification; the CLI exits non-zero. */
	problems: string[];
}

interface OffcoinMember {
	id: string;
	name: string;
	xp: number;
	token_balance: number;
}

interface OffcoinTx {
	id: string;
	member_id: string;
	amount: number;
	reason: string | null;
	created_at: number;
}

export const TOKEN_TX = 'offcoin_token_tx';
const XP_TX = 'offcoin_xp_tx';
const MEMBER_SOURCE = 'offcoin_member';
const EXITED_SOURCE = 'offcoin_import_exited';

export function importOffcoin(opts: ImportOptions): ImportReport {
	const { offcoin, target, tenantSlug, workspaceId, puckstack, dryRun } = opts;
	const now = opts.now ?? Math.floor(Date.now() / 1000);
	const problems: string[] = [];

	// --- 1. Tenant -----------------------------------------------------------
	const tenant = offcoin
		.prepare('SELECT id, slug, linked_to_tenant_id, link_balance_mode FROM tenants WHERE slug = ?')
		.get(tenantSlug) as
		| {
				id: string;
				slug: string;
				linked_to_tenant_id: string | null;
				link_balance_mode: string | null;
		  }
		| undefined;
	if (!tenant) throw new Error(`No Offcoin tenant with slug "${tenantSlug}"`);

	const linkedTenants = (
		offcoin
			.prepare(
				`SELECT t.slug, t.link_balance_mode AS mode, count(m.id) AS members,
				        coalesce(sum(m.xp != 0 OR m.token_balance != 0), 0) AS membersWithPoints
				 FROM tenants t LEFT JOIN members m ON m.tenant_id = t.id
				 WHERE t.linked_to_tenant_id = ? GROUP BY t.id ORDER BY t.slug`
			)
			.all(tenant.id) as LinkedTenant[]
	).map((t) => ({
		...t,
		members: Number(t.members),
		membersWithPoints: Number(t.membersWithPoints)
	}));

	// Independent-mode balances live in member_balances, outside the tenant's
	// own figures. Importing around them would silently drop points.
	const independent = offcoin
		.prepare(
			`SELECT count(*) AS n FROM member_balances mb
			 WHERE (mb.token_balance != 0 OR mb.xp != 0)
			   AND (mb.tenant_id = ?
			        OR mb.tenant_id IN (SELECT id FROM tenants WHERE linked_to_tenant_id = ?)
			        OR mb.member_id IN (SELECT id FROM members WHERE tenant_id = ?))`
		)
		.get(tenant.id, tenant.id, tenant.id) as { n: number };
	if (independent.n > 0) {
		problems.push(
			`${independent.n} independent-mode balance(s) in member_balances; the importer does not handle them`
		);
	}

	// --- 2. Resolve members --------------------------------------------------
	const members = offcoin
		.prepare('SELECT id, name, xp, token_balance FROM members WHERE tenant_id = ? ORDER BY id')
		.all(tenant.id) as OffcoinMember[];
	const aliasRows = offcoin
		.prepare(
			`SELECT a.member_id, a.alias FROM member_aliases a
			 JOIN members m ON m.id = a.member_id WHERE m.tenant_id = ?`
		)
		.all(tenant.id) as { member_id: string; alias: string }[];
	const aliases = new Map<string, string[]>();
	for (const a of aliasRows)
		aliases.set(a.member_id, [...(aliases.get(a.member_id) ?? []), a.alias]);

	const users = target
		.prepare('SELECT id, email, puckstack_user_id, membership_status FROM user')
		.all() as {
		id: string;
		email: string;
		puckstack_user_id: string | null;
		membership_status: string | null;
	}[];
	const userById = new Map(users.map((u) => [u.id, u]));
	const puckstackEmails = puckstack
		? new Map(
				(
					puckstack.prepare('SELECT id, email FROM users').all() as { id: string; email: string }[]
				).map((u) => [u.id, u.email])
			)
		: undefined;
	const resolver = createResolver({
		users: users.map<TargetUser>((u) => ({
			id: u.id,
			email: u.email,
			puckstackUserId: u.puckstack_user_id
		})),
		workspaceId,
		puckstackEmails
	});

	const resolved = members.map((m) => ({
		member: m,
		res: resolver.resolveAliases(aliases.get(m.id) ?? [])
	}));
	const byUser = new Map<string, string[]>();
	for (const { member, res } of resolved) {
		if (res.userId) byUser.set(res.userId, [...(byUser.get(res.userId) ?? []), member.id]);
	}
	const conflicted = new Set<string>();
	for (const [userId, memberIds] of byUser) {
		if (memberIds.length > 1) {
			problems.push(
				`Offcoin members ${memberIds.join(', ')} all resolve to user ${userId}; none imported`
			);
			for (const id of memberIds) conflicted.add(id);
		}
	}

	const unmatched: UnmatchedMember[] = [];
	const toImport: { member: OffcoinMember; res: Extract<Resolution, { userId: string }> }[] = [];
	for (const { member, res } of resolved) {
		const offcoinFigures = { eco: member.token_balance, xp: member.xp };
		if (res.userId === null) {
			unmatched.push({
				memberId: member.id,
				name: member.name,
				puckstackUserId: res.puckstackUserId,
				reason: res.reason,
				offcoin: offcoinFigures,
				hasPoints: member.token_balance !== 0 || member.xp !== 0
			});
		} else if (!conflicted.has(member.id)) {
			toImport.push({ member, res });
		}
	}

	// --- 3–6. Write, in one transaction --------------------------------------
	const tokenTx = offcoin.prepare(
		'SELECT id, member_id, amount, reason, created_at FROM token_transactions WHERE tenant_id = ? AND member_id = ? AND amount != 0 ORDER BY created_at, id'
	);
	const xpTx = offcoin.prepare(
		'SELECT id, member_id, amount, reason, created_at FROM xp_transactions WHERE tenant_id = ? AND member_id = ? AND amount != 0 ORDER BY created_at, id'
	);
	const insert = target.prepare(
		`INSERT INTO ledger_entries (id, user_id, eco, xp, kind, source_type, source_id, actor_id, reason, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
		 ON CONFLICT (kind, source_type, source_id, user_id) DO NOTHING`
	);
	const existing = target.prepare(
		'SELECT user_id, eco, xp FROM ledger_entries WHERE kind = ? AND source_type = ? AND source_id = ?'
	);
	const userSum = target.prepare(
		'SELECT coalesce(sum(eco), 0) AS eco, coalesce(sum(xp), 0) AS xp FROM ledger_entries WHERE user_id = ?'
	);

	const rows = { inserted: 0, alreadyPresent: 0 };
	const corrections: Correction[] = [];
	const exitedZeroed: ExitedZeroed[] = [];

	/** Write one row unless its source already has one; flag a source owned by someone else. */
	function write(
		userId: string,
		figures: Figures,
		kind: 'import' | 'adjustment',
		sourceType: string,
		sourceId: string,
		reason: string | null,
		at: number
	): boolean {
		const prior = existing.get(kind, sourceType, sourceId) as
			| { user_id: string; eco: number; xp: number }
			| undefined;
		if (prior) {
			if (prior.user_id !== userId) {
				problems.push(
					`${sourceType} ${sourceId} is already in the ledger for another user (${prior.user_id})`
				);
			}
			rows.alreadyPresent++;
			return false;
		}
		insert.run(
			crypto.randomUUID(),
			userId,
			figures.eco,
			figures.xp,
			kind,
			sourceType,
			sourceId,
			reason,
			at
		);
		rows.inserted++;
		return true;
	}

	target.exec('BEGIN IMMEDIATE');
	try {
		for (const { member, res } of toImport) {
			const tokens = tokenTx.all(tenant.id, member.id) as OffcoinTx[];
			const xps = xpTx.all(tenant.id, member.id) as OffcoinTx[];
			for (const t of tokens)
				write(
					res.userId,
					{ eco: t.amount, xp: 0 },
					'import',
					TOKEN_TX,
					t.id,
					t.reason,
					t.created_at
				);
			for (const t of xps)
				write(res.userId, { eco: 0, xp: t.amount }, 'import', XP_TX, t.id, t.reason, t.created_at);

			// --- 4. Corrections: Offcoin's balance is the truth -------------
			const imported = {
				eco: tokens.reduce((s, t) => s + t.amount, 0),
				xp: xps.reduce((s, t) => s + t.amount, 0)
			};
			const prior = existing.get('adjustment', MEMBER_SOURCE, member.id) as
				| (Figures & { user_id: string })
				| undefined;
			const diff = {
				eco: member.token_balance - imported.eco - (prior?.eco ?? 0),
				xp: member.xp - imported.xp - (prior?.xp ?? 0)
			};
			if (diff.eco !== 0 || diff.xp !== 0) {
				if (prior) {
					problems.push(
						`Offcoin member ${member.id} already has a correction and is off by ${diff.eco} ECO / ${diff.xp} XP again`
					);
				} else {
					write(
						res.userId,
						diff,
						'adjustment',
						MEMBER_SOURCE,
						member.id,
						'Offcoin balance correction',
						now
					);
					corrections.push({ memberId: member.id, userId: res.userId, ...diff });
				}
			}
		}

		// --- 5. Exited members end at zero ----------------------------------
		for (const { res } of toImport) {
			const u = userById.get(res.userId)!;
			if (u.membership_status !== 'exited') continue;
			const sum = userSum.get(u.id) as Figures;
			if (sum.eco === 0 && sum.xp === 0) continue;
			const back = { eco: -sum.eco, xp: -sum.xp };
			if (write(u.id, back, 'adjustment', EXITED_SOURCE, u.id, 'Membership had ended', now)) {
				exitedZeroed.push({ userId: u.id, email: u.email, ...back });
			} else {
				problems.push(
					`Exited user ${u.id} holds ${sum.eco} ECO / ${sum.xp} XP after an earlier zeroing`
				);
			}
		}

		// --- 6. Rebuild the cache from the ledger, then check it -------------
		target.exec(
			`UPDATE user SET
			   eco = coalesce((SELECT sum(eco) FROM ledger_entries WHERE user_id = user.id), 0),
			   xp  = coalesce((SELECT sum(xp)  FROM ledger_entries WHERE user_id = user.id), 0)`
		);
		const drift = target
			.prepare(
				`SELECT u.id FROM user u
				 LEFT JOIN (SELECT user_id, sum(eco) AS eco, sum(xp) AS xp FROM ledger_entries GROUP BY user_id) l
				   ON l.user_id = u.id
				 WHERE u.eco != coalesce(l.eco, 0) OR u.xp != coalesce(l.xp, 0)`
			)
			.all() as { id: string }[];
		for (const d of drift)
			problems.push(`User ${d.id}: cached balance differs from the ledger sum`);
		const negative = target
			.prepare('SELECT id, eco, xp FROM user WHERE eco < 0 OR xp < 0')
			.all() as ({ id: string } & Figures)[];
		for (const n of negative)
			problems.push(`User ${n.id} would hold a negative balance (${n.eco} ECO / ${n.xp} XP)`);

		// --- 7. Report -------------------------------------------------------
		const balance = target.prepare('SELECT eco, xp FROM user WHERE id = ?');
		const matched: MatchedMember[] = toImport.map(({ member, res }) => {
			const u = userById.get(res.userId)!;
			return {
				memberId: member.id,
				name: member.name,
				userId: u.id,
				email: u.email,
				via: res.via,
				offcoin: { eco: member.token_balance, xp: member.xp },
				ledger: balance.get(u.id) as Figures,
				exited: u.membership_status === 'exited'
			};
		});
		const missingTxLinks = findMissingTxLinks(target);
		const exports = heldItems(
			offcoin,
			tenant.id,
			new Map(toImport.map(({ member, res }) => [member.id, userById.get(res.userId)!]))
		);

		const report: ImportReport = {
			dryRun,
			tenant: {
				slug: tenant.slug,
				id: tenant.id,
				linkedTo: tenant.linked_to_tenant_id,
				mode: tenant.link_balance_mode
			},
			linkedTenants,
			rows,
			matched,
			unmatched,
			corrections,
			exitedZeroed,
			missingTxLinks,
			exports,
			problems
		};

		if (dryRun || problems.length > 0) {
			target.exec('ROLLBACK');
		} else {
			target.exec('COMMIT');
		}
		return report;
	} catch (err) {
		// Nothing after COMMIT can throw, so an open transaction here is ours to undo.
		if (target.inTransaction) target.exec('ROLLBACK');
		throw err;
	}
}

/**
 * Offcoin transaction ids recorded on grants and video rewards that have no
 * imported ledger row: a payout ecohubsOS thinks landed that Offcoin's
 * history (for the matched members) does not contain.
 */
function findMissingTxLinks(target: Database): MissingTxLink[] {
	const missing: MissingTxLink[] = [];
	const has = target.prepare(
		"SELECT 1 FROM ledger_entries WHERE kind = 'import' AND source_type = ? AND source_id = ?"
	);
	for (const table of ['reward_grants', 'wayfinder_watches'] as const) {
		const rowsWithIds = target
			.prepare(
				`SELECT id, offcoin_eco_tx_id AS eco, offcoin_xp_tx_id AS xp FROM ${table} WHERE offcoin_eco_tx_id IS NOT NULL OR offcoin_xp_tx_id IS NOT NULL`
			)
			.all() as { id: string; eco: string | null; xp: string | null }[];
		for (const r of rowsWithIds) {
			if (r.eco && !has.get(TOKEN_TX, r.eco)) missing.push({ table, rowId: r.id, txId: r.eco });
			if (r.xp && !has.get(XP_TX, r.xp)) missing.push({ table, rowId: r.id, txId: r.xp });
		}
	}
	return missing;
}

/** Achievements and permissions members hold, for the record. Not imported. */
function heldItems(
	offcoin: Database,
	tenantId: string,
	userByMember: Map<string, { id: string; email: string }>
): ImportReport['exports'] {
	const map = (rows: { member_id: string; key: string; name: string; at: number }[]): HeldItem[] =>
		rows.map((r) => {
			const u = userByMember.get(r.member_id);
			return {
				memberId: r.member_id,
				userId: u?.id ?? null,
				email: u?.email ?? null,
				key: r.key,
				name: r.name,
				at: r.at
			};
		});
	return {
		achievements: map(
			offcoin
				.prepare(
					`SELECT ma.member_id, a.key, a.name, ma.unlocked_at AS at FROM member_achievements ma
					 JOIN achievements a ON a.id = ma.achievement_id
					 JOIN members m ON m.id = ma.member_id
					 WHERE m.tenant_id = ? ORDER BY ma.member_id, a.key`
				)
				.all(tenantId) as { member_id: string; key: string; name: string; at: number }[]
		),
		permissions: map(
			offcoin
				.prepare(
					`SELECT mp.member_id, p.key, p.name, mp.granted_at AS at FROM member_permissions mp
					 JOIN permissions p ON p.id = mp.permission_id
					 JOIN members m ON m.id = mp.member_id
					 WHERE m.tenant_id = ? ORDER BY mp.member_id, p.key`
				)
				.all(tenantId) as { member_id: string; key: string; name: string; at: number }[]
		)
	};
}

/** The report as text for a terminal. */
export function formatReport(r: ImportReport): string {
	const out: string[] = [];
	const fig = (f: Figures) => `${f.eco} ECO / ${f.xp} XP`;
	out.push(`Offcoin import — ${r.dryRun ? 'DRY RUN (rolled back)' : 'REAL RUN'}`);
	out.push(
		`Tenant ${r.tenant.slug} (${r.tenant.id})${r.tenant.linkedTo ? `, linked to ${r.tenant.linkedTo} (${r.tenant.mode})` : ''}`
	);
	for (const t of r.linkedTenants) {
		out.push(
			`  linked tenant ${t.slug} (${t.mode ?? 'no mode'}): ${t.members} member(s), ${t.membersWithPoints} with points of their own`
		);
	}
	out.push(`Rows: ${r.rows.inserted} written, ${r.rows.alreadyPresent} already present`);
	out.push('', `Matched (${r.matched.length}):`);
	for (const m of r.matched) {
		const same = m.exited
			? m.ledger.eco === 0 && m.ledger.xp === 0
			: m.ledger.eco === m.offcoin.eco && m.ledger.xp === m.offcoin.xp;
		out.push(
			`  ${same ? ' ' : '!'} ${m.email} via ${m.via}: Offcoin ${fig(m.offcoin)} → ledger ${fig(m.ledger)}${m.exited ? ' (exited)' : ''}`
		);
	}
	out.push('', `Corrections (${r.corrections.length}):`);
	for (const c of r.corrections) out.push(`  member ${c.memberId} → user ${c.userId}: ${fig(c)}`);
	out.push('', `Exited members zeroed (${r.exitedZeroed.length}):`);
	for (const e of r.exitedZeroed) out.push(`  ${e.email}: ${fig(e)}`);
	out.push('', `Unmatched (${r.unmatched.length}):`);
	for (const u of r.unmatched) {
		out.push(
			`  ${u.hasPoints ? 'NEEDS A MANUAL MATCH' : 'no points'} — ${u.name} (${u.memberId}${u.puckstackUserId ? `, Puckstack ${u.puckstackUserId}` : ''}): ${u.reason}; ${fig(u.offcoin)}`
		);
	}
	out.push('', `Grant / video transaction ids with no imported row (${r.missingTxLinks.length}):`);
	for (const m of r.missingTxLinks) out.push(`  ${m.table} ${m.rowId}: ${m.txId}`);
	out.push(
		'',
		`Held in Offcoin, exported only: ${r.exports.achievements.length} achievement(s), ${r.exports.permissions.length} permission(s)`
	);
	out.push(
		'',
		r.problems.length === 0 ? 'Verification passed.' : `Verification FAILED (${r.problems.length}):`
	);
	for (const p of r.problems) out.push(`  - ${p}`);
	return out.join('\n');
}
