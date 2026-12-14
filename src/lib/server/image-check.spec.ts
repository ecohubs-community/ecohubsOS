import { describe, it, expect } from 'vitest';
import { checkImage, inspectImage, type ImagePolicy } from './image-check';
import { gif, html, jpeg, png, webpExtended, webpLossless, webpLossy } from './test/image-fixtures';

describe('inspectImage', () => {
	it.each([
		['lossy WebP', webpLossy(640, 480), 'webp'],
		['lossless WebP', webpLossless(640, 480), 'webp'],
		['extended WebP', webpExtended(640, 480), 'webp'],
		['baseline JPEG', jpeg(640, 480), 'jpeg'],
		['progressive JPEG', jpeg(640, 480, { progressive: true }), 'jpeg'],
		['PNG', png(640, 480), 'png']
	])('reads the type and size of a %s', (_, file, type) => {
		expect(inspectImage(file)).toEqual({ ok: true, type, width: 640, height: 480, metadata: null });
	});

	it('takes the extended WebP canvas size over the frame', () => {
		// VP8X carries the canvas; the frame inside is built at the same size by
		// the fixture, so check an odd size survives the 24-bit +1 encoding.
		expect(inspectImage(webpExtended(1601, 3))).toMatchObject({ width: 1601, height: 3 });
	});

	it.each([
		['EXIF in a JPEG', jpeg(10, 10, { metadata: 'exif' }), 'exif'],
		['XMP in a JPEG', jpeg(10, 10, { metadata: 'xmp' }), 'xmp'],
		['an EXIF chunk in a WebP', webpExtended(10, 10, { metadata: 'exif', via: 'chunk' }), 'exif'],
		['an XMP chunk in a WebP', webpExtended(10, 10, { metadata: 'xmp', via: 'chunk' }), 'xmp'],
		['the EXIF flag in a WebP', webpExtended(10, 10, { metadata: 'exif', via: 'flag' }), 'exif'],
		['the XMP flag in a WebP', webpExtended(10, 10, { metadata: 'xmp', via: 'flag' }), 'xmp'],
		['eXIf in a PNG', png(10, 10, { metadata: 'exif' }), 'exif'],
		['XMP after the image data in a PNG', png(10, 10, { metadata: 'xmp' }), 'xmp']
	])('spots %s', (_, file, metadata) => {
		expect(inspectImage(file)).toMatchObject({ ok: true, metadata });
	});

	it('spots EXIF in an image appended after the primary JPEG (MPO, HDR gain map)', () => {
		const file = new Uint8Array([...jpeg(10, 10), ...jpeg(5, 5, { metadata: 'exif' })]);
		expect(inspectImage(file)).toMatchObject({ ok: true, width: 10, height: 10, metadata: 'exif' });
	});

	it('does not mistake scan data for an APP1 segment', () => {
		// FF E1 never occurs in entropy-coded data, but "Exif" bytes without it may.
		const file = jpeg(10, 10);
		const withText = new Uint8Array([
			...file.slice(0, -2),
			...new TextEncoder().encode('Exif\0\0'),
			0xff,
			0xd9
		]);
		expect(inspectImage(withText)).toMatchObject({ ok: true, metadata: null });
	});

	it('takes the larger of an extended WebP canvas and its frame', () => {
		const file = webpExtended(4000, 3000);
		// Shrink the declared canvas to 1×1 (VP8X data starts at byte 20 + 4).
		file.set([0, 0, 0, 0, 0, 0], 24);
		expect(inspectImage(file)).toMatchObject({ ok: true, width: 4000, height: 3000 });
	});

	it.each(['tEXt', 'zTXt', 'iTXt'])('spots ImageMagick EXIF in a PNG %s chunk', (type) => {
		const file = png(10, 10, { textChunk: [type, 'Raw profile type exif'] });
		expect(inspectImage(file)).toMatchObject({ ok: true, metadata: 'exif' });
	});

	it('allows other PNG text chunks', () => {
		const file = png(10, 10, { textChunk: ['tEXt', 'Software'] });
		expect(inspectImage(file)).toMatchObject({ ok: true, metadata: null });
	});

	it.each([
		['HTML', html()],
		['GIF', gif()],
		['an empty file', new Uint8Array(0)],
		['two bytes', Uint8Array.from([0xff, 0xd8])]
	])('does not recognise %s', (_, file) => {
		expect(inspectImage(file)).toEqual({ ok: false, reason: 'unrecognised' });
	});

	it.each([
		['JPEG', jpeg(640, 480)],
		['lossy WebP', webpLossy(640, 480)],
		['lossless WebP', webpLossless(640, 480)],
		['extended WebP', webpExtended(640, 480)],
		['PNG', png(640, 480)]
	])('refuses a %s cut off before its size', (_, file) => {
		// Keep the signature, lose the rest of the header.
		const cut = file.slice(0, 20);
		expect(inspectImage(cut)).toEqual({ ok: false, reason: 'truncated' });
	});

	it('refuses a JPEG whose segment walk hits garbage', () => {
		const file = jpeg(10, 10);
		file[2 + 4 + 14] = 0x00; // where the next marker's 0xFF should be
		expect(inspectImage(file)).toEqual({ ok: false, reason: 'unrecognised' });
	});
});

describe('checkImage', () => {
	const policy: ImagePolicy = { types: ['webp', 'jpeg'], maxBytes: 4096, maxSide: 1600 };

	it('accepts a WebP and names its content type and extension', () => {
		expect(checkImage(webpLossy(1600, 900), policy)).toEqual({
			ok: true,
			type: 'webp',
			width: 1600,
			height: 900,
			contentType: 'image/webp',
			extension: 'webp'
		});
	});

	it('gives a JPEG the .jpg extension', () => {
		expect(checkImage(jpeg(10, 10), policy)).toMatchObject({
			contentType: 'image/jpeg',
			extension: 'jpg'
		});
	});

	it('refuses a type the policy leaves out, naming the allowed ones', () => {
		expect(checkImage(png(10, 10), policy)).toEqual({
			ok: false,
			message: 'Only WebP or JPEG images are accepted.'
		});
	});

	it('accepts PNG when the policy allows it', () => {
		expect(checkImage(png(10, 10), { ...policy, types: ['webp', 'jpeg', 'png'] })).toMatchObject({
			ok: true,
			contentType: 'image/png'
		});
	});

	it('refuses a file that is not an image', () => {
		expect(checkImage(html(), policy)).toEqual({
			ok: false,
			message: 'That file isn’t an image we accept. Use WebP or JPEG.'
		});
	});

	it('refuses a file over the byte limit before parsing it', () => {
		const big = new Uint8Array(4097);
		expect(checkImage(big, policy)).toEqual({
			ok: false,
			message: 'That file is too large. The limit is 4 KB.'
		});
		expect(checkImage(new Uint8Array(1), { ...policy, maxBytes: 0 })).toMatchObject({ ok: false });
	});

	it('names a limit in MB when it is one', () => {
		expect(
			checkImage(new Uint8Array(3 * 1024 * 1024), { ...policy, maxBytes: 2 * 1024 * 1024 })
		).toEqual({
			ok: false,
			message: 'That file is too large. The limit is 2 MB.'
		});
	});

	it.each([
		['too wide', webpLossy(1601, 10)],
		['too high', jpeg(10, 1601)]
	])('refuses an image %s', (_, file) => {
		expect(checkImage(file, policy)).toEqual({
			ok: false,
			message: 'That image is too big. The limit is 1600 × 1600 pixels.'
		});
	});

	it('refuses an image carrying metadata', () => {
		const result = checkImage(jpeg(10, 10, { metadata: 'exif' }), policy);
		expect(result.ok).toBe(false);
		expect(!result.ok && result.message).toMatch(/still carries metadata/);
	});

	it('refuses a truncated image', () => {
		expect(checkImage(webpLossy(10, 10).slice(0, 20), policy)).toEqual({
			ok: false,
			message: 'That image file is incomplete or damaged. Try another one.'
		});
	});
});
