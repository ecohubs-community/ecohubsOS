import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { DISCORD_NEWS_CHANNEL_ID: 'news', DISCORD_BOT_TOKEN: 'test-token' }
}));

const { sendDiscordMessage } = await import('./discord');

afterEach(() => vi.unstubAllGlobals());

describe('sendDiscordMessage', () => {
	it('never pings anyone, whatever the text says', async () => {
		const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);

		await sendDiscordMessage({ content: '@everyone help with the site <@123>' });

		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.allowed_mentions).toEqual({ parse: [] });
		expect(body.content).toContain('@everyone');
	});
});
