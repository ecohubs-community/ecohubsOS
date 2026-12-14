/**
 * In-memory stand-in for `$lib/server/storage`, with the same exports and the
 * same behaviour (missing keys give `null` / `false`, deleting one is fine).
 *
 *     const memory = vi.hoisted(() => ({ store: undefined as MemoryStorage | undefined }));
 *     vi.mock('$lib/server/storage', async () => {
 *       const { createMemoryStorage } = await import('$lib/server/test/memory-storage');
 *       return (memory.store = createMemoryStorage());
 *     });
 *
 * `objects` lets a spec read back what was stored, or seed it.
 */
import type { Storage } from '../s3-storage';

export type MemoryObject = { bytes: Uint8Array; contentType: string };

export type MemoryStorage = Storage & { objects: Map<string, MemoryObject> };

export function createMemoryStorage(): MemoryStorage {
	const objects = new Map<string, MemoryObject>();
	return {
		objects,
		async put(key, bytes, contentType) {
			// Copy, so a caller reusing its buffer can't change what was stored.
			objects.set(key, { bytes: new Uint8Array(bytes), contentType });
		},
		async get(key) {
			const found = objects.get(key);
			if (!found) return null;
			const bytes = found.bytes;
			return {
				body: new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(new Uint8Array(bytes));
						controller.close();
					}
				}),
				contentType: found.contentType,
				contentLength: bytes.byteLength
			};
		},
		async delete(key) {
			objects.delete(key);
		},
		async exists(key) {
			return objects.has(key);
		}
	};
}
