/**
 * Shrink a photo in the browser before upload.
 *
 * Drawing it into a canvas and encoding it again drops its metadata (EXIF,
 * including the GPS position of where it was taken). The server refuses
 * anything but WebP or JPEG, so where the browser can't encode WebP — older
 * Safari hands back a PNG instead — this falls back to JPEG.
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
	if (jpeg?.type === 'image/jpeg') return jpeg;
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
