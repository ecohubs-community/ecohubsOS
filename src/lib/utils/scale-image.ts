/**
 * Shrink a photo in the browser before upload.
 *
 * Drawing it into a canvas and encoding it again drops its metadata (EXIF,
 * including the GPS position of where it was taken). The server refuses
 * anything but WebP or JPEG, so where the browser can't encode WebP —
 * Safari hands back a PNG instead — this falls back to JPEG.
 *
 * Safari's JPEGs need one more step: Apple's encoder writes a small EXIF block
 * of its own (colour space and size) into every JPEG, even from a bare canvas,
 * and the server refuses any EXIF. `stripJpegMetadata` takes it out again.
 */

const QUALITY = 0.85;

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		const objectUrl = URL.createObjectURL(file);
		img.onload = () => {
			URL.revokeObjectURL(objectUrl);
			resolve(img);
		};
		img.onerror = () => {
			URL.revokeObjectURL(objectUrl);
			reject(new Error('Not an image'));
		};
		img.src = objectUrl;
	});
}

/** APPn segments that affect how a JPEG looks: JFIF, ICC profile, Adobe colour transform. */
const KEEP_APP = [0xe0, 0xe2, 0xee];

/**
 * The same JPEG without its metadata segments (EXIF, XMP, IPTC, comments). The
 * pixels are untouched. Anything that doesn't parse is returned as it came; the
 * server has the last word on it.
 */
export async function stripJpegMetadata(blob: Blob): Promise<Blob> {
	const b = new Uint8Array(await blob.arrayBuffer());
	if (b[0] !== 0xff || b[1] !== 0xd8) return blob;
	const kept: BlobPart[] = [b.slice(0, 2)];
	let i = 2;
	while (i + 4 <= b.length && b[i] === 0xff) {
		const marker = b[i + 1];
		// Start of Scan: the image data follows, no more headers to filter.
		if (marker === 0xda) {
			kept.push(b.slice(i));
			return new Blob(kept, { type: blob.type });
		}
		const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
		const isApp = marker >= 0xe0 && marker <= 0xef;
		const isComment = marker === 0xfe;
		if (!isComment && (!isApp || KEEP_APP.includes(marker))) kept.push(b.slice(i, end));
		i = end;
	}
	return blob;
}

/**
 * At most `maxSize` px on the long side, as WebP, or JPEG where WebP can't be
 * encoded. `quality` (0–1) trades size for detail; proof photos use less than
 * avatars so a phone photo fits the 1 MiB limit.
 */
export async function scaleImage(file: Blob, maxSize: number, quality = QUALITY): Promise<Blob> {
	const img = await loadImage(file);
	const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(img.width * scale);
	canvas.height = Math.round(img.height * scale);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas not supported');
	ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

	const webp = await toBlob(canvas, 'image/webp', quality);
	if (webp?.type === 'image/webp') return webp;
	// JPEG has no transparency; paint white behind the photo, not black.
	ctx.globalCompositeOperation = 'destination-over';
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	const jpeg = await toBlob(canvas, 'image/jpeg', quality);
	if (jpeg?.type === 'image/jpeg') return stripJpegMetadata(jpeg);
	throw new Error('Encoding failed');
}

/** A file name matching the blob's type; the server goes by the bytes, this is for logs. */
export function uploadName(blob: Blob, base = 'avatar'): string {
	return `${base}.${blob.type === 'image/jpeg' ? 'jpg' : 'webp'}`;
}

/** For previews: the blob as a `data:` URL. */
export function blobToDataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error ?? new Error('Could not read image'));
		reader.readAsDataURL(blob);
	});
}
