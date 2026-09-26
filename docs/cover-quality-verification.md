# Cover quality verification — 2026-09-20

The working tree implements two cover workflows: an AI-generated full cover,
and a series layout that combines isolated AI artwork with application-rendered
typography and a pastel background. Both preserve the exact approved prompt,
selected reference images, source drawing, cover text and generation settings.
Earlier candidates and selections remain intact.

## Real generation evidence

The supplied [Summer benchmark](assets/cover-quality/summer-benchmark.png) and
one existing sundae drawing were copied into a separate QA Book and Brand.
Exactly two real image requests were made through the configured private bridge,
both requesting `gpt-image-2`, `high` quality and a portrait `1024x1328` image.
One real prompt-preparation request was also exercised; the approved full-cover
prompt was then edited in the browser and its exact wording was preserved.

| Mode | Provider image | Reported quality | Final PNG |
| --- | --- | --- | --- |
| Full cover | 1103 × 1426 px | medium | 2550 × 3300 px |
| Series artwork | 1101 × 1428 px | low | 2550 × 3300 px |

The application and bridge forwarded the requested quality and dimensions.
The provider returned different dimensions and reported a lower quality in both
cases. Candidate details display these differences. The provider supplied no
confirmed model identity; the saved model is the requested model. These checks
demonstrate the real request path, not a guarantee that the upstream honors
every requested setting.

Both outputs were visually compared with the benchmark at full-cover and
thumbnail sizes. The full cover retained the pastel wash, exact title/footer/
author, three scoops and a single central subject. Series mode retained the
same content with fixed typography and measured text/artwork bounds. Its SVG
contains editable text, embedded licensed fonts and embedded raster artwork.
PNG and SVG typography were compared in the browser after fixing small gaps
at stroked glyph contour starts; a pixel-based regression covers that defect.

The corrected series candidate was composed from the already saved artwork,
without a third real image request. The initial series candidate is retained
as history; new renders record renderer version 2.

Local review files, intentionally excluded from Git:

- [Full cover PNG](../.local-storage/cover-work/full-cover.png)
- [Corrected series PNG](../.local-storage/cover-work/series-cover.png)
- [Corrected series SVG](../.local-storage/cover-work/series-cover.svg)
- [Full-cover metadata](../.local-storage/cover-work/full-result.json)
- [Series metadata](../.local-storage/cover-work/series-result.json)

## Automated and browser coverage

`env -u NODE_OPTIONS KDP_API_DB_TEST=1 npm test` passed **117/117 tests**, with
no skips. The database regressions use rolled-back transactions, mocked image
requests and in-memory storage. They verify unchanged prompt bytes, stable
fingerprints after PostgreSQL JSON round trips, stale design/Brand rejection,
ordered reference-plus-subject multipart uploads, two models × two variants,
cover settings independent of interior defaults, immutable saved inputs,
preserved selections, and retries that reuse saved artwork after export failure.

The final working tree also passed `npm run typecheck`, `npm run lint`,
`npm run build`, `npx prisma validate` (all with `env -u NODE_OPTIONS`), and
`git diff --check`. The production build was started locally for the final
browser pass, including the new Brand section navigation and readable saved
cover-text fields.

Browser checks covered prompt preparation, manual prompt entry, explicit review,
both generation modes, no-AI layout preview, saved design recovery, reference
and prompt inspection, thumbnail/100% views, the provider-quality warning, and
navigation through Overview → Cover → Review → Cover. At a 390 px viewport,
the editor and review dialog had no horizontal page overflow. Brand wording and
layout defaults were inspected separately.

PNG and SVG download routes returned HTTP 200 with attachment filenames. Their
downloaded bytes matched the canonical saved artifacts by SHA-256. The original
Book's source images and selections were not changed.

## Retained fixtures and release state

- Book: **QA Cover Quality — Summer — 2026-09-20**
  (`29679c81-5222-4cb7-a473-06591843654d`).
- Brand: **QA Cover Quality — 2026-09-20**
  (`bf449f5d-efd7-4f05-9c0f-74e137459131`).
- Full-cover candidate: `7dd32906-427b-44c8-99ee-dbe587de776d`.
- Corrected series candidate: `295f43b3-5b3c-4bbb-9310-b811b68042c2`.
- Earlier series candidate: `4b44b22d-68bb-4ab3-93ab-fb6d39bb6325`.

The fixtures remain available for review, with no final cover selected. Remove
them only through the explicitly confirmed product deletion flow. Local
processing was restricted to the QA Book; no generic worker was started against
the shared database.

The additive migration `20260920150000_cover_design_snapshots` was applied to
the configured `kdp_image_studio` schema and Prisma was regenerated and
validated. The production web application, worker and bridge were not deployed
or restarted. No commit or push was performed. A release must include the
updated web and worker together, plus `assets/fonts/`; see
[deployment instructions](deploy.md#cover-snapshot-and-series-layout-release).

## Remaining limits

- Real QA used one model and standard resolution. Multi-model/variant request
  construction is covered by automated tests; Flare and large-resolution output
  quality have not been live-verified.
- Exporting at 2550 × 3300 with 300 DPI metadata does not add native artwork
  detail. The provider's lower-resolution artwork remains the source.
- Full-cover wording and margins still require visual review. Series layout
  checks geometry, but illustration quality still depends on generated artwork.
- Editable SVG import into Canva or other editors has not been verified.
  Full-wrap PDF, bleed, spine and a physical print proof remain outside this
  change. Neither workflow labels its output print-ready.
