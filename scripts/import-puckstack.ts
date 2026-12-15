/**
 * Import EcoHubs' Puckstack tasks, quests, comments, history and proofs into
 * the task board. Writes no ECO or XP: those arrive through the Offcoin import.
 *
 * Cutover only: after Puckstack is frozen and backed up, after
 * `drizzle/0008_tasks.sql` is applied and the Offcoin import has run, before
 * the ledger and task board PRs merge. Always dry-run first and read the
 * report.
 *
 *   node --experimental-strip-types --env-file=.env --env-file=puckstack-s3.env \
 *     scripts/import-puckstack.ts \
 *     --puckstack-db <copy of puckstack.db> \
 *     --target-db <ecohubsOS database> \
 *     --dry-run
 *
 * Images are read from Puckstack's bucket through the S3 API, with
 * PUCKSTACK_S3_ENDPOINT, PUCKSTACK_S3_REGION, PUCKSTACK_S3_BUCKET,
 * PUCKSTACK_S3_ACCESS_KEY_ID and PUCKSTACK_S3_SECRET_ACCESS_KEY (keep them in
 * a separate env file that is never committed), or from a local mirror of the
 * bucket with --images-dir. They are written to ecohubsOS's bucket with the
 * app's S3_* variables, or to a folder with --storage-dir (rehearsals only).
 * --no-images imports proofs without their images.
 *
 * Puckstack is opened read-only. The target database is written in one
 * transaction, rolled back on --dry-run or when verification fails. Exits 1
 * when verification fails, 2 on bad arguments or configuration.
 *
 * Node 22.6+ (type stripping).
 */
import { parseArgs } from 'node:util';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { existsSync } from 'node:fs';
import Database from 'better-sqlite3';
import { POLICY } from '../src/lib/policy.ts';
import { createS3Storage, readStorageConfig } from '../src/lib/server/s3-storage.ts';
import {
	dirImageSource,
	formatReport,
	importPuckstack,
	storageImageSource,
	type ImageSource,
	type ImageTarget
} from '../src/lib/server/import/puckstack.ts';

const USAGE =
	'Usage: node --experimental-strip-types scripts/import-puckstack.ts --puckstack-db <path> --target-db <path> ' +
	'[--workspace ecohubs] [--images-dir <dir> | --no-images] [--storage-dir <dir>] [--dry-run]';

function fail(message: string): never {
	console.error(message);
	console.error(USAGE);
	process.exit(2);
}

let args;
try {
	args = parseArgs({
		options: {
			'puckstack-db': { type: 'string' },
			'target-db': { type: 'string' },
			workspace: { type: 'string', default: 'ecohubs' },
			'images-dir': { type: 'string' },
			'storage-dir': { type: 'string' },
			'no-images': { type: 'boolean', default: false },
			'dry-run': { type: 'boolean', default: false }
		},
		strict: true
	}).values;
} catch (err) {
	fail((err as Error).message);
}

const puckstackPath = args['puckstack-db'];
const targetPath = args['target-db'];
if (!puckstackPath || !targetPath) fail('--puckstack-db and --target-db are required.');
for (const path of [puckstackPath, targetPath])
	if (!existsSync(path)) fail(`No such file: ${path}`);
if (args['no-images'] && (args['images-dir'] || args['storage-dir'])) {
	fail('--no-images cannot be combined with --images-dir or --storage-dir.');
}

/** A folder standing in for the bucket in a rehearsal: objects at their keys. */
function dirTarget(dir: string): ImageTarget {
	const root = resolve(dir);
	const pathOf = (key: string) => {
		const path = resolve(root, key);
		if (!path.startsWith(root + sep)) throw new Error(`Key outside the folder: ${key}`);
		return path;
	};
	return {
		async exists(key) {
			return existsSync(pathOf(key));
		},
		async put(key, bytes) {
			const path = pathOf(key);
			await mkdir(dirname(path), { recursive: true });
			// Written aside, then renamed: an interrupted run leaves no partial
			// file for the next run to take as already stored.
			const part = `${path}.${process.pid}.part`;
			await writeFile(part, bytes);
			await rename(part, path);
		}
	};
}

/** readStorageConfig names missing variables, never values; `prefix` says which set. */
function storageFrom(env: Record<string, string | undefined>, prefix: string) {
	const names = [
		'S3_ENDPOINT',
		'S3_REGION',
		'S3_BUCKET',
		'S3_ACCESS_KEY_ID',
		'S3_SECRET_ACCESS_KEY'
	];
	try {
		return createS3Storage(
			readStorageConfig(Object.fromEntries(names.map((n) => [n, env[prefix + n]])))
		);
	} catch (err) {
		const missing = names.filter((n) => !env[prefix + n]?.trim()).map((n) => prefix + n);
		fail(missing.length ? `Not set: ${missing.join(', ')}` : (err as Error).message);
	}
}

let images: { source: ImageSource; target: ImageTarget } | null = null;
if (!args['no-images']) {
	images = {
		// Puckstack's bucket (MinIO), or a local mirror of it for rehearsals.
		source: args['images-dir']
			? dirImageSource(args['images-dir'])
			: storageImageSource(storageFrom(process.env, 'PUCKSTACK_')),
		// ecohubsOS's bucket (SeaweedFS), or a folder for rehearsals.
		target: args['storage-dir'] ? dirTarget(args['storage-dir']) : storageFrom(process.env, '')
	};
}

const puckstack = new Database(puckstackPath, { readonly: true, fileMustExist: true });
const target = new Database(targetPath, { fileMustExist: true });
target.pragma('busy_timeout = 5000');
target.pragma('foreign_keys = ON');

let exitCode = 1;
try {
	const report = await importPuckstack({
		puckstack,
		target,
		workspaceSlug: args.workspace!,
		images,
		dryRun: args['dry-run']!,
		daysToFinish: POLICY.tasks.daysToFinish
	});
	console.log(formatReport(report));
	exitCode = report.problems.length === 0 ? 0 : 1;
} catch (err) {
	console.error(`Import stopped: ${(err as Error).message}`);
	exitCode = 1;
} finally {
	puckstack.close();
	target.close();
}
process.exit(exitCode);
