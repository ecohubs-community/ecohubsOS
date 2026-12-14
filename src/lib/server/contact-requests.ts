/**
 * Contact requests against the database.
 *
 * The rules are pure and live in `$lib/contact.ts`. This module reads what the
 * rules need and writes the outcome, in one transaction per operation:
 *
 * - Every operation first marks open requests older than 30 days `expired`.
 *   That is how requests close; there is no scheduled job. It has to happen
 *   before the checks, or the one-open-request index would block a new request
 *   after an old one quietly lapsed.
 * - The per-person and per-day limits are counted here, inside the
 *   transaction. `rateLimit.ts` is in memory per process, and Passenger may run
 *   several processes.
 *
 * better-sqlite3 transactions are synchronous, so the functions that write are
 * too. Notes are never logged.
 */

import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { contactRequests, user } from '$lib/server/db/schema';
import {
	CONTACT_LIMITS,
	canRequest,
	expiryCutoff,
	isListed,
	transition,
	type RequestAction,
	type RequestStatus
} from '$lib/contact';

type Db = typeof db;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Conn = Db | Tx;

export class ContactRequestError extends Error {
	constructor(
		public status: 400 | 403 | 404 | 409,
		message: string
	) {
		super(message);
	}
}

export type ContactRequestRow = typeof contactRequests.$inferSelect;

/** The member fields the request rules and emails need. */
export interface Party {
	id: string;
	name: string;
	displayName: string | null;
	email: string;
	membershipStatus: string;
	onboardingCompletedAt: Date | null;
	contactMode: string;
}

const partyColumns = {
	id: user.id,
	name: user.name,
	displayName: user.displayName,
	email: user.email,
	membershipStatus: user.membershipStatus,
	onboardingCompletedAt: user.onboardingCompletedAt,
	contactMode: user.contactMode
};

function loadParty(conn: Conn, id: string): Party | undefined {
	return conn.select(partyColumns).from(user).where(eq(user.id, id)).get();
}

/** The name members see. */
export function shownName(p: { displayName: string | null; name: string }): string {
	return p.displayName?.trim() || p.name;
}

/** Close open requests that have waited 30 days. Returns how many closed. */
export function expireStale(conn: Conn, now: Date = new Date()): number {
	const res = conn
		.update(contactRequests)
		.set({ status: 'expired', answeredAt: now })
		.where(
			and(eq(contactRequests.status, 'open'), lt(contactRequests.createdAt, expiryCutoff(now)))
		)
		.run();
	return res.changes;
}

interface PairCounts {
	open: ContactRequestRow | undefined;
	accepted: ContactRequestRow | undefined;
	sentToOwner: number;
	sentLastDay: number;
}

function pairCounts(conn: Conn, requesterId: string, ownerId: string, now: Date): PairCounts {
	const pair = and(
		eq(contactRequests.requesterId, requesterId),
		eq(contactRequests.receiverId, ownerId)
	);
	const rows = conn
		.select()
		.from(contactRequests)
		.where(pair)
		.orderBy(desc(contactRequests.createdAt))
		.all();
	const dayAgo = new Date(now.getTime() - 86_400_000);
	const [{ n }] = conn
		.select({ n: sql<number>`count(*)` })
		.from(contactRequests)
		.where(
			and(eq(contactRequests.requesterId, requesterId), gte(contactRequests.createdAt, dayAgo))
		)
		.all();
	return {
		open: rows.find((r) => r.status === 'open'),
		accepted: rows.find((r) => r.status === 'accepted'),
		// Every status counts, withdrawn and expired too.
		sentToOwner: rows.length,
		sentLastDay: n
	};
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export interface CreatedRequest {
	request: ContactRequestRow;
	requester: Party;
	receiver: Party;
}

/** Drizzle may wrap the driver's error, so look at the cause too. */
function isUniqueViolation(err: unknown): boolean {
	for (let e: unknown = err; e instanceof Error; e = e.cause) {
		if (/UNIQUE constraint failed: contact_requests/.test(e.message)) return true;
	}
	return false;
}

/** Send a request. Throws {@link ContactRequestError} with a plain message on refusal. */
export function createContactRequest(
	requesterId: string,
	receiverId: string,
	rawNote: unknown,
	now: Date = new Date()
): CreatedRequest {
	const note = typeof rawNote === 'string' ? rawNote.trim() : '';
	if (!note) throw new ContactRequestError(400, 'Write a short note about what it is about.');
	if (note.length > CONTACT_LIMITS.noteMax) {
		throw new ContactRequestError(
			400,
			`The note can be at most ${CONTACT_LIMITS.noteMax} characters.`
		);
	}

	try {
		return db.transaction((tx) => {
			expireStale(tx, now);
			const requester = loadParty(tx, requesterId);
			const receiver = loadParty(tx, receiverId);
			// Unknown, unlisted and missing all read the same, so the endpoint
			// doesn't reveal which ids exist.
			if (!requester || !receiver) {
				throw new ContactRequestError(403, "This member isn't in the directory.");
			}
			const counts = pairCounts(tx, requesterId, receiverId, now);
			const decision = canRequest({
				requester: { id: requester.id, listed: isListed(requester) },
				owner: { id: receiver.id, contactMode: receiver.contactMode, listed: isListed(receiver) },
				hasOpen: !!counts.open,
				sentToOwner: counts.sentToOwner,
				sentLastDay: counts.sentLastDay
			});
			if (!decision.ok) throw new ContactRequestError(decision.status, decision.message);
			// One grant per pair, so Stop sharing always has a single thing to close.
			if (counts.accepted) {
				throw new ContactRequestError(409, 'This member already shares contact details with you.');
			}

			const request = tx
				.insert(contactRequests)
				.values({ requesterId, receiverId, note, status: 'open', createdAt: now })
				.returning()
				.get();
			return { request, requester, receiver };
		});
	} catch (err) {
		// Two sends racing: the index lets one through and refuses the other.
		if (isUniqueViolation(err)) {
			throw new ContactRequestError(409, 'You already have a request waiting with this member.');
		}
		throw err;
	}
}

export interface ActedRequest {
	request: ContactRequestRow;
	previous: RequestStatus;
	requester: Party;
	receiver: Party;
}

/** Accept, decline, withdraw or revoke. */
export function actOnContactRequest(
	requestId: string,
	actorId: string,
	action: RequestAction,
	now: Date = new Date()
): ActedRequest {
	return db.transaction((tx) => {
		expireStale(tx, now);
		const row = tx.select().from(contactRequests).where(eq(contactRequests.id, requestId)).get();
		// Someone who is neither party gets the same answer as for a missing id.
		if (!row || (row.requesterId !== actorId && row.receiverId !== actorId)) {
			throw new ContactRequestError(404, 'There is no such request.');
		}
		const result = transition(row, actorId, action);
		if (!result.ok) throw new ContactRequestError(result.status, result.message);

		const request = tx
			.update(contactRequests)
			// A revoked request keeps the date it was accepted.
			.set(action === 'revoke' ? { status: result.next } : { status: result.next, answeredAt: now })
			.where(and(eq(contactRequests.id, requestId), eq(contactRequests.status, row.status)))
			.returning()
			.get();
		if (!request) {
			throw new ContactRequestError(409, 'This request has already been answered or has closed.');
		}
		// Stop sharing ends every grant between the two, in case older data holds more than one.
		if (action === 'revoke') {
			tx.update(contactRequests)
				.set({ status: result.next })
				.where(
					and(
						eq(contactRequests.requesterId, row.requesterId),
						eq(contactRequests.receiverId, row.receiverId),
						eq(contactRequests.status, 'accepted')
					)
				)
				.run();
		}
		const requester = loadParty(tx, row.requesterId);
		const receiver = loadParty(tx, row.receiverId);
		if (!requester || !receiver) throw new ContactRequestError(404, 'There is no such request.');
		return { request, previous: row.status as RequestStatus, requester, receiver };
	});
}

/**
 * Close everything a member who leaves is part of, in both directions: open
 * requests become `withdrawn`, accepted ones `revoked`. Data minimization for
 * people who left; their contact fields are cleared by the caller.
 */
export function closeAllForMember(userId: string, now: Date = new Date()): void {
	db.transaction((tx) => {
		// One side at a time: an OR across both columns makes SQLite's planner
		// fail on this table's partial index ("internal query planner error").
		for (const side of [contactRequests.requesterId, contactRequests.receiverId]) {
			tx.update(contactRequests)
				.set({ status: 'withdrawn', answeredAt: now })
				.where(and(eq(side, userId), eq(contactRequests.status, 'open')))
				.run();
			tx.update(contactRequests)
				.set({ status: 'revoked' })
				.where(and(eq(side, userId), eq(contactRequests.status, 'accepted')))
				.run();
		}
	});
}

// ---------------------------------------------------------------------------
// Reads (each expires stale requests first, so what they show is current)
// ---------------------------------------------------------------------------

export interface ViewerRequestState {
	accepted: ContactRequestRow | null;
	open: ContactRequestRow | null;
	sentToOwner: number;
	sentLastDay: number;
}

/** What `viewerId` has asked `ownerId`, for the profile page. */
export function viewerRequestState(
	viewerId: string,
	ownerId: string,
	now: Date = new Date()
): ViewerRequestState {
	return db.transaction((tx) => {
		expireStale(tx, now);
		const c = pairCounts(tx, viewerId, ownerId, now);
		return {
			accepted: c.accepted ?? null,
			open: c.open ?? null,
			sentToOwner: c.sentToOwner,
			sentLastDay: c.sentLastDay
		};
	});
}

export interface IncomingRequest {
	id: string;
	note: string;
	createdAt: Date;
	requester: {
		id: string;
		name: string;
		avatar: string | null;
		location: string | null;
		groups: string | null;
	};
}

/** Open requests waiting on `receiverId`, oldest first. */
export function incomingOpenRequests(
	receiverId: string,
	now: Date = new Date()
): IncomingRequest[] {
	return db.transaction((tx) => {
		expireStale(tx, now);
		const rows = tx
			.select({
				id: contactRequests.id,
				note: contactRequests.note,
				createdAt: contactRequests.createdAt,
				requesterId: user.id,
				name: user.name,
				displayName: user.displayName,
				avatar: user.avatar,
				location: user.location,
				groups: user.groups
			})
			.from(contactRequests)
			.innerJoin(user, eq(user.id, contactRequests.requesterId))
			.where(and(eq(contactRequests.receiverId, receiverId), eq(contactRequests.status, 'open')))
			.orderBy(contactRequests.createdAt)
			.all();
		return rows.map((r) => ({
			id: r.id,
			note: r.note,
			createdAt: r.createdAt,
			requester: {
				id: r.requesterId,
				name: shownName(r),
				avatar: r.avatar,
				location: r.location,
				groups: r.groups
			}
		}));
	});
}

export interface SharingEntry {
	requestId: string;
	acceptedAt: Date | null;
	member: { id: string; name: string; avatar: string | null };
}

/** Members who see `ownerId`'s details because they accepted a request. */
export function sharingWith(ownerId: string): SharingEntry[] {
	return db
		.select({
			requestId: contactRequests.id,
			acceptedAt: contactRequests.answeredAt,
			id: user.id,
			name: user.name,
			displayName: user.displayName,
			avatar: user.avatar
		})
		.from(contactRequests)
		.innerJoin(user, eq(user.id, contactRequests.requesterId))
		.where(and(eq(contactRequests.receiverId, ownerId), eq(contactRequests.status, 'accepted')))
		.orderBy(desc(contactRequests.answeredAt))
		.all()
		.map((r) => ({
			requestId: r.requestId,
			acceptedAt: r.acceptedAt,
			member: { id: r.id, name: shownName(r), avatar: r.avatar }
		}));
}

/** How many open requests wait on a member (for the editor's side panel). */
export function openRequestCount(receiverId: string, now: Date = new Date()): number {
	return incomingOpenRequests(receiverId, now).length;
}
