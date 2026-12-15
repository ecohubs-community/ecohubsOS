/**
 * Copy the avatars in data/avatars into the S3 bucket (SeaweedFS), under
 * `avatars/<file name>`, so the avatar URLs keep working after the move.
 *
 * Safe to run more than once: files already in the bucket are skipped. Only
 * files some member's avatar points at are copied (read from DATABASE_URL), so
 * a photo removed since the deploy isn't published again. Files that fail the
 * upload checks (for example a photo that still carries EXIF) are listed and
 * not copied; that member uploads again.
 *
 * Run from the app folder, with DATABASE_URL and the S3_* variables in .env
 * (Node ≥ 22.6):
 *
 *     node --experimental-strip-types --env-file=.env scripts/copy-avatars-to-storage.ts --dry-run
 *     node --experimental-strip-types --env-file=.env scripts/copy-avatars-to-storage.ts
 *
 * An optional folder argument replaces data/avatars (e.g. a rehearsal copy).
 * Exits 1 if any copy failed.
 */
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import Database from 'better-sqlite3';
import { createS3Storage, readStorageConfig, type Storage } from '../src/lib/server/s3-storage.ts';
import { copyAvatars } from '../src/lib/server/avatar-copy.ts';
import { avatarFilenameFromUrl } from '../src/lib/server/avatars.ts';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const unknown = args.filter((a) => a.startsWith('-') && a !== '--dry-run');
const folders = args.filter((a) => !a.startsWith('-'));

if (unknown.length > 0 || folders.length > 1) {
	console.error('Usage: copy-avatars-to-storage.ts [--dry-run] [folder]');
	process.exit(2);
}

const dir = resolve(folders[0] ?? 'data/avatars');
if (!existsSync(dir)) {
	console.error(`No such folder: ${dir}`);
	process.exit(2);
}

let storage: Storage;
try {
	storage = createS3Storage(readStorageConfig(process.env));
} catch (err) {
	console.error(err instanceof Error ? err.message : err);
	process.exit(2);
}

if (!process.env.DATABASE_URL) {
	console.error('DATABASE_URL not set');
	process.exit(2);
}
const sqlite = new Database(process.env.DATABASE_URL, { readonly: true, fileMustExist: true });
const rows = sqlite.prepare('SELECT avatar FROM user WHERE avatar IS NOT NULL').all() as {
	avatar: string;
}[];
sqlite.close();
const referenced = new Set(
	rows.map((r) => avatarFilenameFromUrl(r.avatar)).filter((f): f is string => f !== null)
);

const report = await copyAvatars({ dir, storage, referenced, dryRun });

const verb = dryRun ? 'to copy' : 'copied';
for (const file of report.copied) console.log(`${verb}: ${file}`);
for (const { file, reason } of report.skipped) console.log(`skipped: ${file} (${reason})`);
for (const { file, error } of report.failed) console.log(`FAILED: ${file} (${error})`);
for (const file of report.missing)
	console.log(`missing: ${file} (a member points at it; in neither the folder nor the bucket)`);

console.log(
	[
		dryRun ? 'Dry run, nothing written.' : '',
		`${report.copied.length} ${verb}`,
		`${report.present.length} already present`,
		`${report.skipped.length} skipped`,
		`${report.failed.length} failed`,
		`${report.unreferenced.length} not used by any member (left alone)`,
		`${report.missing.length} missing`,
		`${report.ignored.length} other files ignored`
	]
		.filter(Boolean)
		.join(' · ')
);

process.exit(report.failed.length > 0 ? 1 : 0);
