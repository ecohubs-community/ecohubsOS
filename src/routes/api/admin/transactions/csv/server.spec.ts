/** The CSV download: who may have it, and what is in the file. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import * as schema from '$lib/server/db/schema';
import { ROLE_GROUPS } from '$lib/policy';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const { GET } = await import('./+server');

const person = (groups: string[], membershipStatus = 'active') => ({
	id: 'viewer',
	groups: JSON.stringify(groups),
	membershipStatus
});
const admin = person([ROLE_GROUPS.member, ROLE_GROUPS.admin]);

async function get(user: unknown, query = ''): Promise<{ status: number; res?: Response }> {
	const url = new URL(`http://os.test/api/admin/transactions/csv${query}`);
	try {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res: Response = await (GET as any)({ locals: { user }, url });
		return { status: res.status, res };
	} catch (thrown) {
		return { status: (thrown as { status: number }).status };
	}
}

/** The file as text. `Response.text()` would drop the byte order mark. */
async function file(query = ''): Promise<string> {
	const { res } = await get(admin, query);
	return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res!.arrayBuffer());
}

let n = 0;
function entry(over: Partial<typeof schema.ledgerEntries.$inferInsert> = {}) {
	const id = `l${++n}`;
	db.insert(schema.ledgerEntries)
		.values({
			id,
			userId: 'ana',
			eco: 10,
			kind: 'grant',
			sourceType: 'reward_grant',
			sourceId: id,
			reason: 'Weekly meeting',
			createdAt: new Date('2026-12-10T12:00:00Z'),
			...over
		})
		.run();
	return id;
}

beforeEach(async () => {
	client.exec('DELETE FROM ledger_entries; DELETE FROM user;');
	await seedUser(db, { id: 'ana', name: 'Ana' });
	await seedUser(db, { id: 'eve', name: '=cmd()' });
});

describe('GET /api/admin/transactions/csv', () => {
	it.each([
		['a steward', person([ROLE_GROUPS.member, ROLE_GROUPS.steward]), 403],
		['a member', person([ROLE_GROUPS.member]), 403],
		['a trial member', person([]), 403],
		['an admin on standby', person([ROLE_GROUPS.admin], 'standby'), 403],
		['a visitor', null, 401],
		['an admin', admin, 200]
	])('answers %s with %3$i', async (_, user, status) => {
		expect((await get(user)).status).toBe(status);
	});

	it('is a download that is not cached', async () => {
		const { res } = await get(admin);
		expect(res!.headers.get('content-type')).toBe('text/csv; charset=utf-8');
		expect(res!.headers.get('content-disposition')).toMatch(
			/^attachment; filename="transactions-\d{4}-\d{2}-\d{2}\.csv"$/
		);
		expect(res!.headers.get('cache-control')).toContain('no-store');
	});

	it('holds every page of the filter', async () => {
		for (let i = 0; i < 120; i++) entry();
		entry({ userId: 'eve' });
		const lines = (await file('?member=ana&page=2')).trimEnd().split('\r\n');
		expect(lines).toHaveLength(121);
	});

	it('writes readable rows, safe text and plain numbers', async () => {
		const id = entry({
			userId: 'eve',
			actorId: 'ana',
			eco: -10,
			xp: 1500,
			reason: '=HYPERLINK("http://x","y")'
		});
		expect(await file()).toBe(
			'\uFEFF"Date (UTC)","Member","Member ID","ECO","XP","Type","Reason","Caused by","Transaction ID"\r\n' +
				`"2026-12-10 12:00:00","'=cmd()","eve",-10,1500,"Reward","'=HYPERLINK(""http://x"",""y"")","Ana","${id}"\r\n`
		);
	});
});
