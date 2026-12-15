/**
 * The thanks routes, and two requests at once on the ones that move ECO. The
 * handlers await the body before they touch the database, so `Promise.all`
 * really interleaves them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedTask, seedUser } from '$lib/server/test/fixture';
import * as schema from '$lib/server/db/schema';
import { ROLE_GROUPS } from '$lib/policy';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));
vi.mock('$lib/server/participation', () => ({ recordParticipation: vi.fn(async () => {}) }));
vi.mock('$lib/server/discord', () => ({ sendDiscordMessage: vi.fn(async () => true) }));
vi.mock('$lib/server/storage', async () =>
	(await import('$lib/server/test/memory-storage')).createMemoryStorage()
);

const route = await import('./+server');
const hide = await import('./[id]/hide/+server');
const action = await import('../tasks/[id]/[action]/+server');

type U = typeof schema.user.$inferSelect;

async function outcome(run: () => unknown): Promise<{ status: number; message?: string }> {
	try {
		const res = (await run()) as Response;
		return { status: res.status, message: (await res.json()).message };
	} catch (err) {
		const e = err as { status?: number; body?: { message?: string } };
		if (typeof e.status !== 'number') throw err;
		return { status: e.status, message: e.body?.message };
	}
}

const request = (json: unknown) =>
	new Request('http://os.test/api', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: typeof json === 'string' ? json : JSON.stringify(json)
	});

const thank = (u: U | null, json: unknown) =>
	outcome(() => route.POST({ locals: { user: u }, request: request(json) } as never));
const hideIt = (u: U | null, id: string) =>
	outcome(() => hide.POST({ locals: { user: u }, params: { id } } as never));
const boost = (u: U, id: string, json: unknown) =>
	outcome(() =>
		action.POST({
			locals: { user: u },
			params: { id, action: 'boost' },
			request: request(json)
		} as never)
	);

const eco = (u: U) => db.select().from(schema.user).where(eq(schema.user.id, u.id)).get()!.eco;
const sent = (u: U) =>
	db.select().from(schema.thanks).where(eq(schema.thanks.fromUserId, u.id)).all();

let to: U;
beforeEach(async () => {
	to = await seedUser(db);
});
const note = (amount: number) => ({ toUserId: to.id, note: 'Thank you.', eco: amount });

describe('POST /api/thanks', () => {
	it('needs a session and an active membership', async () => {
		expect((await thank(null, note(0))).status).toBe(401);
		const standby = await seedUser(db, { membershipStatus: 'standby' });
		expect((await thank(standby, note(0))).status).toBe(403);
	});

	it('lets a trial member thank someone', async () => {
		const u = await seedUser(db, { groups: '[]', eco: 50 });
		expect((await thank(u, note(25))).status).toBe(200);
		expect(eco(u)).toBe(25);
	});

	it('answers 400 to a body it cannot use', async () => {
		const u = await seedUser(db);
		for (const bad of ['not json', [], {}, { ...note(0), note: '' }])
			expect((await thank(u, bad)).status).toBe(400);
	});

	it('lets one of two through when together they pass the daily limit', async () => {
		const u = await seedUser(db, { eco: 500 });
		await thank(u, note(50));
		const both = await Promise.all([thank(u, note(50)), thank(u, note(50))]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(eco(u)).toBe(400);
		expect(sent(u)).toHaveLength(2);
	});

	it('lets one of two through when together they pass the balance', async () => {
		const u = await seedUser(db, { eco: 30 });
		const both = await Promise.all([thank(u, note(25)), thank(u, note(25))]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(eco(u)).toBe(5);
		expect(sent(u)).toHaveLength(1);
	});

	it('stops a flood of free notes after 10 in an hour', async () => {
		const u = await seedUser(db);
		for (let i = 0; i < 10; i++) expect((await thank(u, note(0))).status).toBe(200);
		expect((await thank(u, note(0))).status).toBe(429);
		expect(sent(u)).toHaveLength(10);
	});
});

describe('POST /api/thanks/[id]/hide', () => {
	it('is for stewards only', async () => {
		const u = await seedUser(db);
		await thank(u, note(0));
		const [row] = sent(u);
		expect((await hideIt(null, row.id)).status).toBe(401);
		expect((await hideIt(u, row.id)).status).toBe(403);
		expect(sent(u)[0].hiddenAt).toBeNull();

		const steward = await seedUser(db, {
			groups: JSON.stringify([ROLE_GROUPS.member, ROLE_GROUPS.steward])
		});
		expect((await hideIt(steward, row.id)).status).toBe(200);
		expect(sent(u)[0]).toMatchObject({ hiddenBy: steward.id });
		expect((await hideIt(steward, 'nope')).status).toBe(404);
	});
});

describe('POST /api/tasks/[id]/boost', () => {
	it('lets one of two boosts through when together they pass the balance', async () => {
		const u = await seedUser(db, { eco: 100 });
		const t = await seedTask(db, { creatorId: to.id });
		const both = await Promise.all([boost(u, t.id, { eco: 100 }), boost(u, t.id, { eco: 100 })]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(eco(u)).toBe(0);
		expect(db.select().from(schema.taskBoosts).all()).toHaveLength(1);
	});

	it('shares the balance with a thank-you sent at the same time', async () => {
		const u = await seedUser(db, { eco: 50 });
		const t = await seedTask(db, { creatorId: to.id });
		const both = await Promise.all([boost(u, t.id, { eco: 50 }), thank(u, note(50))]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(eco(u)).toBe(0);
	});
});
