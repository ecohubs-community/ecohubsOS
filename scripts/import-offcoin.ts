/**
 * Import Offcoin's ECO and XP history into the ecohubsOS ledger.
 *
 * Cutover only: after Offcoin is frozen and backed up, and after
 * `drizzle/0007_ledger.sql` is applied to the target. Always dry-run first and
 * read the report.
 *
 *   node scripts/import-offcoin.ts \
 *     --offcoin-db <copy of offcoin local.db> \
 *     --target-db <ecohubsOS database> \
 *     --puckstack-db <copy of puckstack db> \
 *     --workspace-id <Puckstack workspace uuid> \
 *     --dry-run
 *
 * Offcoin and Puckstack are opened read-only. The target is written in one
 * transaction, rolled back on --dry-run or when verification fails. Exits 1
 * when verification fails, 2 on bad arguments.
 *
 * Needs Node 24 (type stripping).
 */
import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { importOffcoin, formatReport } from '../src/lib/server/import/offcoin.ts';

const USAGE =
	'Usage: node scripts/import-offcoin.ts --offcoin-db <path> --target-db <path> --workspace-id <uuid> ' +
	'[--puckstack-db <path>] [--tenant ecohubs] [--export <path.json>] [--dry-run]';

let args;
try {
	args = parseArgs({
		options: {
			'offcoin-db': { type: 'string' },
			'target-db': { type: 'string' },
			'puckstack-db': { type: 'string' },
			'workspace-id': { type: 'string' },
			tenant: { type: 'string', default: 'ecohubs' },
			export: { type: 'string' },
			'dry-run': { type: 'boolean', default: false }
		},
		strict: true
	}).values;
} catch (err) {
	console.error((err as Error).message);
	console.error(USAGE);
	process.exit(2);
}

const offcoinPath = args['offcoin-db'];
const targetPath = args['target-db'];
const workspaceId = args['workspace-id'];
if (!offcoinPath || !targetPath || !workspaceId) {
	console.error(USAGE);
	process.exit(2);
}

const offcoin = new Database(offcoinPath, { readonly: true, fileMustExist: true });
const puckstack = args['puckstack-db']
	? new Database(args['puckstack-db'], { readonly: true, fileMustExist: true })
	: undefined;
const target = new Database(targetPath, { fileMustExist: true });
target.pragma('busy_timeout = 5000');

const report = importOffcoin({
	offcoin,
	target,
	puckstack,
	tenantSlug: args.tenant!,
	workspaceId,
	dryRun: args['dry-run']!
});

console.log(formatReport(report));

// Holds emails: written beside the target database, never into the repo.
// Written after the import has committed, so a failure here must not read as
// a failed import: it is reported and changes nothing about the exit code.
const exportPath = args.export ?? join(dirname(targetPath), 'offcoin-export.json');
try {
	writeFileSync(exportPath, JSON.stringify(report.exports, null, 2) + '\n');
	console.log(`\nAchievements and permissions written to ${exportPath}`);
} catch (err) {
	console.error(
		`\nCould not write ${exportPath} (${(err as Error).message}); pass --export <path> and re-run with --dry-run to get the file.`
	);
}

offcoin.close();
puckstack?.close();
target.close();
process.exit(report.problems.length === 0 ? 0 : 1);
