/**
 * Avatar upload and removal, against the in-memory storage stand-in and the
 * fixture database.
 *
 * The upload used to trust the browser's declared type, so any bytes labelled
 * `image/webp` were stored and served from our domain, and a photo's EXIF
 * (which can hold the GPS position of someone's home) was kept. It also
 * deleted the old avatar before writing the new one, so a failed write left
 * the member with none.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import type { MemoryStorage } from '$lib/server/test/memory-storage';
import { html, jpeg, png, webpExtended, webpLossy } from '$lib/server/test/image-fixtures';
import * as schema from '$lib/server/db/schema';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const memory = vi.hoisted(() => ({ store: undefined as unknown as MemoryStorage }));
vi.mock('$lib/server/storage', async () => {
	const { createMemoryStorage } = await import('$lib/server/test/memory-storage');
	memory.store = createMemoryStorage();
	return memory.store;
});

const { POST, DELETE } = await import('./+server');

type Event = Parameters<typeof POST>[0];

function post(userId: string | null, file: Uint8Array | null, declaredType = 'image/webp') {
	const body = new FormData();
	if (file)
		body.append('avatar', new File([file as BlobPart], 'avatar.webp', { type: declaredType }));
	return POST({
		request: new Request('http://os.test/api/profile/avatar', { method: 'POST', body }),
		locals: { user: userId ? { id: userId } : null }
	} as unknown as Event);
}

function del(userId: string | null) {
	return DELETE({ locals: { user: userId ? { id: userId } : null } } as unknown as Event);
}

/** Runs a handler that may throw SvelteKit's `error()`; returns status and message. */
async function outcome(run: () => Response | Promise<Response>) {
	try {
		const res = await run();
		return { status: res.status, body: await res.json() };
	} catch (err) {
		const e = err as { status?: number; body?: { message?: string } };
		if (typeof e.status !== 'number') throw err;
		return { status: e.status, body: e.body };
	}
}

async function avatarOf(userId: string) {
	const row = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
	return row?.avatar ?? null;
}

const OLD_FILE = 'aaaaaaaaaaaaaaaa.webp';
const OLD_URL = `/api/profile/avatar/${OLD_FILE}`;

beforeEach(() => {
	memory.store.objects.clear();
	vi.restoreAllMocks();
});

describe('POST /api/profile/avatar', () => {
	it('stores a WebP whatever type the browser declared, under a fresh key', async () => {
		const u = await seedUser(db);
		const file = webpLossy(512, 512);

		const res = await outcome(() => post(u.id, file, 'application/octet-stream'));

		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);
		expect(res.body.avatarUrl).toMatch(/^\/api\/profile\/avatar\/[a-f0-9]{16}\.webp$/);
		expect(await avatarOf(u.id)).toBe(res.body.avatarUrl);
		const key = `avatars/${res.body.avatarUrl.split('/').pop()}`;
		expect(memory.store.objects.get(key)).toEqual({ bytes: file, contentType: 'image/webp' });
	});

	it('stores a JPEG as .jpg with its own content type', async () => {
		const u = await seedUser(db);
		const res = await outcome(() => post(u.id, jpeg(800, 600), 'image/webp'));
		expect(res.status).toBe(200);
		expect(res.body.avatarUrl).toMatch(/\.jpg$/);
		const key = `avatars/${res.body.avatarUrl.split('/').pop()}`;
		expect(memory.store.objects.get(key)?.contentType).toBe('image/jpeg');
	});

	it('gives each upload a different name', async () => {
		const u = await seedUser(db);
		const a = await outcome(() => post(u.id, webpLossy(10, 10)));
		const b = await outcome(() => post(u.id, webpLossy(10, 10)));
		expect(a.body.avatarUrl).not.toBe(b.body.avatarUrl);
	});

	it.each([
		['HTML declared as WebP', html(), /isn’t an image we accept/],
		['a PNG', png(64, 64), /Only WebP or JPEG/],
		['a JPEG with EXIF', jpeg(64, 64, { metadata: 'exif' }), /metadata/],
		['a WebP with XMP', webpExtended(64, 64, { metadata: 'xmp' }), /metadata/],
		['an image wider than 1600 px', webpLossy(1601, 100), /1600 × 1600/],
		['an image higher than 1600 px', jpeg(100, 1601), /1600 × 1600/],
		['a file over 2 MB', new Uint8Array(2 * 1024 * 1024 + 1), /2 MB/],
		['a truncated header', webpLossy(64, 64).slice(0, 20), /incomplete or damaged/]
	])('refuses %s and changes nothing', async (_, file, message) => {
		const u = await seedUser(db, { avatar: OLD_URL });
		memory.store.objects.set(`avatars/${OLD_FILE}`, {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});

		const res = await outcome(() => post(u.id, file));

		expect(res.status).toBe(400);
		expect(res.body.message).toMatch(message);
		expect(await avatarOf(u.id)).toBe(OLD_URL);
		expect([...memory.store.objects.keys()]).toEqual([`avatars/${OLD_FILE}`]);
	});

	it('refuses a request without a file', async () => {
		const u = await seedUser(db);
		const res = await outcome(() => post(u.id, null));
		expect(res.status).toBe(400);
	});

	it('answers 400, not 500, to a body that is not multipart', async () => {
		const u = await seedUser(db);
		const res = await outcome(() =>
			POST({
				request: new Request('http://os.test/api/profile/avatar', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				}),
				locals: { user: { id: u.id } }
			} as unknown as Event)
		);
		expect(res.status).toBe(400);
	});

	it('refuses a caller without a session', async () => {
		const res = await outcome(() => post(null, webpLossy(10, 10)));
		expect(res.status).toBe(401);
		expect(memory.store.objects.size).toBe(0);
	});

	it('deletes the old avatar only after the new one is stored and saved', async () => {
		const u = await seedUser(db, { avatar: OLD_URL });
		memory.store.objects.set(`avatars/${OLD_FILE}`, {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});
		const order: string[] = [];
		const put = memory.store.put.bind(memory.store);
		vi.spyOn(memory.store, 'put').mockImplementation(async (...args) => {
			order.push(`put ${args[0]}`);
			return put(...args);
		});
		const remove = memory.store.delete.bind(memory.store);
		vi.spyOn(memory.store, 'delete').mockImplementation(async (key) => {
			order.push(`delete ${key} (avatar then: ${await avatarOf(u.id)})`);
			return remove(key);
		});

		const res = await outcome(() => post(u.id, webpLossy(10, 10)));

		const newKey = `avatars/${res.body.avatarUrl.split('/').pop()}`;
		expect(order).toEqual([
			`put ${newKey}`,
			`delete avatars/${OLD_FILE} (avatar then: ${res.body.avatarUrl})`
		]);
		expect([...memory.store.objects.keys()]).toEqual([newKey]);
	});

	it('keeps the old avatar when storing the new one fails', async () => {
		const u = await seedUser(db, { avatar: OLD_URL });
		memory.store.objects.set(`avatars/${OLD_FILE}`, {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});
		vi.spyOn(memory.store, 'put').mockRejectedValue(new Error('SeaweedFS down'));

		const res = await outcome(() => post(u.id, webpLossy(10, 10)));

		expect(res.status).toBe(500);
		expect(await avatarOf(u.id)).toBe(OLD_URL);
		expect([...memory.store.objects.keys()]).toEqual([`avatars/${OLD_FILE}`]);
	});

	it('drops the new object again when saving the URL fails', async () => {
		const u = await seedUser(db, { avatar: OLD_URL });
		memory.store.objects.set(`avatars/${OLD_FILE}`, {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});
		vi.spyOn(db, 'update').mockImplementation(() => {
			throw new Error('database is locked');
		});

		const res = await outcome(() => post(u.id, webpLossy(10, 10)));

		expect(res.status).toBe(500);
		expect(await avatarOf(u.id)).toBe(OLD_URL);
		expect([...memory.store.objects.keys()]).toEqual([`avatars/${OLD_FILE}`]);
	});

	it('still succeeds when the old object cannot be deleted', async () => {
		const u = await seedUser(db, { avatar: OLD_URL });
		vi.spyOn(memory.store, 'delete').mockRejectedValue(new Error('SeaweedFS hiccup'));

		const res = await outcome(() => post(u.id, webpLossy(10, 10)));

		expect(res.status).toBe(200);
		expect(await avatarOf(u.id)).toBe(res.body.avatarUrl);
	});

	it.each([
		['an outside URL', 'https://example.com/me.jpg'],
		['a path with traversal', '/api/profile/avatar/../../secrets'],
		['a bare file name', OLD_FILE]
	])('never turns %s in user.avatar into a delete', async (_, value) => {
		const u = await seedUser(db, { avatar: value });
		const spy = vi.spyOn(memory.store, 'delete');

		const res = await outcome(() => post(u.id, webpLossy(10, 10)));

		expect(res.status).toBe(200);
		expect(spy).not.toHaveBeenCalled();
	});
});

describe('DELETE /api/profile/avatar', () => {
	it('clears the avatar and deletes its object', async () => {
		const u = await seedUser(db, { avatar: OLD_URL });
		memory.store.objects.set(`avatars/${OLD_FILE}`, {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});

		const res = await outcome(() => del(u.id));

		expect(res).toEqual({ status: 200, body: { success: true } });
		expect(await avatarOf(u.id)).toBeNull();
		expect(memory.store.objects.size).toBe(0);
	});

	it('works for a member without an avatar', async () => {
		const u = await seedUser(db);
		const res = await outcome(() => del(u.id));
		expect(res.status).toBe(200);
	});

	it('refuses a caller without a session', async () => {
		const res = await outcome(() => del(null));
		expect(res.status).toBe(401);
	});
});
