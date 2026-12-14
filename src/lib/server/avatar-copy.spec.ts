import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyAvatars } from './avatar-copy';
import { createMemoryStorage, type MemoryStorage } from './test/memory-storage';
import { jpeg, png, webpLossy } from './test/image-fixtures';

let dir: string;
let storage: MemoryStorage;
let referenced: Set<string>;

const A = 'aaaaaaaaaaaaaaaa.webp';
const B = 'bbbbbbbbbbbbbbbb.webp';
const C = 'cccccccccccccccc.jpg';

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'avatars-'));
	storage = createMemoryStorage();
	referenced = new Set([A, B, C]);
	await writeFile(join(dir, A), webpLossy(256, 256));
	await writeFile(join(dir, B), webpLossy(512, 512));
	await writeFile(join(dir, C), jpeg(300, 300));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe('copyAvatars', () => {
	it('copies every avatar to avatars/<name> with its content type', async () => {
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.copied).toEqual([A, B, C]);
		expect(report.failed).toEqual([]);
		expect([...storage.objects.keys()].sort()).toEqual([
			`avatars/${A}`,
			`avatars/${B}`,
			`avatars/${C}`
		]);
		expect(storage.objects.get(`avatars/${C}`)?.contentType).toBe('image/jpeg');
	});

	it('copies nothing the second time', async () => {
		await copyAvatars({ dir, storage, referenced, dryRun: false });
		const put = vi.spyOn(storage, 'put');
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.copied).toEqual([]);
		expect(report.present).toEqual([A, B, C]);
		expect(put).not.toHaveBeenCalled();
	});

	it('writes nothing in a dry run but reports what it would copy', async () => {
		const report = await copyAvatars({ dir, storage, referenced, dryRun: true });
		expect(report.copied).toEqual([A, B, C]);
		expect(storage.objects.size).toBe(0);
	});

	it('skips and lists a file that fails the upload checks', async () => {
		const bad = 'dddddddddddddddd.webp';
		referenced.add(bad);
		await writeFile(join(dir, bad), jpeg(10, 10, { metadata: 'exif' }));
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.skipped).toEqual([{ file: bad, reason: expect.stringMatching(/metadata/) }]);
		expect(storage.objects.has(`avatars/${bad}`)).toBe(false);
	});

	it('copies a legacy PNG named .webp under its name, as PNG', async () => {
		const legacy = 'eeeeeeeeeeeeeeee.webp';
		referenced.add(legacy);
		await writeFile(join(dir, legacy), png(400, 400));
		await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(storage.objects.get(`avatars/${legacy}`)?.contentType).toBe('image/png');
	});

	it('leaves alone a file no member points at', async () => {
		// E.g. a photo removed after the deploy: the bucket copy was deleted, the
		// old file is still in the folder, and copying it would publish it again.
		referenced.delete(B);
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.unreferenced).toEqual([B]);
		expect(report.copied).toEqual([A, C]);
		expect(storage.objects.has(`avatars/${B}`)).toBe(false);
	});

	it('lists avatars members point at that are not in the folder', async () => {
		referenced.add('9999999999999999.webp');
		// Uploaded since the deploy: only in the bucket, and that's fine.
		referenced.add('8888888888888888.webp');
		storage.objects.set('avatars/8888888888888888.webp', {
			bytes: webpLossy(1, 1),
			contentType: 'image/webp'
		});
		const report = await copyAvatars({ dir, storage, referenced, dryRun: true });
		expect(report.missing).toEqual(['9999999999999999.webp']);
	});

	it('ignores files and folders that are not avatars', async () => {
		await writeFile(join(dir, '.DS_Store'), 'x');
		await writeFile(join(dir, 'notes.txt'), 'x');
		await mkdir(join(dir, 'ffffffffffffffff.webp'));
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.ignored).toEqual(['.DS_Store', 'notes.txt']);
		expect(report.copied).toEqual([A, B, C]);
	});

	it('reports a failed copy and carries on with the rest', async () => {
		const put = storage.put.bind(storage);
		vi.spyOn(storage, 'put').mockImplementation(async (key, ...rest) => {
			if (key === `avatars/${B}`) throw new Error('SeaweedFS hiccup');
			return put(key, ...rest);
		});
		const report = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(report.failed).toEqual([{ file: B, error: 'SeaweedFS hiccup' }]);
		expect(report.copied).toEqual([A, C]);
		// …and a rerun picks up just the one that failed.
		vi.restoreAllMocks();
		const again = await copyAvatars({ dir, storage, referenced, dryRun: false });
		expect(again.copied).toEqual([B]);
	});

	it('rejects when the folder does not exist', async () => {
		await expect(
			copyAvatars({ dir: join(dir, 'missing'), storage, referenced, dryRun: false })
		).rejects.toThrow();
	});
});
