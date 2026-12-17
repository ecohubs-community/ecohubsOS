/**
 * Decide what an uploaded image is from its bytes, not from what the browser
 * says it is.
 *
 * A small header parser rather than an image library: it recognises WebP, JPEG
 * and PNG, reads width and height, and spots EXIF and XMP metadata (which can
 * carry the GPS position of where a photo was taken). It never decodes pixels.
 *
 * `inspectImage` only describes a file; `checkImage` applies a caller's policy
 * (allowed types, byte and pixel limits) and returns a message a member can act
 * on. Avatars and the board's proof images use the same checks with their own
 * limits.
 *
 * Imports nothing, so the avatar copy script can load it with plain Node.
 */

export type ImageType = 'webp' | 'jpeg' | 'png';

export type ImageInfo = {
	ok: true;
	type: ImageType;
	width: number;
	height: number;
	metadata: 'exif' | 'xmp' | null;
};

export type ImageProblem = { ok: false; reason: 'unrecognised' | 'truncated' };

const CONTENT_TYPES: Record<ImageType, string> = {
	webp: 'image/webp',
	jpeg: 'image/jpeg',
	png: 'image/png'
};

const EXTENSIONS: Record<ImageType, string> = {
	webp: 'webp',
	jpeg: 'jpg',
	png: 'png'
};

const LABELS: Record<ImageType, string> = { webp: 'WebP', jpeg: 'JPEG', png: 'PNG' };

/** Thrown inside the parsers when a read would run past the end. */
class Truncated extends Error {}

function u8(b: Uint8Array, i: number): number {
	if (i < 0 || i >= b.length) throw new Truncated();
	return b[i];
}
function u16be(b: Uint8Array, i: number): number {
	return (u8(b, i) << 8) | u8(b, i + 1);
}
function u16le(b: Uint8Array, i: number): number {
	return u8(b, i) | (u8(b, i + 1) << 8);
}
function u24le(b: Uint8Array, i: number): number {
	return u8(b, i) | (u8(b, i + 1) << 8) | (u8(b, i + 2) << 16);
}
function u32le(b: Uint8Array, i: number): number {
	return (u24le(b, i) + u8(b, i + 3) * 0x1000000) >>> 0;
}
function u32be(b: Uint8Array, i: number): number {
	return (u8(b, i) * 0x1000000 + (u8(b, i + 1) << 16) + (u8(b, i + 2) << 8) + u8(b, i + 3)) >>> 0;
}
function ascii(b: Uint8Array, i: number, length: number): string {
	if (i + length > b.length) throw new Truncated();
	return String.fromCharCode(...b.subarray(i, i + length));
}
function startsWith(b: Uint8Array, i: number, text: string): boolean {
	if (i + text.length > b.length) return false;
	for (let k = 0; k < text.length; k++) if (b[i + k] !== text.charCodeAt(k)) return false;
	return true;
}

const EXIF_ID = 'Exif\0\0';
const XMP_IDS = ['http://ns.adobe.com/xap/1.0/\0', 'http://ns.adobe.com/xmp/extension/\0'];

function inspectJpeg(b: Uint8Array): ImageInfo | ImageProblem {
	let width = 0;
	let height = 0;
	let metadata: ImageInfo['metadata'] = null;
	let i = 2;
	for (;;) {
		if (u8(b, i) !== 0xff) return { ok: false, reason: 'unrecognised' };
		// Any number of 0xFF fill bytes may precede a marker.
		while (u8(b, i) === 0xff) i++;
		const marker = u8(b, i);
		i++;
		// Start of Scan: entropy-coded data follows, no more headers to read.
		if (marker === 0xda || marker === 0xd9) break;
		// Markers without a length field.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
		const length = u16be(b, i);
		if (length < 2) return { ok: false, reason: 'unrecognised' };
		const data = i + 2;
		const end = i + length;
		if (end > b.length) throw new Truncated();
		const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
		if (isSof) {
			if (length < 8) return { ok: false, reason: 'unrecognised' };
			height = u16be(b, data + 1);
			width = u16be(b, data + 3);
		} else if (marker === 0xe1) {
			if (startsWith(b, data, EXIF_ID)) metadata ??= 'exif';
			else if (XMP_IDS.some((id) => startsWith(b, data, id))) metadata ??= 'xmp';
		}
		i = end;
	}
	if (!width || !height) return { ok: false, reason: 'unrecognised' };
	// Metadata can also follow the first scan: APPn segments between progressive
	// scans, and the secondary images phones append after the primary one (MPO,
	// HDR gain maps), each with its own APP1. FF E1 can't occur inside
	// entropy-coded data (an FF there is always followed by 00 or a restart
	// marker), so a byte search for an APP1 carrying either identifier is exact.
	metadata ??= app1MetadataAfter(b, i);
	return { ok: true, type: 'jpeg', width, height, metadata };
}

function app1MetadataAfter(b: Uint8Array, from: number): ImageInfo['metadata'] {
	for (let k = from; k + 4 < b.length; k++) {
		if (b[k] !== 0xff || b[k + 1] !== 0xe1) continue;
		if (startsWith(b, k + 4, EXIF_ID)) return 'exif';
		if (XMP_IDS.some((id) => startsWith(b, k + 4, id))) return 'xmp';
	}
	return null;
}

function inspectWebp(b: Uint8Array): ImageInfo | ImageProblem {
	const riffEnd = 8 + u32le(b, 4);
	if (riffEnd > b.length) throw new Truncated();
	let canvas: { width: number; height: number } | null = null;
	let frame: { width: number; height: number } | null = null;
	let metadata: ImageInfo['metadata'] = null;
	let i = 12;
	while (i + 8 <= riffEnd) {
		const fourcc = ascii(b, i, 4);
		const size = u32le(b, i + 4);
		const data = i + 8;
		if (data + size > riffEnd) throw new Truncated();
		if (fourcc === 'VP8X') {
			const flags = u8(b, data);
			if (flags & 0x08) metadata ??= 'exif';
			if (flags & 0x04) metadata ??= 'xmp';
			canvas = { width: 1 + u24le(b, data + 4), height: 1 + u24le(b, data + 7) };
		} else if (fourcc === 'VP8 ' && !frame) {
			// Key frame: 3-byte frame tag, start code 9D 01 2A, then 14-bit sizes.
			if (u8(b, data + 3) !== 0x9d || u8(b, data + 4) !== 0x01 || u8(b, data + 5) !== 0x2a) {
				return { ok: false, reason: 'unrecognised' };
			}
			frame = { width: u16le(b, data + 6) & 0x3fff, height: u16le(b, data + 8) & 0x3fff };
		} else if (fourcc === 'VP8L' && !frame) {
			if (u8(b, data) !== 0x2f) return { ok: false, reason: 'unrecognised' };
			const bits = u32le(b, data + 1);
			frame = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
		} else if (fourcc === 'EXIF') {
			metadata ??= 'exif';
		} else if (fourcc === 'XMP ') {
			metadata ??= 'xmp';
		}
		// Chunks are padded to an even size.
		i = data + size + (size & 1);
	}
	if (!canvas && !frame) return { ok: false, reason: 'unrecognised' };
	// A still image's frame must match its canvas; take the larger of the two
	// so a small declared canvas can't hide a large frame from the size limit.
	const width = Math.max(canvas?.width ?? 0, frame?.width ?? 0);
	const height = Math.max(canvas?.height ?? 0, frame?.height ?? 0);
	if (!width || !height) return { ok: false, reason: 'unrecognised' };
	return { ok: true, type: 'webp', width, height, metadata };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Text-chunk keywords (NUL-terminated) that carry EXIF or XMP; ImageMagick uses the "Raw profile" ones. */
const PNG_TEXT_METADATA: [string, 'exif' | 'xmp'][] = [
	['XML:com.adobe.xmp\0', 'xmp'],
	['Raw profile type xmp\0', 'xmp'],
	['Raw profile type exif\0', 'exif'],
	['Raw profile type APP1\0', 'exif']
];

function inspectPng(b: Uint8Array): ImageInfo | ImageProblem {
	if (ascii(b, 12, 4) !== 'IHDR') return { ok: false, reason: 'unrecognised' };
	const width = u32be(b, 16);
	const height = u32be(b, 20);
	let metadata: ImageInfo['metadata'] = null;
	let i = 8;
	for (;;) {
		const length = u32be(b, i);
		const type = ascii(b, i + 4, 4);
		const data = i + 8;
		const end = data + length + 4; // + CRC
		if (end > b.length) throw new Truncated();
		if (type === 'eXIf') metadata ??= 'exif';
		else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
			metadata ??= PNG_TEXT_METADATA.find(([keyword]) => startsWith(b, data, keyword))?.[1] ?? null;
		}
		if (type === 'IEND') break;
		i = end;
	}
	if (!width || !height) return { ok: false, reason: 'unrecognised' };
	return { ok: true, type: 'png', width, height, metadata };
}

/** What the file is, from its bytes alone. */
export function inspectImage(bytes: Uint8Array): ImageInfo | ImageProblem {
	try {
		if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
			return inspectJpeg(bytes);
		}
		if (startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP')) {
			return inspectWebp(bytes);
		}
		if (PNG_SIGNATURE.every((v, k) => bytes[k] === v)) {
			return inspectPng(bytes);
		}
		// A file shorter than any signature can't be told apart from a cut-off one.
		return { ok: false, reason: 'unrecognised' };
	} catch (err) {
		if (err instanceof Truncated) return { ok: false, reason: 'truncated' };
		throw err;
	}
}

export type ImagePolicy = {
	types: readonly ImageType[];
	maxBytes: number;
	/** Neither width nor height may exceed this. */
	maxSide: number;
};

export type CheckedImage = {
	ok: true;
	type: ImageType;
	width: number;
	height: number;
	contentType: string;
	extension: string;
};

function list(types: readonly ImageType[]): string {
	const labels = types.map((t) => LABELS[t]);
	return labels.length <= 1
		? (labels[0] ?? '')
		: `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

function formatBytes(n: number): string {
	return n >= 1024 * 1024 ? `${+(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

/**
 * Apply `policy` to the bytes. The declared type and file name play no part.
 * Messages are written for the member who uploaded the file.
 */
export function checkImage(
	bytes: Uint8Array,
	policy: ImagePolicy
): CheckedImage | { ok: false; message: string } {
	if (bytes.length > policy.maxBytes) {
		return {
			ok: false,
			message: `That file is too large. The limit is ${formatBytes(policy.maxBytes)}.`
		};
	}
	const info = inspectImage(bytes);
	if (!info.ok) {
		return {
			ok: false,
			message:
				info.reason === 'truncated'
					? 'That image file is incomplete or damaged. Try another one.'
					: `That file isn’t an image we accept. Use ${list(policy.types)}.`
		};
	}
	if (!policy.types.includes(info.type)) {
		return { ok: false, message: `Only ${list(policy.types)} images are accepted.` };
	}
	if (info.width > policy.maxSide || info.height > policy.maxSide) {
		return {
			ok: false,
			message: `That image is too big. The limit is ${policy.maxSide} × ${policy.maxSide} pixels.`
		};
	}
	if (info.metadata) {
		return {
			ok: false,
			message:
				'That photo still carries metadata (EXIF or XMP), which can include where it was taken. Reload the page and try again. If it keeps happening, tell us through Send feedback.'
		};
	}
	return {
		ok: true,
		type: info.type,
		width: info.width,
		height: info.height,
		contentType: CONTENT_TYPES[info.type],
		extension: EXTENSIONS[info.type]
	};
}
