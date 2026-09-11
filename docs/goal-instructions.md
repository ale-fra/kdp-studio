# Goal prompt — KDP Image Variant Studio

Copy this block into a new Codex session when you want to continue the work:

```text
goal

Continue implementing and verifying the complete production product in this
repository: KDP Image Variant Studio, a standalone private workspace for
building coloring-book image sets for Amazon KDP.

Before changing anything, read:
- docs/product-spec.md — authoritative product requirements;
- docs/architecture.md — system boundaries;
- docs/continuation-runbook.md — safe handoff and environment rules.

The product is centered on persistent Books, not Runs and not a fixed batch:
- never introduce a 40-subject or 40-image gate;
- allow any number of subjects and multiple imports over multiple days;
- preserve every import, prompt revision, candidate and export;
- allow 1–5 variants per generation action;
- allow generation for all, selected, missing or attention subjects;
- let the user choose exactly one current final image per subject without
  deleting alternatives;
- allow partial exports and repeated immutable export versions at any time;
- keep whole-book deletion explicit and confirmed;
- export clean SVGs under `svg/`, matched framed PNG pages under `pages/`, and
  a versioned book-level PDF with the same page order and selected dimensions.
  The export-size default is 8.625×11.25 in (1533×2000 px), with px, in, mm
  and cm options, using the `canva_7x9_frame` profile; verify Canva
  compatibility before claiming editable Canva SVG support.

Keep the repository independent from YYC Studio. Do not modify or reuse the
YYC repository, code, tables or workflow. Use the existing PVE PostgreSQL
service only through the dedicated kdp_image_studio schema and keep the local
OpenAI-compatible local service server-side and private to the PVE network.

Work as an implementation agent: inspect current code and tests, make the
smallest coherent production-quality changes, run the checks in
docs/local-testing.md, and perform browser end-to-end verification when the
change affects user flow. Do not stop at a visual draft or a plan. Continue
until the relevant product behavior is implemented, tested and documented.
```

## Current resume command

From the repository root:

```bash
cd /Users/alessandrofrancia/Documents/ChatGPT/kdp-image
```

Then start the new session with `goal` and the block above. The current
repository already contains the product implementation, migrations and
handoff documentation; the next session should begin with an audit and then
continue only where the acceptance criteria are still incomplete.
