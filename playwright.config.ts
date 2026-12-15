import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Every variable `.env.example` names, blank. `vite dev` fills anything not
 * set here from a local `.env`, which can hold real tokens: without this a run
 * in a working checkout would post to the real Discord channel.
 */
function blankEnv(): Record<string, string> {
	const names = readFileSync('.env.example', 'utf8').match(/^[A-Z][A-Z0-9_]*(?==)/gm) ?? [];
	// Read by the app but missing from .env.example.
	const unlisted = [
		'DISCORD_GUILD_ID',
		'DISCORD_MEMBER_ROLE_ID',
		'DISCORD_INVITE_URL',
		'GHOST_URL',
		'GHOST_ADMIN_API_KEY',
		'GHOST_CONTENT_API_KEY',
		'SAFE_DELEGATOR_PRIVATE_KEY'
	];
	return Object.fromEntries([...names, ...unlisted].map((n) => [n, '']));
}

// `E2E_TASKS=1` runs only the task board flow, against a dev server on a
// scratch database with seeded sessions (scripts/e2e-tasks-setup.ts). The
// secret below signs those test sessions and nothing else.
const tasks = process.env.E2E_TASKS === '1';
const scratch = join(tmpdir(), 'ecohubs-e2e-tasks');
const secret = 'e2e-only-session-signing-secret-0123456789';
const port = 5197;
const origin = `http://localhost:${port}`;

if (tasks) process.env.E2E_TASKS_AUTH = join(scratch, 'auth');

export default defineConfig(
	tasks
		? {
				testDir: 'e2e',
				testMatch: 'tasks.test.ts',
				use: { baseURL: origin },
				webServer: {
					command: [
						`node --experimental-strip-types scripts/e2e-tasks-setup.ts ${scratch}/e2e.db ${secret} ${scratch}/auth`,
						`npx vite dev --port ${port} --strictPort`
					].join(' && '),
					port,
					reuseExistingServer: false,
					timeout: 180_000,
					env: {
						...blankEnv(),
						DATABASE_URL: `${scratch}/e2e.db`,
						BETTER_AUTH_SECRET: secret,
						BETTER_AUTH_URL: origin,
						VITE_PUBLIC_APP_URL: origin,
						// Placeholders: no mail, forum or login provider is reached.
						SMTP_HOST: '127.0.0.1',
						SMTP_PORT: '1',
						SMTP_USER: 'x',
						SMTP_PASSWORD: 'x',
						SMTP_SECURE: 'false',
						EMAIL_FROM: 'e2e@example.test',
						EMAIL_FROM_NAME: 'e2e',
						FLARUM_API_URL: 'http://127.0.0.1:1',
						FLARUM_API_KEY: 'x',
						AUTHENTIK_ISSUER_URL: 'http://127.0.0.1:1/application/o/x/',
						AUTHENTIK_CLIENT_ID: 'x',
						AUTHENTIK_CLIENT_SECRET: 'x'
					}
				}
			}
		: {
				webServer: { command: 'npm run build && npm run preview', port: 4173 },
				testDir: 'e2e',
				testIgnore: 'tasks.test.ts'
			}
);
