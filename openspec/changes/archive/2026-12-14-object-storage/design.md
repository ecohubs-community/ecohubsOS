## Context

Avatars are the only uploads in ecohubsOS today. `POST /api/profile/avatar` writes them to `data/avatars/<16 hex>.webp` on the app server (always named `.webp`, whatever the bytes are), and `GET /api/profile/avatar/[filename]` reads them back with a content type guessed from the extension. The upload trusts `file.type`. About 13 files (1.3 MB) exist in production.

Both pickers (`PhotoField.svelte` in the member directory's profile editor, `OnboardingProfileFields.svelte` in onboarding) scale the photo to at most 1024 px in a canvas and re-encode it as WebP at quality 0.85, which drops its metadata. Older Safari can't encode WebP and returns a PNG instead.

SeaweedFS 4.57 runs on the same Plesk server: S3 on `127.0.0.1:8333`, private bucket `ecohubsos`, one key limited to that bucket. The key lives in `/opt/seaweedfs/config/ecohubsos.env` and is copied into ecohubsOS's `.env` at deploy. The task board (PR 3) will store proof images in the same bucket under `tasks/<task id>/`, with the same byte checks.

Production runs Node 22 from `/opt/plesk/node/22`; local work uses Node 24.

## Goals / Non-Goals

**Goals:**

- One storage module the board can reuse as is.
- Avatars in the bucket, with URLs, request fields and responses unchanged.
- The upload checks the bytes, the size and the dimensions, and refuses photo metadata.
- A safe, repeatable copy of the existing files.

**Non-Goals:**

- Proof images and their routes (PR 3).
- `data/videos` (moves later, per the plan).
- Stripping metadata on the server. The browser re-encode already drops it; the server refuses what still carries it.
- Deleting `data/avatars` after the copy. It stays as the fallback until someone removes it by hand.
- A local-disk fallback for development without S3.

## Decisions

**1. Two files: `s3-storage.ts` (plain) and `storage.ts` (SvelteKit).**
`s3-storage.ts` holds `createS3Storage(config)` and `readStorageConfig(env)` and imports nothing from SvelteKit or `$lib`, so the copy script can load it with plain Node. `storage.ts` builds one instance on first use from `$env/dynamic/private` and exports `put`, `get`, `exists` and `delete` (exported as `export { remove as delete }`, since `delete` can't be a function name). Routes use `import * as storage from '$lib/server/storage'` and call `storage.delete(key)`, which reads like the task wants and lets a spec swap the whole module with `vi.mock`.
_Alternative:_ one module reading `process.env`. Rejected: every other server module uses `$env/dynamic/private`, and specs mock it.

**2. Created on first use, not at import.**
A missing variable fails the first operation with a list of the missing names (never values). Importing the route never throws, so `pnpm build` and specs work without S3 settings. _Alternative:_ fail at startup. Rejected: the whole app would go down because avatars aren't configured.

**3. S3 client settings for SeaweedFS.**
`forcePathStyle: true` (no bucket subdomains on `127.0.0.1`), and `requestChecksumCalculation` / `responseChecksumValidation` set to `WHEN_REQUIRED`, because recent SDK versions add CRC32 checksums by default that some S3-compatible servers reject. `get` uses `Body.transformToWebStream()`, so a route can pass it straight to `new Response()`. A `NoSuchKey`/`NotFound` (or HTTP 404) maps to `null` / `false`; other errors propagate.

**4. A small header parser, `image-check.ts`; policy separate from parsing.**
`inspectImage(bytes)` returns `{ ok: true, type: 'webp' | 'jpeg' | 'png', width, height, metadata }` (metadata: `'exif' | 'xmp' | null`) or `{ ok: false, reason }`. It only describes the file; `checkImage(bytes, { types, maxBytes, maxSide })` decides. The upload allows `webp` and `jpeg`; the copy also allows `png`, because older Safari uploads came in as PNG and were valid then.

- JPEG: `FF D8 FF`, then walk the marker segments up to Start of Scan. A SOFn marker (C0–CF except C4, C8, CC) gives height and width. An APP1 segment starting `Exif\0\0` or an XMP namespace is metadata. After the first scan, the rest of the file is searched for such an APP1 too: phones append secondary images (MPO, HDR gain maps) with their own EXIF, and `FF E1` can't occur inside scan data.
- WebP: `RIFF....WEBP`, then walk the chunks. `VP8X` gives the canvas size (24-bit, +1); `VP8 ` gives it from the key frame header (start code `9D 01 2A`, 14-bit sizes); `VP8L` from its header (signature `2F`, 14-bit sizes, +1). The larger of canvas and frame counts, so a small declared canvas can't hide a large frame. An `EXIF` or `XMP ` chunk, or the EXIF/XMP flags in `VP8X`, is metadata.
- PNG: the 8-byte signature, `IHDR` for the size, and as metadata an `eXIf` chunk, or a `tEXt`/`zTXt`/`iTXt` chunk keyed `XML:com.adobe.xmp` or ImageMagick's `Raw profile type exif|xmp|APP1`. Chunks are walked to `IEND`, since XMP may follow the image data.
- Anything else (GIF, HTML, …) is unrecognised. A header that ends early is refused.
  `checkImage` returns a member-facing message for each refusal. The board will call it with its own limits.
  _Alternative:_ `sharp` or `image-size`. Rejected by the plan: a native image library is more to install and patch than ~120 lines we fully understand.

**5. Avatar limits: 2 MB and 1600 px.**
2 MB matches the current limit and the copy in `PhotoField` ("up to 2 MB"). 1600 px matches the board's proof images and leaves room above the pickers' 1024 px. _Alternative:_ 1 MB like proofs. Rejected: it would change a limit members are told about, for no gain on files that are ~100–300 KB in practice.

**6. Keys: `avatars/<16 random hex>.<webp|jpg>`.**
`crypto.randomBytes(8)` instead of `sha256(userId + Date.now())`, which was guessable. JPEG gets `.jpg` so the name matches the bytes; the serving pattern already accepts it, so URLs keep their shape. Legacy `.png`/`.jpeg` names stay servable.

**7. Delete the old avatar last.**
Order: store new object → update `user.avatar` → delete the old object (best effort, logged on failure). Today the old file is deleted first, so a failed write left the member with no avatar. If the user update fails, the new object is deleted again, since nothing points at it. An orphaned object after a failed delete costs a few KB; a lost avatar costs the member's photo. The old key is derived only from a last segment matching the serving pattern, so a value we didn't write never becomes a delete.

**8. Serving: stored content type, allow-listed.**
The route uses the content type stored with the object if it is `image/webp`, `image/jpeg` or `image/png`, else `application/octet-stream`, and always sends `nosniff`. Caching stays `public, max-age=86400, immutable`: avatar URLs are public already (the public members API returns them) and each upload gets a new name.

**9. The copy script is a thin CLI over `avatar-copy.ts`.**
The filename pattern, URL prefix, upload policy and key builder live in `avatars.ts`, shared by both routes and the copy, so they can't disagree.
`copyAvatars({ dir, storage, referenced, dryRun })` takes only `exists` and `put` (a `Pick` of the storage type), lists matching names, leaves alone files no `user.avatar` points at (`referenced`, read by the CLI from `DATABASE_URL`, read-only), skips keys that `exists`, runs `checkImage` with the upload limits plus PNG and skips files that fail, and `put`s the rest with the sniffed content type (a legacy PNG named `.webp` keeps its key and is stored as `image/png`). It returns a report, so a spec covers idempotence and dry-run against the stand-in and a temp folder. The CLI (`scripts/copy-avatars-to-storage.ts`) imports it and `s3-storage.ts` with relative `.ts` paths and runs under Node's type stripping: `node --experimental-strip-types --env-file=.env scripts/copy-avatars-to-storage.ts --dry-run`. That needs Node ≥ 22.6. So `s3-storage.ts`, `avatar-copy.ts`, `avatars.ts` and `image-check.ts` import each other by relative `.ts` paths (the repo's `rewriteRelativeImportExtensions` allows it), nothing from `$lib` or SvelteKit, and use only erasable syntax with `import type` for types.
Copying only referenced files matters because after the deploy, removing or replacing an avatar deletes it from the bucket but leaves the old file in `data/avatars`; copying every file would publish a photo the member took down again under its old URL. _Alternative:_ copy every file (the plan's "13 files"). Rejected for that reason; orphans are reported, not copied.
_Alternative:_ copy files that fail the checks too. Rejected: an old upload with EXIF would keep being served; skipping it leaves that member with a broken image until they upload again (or an admin clears their `avatar`), and the report names the file.

**10. Pickers fall back to JPEG.**
If `canvas.toBlob(…, 'image/webp')` returns a blob whose type isn't `image/webp`, encode again as `image/jpeg` at 0.85, and name the upload `avatar.jpg`. _Rejected:_ an initials fallback on image errors. Avatars are drawn by five components (`Avatar`, `TopBar`, `Members`, `OnboardingCard`, `OnboardingProfileFields`) for a gap of minutes during deploy; not worth five edits here.

**11. The S3 client is injectable.**
`createS3Storage(config, client?)` takes an optional `S3Client`-like object with `send`, so a spec can check the 404 mapping and the commands sent without a server.

## Risks / Trade-offs

- [Avatars 404 between deploy and copy] → The deploy steps run the copy right after the restart; members see a broken image for those minutes.
- [Two uploads by one member at once] → Both delete the same old object; one of the two new objects is orphaned. A few KB, no wrong avatar shown.
- [adapter-node's body limit] → adapter-node refuses request bodies over `BODY_SIZE_LIMIT`, 512 KB by default, before the route runs. Unless production's `.env` raises it, the effective avatar limit is 512 KB, not 2 MB. Picker output is ~100–300 KB, so this PR leaves it alone; the board's 1 MB proof images will need it raised (noted for PR 3).
- [Production Node 22 older than 22.6, no type stripping] → The PR's deploy steps check `node --version` first; fallback is to run the script with Node 24 if Plesk has it, or `pnpm dlx tsx`.
- [SeaweedFS down] → Uploads and avatar images fail (500), the rest of the app works; avatars show as broken images.
- [Dev without S3 settings] → Avatar upload and serving return 500 locally. A developer can run `weed server -s3` and fill the five variables.
- [Parser misses a metadata container] → Only EXIF and XMP are refused, as the plan says; ICC profiles, JFIF and PNG text chunks other than XMP are allowed. The browser re-encode remains the primary defence.

## Migration Plan

1. Put the five `S3_*` lines from `/opt/seaweedfs/config/ecohubsos.env` into ecohubsOS's `.env` (Stefan or the deploy step; never printed).
2. Merge; Plesk installs, builds and restarts.
3. Check `/opt/plesk/node/22/bin/node --version` is at least 22.6 and that `.env` has `DATABASE_URL` (the script reads which files are in use). Rehearse on a copy first, as the plan asks: `cp -r data/avatars tmp/avatars-rehearsal` and run the script with that folder and `--dry-run`. Run `/opt/plesk/node/22/bin/node --experimental-strip-types --env-file=.env scripts/copy-avatars-to-storage.ts --dry-run`, check the list (any skipped file means that member must upload again), then run without `--dry-run`, then once more to confirm "0 copied".
4. Open a profile with a photo and check it loads.

Rollback: revert the merge. `data/avatars` is untouched, so the old routes work again; avatars uploaded in between exist only in the bucket.

## Open Questions

None blocking.
