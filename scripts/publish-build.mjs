/**
 * Put a finished build where the running app lives, without breaking the app
 * that is still running from there. `scripts/deploy.sh` calls it:
 *
 *     node scripts/publish-build.mjs <new build> <live build> <history folder>
 *
 * The old process keeps answering for some seconds after a deploy, and loads
 * its code piece by piece. Browser tabs opened before the deploy do the same.
 * So the files with a hash in their name are never replaced, only added, and
 * the ones of the last KEEP builds stay. Everything else (the entry files and
 * plain static files) is swapped in one rename each, entry files last.
 */
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmdirSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEEP = 10;

/** Without these the app can't start, so a build that lacks one is not published. */
const ENTRY = ['server/manifest.js', 'server/index.js', 'handler.js', 'index.js'];

/** @param {string} file */
const isHashed = (file) =>
	file.startsWith('server/chunks/') || file.startsWith('client/_app/immutable/');

/** @param {string} file */
const order = (file) => (isHashed(file) ? 0 : ENTRY.includes(file) ? 2 + ENTRY.indexOf(file) : 1);

/**
 * Every file below `dir`, relative to it, with forward slashes.
 * @param {string} dir
 */
function list(dir) {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

/**
 * @param {string} a
 * @param {string} b
 */
function same(a, b) {
	return (
		existsSync(b) &&
		statSync(a).size === statSync(b).size &&
		readFileSync(a).equals(readFileSync(b))
	);
}

/** @param {string} dir */
function removeEmptyFolders(dir) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const child = join(dir, entry.name);
		removeEmptyFolders(child);
		if (readdirSync(child).length === 0) rmdirSync(child);
	}
}

/**
 * @param {string} next the finished build
 * @param {string} live the folder the app runs from
 * @param {string} history where the file lists of earlier builds are kept
 * @param {number} [keep] how many builds keep their hashed files
 * @returns {{ added: number, removed: number }}
 */
export function publishBuild(next, live, history, keep = KEEP) {
	const files = list(next);
	const missing = ENTRY.filter((file) => !files.includes(file));
	if (missing.length > 0) throw new Error(`Not a complete build, missing: ${missing.join(', ')}`);

	mkdirSync(history, { recursive: true });
	const lists = () =>
		readdirSync(history)
			.filter((name) => /^\d+\.json$/.test(name))
			.sort((a, b) => parseInt(a) - parseInt(b));

	let names = lists();
	let number = names.length > 0 ? parseInt(names[names.length - 1]) : 0;
	/** @param {string[]} content */
	const record = (content) => {
		// Renamed when complete: a half-written list would break every later deploy.
		const path = join(history, `${++number}.json`);
		writeFileSync(`${path}.writing`, JSON.stringify(content.filter(isHashed)));
		renameSync(`${path}.writing`, path);
	};

	/** @param {string} name @returns {string[]} */
	const read = (name) => JSON.parse(readFileSync(join(history, name), 'utf8'));

	// The app may be running from a build this script didn't make: on the first
	// run, or when something else built straight into the live folder.
	const listed = new Set(names.flatMap(read));
	const current = list(live);
	if (current.some((file) => isHashed(file) && !listed.has(file))) record(current);

	let added = 0;
	for (const file of files.sort((a, b) => order(a) - order(b))) {
		const from = join(next, file);
		const to = join(live, file);
		if (same(from, to)) continue;
		mkdirSync(dirname(to), { recursive: true });
		copyFileSync(from, `${to}.publishing`);
		renameSync(`${to}.publishing`, to);
		added++;
	}
	record(files);

	names = lists();
	for (const name of names.slice(0, -keep)) rmSync(join(history, name));
	const wanted = new Set(files);
	for (const name of names.slice(-keep)) {
		for (const file of read(name)) wanted.add(file);
	}

	let removed = 0;
	for (const file of list(live)) {
		if (wanted.has(file)) continue;
		rmSync(join(live, file));
		removed++;
	}
	removeEmptyFolders(live);
	return { added, removed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const [next, live, history] = process.argv.slice(2);
	if (!next || !live || !history) {
		console.error('Usage: publish-build.mjs <new build> <live build> <history folder>');
		process.exit(2);
	}
	const { added, removed } = publishBuild(next, live, history);
	console.log(`published: ${added} files added or changed, ${removed} old ones removed`);
}
