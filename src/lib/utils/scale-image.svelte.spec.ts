/**
 * Runs in real Chromium (the `client` project), so the canvas encoders are the
 * browser's own. The server accepts only WebP or JPEG; older Safari answers a
 * WebP request with a PNG, which is simulated here.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { scaleImage, stripJpegMetadata, uploadName } from './scale-image';
// Pure byte parsing, safe in the browser: checks the server would accept what
// this browser actually produces.
import { checkImage } from '$lib/server/image-check';
import { AVATAR_POLICY } from '$lib/server/avatars';

/**
 * What Safari's engine really returns for `canvas.toBlob(cb, 'image/jpeg')`:
 * a 32×24 canvas drawn and encoded in WebKit on macOS. The EXIF block in it is
 * Apple's encoder's own; the canvas had none.
 */
const SAFARI_JPEG =
	'/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAIKADAAQAAAABAAAAGAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAGAAgAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAQEBAQEBAgEBAgMCAgIDBAMDAwMEBgQEBAQEBgcGBgYGBgYHBwcHBwcHBwgICAgICAkJCQkJCwsLCwsLCwsLC//bAEMBAgICAwMDBQMDBQsIBggLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLC//dAAQAAv/aAAwDAQACEQMRAD8AwfgF8Av+F4/2t/xNv7L/ALL8j/lh5/mef5n+2mMbPfOa9F+LH7If/Cr/AIf6h46/4SH7d9h8r9x9k8rd5siR/e81sY3Z6Hpij9kP4sfD/wCF/wDwkP8AwnWofYft32TyP3Uku7yvN3f6tWxjcOuOvFe0ftC/tC/B/wAc/B/V/C3hbV/tV/dfZ/Ki+zzpu2Txu3zOgUYVSeTX8u8R8R8f0eP4YDAQq/2X7XDptYdShySVP2v732bdrufNLn93XVW05eHOHOAK3AE8fj50v7U9liGk8Q4z54up7L917RK9lDljye9po76/mRRRRX9LH80n/9D5XooorjP5fCiiigD/2Q==';

function safariJpeg(): Blob {
	const bytes = Uint8Array.from(atob(SAFARI_JPEG), (c) => c.charCodeAt(0));
	return new Blob([bytes], { type: 'image/jpeg' });
}

async function serverAccepts(blob: Blob) {
	return checkImage(new Uint8Array(await blob.arrayBuffer()), AVATAR_POLICY);
}

async function photo(width: number, height: number): Promise<Blob> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#3a7';
	ctx.fillRect(0, 0, width, height);
	return new Promise((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
}

async function sizeOf(blob: Blob) {
	const bitmap = await createImageBitmap(blob);
	return { width: bitmap.width, height: bitmap.height };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('scaleImage', () => {
	it('shrinks to the long side and encodes WebP', async () => {
		const out = await scaleImage(await photo(2000, 1000), 1024);
		expect(out.type).toBe('image/webp');
		expect(await sizeOf(out)).toEqual({ width: 1024, height: 512 });
		expect(uploadName(out)).toBe('avatar.webp');
		expect(uploadName(out, 'proof')).toBe('proof.webp');
		expect(await serverAccepts(out)).toMatchObject({ ok: true, type: 'webp', width: 1024 });
	});

	it('never enlarges a small photo', async () => {
		const out = await scaleImage(await photo(300, 200), 1024);
		expect(await sizeOf(out)).toEqual({ width: 300, height: 200 });
	});

	it('falls back to JPEG when the browser hands back PNG for WebP', async () => {
		const real = HTMLCanvasElement.prototype.toBlob;
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
			this: HTMLCanvasElement,
			callback,
			type,
			quality
		) {
			// What older Safari does: ignore the WebP request.
			return real.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
		});
		const out = await scaleImage(await photo(800, 600), 1024);
		expect(out.type).toBe('image/jpeg');
		expect(uploadName(out)).toBe('avatar.jpg');
		expect(await serverAccepts(out)).toMatchObject({ ok: true, type: 'jpeg', width: 800 });
	});

	it('sends a JPEG the server accepts when Safari adds its own EXIF', async () => {
		// Guards the fixture: without the fix this is exactly what got refused.
		expect(await serverAccepts(safariJpeg())).toMatchObject({ ok: false });
		const real = HTMLCanvasElement.prototype.toBlob;
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
			this: HTMLCanvasElement,
			callback,
			type,
			quality
		) {
			if (type === 'image/jpeg') callback(safariJpeg());
			else real.call(this, callback, 'image/png', quality);
		});

		const out = await scaleImage(await photo(32, 24), 1024);

		expect(out.type).toBe('image/jpeg');
		expect(await serverAccepts(out)).toMatchObject({ ok: true, type: 'jpeg', width: 32 });
		expect(await sizeOf(out)).toEqual({ width: 32, height: 24 });
	});

	it('puts white, not black, behind a transparent photo in the JPEG fallback', async () => {
		const real = HTMLCanvasElement.prototype.toBlob;
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
			this: HTMLCanvasElement,
			callback,
			type,
			quality
		) {
			return real.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
		});
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 40; // fully transparent
		const clear = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));

		const out = await scaleImage(clear, 1024);

		const bitmap = await createImageBitmap(out);
		const probe = document.createElement('canvas');
		probe.width = probe.height = 40;
		const ctx = probe.getContext('2d')!;
		ctx.drawImage(bitmap, 0, 0);
		const [r, g, b] = ctx.getImageData(20, 20, 1, 1).data;
		expect(Math.min(r, g, b)).toBeGreaterThan(240);
	});

	it('rejects a file that is not an image', async () => {
		await expect(scaleImage(new Blob(['<html>'], { type: 'image/png' }), 1024)).rejects.toThrow();
	});
});

describe('stripJpegMetadata', () => {
	async function pixels(blob: Blob) {
		const bitmap = await createImageBitmap(blob);
		const canvas = document.createElement('canvas');
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const ctx = canvas.getContext('2d')!;
		ctx.drawImage(bitmap, 0, 0);
		return [...ctx.getImageData(0, 0, bitmap.width, bitmap.height).data];
	}

	it('leaves the pixels alone', async () => {
		const out = await stripJpegMetadata(safariJpeg());
		expect(out.size).toBeLessThan(safariJpeg().size);
		expect(await pixels(out)).toEqual(await pixels(safariJpeg()));
	});

	it('hands back a cut-off or foreign file unchanged', async () => {
		const cut = safariJpeg().slice(0, 60, 'image/jpeg');
		expect(await stripJpegMetadata(cut)).toBe(cut);
		const text = new Blob(['hello'], { type: 'image/jpeg' });
		expect(await stripJpegMetadata(text)).toBe(text);
	});
});
