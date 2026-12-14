/**
 * The app's object storage: one private bucket on SeaweedFS (S3 API).
 *
 * Every upload goes through here; nothing else talks to the S3 client, and
 * browsers never read the bucket — routes stream objects back themselves.
 *
 *     import * as storage from '$lib/server/storage';
 *     await storage.put('avatars/abc.webp', bytes, 'image/webp');
 *     await storage.delete('avatars/abc.webp');
 *
 * The client is built on first use, so importing this never throws; a missing
 * `S3_*` variable fails the first call instead, naming the variable.
 *
 * Specs replace the module with the in-memory stand-in:
 *
 *     vi.mock('$lib/server/storage', async () =>
 *       (await import('$lib/server/test/memory-storage')).createMemoryStorage());
 */
import { env } from '$env/dynamic/private';
import { createS3Storage, readStorageConfig, type Storage, type StoredObject } from './s3-storage';

export type { Storage, StoredObject } from './s3-storage';

let instance: Storage | undefined;

function storage(): Storage {
	instance ??= createS3Storage(readStorageConfig(env));
	return instance;
}

// Async, so a missing variable rejects like any other storage error instead of
// throwing at the call.
export async function put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
	return storage().put(key, bytes, contentType);
}

export async function get(key: string): Promise<StoredObject | null> {
	return storage().get(key);
}

export async function exists(key: string): Promise<boolean> {
	return storage().exists(key);
}

async function remove(key: string): Promise<void> {
	return storage().delete(key);
}

// `delete` is a reserved word, so it can't name a function — but it can name an
// export, which reads as `storage.delete(key)` at the call site.
export { remove as delete };
