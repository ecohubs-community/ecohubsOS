/**
 * `$lib/server/storage` must import cleanly without S3 settings (the build and
 * every spec import routes that use it) and fail only when actually used.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

describe('$lib/server/storage', () => {
	it('imports without configuration and names what is missing on first use', async () => {
		const storage = await import('./storage');
		await expect(storage.put('k', new Uint8Array(), 'image/webp')).rejects.toThrow(
			'Storage is not configured: S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY not set'
		);
		await expect(storage.get('k')).rejects.toThrow('Storage is not configured');
		await expect(storage.exists('k')).rejects.toThrow('Storage is not configured');
		await expect(storage.delete('k')).rejects.toThrow('Storage is not configured');
	});
});
