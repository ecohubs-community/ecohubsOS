/** The transactions page: who may open it, and that the URL drives it. */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import * as schema from '$lib/server/db/schema';
import { ROLE_GROUPS } from '$lib/policy';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const { load } = await import('./+page.server');

const person = (groups: string[], membershipStatus = 'active') => ({
	id: 'viewer',
	groups: JSON.stringify(groups),
	membershipStatus
});
const admin = person([ROLE_GROUPS.member, ROLE_GROUPS.admin]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function open(user: unknown, query = ''): Promise<{ status: number; data?: any }> {
	const url = new URL(`http://os.test/org/transactions${query}`);
	try {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		return { status: 200, data: await (load as any)({ locals: { user }, url }) };
	} catch (thrown) {
		return { status: (thrown as { status: number }).status };
	}
}

beforeAll(async () => {
	await seedUser(db, { id: 'ana', name: 'Ana' });
	for (let i = 0; i < 60; i++)
		db.insert(schema.ledgerEntries)
			.values({
				userId: 'ana',
				eco: 10,
				kind: i < 55 ? 'grant' : 'video',
				sourceType: 'test',
				sourceId: String(i),
				createdAt: new Date('2026-12-10T12:00:00Z')
			})
			.run();
});

describe('/org/transactions', () => {
	it.each([
		['a steward', person([ROLE_GROUPS.member, ROLE_GROUPS.steward]), 403],
		['a member', person([ROLE_GROUPS.member]), 403],
		['a trial member', person([]), 403],
		['an admin on standby', person([ROLE_GROUPS.admin], 'standby'), 403],
		['a visitor (sent to the login page)', null, 303],
		['an admin', admin, 200]
	])('answers %s with %3$i', async (_, user, status) => {
		expect((await open(user)).status).toBe(status);
	});

	it('applies the filter and the page in the URL', async () => {
		const { data } = await open(admin, '?type=grant&page=2');
		expect(data.filter).toEqual({ member: null, type: 'grant', from: null, to: null });
		expect(data.members).toEqual([{ id: 'ana', name: 'Ana' }]);
		expect([data.page, data.pages, data.rows.length]).toEqual([2, 2, 5]);
		expect(data.totals).toEqual({ count: 55, eco: 550, xp: 0 });
	});
});
