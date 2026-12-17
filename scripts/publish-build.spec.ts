import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { publishBuild } from './publish-build.mjs';

let root: string;
const at = (...parts: string[]) => join(root, ...parts);

function write(dir: string, files: Record<string, string>) {
	for (const [file, content] of Object.entries(files)) {
		mkdirSync(dirname(at(dir, file)), { recursive: true });
		writeFileSync(at(dir, file), content);
	}
}

/** A build whose entry files and hashed files are named after `id`. */
function build(id: string, extra: Record<string, string> = {}) {
	rmSync(at('next'), { recursive: true, force: true });
	write('next', {
		'index.js': id,
		'handler.js': id,
		'server/index.js': id,
		'server/manifest.js': id,
		[`server/chunks/page-${id}.js`]: id,
		[`client/_app/immutable/nodes/0.${id}.js`]: id,
		'client/favicon.svg': 'same in every build',
		...extra
	});
}
const publish = (keep?: number) => publishBuild(at('next'), at('live'), at('history'), keep);

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'publish-build-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('publishBuild', () => {
	it('switches the entry files and keeps what the running app still loads', () => {
		write('live', {
			'index.js': 'old',
			'server/chunks/page-old.js': 'old',
			'client/_app/immutable/nodes/0.old.js': 'old'
		});
		build('new');
		publish();

		expect(readFileSync(at('live/index.js'), 'utf8')).toBe('new');
		expect(readFileSync(at('live/server/manifest.js'), 'utf8')).toBe('new');
		expect(existsSync(at('live/server/chunks/page-new.js'))).toBe(true);
		expect(existsSync(at('live/server/chunks/page-old.js'))).toBe(true);
		expect(existsSync(at('live/client/_app/immutable/nodes/0.old.js'))).toBe(true);
	});

	it('removes hashed files once enough newer builds exist', () => {
		for (const id of ['a', 'b', 'c', 'd']) {
			build(id);
			publish(3);
		}
		expect(readdirSync(at('live/server/chunks')).sort()).toEqual([
			'page-b.js',
			'page-c.js',
			'page-d.js'
		]);
		expect(readdirSync(at('history'))).toHaveLength(3);
	});

	it('keeps the live files when another build replaced the one it published', () => {
		build('a');
		publish();
		rmSync(at('live'), { recursive: true });
		write('live', { 'index.js': 'hand', 'server/chunks/page-hand.js': 'hand' });
		build('b');
		publish();
		expect(existsSync(at('live/server/chunks/page-hand.js'))).toBe(true);
	});

	it('orders builds by number, so the tenth does not count as older than the ninth', () => {
		for (let i = 1; i <= 12; i++) {
			build(`v${i}`);
			publish(2);
		}
		expect(readdirSync(at('live/server/chunks')).sort()).toEqual(['page-v11.js', 'page-v12.js']);
	});

	it('removes a static file as soon as a build no longer has it', () => {
		build('a', { 'client/private/photo.jpg': 'x' });
		publish();
		build('b');
		publish();
		expect(existsSync(at('live/client/private'))).toBe(false);
	});

	it('leaves unchanged files alone, so browsers can keep their copy', () => {
		build('a');
		publish();
		const past = new Date('2026-01-01T00:00:00Z');
		utimesSync(at('live/client/favicon.svg'), past, past);
		build('b');
		publish();
		expect(statSync(at('live/client/favicon.svg')).mtime).toEqual(past);
	});

	it('refuses an incomplete build and leaves the live one as it was', () => {
		build('a');
		publish();
		build('b');
		rmSync(at('next/server/manifest.js'));
		expect(() => publish()).toThrow('missing: server/manifest.js');
		expect(readFileSync(at('live/index.js'), 'utf8')).toBe('a');
		expect(existsSync(at('live/server/chunks/page-b.js'))).toBe(false);
	});
});
