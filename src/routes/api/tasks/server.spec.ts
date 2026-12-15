/**
 * The task routes against the fixture database and the in-memory storage:
 * capability refusals, proof photo checks and serving, and old Puckstack links.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedTask, seedUser } from '$lib/server/test/fixture';
import type { MemoryStorage } from '$lib/server/test/memory-storage';
import { jpeg, png, webpLossy } from '$lib/server/test/image-fixtures';
import * as schema from '$lib/server/db/schema';
import { ROLE_GROUPS } from '$lib/policy';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));
vi.mock('$lib/server/participation', () => ({ recordParticipation: vi.fn(async () => {}) }));
vi.mock('$lib/server/tasks/discord', () => ({
	announceNew: vi.fn(async () => {}),
	announceFinished: vi.fn(async () => {})
}));
const memory = vi.hoisted(() => ({ store: undefined as unknown as MemoryStorage }));
vi.mock('$lib/server/storage', async () => {
	const { createMemoryStorage } = await import('$lib/server/test/memory-storage');
	memory.store = createMemoryStorage();
	return memory.store;
});

const list = await import('./+server');
const action = await import('./[id]/[action]/+server');
const upload = await import('./[id]/images/+server');
const serve = await import('./[id]/images/[file]/+server');
const legacy = await import('../../(app)/tasks/legacy/[puckstackId]/+page.server');

const MEMBER = JSON.stringify([ROLE_GROUPS.member]);

type U = typeof schema.user.$inferSelect;
const locals = (u: U | null) => ({ user: u });

/** Runs a handler that may throw SvelteKit's `error()` or `redirect()`. */
async function outcome(
	run: () => unknown
): Promise<{ status: number; body: unknown; headers?: Headers; location?: string }> {
	try {
		const res = (await run()) as Response;
		const type = res.headers.get('Content-Type') ?? '';
		return {
			status: res.status,
			body: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()),
			headers: res.headers
		};
	} catch (err) {
		const e = err as { status?: number; body?: { message?: string }; location?: string };
		if (typeof e.status !== 'number') throw err;
		return { status: e.status, body: e.body, location: e.location };
	}
}

function post(path: string, json: unknown = {}) {
	return new Request(`http://os.test${path}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(json)
	});
}

function act(u: U | null, id: string, name: string, json: unknown = {}) {
	return outcome(() =>
		action.POST({
			locals: locals(u),
			params: { id, action: name },
			request: post(`/api/tasks/${id}/${name}`, json)
		} as never)
	);
}

function uploadImage(u: U | null, id: string, bytes: Uint8Array, declared = 'image/webp') {
	const body = new FormData();
	body.append('image', new File([bytes as BlobPart], 'photo.webp', { type: declared }));
	return outcome(() =>
		upload.POST({
			locals: locals(u),
			params: { id },
			request: new Request(`http://os.test/api/tasks/${id}/images`, { method: 'POST', body })
		} as never)
	);
}

function get(u: U | null, id: string, file: string) {
	return outcome(() => serve.GET({ locals: locals(u), params: { id, file } } as never));
}

beforeEach(() => memory.store.objects.clear());

describe('capabilities', () => {
	it('refuses a trial member posting a task with 403', async () => {
		const trial = await seedUser(db, { groups: '[]' });
		const res = await outcome(() =>
			list.POST({ locals: locals(trial), request: post('/api/tasks', {}) } as never)
		);
		expect(res.status).toBe(403);
	});

	it('refuses a trial member asking to take over with 403', async () => {
		const p = await seedUser(db, { groups: MEMBER, xp: 100 });
		const a = await seedUser(db, { groups: MEMBER, xp: 100 });
		const trial = await seedUser(db, { groups: '[]' });
		const t = await seedTask(db, { creatorId: p.id, state: 'overdue', assigneeId: a.id });
		expect((await act(trial, t.id, 'request-takeover')).status).toBe(403);
	});

	it('answers 401 without a session and 404 for an unknown action', async () => {
		expect((await act(null, 'x', 'take')).status).toBe(401);
		const u = await seedUser(db);
		expect((await act(u, 'x', 'explode')).status).toBe(404);
	});

	it('returns the badge count alone for ?only=attention', async () => {
		const u = await seedUser(db, { groups: MEMBER });
		const res = await outcome(() =>
			list.GET({
				locals: locals(u),
				url: new URL('http://os.test/api/tasks?only=attention')
			} as never)
		);
		expect(res.body).toEqual({ attention: 0 });
	});

	it('refuses a submit from someone not on the task without asking storage', async () => {
		const p = await seedUser(db, { groups: MEMBER });
		const a = await seedUser(db, { groups: MEMBER });
		const b = await seedUser(db, { groups: MEMBER });
		const t = await seedTask(db, {
			creatorId: p.id,
			state: 'taken',
			assigneeId: a.id,
			dueAt: new Date(Date.now() + 86_400_000)
		});
		const exists = vi.spyOn(memory.store, 'exists');
		const res = await act(b, t.id, 'submit', {
			bodyMd: 'I did all of it.',
			images: ['0123456789abcdef.webp']
		});
		expect(res.status).toBe(403);
		expect(exists).not.toHaveBeenCalled();
		exists.mockRestore();
	});

	it('refuses a javascript link in a proof with 400', async () => {
		const p = await seedUser(db, { groups: MEMBER });
		const a = await seedUser(db, { groups: MEMBER });
		const t = await seedTask(db, {
			creatorId: p.id,
			state: 'taken',
			assigneeId: a.id,
			dueAt: new Date(Date.now() + 86_400_000)
		});
		const res = await act(a, t.id, 'submit', {
			bodyMd: 'I did all of it.',
			links: ['javascript:alert(1)']
		});
		expect(res.status).toBe(400);
		expect(db.select().from(schema.tasks).where(eq(schema.tasks.id, t.id)).get()?.state).toBe(
			'taken'
		);
	});
});

describe('proof photos', () => {
	async function held() {
		const p = await seedUser(db, { groups: MEMBER });
		const a = await seedUser(db, { groups: MEMBER });
		const t = await seedTask(db, {
			creatorId: p.id,
			state: 'taken',
			assigneeId: a.id,
			dueAt: new Date(Date.now() + 86_400_000)
		});
		return { p, a, t };
	}

	it('stores a WebP under the task and sends it in by name', async () => {
		const { a, t } = await held();
		const up = await uploadImage(a, t.id, webpLossy(800, 600));
		expect(up.status).toBe(200);
		const name = (up.body as { name: string }).name;
		expect(name).toMatch(/^[a-f0-9]{16}\.webp$/);
		expect(memory.store.objects.has(`tasks/${t.id}/${name}`)).toBe(true);

		const sent = await act(a, t.id, 'submit', { bodyMd: 'Here are the photos.', images: [name] });
		expect(sent.status).toBe(200);

		const r = await seedUser(db, { groups: MEMBER });
		const res = await get(r, t.id, name);
		expect(res.status).toBe(200);
		expect(res.headers?.get('Content-Type')).toBe('image/webp');
		expect(res.headers?.get('X-Content-Type-Options')).toBe('nosniff');
		expect(res.headers?.get('Cache-Control')).toContain('private');
	});

	it('refuses PNG bytes labelled as WebP', async () => {
		const { a, t } = await held();
		const res = await uploadImage(a, t.id, png(100, 100), 'image/webp');
		expect(res.status).toBe(400);
		expect(memory.store.objects.size).toBe(0);
	});

	it('refuses a JPEG that still has EXIF', async () => {
		const { a, t } = await held();
		expect((await uploadImage(a, t.id, jpeg(100, 100, { metadata: 'exif' }))).status).toBe(400);
		expect(memory.store.objects.size).toBe(0);
	});

	it('refuses a photo larger than 1600 px', async () => {
		const { a, t } = await held();
		expect((await uploadImage(a, t.id, webpLossy(2000, 1000))).status).toBe(400);
	});

	it('refuses someone who is not doing the task', async () => {
		const { t } = await held();
		const other = await seedUser(db, { groups: MEMBER });
		expect((await uploadImage(other, t.id, webpLossy(100, 100))).status).toBe(403);
	});

	it('refuses a file name from another task', async () => {
		const { a, t } = await held();
		const { a: b, t: t2 } = await held();
		const up = await uploadImage(b, t2.id, webpLossy(100, 100));
		const name = (up.body as { name: string }).name;
		expect(
			(await act(a, t.id, 'submit', { bodyMd: 'Here is my work.', images: [name] })).status
		).toBe(400);
	});

	it('serves nothing a proof does not list, and refuses odd names', async () => {
		const { a, t } = await held();
		const up = await uploadImage(a, t.id, webpLossy(100, 100));
		const name = (up.body as { name: string }).name;
		expect((await get(a, t.id, name)).status).toBe(404);
		expect((await get(a, t.id, '..%2Favatars%2Fx.webp')).status).toBe(400);
		expect((await get(a, t.id, '../x.webp')).status).toBe(400);
	});
});

describe('old Puckstack links', () => {
	it('sends a task id to its task and a quest id to step 1', async () => {
		const u = await seedUser(db, { groups: MEMBER });
		const t = await seedTask(db, { creatorId: u.id, legacyPuckstackId: 'ps-task-1' });
		const [g] = db
			.insert(schema.taskGroups)
			.values({ title: 'Quest', legacyPuckstackId: 'ps-quest-1', createdAt: new Date() })
			.returning()
			.all();
		await seedTask(db, { creatorId: u.id, groupId: g.id, stepIndex: 1 });
		const s1 = await seedTask(db, { creatorId: u.id, groupId: g.id, stepIndex: 0 });

		const run = (id: string) =>
			outcome(() => legacy.load({ locals: locals(u), params: { puckstackId: id } } as never));
		expect((await run('ps-task-1')).location).toBe(`/tasks/${t.id}`);
		expect((await run('ps-quest-1')).location).toBe(`/tasks/${s1.id}`);
		expect((await run('nope')).status).toBe(404);
	});
});
