/**
 * Hand-built image headers for specs. Each produces just enough of a real file
 * for the header parser in `image-check.ts` — no pixels are ever decoded, and
 * CRCs are left as zeros since nothing checks them.
 */

function bytes(...parts: (number[] | Uint8Array | string)[]): Uint8Array {
	const arrays = parts.map((p) =>
		typeof p === 'string'
			? new TextEncoder().encode(p)
			: p instanceof Uint8Array
				? p
				: Uint8Array.from(p)
	);
	const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
	let i = 0;
	for (const a of arrays) {
		out.set(a, i);
		i += a.length;
	}
	return out;
}

const u16le = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u16be = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u24le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const u32le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const u32be = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

// ---- WebP ----

function riffChunk(fourcc: string, data: Uint8Array): Uint8Array {
	const pad = data.length & 1 ? [0] : [];
	return bytes(fourcc, u32le(data.length), data, pad);
}

function riff(chunks: Uint8Array[]): Uint8Array {
	const body = bytes('WEBP', ...chunks);
	return bytes('RIFF', u32le(body.length), body);
}

function vp8Chunk(width: number, height: number): Uint8Array {
	// Key frame tag, start code, 14-bit sizes, then a few bytes of "image data".
	return riffChunk(
		'VP8 ',
		bytes([0x50, 0x02, 0x00, 0x9d, 0x01, 0x2a], u16le(width), u16le(height), new Uint8Array(12))
	);
}

export function webpLossy(width: number, height: number): Uint8Array {
	return riff([vp8Chunk(width, height)]);
}

export function webpLossless(width: number, height: number): Uint8Array {
	const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
	return riff([riffChunk('VP8L', bytes([0x2f], u32le(bits >>> 0), new Uint8Array(11)))]);
}

/** Extended WebP. `metadata` marks EXIF or XMP by the VP8X flag, a chunk, or both (`via`). */
export function webpExtended(
	width: number,
	height: number,
	options: { metadata?: 'exif' | 'xmp'; via?: 'flag' | 'chunk' | 'both' } = {}
): Uint8Array {
	const { metadata, via = 'both' } = options;
	let flags = 0;
	const extra: Uint8Array[] = [];
	if (metadata) {
		if (via !== 'chunk') flags |= metadata === 'exif' ? 0x08 : 0x04;
		if (via !== 'flag') {
			extra.push(
				metadata === 'exif'
					? riffChunk('EXIF', bytes('MM', new Uint8Array(9)))
					: riffChunk('XMP ', bytes('<x:xmpmeta/>'))
			);
		}
	}
	const vp8x = riffChunk('VP8X', bytes([flags, 0, 0, 0], u24le(width - 1), u24le(height - 1)));
	return riff([vp8x, vp8Chunk(width, height), ...extra]);
}

// ---- JPEG ----

function segment(marker: number, data: Uint8Array): Uint8Array {
	return bytes([0xff, marker], u16be(data.length + 2), data);
}

export function jpeg(
	width: number,
	height: number,
	options: { metadata?: 'exif' | 'xmp'; progressive?: boolean } = {}
): Uint8Array {
	const app0 = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
	const app1 =
		options.metadata === 'exif'
			? [segment(0xe1, bytes('Exif\0\0', 'MM', new Uint8Array(8)))]
			: options.metadata === 'xmp'
				? [segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0', '<x:xmpmeta/>'))]
				: [];
	const sof = segment(
		options.progressive ? 0xc2 : 0xc0,
		bytes([8], u16be(height), u16be(width), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
	);
	const dht = segment(0xc4, new Uint8Array(20));
	const sos = segment(0xda, bytes([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]));
	return bytes([0xff, 0xd8], app0, ...app1, dht, sof, sos, new Uint8Array(32), [0xff, 0xd9]);
}

// ---- PNG ----

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	return bytes(u32be(data.length), type, data, [0, 0, 0, 0]);
}

export function png(
	width: number,
	height: number,
	options: { metadata?: 'exif' | 'xmp'; textChunk?: [type: string, keyword: string] } = {}
): Uint8Array {
	const ihdr = pngChunk('IHDR', bytes(u32be(width), u32be(height), [8, 6, 0, 0, 0]));
	const idat = pngChunk('IDAT', new Uint8Array(16));
	// XMP after the image data, which PNG allows.
	const meta =
		options.metadata === 'exif'
			? [pngChunk('eXIf', bytes('MM', new Uint8Array(8)))]
			: options.metadata === 'xmp'
				? [pngChunk('iTXt', bytes('XML:com.adobe.xmp\0', [0, 0, 0, 0], '<x:xmpmeta/>'))]
				: [];
	if (options.textChunk) {
		const [type, keyword] = options.textChunk;
		meta.push(pngChunk(type, bytes(`${keyword}\0`, [0], 'value')));
	}
	return bytes(
		[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
		ihdr,
		idat,
		...meta,
		pngChunk('IEND', new Uint8Array(0))
	);
}

export const html = (): Uint8Array =>
	new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
export const gif = (): Uint8Array => bytes('GIF89a', u16le(10), u16le(10), new Uint8Array(20));
