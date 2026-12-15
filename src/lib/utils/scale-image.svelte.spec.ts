/**
 * Runs in real Chromium (the `client` project), so the canvas encoders are the
 * browser's own. The server accepts only WebP or JPEG; older Safari answers a
 * WebP request with a PNG, which is simulated here.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { scaleImage, uploadName } from './scale-image';
// Pure byte parsing, safe in the browser: checks the server would accept what
// this browser actually produces.
import { checkImage } from '$lib/server/image-check';
import { AVATAR_POLICY } from '$lib/server/avatars';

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
