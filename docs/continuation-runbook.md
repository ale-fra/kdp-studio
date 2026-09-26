# Continuation runbook

This file is the handoff instruction for continuing the product goal in a new
Codex session. The authoritative requirements remain in
`docs/product-spec.md`; this runbook only explains how to resume safely.

For a copy-paste prompt that starts the next session with `goal`, use
`docs/goal-instructions.md`.

## Goal to resume

Continue implementing and verifying the complete standalone KDP Image Variant
Studio product until the acceptance criteria in `docs/product-spec.md` are
proven. Keep the application centered on persistent Books, with no fixed
subject count or 40-subject gate. Preserve historical prompts, candidates and
exports. Do not modify or reuse YYC Studio code or tables.

## Current product boundary

- Next.js web app plus separate Node worker.
- PostgreSQL on PVE, dedicated `kdp_image_studio` database and schema with its own role.
- Server-side local OpenAI OAuth bridge adapter; never expose it to the browser.
- Private MinIO object storage for permanent SVGs and ZIP snapshots, with
  temporary raster objects under the `staging/` prefix.
- 1–5 variants per selected image model, configurable per action. Books can
  select 2.0, 2.5 Flare, or both; both models receive the same variant prompts.
  Candidates retain their model through retries and display distinct review labels.
- Reusable brand/author style profiles with optional book-specific overrides;
  Brand profiles also store ordered example covers, default cover format and
  safe-margin settings, and an extracted reusable cover style. The Book cover
  page prepares editable prompts and sends approved prompts with actual frozen
  references and source drawings via `/images/edits`. Covers support independent
  quality/resolution, both models, and 1–5 variants per model. A series mode adds
  deterministic typography and a pastel background to isolated generated artwork,
  with PNG and editable SVG downloads. The selected cover is the Home thumbnail.
  Cover ZIP/PDF, full-wrap/bleed/spine production and verified Canva import remain
  deferred. Do not label a front-cover render print-ready merely because it has
  300 DPI metadata. New cover queues require the updated worker.
- One final selection per subject; previous candidates remain available.
- Partial, versioned exports are allowed at any time and never overwrite an
  earlier export. The publisher can export final selections only or all
  successfully converted candidates; the chosen mode is stored in the
  snapshot manifest.
- Each new export contains clean SVGs under `svg/` and matched framed PNG pages
  under `pages/` using the `canva_7x9_frame` profile. The export dialog
  defaults to 8.625×11.25 in and accepts px, in, mm or cm; changing units
  converts both displayed dimensions while preserving the same physical size.
  The selected size drives both PNG and PDF pages. The PNG package is intended for Canva
  placement, plus a versioned book-level PDF with one page per PNG. Do not
  claim editable Canva SVG compatibility until it is verified against the
  actual Canva workflow.

## Safe resume sequence

1. Read `docs/product-spec.md`, `docs/architecture.md` and this file.
2. Inspect the current `git status` and preserve unrelated user changes.
3. Run the checks in `docs/local-testing.md` before changing behavior.
4. If browser verification is needed, use a disposable clearly named book;
   never delete an existing book or database data without an explicit check.
5. Update the product spec or runbook when a product decision changes; then
   implement the corresponding domain, API, worker, UI and test behavior.
6. Finish with automated checks plus the relevant end-to-end workflow.

## Environment rule

The server `.env.production` is authoritative for deployment and is never
committed. Local `.env` may be populated from the existing YYC environment
only by copying the required connection/bridge values privately; keep the
standalone schema and MinIO credentials. Use `AI_PROVIDER=mock` only for a
local deterministic dry run, or `AI_PROVIDER=openai_oauth_bridge` for real
generation. Configure the server-side `SVG_TRACE_ENDPOINT` as well.

## Last verified production release

On 2026-09-16, commit `50cdb4d4034262ba9f87c03d5c3bf09b5a05d1dd` was released
to PVE 9 host `pve-new`, LXC 229 (`kdp-studio`, `192.168.68.36`). The active
release is served through `kdp-studio.home`; both `kdp-web` and `kdp-worker`
run as `kdp-studio` under the systemd-managed PM2 home. Production validation,
database checks, build, process-environment verification and the public health
endpoint all passed with `AI_PROVIDER=openai_oauth_bridge`.

The previously observed 1×1 red cover belongs to the historical local mock
run and remains preserved in the book. It was not replaced as part of release
verification. A real cover must be requested explicitly from the Book Cover
page after reviewing its prompt and source image.

See [the deployment runbook](deploy.md) for the archive-based release steps
and the complete verification record.
