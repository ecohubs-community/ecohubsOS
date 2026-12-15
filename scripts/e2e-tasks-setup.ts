/**
 * A scratch database and signed sessions for the task board's Playwright run
 * (`e2e/tasks.test.ts`) and for clicking through the pages locally. Authentik
 * can't be scripted, so this skips the login: it seeds three people with
 * sessions and writes Playwright storage states holding their session cookies.
 *
 *   - poster:   Member, Level 2 (can post a task with steps), with ECO to give
 *   - taker:    Member, Level 1
 *   - reviewer: Steward, with ECO to give
 *
 * The schema is the app's own (`drizzle-kit export`), so the pages load as
 * they do in production. Nothing here touches a real database or secret: the
 * database path and the signing secret are arguments, and the dev server must
 * be started with the same secret as `BETTER_AUTH_SECRET`.
 *
 *     node --experimental-strip-types scripts/e2e-tasks-setup.ts <db path> <test secret> <out dir>
 *
 * Writes `<out dir>/{poster,taker,reviewer}.json`. Replaces the database file.
 */
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const [dbArg, secret, outArg] = process.argv.slice(2);
if (!dbArg || !secret || !outArg) {
	console.error('Usage: e2e-tasks-setup.ts <db path> <test secret> <out dir>');
	process.exit(2);
}
const dbPath = resolve(dbArg);
const outDir = resolve(outArg);

const schemaSql = execFileSync('npx', ['drizzle-kit', 'export', '--sql'], {
	env: { ...process.env, DATABASE_URL: dbPath },
	encoding: 'utf8'
});

mkdirSync(dirname(dbPath), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
const db = new Database(dbPath);
db.exec(schemaSql.replaceAll('--> statement-breakpoint', ''));

const now = Math.floor(Date.now() / 1000);
const PEOPLE = [
	{ id: 'e2e-poster', name: 'Paula Poster', groups: ['EcoHubs Member'], xp: 450, eco: 300 },
	{ id: 'e2e-taker', name: 'Tomás Taker', groups: ['EcoHubs Member'], xp: 120, eco: 0 },
	{ id: 'e2e-reviewer', name: 'Rita Reviewer', groups: ['EcoHubs Steward'], xp: 0, eco: 100 }
] as const;

const insertUser = db.prepare(`
	INSERT INTO user (id, name, email, email_verified, created_at, updated_at, groups,
		onboarding_progress, onboarding_started_at, onboarding_completed_at, membership_status, xp, eco)
	VALUES (@id, @name, @email, 1, @now, @now, @groups, @progress, @now, @now, 'active', @xp, @eco)
`);
const insertSession = db.prepare(`
	INSERT INTO session (id, user_id, token, expires_at, created_at, updated_at)
	VALUES (@id, @userId, @token, @expires, @now, @now)
`);

/** better-auth's signed cookie: `<token>.<base64 HMAC-SHA256 of the token>`, URL-encoded. */
function signed(token: string): string {
	const sig = createHmac('sha256', secret).update(token).digest('base64');
	return encodeURIComponent(`${token}.${sig}`);
}

mkdirSync(outDir, { recursive: true });
for (const p of PEOPLE) {
	insertUser.run({
		id: p.id,
		name: p.name,
		email: `${p.id}@example.test`,
		now,
		groups: JSON.stringify(p.groups),
		progress: JSON.stringify({ 'manifesto-sign': true }),
		xp: p.xp,
		eco: p.eco
	});
	const token = randomBytes(24).toString('hex');
	insertSession.run({ id: `s-${p.id}`, userId: p.id, token, expires: now + 7 * 86400, now });
	const state = {
		cookies: [
			{
				name: 'better-auth.session_token',
				value: signed(token),
				domain: 'localhost',
				path: '/',
				expires: now + 7 * 86400,
				httpOnly: true,
				secure: false,
				sameSite: 'Lax'
			}
		],
		origins: []
	};
	writeFileSync(
		join(outDir, `${p.id.replace('e2e-', '')}.json`),
		JSON.stringify(state, null, '\t')
	);
}
db.close();
console.log(`Seeded ${PEOPLE.length} people into ${dbPath}; storage states in ${outDir}`);
