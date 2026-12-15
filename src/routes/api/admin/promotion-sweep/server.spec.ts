/**
 * The admin promotion sweep: the backstop for trial members whose XP earns
 * Member but who never came back to trigger the request-path retry.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from '$lib/server/db/schema';
import { POLICY, ROLE_GROUPS } from '$lib/policy';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const authentik = vi.hoisted(() => ({
	getAuthentikGroupByName: vi.fn(),
	getAuthentikUserByEmail: vi.fn(),
	addUserToAuthentikGroup: vi.fn()
}));
vi.mock('$lib/server/authentik', () => authentik);

const { POST } = await import('./+server');

const XP = 100 * POLICY.levels.memberFromLevel ** 2;
const admin = { id: 'admin-1', groups: JSON.stringify([ROLE_GROUPS.admin]) };

beforeEach(() => {
	// Each case counts the whole population, so start from an empty one.
	client.exec('DELETE FROM membership_events; DELETE FROM user;');
	vi.clearAllMocks();
	authentik.getAuthentikGroupByName.mockResolvedValue('group-uuid');
	authentik.getAuthentikUserByEmail.mockResolvedValue(42);
	authentik.addUserToAuthentikGroup.mockResolvedValue(undefined);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function post(user: unknown, body?: unknown): Promise<{ status: number; data?: any }> {
	const request = new Request('http://os.test/api/admin/promotion-sweep', {
		method: 'POST',
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	try {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res: Response = await (POST as any)({ locals: { user }, request });
		return { status: res.status, data: await res.json() };
	} catch (thrown) {
		return { status: (thrown as { status: number }).status };
	}
}

async function groupsOf(id: string): Promise<string[]> {
	const [row] = await db.select().from(schema.user).where(eq(schema.user.id, id));
	return JSON.parse(row.groups ?? '[]');
}

async function seedPopulation() {
	const eligible = await seedUser(db, { groups: '[]', xp: XP });
	const under = await seedUser(db, { groups: '[]', xp: XP - 1 });
	const member = await seedUser(db, { groups: JSON.stringify([ROLE_GROUPS.member]), xp: XP * 4 });
	const standby = await seedUser(db, { groups: '[]', xp: XP, membershipStatus: 'standby' });
	const exited = await seedUser(db, { groups: '[]', xp: XP, membershipStatus: 'exited' });
	return { eligible, under, member, standby, exited };
}

describe('POST /api/admin/promotion-sweep', () => {
	it('refuses a non-admin with 403 and a visitor with 401', async () => {
		expect((await post({ id: 'u', groups: JSON.stringify([ROLE_GROUPS.steward]) })).status).toBe(
			403
		);
		expect((await post(null)).status).toBe(401);
	});

	it('dry run lists only active trial members at the level, changing nobody', async () => {
		const { eligible } = await seedPopulation();

		const { status, data } = await post(admin, { dryRun: true });

		expect(status).toBe(200);
		expect(data.dryRun).toBe(true);
		expect(data.eligible.map((e: { id: string }) => e.id)).toEqual([eligible.id]);
		expect(data.eligible[0].level).toBe(POLICY.levels.memberFromLevel);
		expect(data.promoted).toBe(0);
		expect(authentik.addUserToAuthentikGroup).not.toHaveBeenCalled();
		expect(await groupsOf(eligible.id)).toEqual([]);
	});

	it('a real run promotes them and a second run finds nobody', async () => {
		const { eligible, under, standby } = await seedPopulation();

		const first = await post(admin);

		expect(first.data).toMatchObject({ success: true, dryRun: false, promoted: 1, failed: [] });
		expect(await groupsOf(eligible.id)).toContain(ROLE_GROUPS.member);
		expect(await groupsOf(under.id)).toEqual([]);
		expect(await groupsOf(standby.id)).toEqual([]);

		const second = await post(admin);
		expect(second.data).toMatchObject({ eligible: [], promoted: 0 });
	});

	it('reports a member Authentik could not promote and carries on', async () => {
		const a = await seedUser(db, { groups: '[]', xp: XP, email: 'a@example.test' });
		const b = await seedUser(db, { groups: '[]', xp: XP, email: 'b@example.test' });
		authentik.getAuthentikUserByEmail.mockImplementation(async (email: string) =>
			email === a.email ? null : 42
		);

		const { data } = await post(admin);

		expect(data.success).toBe(false);
		expect(data.promoted).toBe(1);
		expect(data.failed).toEqual([
			{ id: a.id, email: a.email, error: 'No Authentik user for this email' }
		]);
		expect(await groupsOf(b.id)).toContain(ROLE_GROUPS.member);
	});
});
