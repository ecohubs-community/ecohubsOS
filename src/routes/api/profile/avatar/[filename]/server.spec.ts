/**
 * Serving avatars from storage. Browsers never read the bucket; this route
 * streams the object back, and only for names it could have written.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MemoryStorage } from '$lib/server/test/memory-storage';
import { webpLossy } from '$lib/server/test/image-fixtures';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

const memory = vi.hoisted(() => ({ store: undefined as unknown as MemoryStorage }));
vi.mock('$lib/server/storage', async () => {
	const { createMemoryStorage } = await import('$lib/server/test/memory-storage');
	memory.store = createMemoryStorage();
	return memory.store;
});

const { GET } = await import('./+server');

type Event = Parameters<typeof GET>[0];

async function get(filename: string) {
	try {
		return await GET({ params: { filename } } as unknown as Event);
	} catch (err) {
		const e = err as { status?: number };
		if (typeof e.status !== 'number') throw err;
		return new Response(null, { status: e.status });
	}
}

const FILE = '0123456789abcdef.webp';

beforeEach(() => {
	memory.store.objects.clear();
	vi.restoreAllMocks();
});

describe('GET /api/profile/avatar/[filename]', () => {
	it('streams a stored avatar with safe headers', async () => {
		const bytes = webpLossy(32, 32);
		memory.store.objects.set(`avatars/${FILE}`, { bytes, contentType: 'image/webp' });

		const res = await get(FILE);

		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Type')).toBe('image/webp');
		expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400, immutable');
		expect(res.headers.get('Content-Length')).toBe(String(bytes.length));
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
	});

	it('serves a legacy PNG stored under a .webp name as PNG', async () => {
		memory.store.objects.set(`avatars/${FILE}`, {
			bytes: Uint8Array.from([1]),
			contentType: 'image/png'
		});
		const res = await get(FILE);
		expect(res.headers.get('Content-Type')).toBe('image/png');
	});

	it('never passes through a content type that is not an image', async () => {
		memory.store.objects.set(`avatars/${FILE}`, {
			bytes: Uint8Array.from([1]),
			contentType: 'text/html'
		});
		const res = await get(FILE);
		expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
		expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
	});

	it.each([
		'../secret.webp',
		'ABCDEF0123456789.webp',
		'0123456789abcdef.svg',
		'0123456789abcde.webp'
	])('refuses the name %s', async (name) => {
		const spy = vi.spyOn(memory.store, 'get');
		expect((await get(name)).status).toBe(400);
		expect(spy).not.toHaveBeenCalled();
	});

	it('answers 404 for an avatar that is not stored', async () => {
		expect((await get(FILE)).status).toBe(404);
	});

	it('answers 500 when storage fails', async () => {
		vi.spyOn(memory.store, 'get').mockRejectedValue(new Error('SeaweedFS down'));
		expect((await get(FILE)).status).toBe(500);
	});
});
