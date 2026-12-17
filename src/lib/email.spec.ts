import { beforeEach, describe, expect, it, vi } from 'vitest';

const { env, createTransport, sendMail } = vi.hoisted(() => {
	const sendMail = vi.fn(async () => ({ messageId: '1', accepted: [], rejected: [] }));
	return {
		env: {} as Record<string, string>,
		sendMail,
		createTransport: vi.fn(() => ({ sendMail }))
	};
});
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('nodemailer', () => ({ default: { createTransport } }));

beforeEach(() => {
	vi.resetModules();
	vi.clearAllMocks();
	for (const name of Object.keys(env)) delete env[name];
});

describe('email settings', () => {
	it('come from the running app, not from the build', async () => {
		Object.assign(env, {
			SMTP_HOST: 'mail.example.test',
			SMTP_PORT: '587',
			SMTP_USER: 'me@example.test',
			SMTP_PASSWORD: 'pass-1',
			EMAIL_FROM: 'from@example.test',
			EMAIL_FROM_NAME: 'Sender'
		});
		const { sendEmail } = await import('./email');
		await sendEmail({ to: 'a@example.test', subject: 's', text: 't', html: 'h' });

		expect(createTransport).toHaveBeenCalledWith(
			expect.objectContaining({
				host: 'mail.example.test',
				port: 587,
				secure: false,
				requireTLS: true,
				auth: { user: 'me@example.test', pass: 'pass-1' }
			})
		);
		expect(sendMail).toHaveBeenCalledWith(
			expect.objectContaining({ from: '"Sender" <from@example.test>' })
		);
	});
});
