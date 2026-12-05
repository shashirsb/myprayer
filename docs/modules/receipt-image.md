# Receipt image attachment

One image per receipt (per order, including receipts that carry several tickets), required before tickets are issued for offerings marked **Image attachment required? Yes**. It is an attachment only: no face recognition or other analysis.

## Catalogue setting

- The create forms for seva and darshan items (local items and adopted statewide definitions) ask **Image attachment required?** with Yes or No. No is the default. Existing items with no value read as No.
- To edit, use **Receipt photo** on the item page.
  - Draft or rejected local items change at once. They are reviewed again before sale.
  - Other items record a pending change, proposed by the executive officer (`tariff.propose`). An appointed administrator with `tariff.approve` authority, who must not be the proposer, approves or rejects it.
  - Only one change can be pending at a time. The value in effect stays until the change is approved.
- Writes use compare-and-set on `settingsVersion` (memory and MongoDB). Audit actions: `ticketing.item.setting.propose` and `ticketing.item.setting.decide`.
- **Snapshot.** When a hold is made, the setting is copied into `hold.offering.imageRequired`. At payment capture it is copied onto `Receipt.imageRequired`. A later catalogue change never alters an existing order or receipt.

## Counter

- **Early notice.** The counter board shows **Photo required** on the slot and active-hold rows. The hold page shows the requirement before payment.
- **Receipt photo section** (after payment):
  - **Take photo** uses a live camera via `getUserMedia`, rear camera preferred. It falls back to the device camera picker (`capture=environment`).
  - **Choose from gallery or files** is the other way to add a photo.
  - The page shows a preview with **Retake or choose another**, then **Attach photo** (or **Replace attached photo**).
  - The browser redraws the image (orientation applied, at most 2048 px on the long side) and sends a JPEG. The server still does all validation.
- **Upload failures.** If an upload fails, the error is shown and the preview stays, so the cashier can retry. The paid order is unaffected and resumable from the hold page.
- **Printing is gated.** **Print tickets** is disabled until a photo is attached. The server enforces this too: see the next section.
- **Lock.** After the first original is issued, the photo is locked and **Print receipt with photo (A4)** appears.

## Server enforcement

- `POST /v1/ticketing/prints` refuses `receipt_image_required` (409) while the receipt requires an image and has none. This is checked early and again atomically inside the claim of originals (`claimOriginals` condition).
- The paid order and receipt are unchanged by this refusal. Quota (`print_cap_reached`) and idempotency (request key) are unchanged.
- The issuance audit event records `imageVersion` and an `imageDigest` prefix.
- Upload uses `POST /v1/ticketing/receipts/image?receipt=<id>`:
  - The body is the raw image (`image/jpeg` or `image/png`), with the browser Origin check.
  - It needs `ticket.print` at the receipt's temple. Other temples get 403 `permission_denied`.
  - At most 5 MiB is read. Anything larger is refused with 413, without buffering the rest.
- Refusals:

| Reason | Status |
|---|---|
| `image_missing` | 400 |
| `unsupported_image_type` | 415 |
| `unsupported_image_encoding` (progressive or arithmetic JPEG, interlaced PNG, CMYK) | 415 |
| `image_type_mismatch` | 400 |
| `invalid_image` | 400 |
| `image_dimensions` (under 64 px, or over 8000 px / 24 MP) | 400 |
| `image_too_large` | 413 |
| `image_not_required` | 409 |
| `receipt_image_locked` | 409 |
| `receipt_image_changed_meanwhile` | 409 |
| `image_storage_unavailable` | 503 |

- The same processed image again is a replay: 200, with no new version or object. A different image replaces the current one before issuance, as version + 1.

## Processing (`src/receipt-image-process.ts`)

- **No third-party code.** Pure TypeScript, so no native library parses untrusted bytes.
- **Strict validation.** The declared type must match the magic bytes. The full structure is decoded:
  - Baseline JPEG (Huffman, 8-bit, 1 or 3 components, any sampling, restart intervals).
  - Non-interlaced PNG (all standard colour types and depths, CRC-checked, exact inflate size). Transparency is flattened onto white.
- **Orientation.** The EXIF Orientation tag is applied, then all metadata is dropped. Only pixels are carried forward.
- **Downscaling.** The image is fitted inside the A4 receipt's photo box, never upscaled, using area-averaging (no aliasing).
  - The box is **168 × 105 mm at 150 dpi = at most 992 × 620 px**.
  - It is the same box as `.photo img` in `assets/staff/receipt-a4.css`.
- **Re-encoding.** The image is re-encoded as a baseline JPEG (4:2:0, JFIF density 150 dpi, no EXIF, XMP, ICC or comments).
  - Quality steps 82 → 52 until the copy is at most **180 KiB**. Otherwise the upload is refused (`image_budget_exceeded`).
- **Only that copy is persisted.** The upload, HD or not, is held in memory for the request only and never written anywhere.

**Measured example.** The synthetic 12.2 MP phone photo is stored sideways with EXIF orientation 6 and GPS/camera tags.

- **Upload:** 1,799,932 bytes, 4032 × 3024 upright.
- **Stored:** 111,910 bytes, 827 × 620, quality 82, upright, no metadata.
- **Change:** about 16× smaller in bytes and 24× fewer pixels. PSNR is 38.4 dB against an ffmpeg area-scaled reference.
- **Legibility.** Rendered from the A4 PDF at 300 dpi, text down to a 56 px line of the original (about 1.9 mm, 5.5 pt printed) stays legible. See `legibility-hd-vs-stored-300dpi.png` in the delivery.

## Storage: private object storage only (`src/object-store.ts`)

- **No bytes in MongoDB.** Image bytes are never stored there, nor in logs, audit events or ClickHouse.
  - `Receipt.image` holds `{ key, version, contentType, size, width, height, sha256, attachedBy, attachedAt }`.
  - `key` is a durable, opaque object key, `receipt-images/v1/<uuid>.jpg`. It is never a URL.
- **Backend.** Any S3-compatible service through `s3ObjectStore`:
  - Path-style requests, signed with AWS Signature V4 using `node:crypto` over `fetch`. There is no SDK and no new dependency.
  - Objects are written without ACLs, so the bucket stays private. No public or pre-signed URLs are ever produced.
  - The application reads the object and serves it only through `GET /v1/ticketing/receipts/<id>/image`. That route is tenant-scoped, needs a ticket role at the receipt's temple, is audited, and sends `Cache-Control: no-store, private`.
- **Configuration** (`MYPRAYER_OBJECT_STORE_*`):
  - `ENDPOINT`, `BUCKET`, `REGION`, `ACCESS_KEY_ID` and `SECRET_ACCESS_KEY`.
  - HTTPS is required. Plain HTTP is allowed only for a loopback development store, with `MYPRAYER_OBJECT_STORE_ALLOW_INSECURE_HTTP=development-only`.
  - Without configuration, attaching is refused with `image_storage_unavailable`. Nothing falls back to MongoDB.
- **Lifecycle.** Collection `ticketing_receipt_image_objects` holds key, institution, receipt and state only. States: `pending` → `referenced` → `retired` → `deleting`.
  1. Track the new key as `pending`.
  2. Write the object.
  3. In one transaction, check and set the receipt's version (compare-and-set) and require the key to still be `pending`. That marks it `referenced` and the previous key `retired`.
  4. After commit, delete the retired object.
- **Deletion.** An object is deleted only after a conditional claim (`deleting`). The claim fails while any receipt references the key, so a referenced image is never deleted.
- **Failure handling:**
  - A failed object write leaves no reference and no tracking.
  - A lost compare-and-set (a concurrent attach, or issuance first) deletes the new object.
  - An unknown commit outcome leaves the object `pending`.
  - A failed delete leaves it claimed.
  - A sweep (every 60 s in `src/main.ts` and the local stack) removes `retired` and `deleting` objects, and `pending` ones older than 15 minutes that nothing references.
- **Verification.** `dev/scan-binary.ts` lists every BSON binary value in a database. `dev/receipt-image-storage-report.ts` checks each reference against object storage and checks that anonymous reads are refused.

## A4 receipt

- `GET /temple/receipts/<id>/a4` is available after issuance, to ticket staff of the receipt's temple. Every rendering is audited as `ticketing.receipt.a4.view`.
- It is one A4 page: receipt details, the receipt QR (proof of payment, not admission), the photo in its 168 × 105 mm box, and the ticket numbers with the copy in force (approved reprints show their copy).
- It never shows ticket admission QRs.
- **Print receipt with photo (A4)** opens the browser print dialog: choose a regular A4 printer, or Save as PDF.
- Thermal tickets keep their existing path (`printPage`, ESC/POS agents). The image is never sent to ESC/POS.

## Local object storage (development)

- MinIO server `RELEASE.2025-01-20T14-49-07Z`, from conda-forge package `minio-server=2025.01.20.14.49.07`.
- It listens on `127.0.0.1:9010` with synthetic credentials and stores data in `/tmp/minio-data`.
- The local stack creates the bucket `myprayer-receipt-images-local` as private (no policy, no ACL).
- `dev/mongo-receipt-image-check.ts` runs the replica-set and object-store checks.

## Tests

- **Server** (`test/receipt-image.test.ts`):
  - processing: HD downscale and budget, orientation, no upscaling, metadata removal
  - the catalogue setting: create and edit, approval, cross-temple
  - snapshot
  - issuance gating, replay, replacement, lock, quota and idempotency
  - invalid images
  - privacy and audit
  - A4 and reprints
  - object-storage failure paths
- **MongoDB and S3** (`dev/mongo-receipt-image-check.ts`): compare-and-set, retire and claim, concurrent attaches, anonymous 403, no binary values.
- **Browser** (`deploy/wave2/test-receipt-image-ui.mjs`):
  - catalogue create and edit
  - counter notice
  - gallery, invalid file, fake camera on a phone viewport
  - failed upload and retry
  - issuance and lock
  - A4 PDF
  - authorized reprint
  - cross-temple isolation
  - disabled offering
  - HD direct upload

No physical printer has been used for this feature.
