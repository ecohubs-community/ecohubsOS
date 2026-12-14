/**
 * Contact requests against a real database.
 *
 * The rules themselves are covered in $lib/contact.spec.ts. What needs rows is
 * everything around them: the limits counted in the table, the one-open-request
 * index, the lazy expiry that keeps that index from blocking, and who may move
 * a request where, through the API routes as members would call them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedUser } from './test/fixture';
import * as schema from './db/schema';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const email = vi.hoisted(() => ({
	sendEmail: vi.fn<(options: Record<string, unknown>) => Promise<{ messageId: string }>>(
		async () => ({ messageId: 'm' })
	)
}));
vi.mock('$lib/email', () => email);

const service = await import('./contact-requests');
const { POST: create } = await import('../../routes/api/contact-requests/+server');
const { POST: act } = await import('../../routes/api/contact-requests/[id]/+server');

const DAY = 86_400_000;
const done = new Date('2026-01-01T00:00:00Z');

/** A listed member: active, onboarded. */
function listed(over: Partial<typeof schema.user.$inferInsert> = {}) {
	return seedUser(db, { onboardingCompletedAt: done, ...over });
}

function locals(u: typeof schema.user.$inferSelect) {
	return { user: u } as unknown as App.Locals;
}

async function call<T>(
	handler: (e: never) => Response | Promise<Response>,
	u: typeof schema.user.$inferSelect,
	body: unknown,
	params: Record<string, string> = {}
): Promise<{ status: number; body: T }> {
	const request = new Request('http://localhost/api', {
		method: 'POST',
		body: JSON.stringify(body),
		headers: { 'content-type': 'application/json' }
	});
	try {
		const res = await handler({ request, locals: locals(u), params } as never);
		return { status: res.status, body: (await res.json()) as T };
	} catch (err) {
		// SvelteKit's error() throws an HttpError.
		const e = err as { status?: number; body?: T };
		if (typeof e.status === 'number') return { status: e.status, body: e.body as T };
		throw err;
	}
}

beforeEach(() => {
	client.exec('DELETE FROM contact_requests');
	vi.clearAllMocks();
});

describe('creating a request', () => {
	it('stores an open request and emails the receiver', async () => {
		const a = await listed({ name: 'Elena Ventura' });
		const b = await listed({ contactMode: 'request', email: 'tomas@example.org' });

		const res = await call<{ id: string; status: string }>(create, a, {
			receiverId: b.id,
			note: 'Four families and a plot near Gandia.'
		});

		expect(res.status).toBe(201);
		expect(res.body.status).toBe('open');
		expect(email.sendEmail).toHaveBeenCalledOnce();
		expect(email.sendEmail.mock.calls[0][0]).toMatchObject({
			to: 'tomas@example.org',
			subject: 'Elena Ventura asked for your contact details'
		});
	});

	it('still creates the request when the email fails', async () => {
		email.sendEmail.mockRejectedValueOnce(new Error('SMTP down'));
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		const res = await call(create, a, { receiverId: b.id, note: 'Hi' });
		expect(res.status).toBe(201);
	});

	it('requires a note of at most 600 characters', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		expect((await call(create, a, { receiverId: b.id, note: '  ' })).status).toBe(400);
		expect((await call(create, a, { receiverId: b.id, note: 'x'.repeat(601) })).status).toBe(400);
	});

	it('refuses members who are not on request, unlisted or unknown, without saying which', async () => {
		const a = await listed();
		const nobody = await listed({ contactMode: 'nobody' });
		const all = await listed({ contactMode: 'all' });
		const standby = await listed({ contactMode: 'request', membershipStatus: 'standby' });
		const notOnboarded = await seedUser(db, { contactMode: 'request' });

		expect((await call(create, a, { receiverId: nobody.id, note: 'Hi' })).status).toBe(409);
		expect((await call(create, a, { receiverId: all.id, note: 'Hi' })).status).toBe(409);
		const s = await call<{ message: string }>(create, a, { receiverId: standby.id, note: 'Hi' });
		const n = await call<{ message: string }>(create, a, {
			receiverId: notOnboarded.id,
			note: 'Hi'
		});
		const u = await call<{ message: string }>(create, a, { receiverId: 'no-such-id', note: 'Hi' });
		expect([s.status, n.status, u.status]).toEqual([403, 403, 403]);
		expect(new Set([s.body.message, n.body.message, u.body.message]).size).toBe(1);
	});

	it('refuses asking yourself', async () => {
		const a = await listed({ contactMode: 'request' });
		expect((await call(create, a, { receiverId: a.id, note: 'Hi' })).status).toBe(409);
	});

	it('refuses members on standby from sending', async () => {
		const a = await listed({ membershipStatus: 'standby' });
		const b = await listed({ contactMode: 'request' });
		expect((await call(create, a, { receiverId: b.id, note: 'Hi' })).status).toBe(403);
	});
});

describe('one open request per pair', () => {
	it('refuses a second request while the first is open', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		service.createContactRequest(a.id, b.id, 'First');
		expect(() => service.createContactRequest(a.id, b.id, 'Second')).toThrow(
			expect.objectContaining({ status: 409 })
		);
	});

	it('is enforced by the index even if the check were skipped', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		const row = {
			requesterId: a.id,
			receiverId: b.id,
			note: 'x',
			status: 'open',
			createdAt: new Date()
		};
		await db.insert(schema.contactRequests).values(row);
		await expect(db.insert(schema.contactRequests).values(row)).rejects.toThrow(/UNIQUE/);
	});
});

describe('limits counted in the table', () => {
	it('stops at three requests to the same person, withdrawn ones included', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		for (let i = 0; i < 3; i++) {
			const { request } = service.createContactRequest(a.id, b.id, `Try ${i}`);
			service.actOnContactRequest(request.id, a.id, 'withdraw');
		}
		const res = await call<{ message: string }>(create, a, { receiverId: b.id, note: 'Again' });
		expect(res.status).toBe(409);
		expect(res.body.message).toMatch(/3 times/);
	});

	it('counts declined and expired requests too', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		const old = new Date(Date.now() - 40 * DAY);
		await db.insert(schema.contactRequests).values([
			{ requesterId: a.id, receiverId: b.id, note: 'x', status: 'declined', createdAt: old },
			{ requesterId: a.id, receiverId: b.id, note: 'x', status: 'expired', createdAt: old }
		]);
		service.createContactRequest(a.id, b.id, 'Third');
		const third = service.viewerRequestState(a.id, b.id);
		expect(third.sentToOwner).toBe(3);
	});

	it('stops at ten requests a day across everyone', async () => {
		const a = await listed();
		for (let i = 0; i < 10; i++) {
			const b = await listed({ contactMode: 'request' });
			service.createContactRequest(a.id, b.id, 'Hi');
		}
		const eleventh = await listed({ contactMode: 'request' });
		const res = await call<{ message: string }>(create, a, { receiverId: eleventh.id, note: 'Hi' });
		expect(res.status).toBe(409);
		expect(res.body.message).toMatch(/24 hours/);

		// A day later the window has moved on.
		const tomorrow = new Date(Date.now() + DAY + 1000);
		expect(() => service.createContactRequest(a.id, eleventh.id, 'Hi', tomorrow)).not.toThrow();
	});
});

describe('lazy expiry', () => {
	it('closes a request after 30 days, so a new one can be sent', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		const sent = new Date('2026-11-01T10:00:00Z');
		const { request } = service.createContactRequest(a.id, b.id, 'Hi', sent);

		const day29 = new Date(sent.getTime() + 29 * DAY);
		expect(() => service.createContactRequest(a.id, b.id, 'Again', day29)).toThrow(
			expect.objectContaining({ status: 409 })
		);

		const day31 = new Date(sent.getTime() + 31 * DAY);
		expect(() => service.createContactRequest(a.id, b.id, 'Again', day31)).not.toThrow();
		const first = await db.query.contactRequests.findFirst({
			where: eq(schema.contactRequests.id, request.id)
		});
		expect(first?.status).toBe('expired');
	});

	it('refuses answering a request that has expired', async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		const sent = new Date(Date.now() - 31 * DAY);
		const { request } = service.createContactRequest(a.id, b.id, 'Hi', sent);
		const res = await call(act, b, { action: 'accept' }, { id: request.id });
		expect(res.status).toBe(409);
	});

	it("drops expired requests from the receiver's list", async () => {
		const a = await listed();
		const b = await listed({ contactMode: 'request' });
		service.createContactRequest(a.id, b.id, 'Hi', new Date(Date.now() - 31 * DAY));
		expect(service.incomingOpenRequests(b.id)).toEqual([]);
	});
});

describe('who may move a request where', () => {
	async function openRequest() {
		const a = await listed();
		const b = await listed({ contactMode: 'request', name: 'Tomás Ferreyra' });
		const outsider = await listed();
		const { request } = service.createContactRequest(a.id, b.id, 'Hi');
		vi.clearAllMocks();
		return { a, b, outsider, id: request.id };
	}

	it('lets the receiver accept, and emails the requester without contact details', async () => {
		const { a, b, id } = await openRequest();
		const res = await call<{ status: string }>(act, b, { action: 'accept' }, { id });
		expect(res).toEqual({ status: 200, body: { id, status: 'accepted' } });
		const sent = email.sendEmail.mock.calls[0][0] as { to: string; text: string };
		expect(sent.to).toBe(a.email);
		expect(sent.text).toContain(`/members/${b.id}`);
		expect(sent.text).not.toContain(b.email);
	});

	it('lets the receiver decline, without telling the requester', async () => {
		const { b, id } = await openRequest();
		const res = await call<{ status: string }>(act, b, { action: 'decline' }, { id });
		expect(res.body.status).toBe('declined');
		expect(email.sendEmail).not.toHaveBeenCalled();
	});

	it('does not let the requester accept their own request', async () => {
		const { a, id } = await openRequest();
		expect((await call(act, a, { action: 'accept' }, { id })).status).toBe(403);
		expect((await call(act, a, { action: 'decline' }, { id })).status).toBe(403);
	});

	it('lets only the requester withdraw', async () => {
		const { a, b, id } = await openRequest();
		expect((await call(act, b, { action: 'withdraw' }, { id })).status).toBe(403);
		expect((await call(act, a, { action: 'withdraw' }, { id })).status).toBe(200);
	});

	it('lets only the receiver stop sharing, and only once accepted', async () => {
		const { a, b, id } = await openRequest();
		expect((await call(act, b, { action: 'revoke' }, { id })).status).toBe(409);
		await call(act, b, { action: 'accept' }, { id });
		expect((await call(act, a, { action: 'revoke' }, { id })).status).toBe(403);
		vi.clearAllMocks();
		const res = await call<{ status: string }>(act, b, { action: 'revoke' }, { id });
		expect(res.body.status).toBe('revoked');
		expect(email.sendEmail).not.toHaveBeenCalled();
		// The accept date is kept.
		const row = await db.query.contactRequests.findFirst({
			where: eq(schema.contactRequests.id, id)
		});
		expect(row?.answeredAt).not.toBeNull();
	});

	it('refuses a new request while one is accepted, and allows one after Stop sharing', async () => {
		const { a, b, id } = await openRequest();
		await call(act, b, { action: 'accept' }, { id });
		expect(() => service.createContactRequest(a.id, b.id, 'Again')).toThrow(
			expect.objectContaining({ status: 409 })
		);
		await call(act, b, { action: 'revoke' }, { id });
		expect(() => service.createContactRequest(a.id, b.id, 'Again')).not.toThrow();
	});

	it('stops sharing on every accepted request between the two', async () => {
		const { a, b, id } = await openRequest();
		await call(act, b, { action: 'accept' }, { id });
		// A second grant can only come from older data; the service refuses one now.
		const older = db
			.insert(schema.contactRequests)
			.values({
				requesterId: a.id,
				receiverId: b.id,
				note: 'Older',
				status: 'accepted',
				createdAt: done,
				answeredAt: done
			})
			.returning()
			.get();
		await call(act, b, { action: 'revoke' }, { id });
		const rows = await db.query.contactRequests.findMany();
		expect(rows.map((r) => r.status).sort()).toEqual(['revoked', 'revoked']);
		expect(rows.some((r) => r.id === older.id)).toBe(true);
	});

	it('answers an outsider as if the request did not exist', async () => {
		const { outsider, id } = await openRequest();
		expect((await call(act, outsider, { action: 'accept' }, { id })).status).toBe(404);
		expect((await call(act, outsider, { action: 'accept' }, { id: 'nope' })).status).toBe(404);
	});

	it('refuses answering twice', async () => {
		const { b, id } = await openRequest();
		await call(act, b, { action: 'accept' }, { id });
		expect((await call(act, b, { action: 'decline' }, { id })).status).toBe(409);
	});

	it('refuses an unknown action', async () => {
		const { b, id } = await openRequest();
		expect((await call(act, b, { action: 'delete' }, { id })).status).toBe(400);
	});
});

describe('reads', () => {
	it("lists the receiver's open requests and who they share with", async () => {
		const a = await listed({ displayName: 'Elena' });
		const c = await listed({ name: 'Priya Raman' });
		const b = await listed({ contactMode: 'request' });
		const open = service.createContactRequest(a.id, b.id, 'Hi').request;
		const acc = service.createContactRequest(c.id, b.id, 'Hello').request;
		service.actOnContactRequest(acc.id, b.id, 'accept');

		const incoming = service.incomingOpenRequests(b.id);
		expect(incoming.map((r) => [r.id, r.requester.name])).toEqual([[open.id, 'Elena']]);
		expect(service.sharingWith(b.id).map((s) => s.member.name)).toEqual(['Priya Raman']);

		const state = service.viewerRequestState(c.id, b.id);
		expect(state.accepted?.id).toBe(acc.id);
		expect(state.open).toBeNull();
	});
});
