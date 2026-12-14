/**
 * Copy avatars from the old `data/avatars` folder into object storage.
 *
 * Idempotent: a key already in the bucket is left alone, so running it again
 * copies nothing. Only files a member's `user.avatar` points at are copied:
 * after the deploy, removing or replacing an avatar deletes it from the bucket
 * but leaves the old file in the folder, and copying it would publish a photo
 * the member took down back under its old URL. Files go through the upload checks first — except that PNG
 * is accepted, since older Safari uploaded PNGs and those were valid then — and
 * a file that fails is listed, not copied.
 *
 * Imports nothing from `$lib`, so `scripts/copy-avatars-to-storage.ts` can run
 * it with plain Node.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Storage } from './s3-storage.ts';
import { checkImage } from './image-check.ts';
import { AVATAR_FILENAME, AVATAR_POLICY, avatarKey } from './avatars.ts';

export type CopyReport = {
	/** Copied, or (in a dry run) would be copied. */
	copied: string[];
	present: string[];
	skipped: { file: string; reason: string }[];
	failed: { file: string; error: string }[];
	/** Avatar files no member points at; left alone. */
	unreferenced: string[];
	/** Files members point at that are neither in the folder nor in the bucket: broken avatars. */
	missing: string[];
	/** Names in the folder that aren't avatar files at all. */
	ignored: string[];
};

const COPY_POLICY = { ...AVATAR_POLICY, types: [...AVATAR_POLICY.types, 'png' as const] };

export async function copyAvatars(options: {
	dir: string;
	storage: Pick<Storage, 'exists' | 'put'>;
	/** File names some `user.avatar` points at; see `avatarFilenameFromUrl`. */
	referenced: ReadonlySet<string>;
	dryRun: boolean;
}): Promise<CopyReport> {
	const { dir, storage, referenced, dryRun } = options;
	const report: CopyReport = {
		copied: [],
		present: [],
		skipped: [],
		failed: [],
		unreferenced: [],
		missing: [],
		ignored: []
	};

	const names = (await readdir(dir, { withFileTypes: true }))
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.sort();

	for (const file of names) {
		if (!AVATAR_FILENAME.test(file)) {
			report.ignored.push(file);
			continue;
		}
		if (!referenced.has(file)) {
			report.unreferenced.push(file);
			continue;
		}
		const key = avatarKey(file);
		try {
			if (await storage.exists(key)) {
				report.present.push(file);
				continue;
			}
			const bytes = new Uint8Array(await readFile(join(dir, file)));
			const checked = checkImage(bytes, COPY_POLICY);
			if (!checked.ok) {
				report.skipped.push({ file, reason: checked.message });
				continue;
			}
			if (!dryRun) await storage.put(key, bytes, checked.contentType);
			report.copied.push(file);
		} catch (err) {
			report.failed.push({ file, error: err instanceof Error ? err.message : String(err) });
		}
	}
	// Avatars uploaded since the deploy live only in the bucket; those are fine.
	for (const file of [...referenced].sort()) {
		if (names.includes(file)) continue;
		try {
			if (!(await storage.exists(avatarKey(file)))) report.missing.push(file);
		} catch (err) {
			report.failed.push({ file, error: err instanceof Error ? err.message : String(err) });
		}
	}
	return report;
}
