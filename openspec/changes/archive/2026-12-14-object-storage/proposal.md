## Why

The task board that replaces Puckstack stores proof images, and ecohubsOS has nowhere to put uploaded files except `data/` on the app server's disk. SeaweedFS (S3 API on `127.0.0.1:8333`, bucket `ecohubsos`) has run on the Plesk server since 14 Dec 2026 for this. Storage lands first, on its own, so the board PR can build on it; avatars are the only uploads today, so they move with it.

The avatar upload also trusts the browser: it checks the declared `file.type`, so any bytes labelled `image/webp` are stored and served from our domain, and a photo's EXIF block (which can hold the GPS position of someone's home) is kept.

## What Changes

- New `$lib/server/storage.ts`: `put`, `get` (body as a stream), `delete` and `exists` over `@aws-sdk/client-s3`, configured from `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. An in-memory stand-in with the same shape for specs.
- New `$lib/server/image-check.ts`: a small header parser that names a file WebP, JPEG or PNG from its first bytes, reads its width and height, and reports EXIF or XMP metadata. No image library.
- `POST /api/profile/avatar` checks the bytes, not the declared type: WebP or JPEG only, at most 2 MB and 1600 px on either side, no EXIF or XMP. It writes to key `avatars/<random>.webp` (or `.jpg`), and deletes the previous avatar only after the new one is saved.
- `GET /api/profile/avatar/[filename]` streams the object from storage with `X-Content-Type-Options: nosniff`. `DELETE /api/profile/avatar` removes the object. The URLs (`/api/profile/avatar/<16 hex>.<ext>`), request fields and JSON responses stay as they are; the member directory's profile editor and onboarding use them.
- The two avatar pickers fall back to JPEG when the browser can't encode WebP (older Safari returns PNG, which the server now refuses).
- `scripts/copy-avatars-to-storage.ts`: copies `data/avatars/*` into the bucket. Idempotent, with `--dry-run`.
- `.env.example` lists the five S3 variables, empty.
- **BREAKING (API only):** a PNG, a file with EXIF/XMP, or a file over 1600 px is refused with 400. Existing PNG avatars are still copied and served. Both in-app pickers already re-encode to a WebP of at most 1024 px without metadata, so members using the app see no change.

## Capabilities

### New Capabilities

- `object-storage`: the server-side storage module, its configuration and its in-memory stand-in.
- `avatar-storage`: avatar upload checks, storage keys, serving and removal, and the copy of existing files.

### Modified Capabilities

<!-- none: openspec/specs/ is empty -->

## Impact

- Code: `src/lib/server/storage.ts`, `src/lib/server/s3-storage.ts`, `src/lib/server/image-check.ts`, `src/lib/server/avatar-copy.ts`, `src/lib/server/test/memory-storage.ts`, the two avatar routes, `PhotoField.svelte`, `OnboardingProfileFields.svelte`, `scripts/copy-avatars-to-storage.ts`, `.env.example`.
- Dependency: `@aws-sdk/client-s3`.
- Deploy: the five S3 lines go into ecohubsOS's `.env` before this deploys, and the copy script runs right after (dry run first). Until then avatars return 404 and members see a broken image.
- Out of scope: proof images and their routes (PR 3, the board), `data/videos` (the doc moves it later), any server change on Plesk.
