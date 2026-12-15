/**
 * Who may finish onboarding. Puckstack was a required step until the task board
 * moved here; the EcoHubs workspace there is read-only now, so a member who
 * never made an account must still be able to finish.
 */
import { describe, it, expect, vi } from 'vitest';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from '$lib/server/db/schema';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { POST } = await import('./+server');
const progressRoute = await import('../progress/+server');

const AT = '2026-12-01T10:00:00.000Z';
const done = (...ids: string[]) => JSON.stringify(Object.fromEntries(ids.map((id) => [id, AT])));

async function finish(user: typeof schema.user.$inferSelect): Promise<number> {
	try {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res: Response = await (POST as any)({ locals: { user } });
		return res.status;
	} catch (thrown) {
		return (thrown as { status: number }).status;
	}
}

async function reload(id: string) {
	const [row] = await db.select().from(schema.user).where(eq(schema.user.id, id));
	return row;
}

describe('POST /api/onboarding/complete', () => {
	it('finishes for a member who never joined Puckstack', async () => {
		const u = await seedUser(db, {
			puckstackUserId: null,
			onboardingProgress: done(
				'manifesto-sign',
				'profile-setup',
				'discord-connect',
				'discord-introduce'
			)
		});

		expect(await finish(u)).toBe(200);
		expect((await reload(u.id)).onboardingCompletedAt).toBeInstanceOf(Date);
	});

	it('still refuses while Discord is missing, even with Puckstack done', async () => {
		const u = await seedUser(db, {
			onboardingProgress: done('manifesto-sign', 'profile-setup', 'puckstack-signup')
		});

		expect(await finish(u)).toBe(400);
		expect((await reload(u.id)).onboardingCompletedAt).toBeNull();
	});
});

describe('PATCH /api/onboarding/progress', () => {
	it('still accepts a stored Puckstack entry, so old progress is not lost', async () => {
		const u = await seedUser(db, { onboardingProgress: done('manifesto-sign') });
		const request = new Request('http://os.test/api/onboarding/progress', {
			method: 'PATCH',
			body: JSON.stringify({ completedSteps: { 'puckstack-signup': AT } })
		});

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		await (progressRoute.PATCH as any)({ request, locals: { user: u } });

		expect(JSON.parse((await reload(u.id)).onboardingProgress!)).toEqual({
			'manifesto-sign': AT,
			'puckstack-signup': AT
		});
	});
});
