# KDP Image Variant Studio — Product specification

Status: source of truth for the complete product implementation.

This document supersedes the first technical prototype. The current codebase
contains useful experiments, but it must not constrain the product model. In
particular, the product must not be organized around a fixed 40-subject run.

## 1. Product objective

KDP Image Variant Studio is a private, single-user production workspace for
creating and curating the image set of a coloring book.

The publisher starts from a book idea and a list of subjects. The product
infers shared book direction from the title and subject catalog, prepares prompts, generates image candidates, preserves
all history, lets the publisher choose exactly one final image per subject,
and produces versioned exports at any point in the life of the book.

The product is a persistent workspace, not a one-shot generation form and not
a batch-only tool.

## 2. Primary user and job to be done

Primary user: the publisher/operator who creates coloring books for Amazon KDP.

Core user story:

> As a publisher, I want to turn a book concept and a growing list of subjects
> into consistent coloring-book images, review the prompts and candidates
> manually, choose one final image per subject, and export the current book
> state without losing previous work.

The user may work on the same book:

- in one session;
- over multiple days;
- by adding two subjects per day;
- by generating only a subset of subjects;
- by exporting partial or complete progress multiple times.

The interface must use book, subject, image, selection and export language.
Technical concepts such as run, queue, lease, worker and retry remain
implementation details.

## 3. Non-negotiable product decisions

1. The main entity is a Book.
2. There is no mandatory subject count.
3. There is no 40-image preset or 40-subject gate.
4. A book can contain any number of subjects.
5. Multiple subject lists/imports can be added to the same book.
6. Existing subjects, prompts, candidates and exports are never silently
   replaced or deleted.
7. A generation after an earlier generation creates new history.
8. The publisher chooses from 1 to 5 variants per selected image model per generation.
9. Each subject has exactly one final image selection.
10. Other candidates remain available as alternatives/history.
11. A book can be exported at any time.
12. An export is a versioned snapshot and never overwrites an earlier export.
13. Partial exports are allowed and must clearly report incomplete subjects.
14. A book can be deleted only through a deliberate, confirmed whole-book
    action. Individual candidates are rejected or unselected rather than
    silently erased.
15. The product is independent from YYC Studio. No YYC tables, workflows,
    Etsy integration, ProductJob or shared application code may be used.
16. PostgreSQL remains the source of truth for book workflow state and
    metadata. The canonical candidate asset is an SVG in the private MinIO
    bucket; a generated raster may exist only temporarily in `staging/` while
    it is converted and is not retained as a permanent asset.
17. The OpenAI bridge is server-side and local-only. It is never called by the
    browser.

## 4. Domain model in user language

### Book

Represents one coloring book, for example “Easy Fall Coloring Book”.

It contains:

- title;
- audience;
- optional reusable brand/author style profile;
- optional book-specific override of that profile;
- automatically inferred collection direction from the title and current subject catalog;
- style rules;
- output settings;
- preferred variant count from 1 to 5;
- selected image models: 2.0 (`gpt-image-2`), 2.5 Flare
  (`gpt-image-2.5-flare`), or both;
- subjects;
- generation history;
- final selections;
- export history;
- created and updated timestamps.

The book remains editable indefinitely.

### Brand / author style profile

Represents reusable visual direction for an author or publishing line. A Brand
contains:

- name and human-maintained description of the recurring cover identity;
- reusable example book-cover references stored in private object storage;
- an extracted reusable cover-style prompt generated from those references;
- default cover width, height and unit;
- default top, right, bottom and left safe margins with their unit;
- the existing art-direction prompt used by the book-image workflow.

The Brand editor accepts multiple reference covers and preserves their order
and image metadata. It can send those references through the server-side
vision chat path once to generate a reusable style profile; the profile can be
reviewed or refined before saving. A Book may use the Brand defaults and later
provide a book-specific override. Cover prompt preparation combines the
selected Brand style, description and defaults with the Book title, subject
and cover description; saving the profile itself does not regenerate existing
work.

### Subject

One requested object or scene in the book.

It contains:

- stable identifier;
- editable order/position;
- original input text;
- normalized display name;
- local constraints;
- local variant notes;
- prompt revisions;
- candidate images;
- current final selection;
- status and warnings.

Adding another list must not silently replace existing subjects.

### Prompt revision

The prompt set used to generate one or more candidates.

It contains:

- source subject snapshot;
- inferred book context and effective direction snapshot;
- canonical prompt;
- 1–5 composition-only variant instructions plus their variant format;
- preparation method;
- editor changes;
- created timestamp.

Previous prompt revisions remain traceable.

### Generation batch

A user-visible history item for a deliberate generation action.

It records:

- which subjects were included;
- variant count;
- provider/model/quality settings;
- start/end state;
- progress;
- errors;
- created timestamp.

A batch can be partial. A subject may participate in more than one batch.

### Candidate

One generated image for one subject and one generation attempt.

It contains:

- source prompt revision;
- subject;
- variant number;
- provider/model;
- generation metadata and attempt history;
- canonical SVG asset key once conversion succeeds;
- status;
- attempt history;
- error;
- created timestamp.

Candidates are immutable history. A new generation creates new candidates.
The immutable `promptUsed` snapshot on each candidate is the complete prompt
sent to the image provider, compiled from the canonical prompt and its variant
instruction. Older full-prompt revisions remain replayable.

Raster candidates pass through a user-facing **Converting to SVG** state before
they become reviewable. The worker stages the normalized PNG in MinIO and the
server-side candidate-image route exposes that staging object as a read-only
preview while conversion is in progress, so the publisher does not have to
wait without visual feedback. The worker sends the PNG to the server-side
tracer, validates the raw `image/svg+xml` response and then stores only the SVG
as the permanent candidate asset. Tracer retries and lease recovery are
independent from image-generation retries; a failed conversion does not
silently fall back to a raster candidate.
The temporary PNG uses a bounded tracer canvas and is not enlarged to the
final KDP pixel canvas before tracing.

### Final selection

Exactly one candidate chosen as the final image for a subject.

The selection can change over time, but previous export snapshots must remain
reproducible.

### Export

A versioned snapshot of the book images selected for one export mode. The
publisher can choose between:

- **Final images only** — the current final selection for each subject;
- **All generated images** — every successfully converted candidate, including
  candidates that are not marked as final.

Candidates that are failed or still converting are not exportable. The export
records the chosen mode and reports subjects without an exportable image.

It can be partial or complete and contains:

- selected images for the chosen export mode;
- project/book metadata;
- prompt metadata;
- original source data;
- coverage report;
- export settings;
- version and timestamp.

The delivery ZIP has two top-level directories containing matched files and a
book-level PDF:

- `svg/` contains the clean, original SVG candidate assets;
- `pages/` contains the corresponding framed PNG page exports at the size
  selected for the export. The default is 1533×2000 px, corresponding to
  8.625×11.25 in.
- `<book>-vN.pdf` contains the same exported pages, one image per PDF page, in
  the same sequence as the numbered files.

Each candidate receives a sequential numeric prefix and a subject-based name;
in all-generated-images mode the variant number is included as well. The SVG
and page use the same basename with their respective extensions. Pages use the
`canva_7x9_frame` composition profile: the SVG viewBox is fitted proportionally
and centered inside the measured 7:9 area, then the frame is applied. Prompt,
source and book metadata remain part of the versioned export snapshot rather
than being emitted as sidecar files in the delivery package. The PDF is built
from the composed PNG pages, uses the selected physical width and height, and
places each image centered with uniform scaling, without stretching or
cropping. If the selected page ratio and raster ratio differ, the PDF keeps
the resulting white margin. The export dialog accepts `px`, `in`, `mm` and
`cm`; physical-unit PNG sizes use the project raster density of approximately
178 DPI. Changing units converts both displayed dimensions while preserving
the same physical page size. The SVG, PNG and PDF are all delivery views of
the same immutable export snapshot.

## 5. Complete user flow

### 5.1 Dashboard

The home is a compact list of books, ordered by latest activity. It has a
create-book action, title search, and filters for work in progress, subjects
ready for review, subjects needing attention, and available exports. There
are no workspace-wide statistics or global Exports navigation item. Exports
belong to their Book; Brands lives in the configuration navigation.

Each book shows:

- a stable preview from the selected book cover when one exists, otherwise a final interior image or a successfully converted candidate;
- title, brand, and last activity; matching titles show creation dates to
  distinguish separate books;
- a useful state: prompt/image work in progress, subjects ready for a final
  choice, paused generation, problems needing attention, or final selections
  complete;
- final-selection coverage as secondary text, without an overall completion
  percentage; while processing, show the number of images already ready;
- an action opening the relevant Book section directly;
- the latest completed export, with version, mode, image count, partial
  coverage label, and direct download.

Review shortcuts open the gallery filtered to subjects that already have a
successfully converted image and no final selection. Subjects may be reviewed
while other images are generated. Book sections and review filters are kept
in the URL and survive reload. Historical failed variants do not flag a
subject as blocked when usable images, a final selection, or ongoing work
already exist; current prompt errors remain visible. A previous all-images
export is shown as available, without implying the current book is finished
or forcing final selections.

The home refreshes while visible (every five seconds during active work,
otherwise every thirty seconds), refreshes on return to the page, and retains
the last loaded books with a visible error if a refresh fails.

The application defaults to the existing light theme. A compact two-button
Light/Dark control is integrated into the sidebar, with sun/moon icons and a
sliding active background. On small screens only the icons are shown, while
accessible labels and the selected state remain available. Its choice
is saved in the current browser, restored before first paint, and shared
between tabs. Image previews retain a white paper background in either theme.

### 5.1.1 Book workspace

Opening a book shows a persistent workspace. Its two-level menu lives in the
application sidebar so the book page keeps the full content width. Sections
are kept in the URL as `tab` (and optional `filter` for the review gallery):

- **Overview** — progress, next actions and book settings;
- **Book cover** — select ready Review images, review exact cover prompts,
  generate variants with selected models, and choose the book cover;
- **Book content** — Subjects, Prompt studio, Generation, Review gallery and
  Exports.

Book cover and Book content are groups. Clicking a group opens its default
child unless a child in that group is already open. Home shortcuts still open
the matching Book content section, for example `tab=review&filter=ready`.
The Cover page generates color cover images from ready Review-gallery drawings:

1. Load the Book context: title, selected Brand, Brand references, extracted
   style, format and safe margins.
2. Check prerequisites. Without a Brand, invite the publisher to select one.
   Without references, invite them to add covers on the Brand page. With
   references but no style, invite them to generate the style once from the
   Brand page. Style extraction belongs to the Brand, not to each Book.
3. Cover-specific inputs: one or more ready Review images (including images
   that are not the coloring-page final), one to six reference covers, exact
   title lines, subtitle/audience, footer/badge, author and optional direction.
   Brand defaults prefill optional text; an author is never inferred from the
   Brand name. Cover text remains editable independently of the Book title.
4. Show the print constraints: format, orientation, safe margins, and the
   reserved top and bottom bands that must stay free of text and illustration.
5. **Prepare prompts** creates an editable draft per drawing. **Use my own
   prompts** skips AI preparation. Template fallbacks are labelled explicitly.
   After reviewing, the publisher approves the exact prompts and sees the
   total: drawings × selected models × 1–5 variants. Generate preserves each
   approved prompt verbatim and attaches actual reference images first, then
   the subject drawing, to the server-side `/images/edits` request. Cover
   quality and resolution are independent of interior defaults. Both supported
   models can be selected; every requested model/variant gets its own history.
6. Covers append as history. The publisher selects one as the book cover and
   can download any ready PNG. The selected cover is the Home thumbnail. Until
   then Home uses an interior image.

Each cover has an explicit **Delete** action with a preview and confirmation.
Deleting one cover removes its PNG and generation history while keeping its
source drawing and the other covers. Deleting the selected cover clears the
selection, so Home falls back to an interior image. Queued covers can be
deleted before generation starts; a generating cover must finish first.
If image storage is unavailable, deletion reports an error and retains the
cover record and selection so the publisher can retry.

Adding or removing a Brand reference invalidates the extracted style and
requires a new analysis. Changing the title, Brand, sources, selected references,
cover text, layout or generation settings invalidates the prepared prompts.
Preparation must be repeated before approval. Already approved candidates and
retries use immutable copies of their inputs and are unaffected by later edits.

Two composition modes are available:

- **Generate full cover** lets the image model draw the entire cover, including
  wording. Text accuracy, safe margins and series consistency need visual review.
- **Series layout** generates only isolated colored artwork. A deterministic
  renderer adds a soft pastel background and real typography using bundled,
  licensed Lato fonts. Brand layout defaults control font, title/footer areas,
  emphasized title line, outline and palette; a Book can override them. Exact
  text and artwork bounds are checked against all four configured safe margins.
  A preview uses the source drawing without an image-generation request.

Cover details provide thumbnail and 100% views, saved references, exact prompt,
requested settings, actual returned dimensions and export dimensions. Ready
covers have PNG downloads; series covers also offer an SVG with editable text,
embedded fonts and embedded artwork. Physical dimensions render at 300 DPI,
using proportional fitting without cropping; this does not restore detail absent
from the generated image. These are front-cover assets, not verified KDP
full-wrap/bleed/spine files, and Canva compatibility is not claimed.

### 5.1.2 Brands

Brands lives in the configuration navigation. The list shows each saved
author style with its reference-cover strip, cover-style readiness, print
defaults and book usage. Opening a profile uses a structured editor, in this
order:

1. **Identity** — name and human-maintained cover description;
2. **Cover identity** — ordered reference covers and the extracted cover style;
3. **Series layout** — default subtitle, footer, author, typography and palette;
4. **Print defaults** — cover size, unit and four safe margins, with a
   schematic of the finished page;
5. **Interior images** — the art-direction prompt used by the book-image
   workflow.

Saving a new profile keeps the editor open so reference uploads and style
extraction can continue in the same session. Saving does not regenerate
existing books. Style extraction requires at least one saved reference cover.

### 5.2 Create a book

The primary new-book flow starts with one large source editor. The publisher
can paste free-form AI output, an editorial order, CSV or another mixed source
without first converting it to a fixed format. The server returns a structured
interpretation containing:

- detected title;
- detected book-level directions;
- ordered subjects;
- local constraints;
- variant notes.

The next screen is explicitly labelled as an interpretation. The publisher can
edit the title and every interpreted row, reorder or remove rows, inspect the
original source, and confirm only after verifying what the system understood.
The Book and initial Import are created atomically at confirmation. Abandoning
the source screen does not create an empty or partial Book.

The review screen also allows the publisher to set:

- book title;
- brand/author style profile, selected from the configuration section;
- optional book-specific brand override;
- audience and style requirements;
- default variant count from 1 to 5 per model;
- one or both image models, with independent checkboxes and a preview of the
  number of images per subject and for the complete import;
- output profile.

No subject count is required.

Model selection is saved on the Book when the interpretation is confirmed.
Selecting both models repeats the same set of composition prompts for each:
3 variants means 3 candidates from 2.0 and 3 from 2.5 Flare for every subject.
It doubles image-generation work, while prompt preparation happens once.
Both public image models are selected initially for new books; the publisher
can deselect either one before confirming the book.
Book settings allow changing the models for future imports and generations;
already queued and historical candidates keep their recorded model.

An empty Book remains available as a secondary path for publishers who want to
add subjects later.

Book-level direction is not a manual field. During prompt preparation, the
server provides the selected book title and the current subject catalog to the
prompt editor so it can infer a coherent collection direction while keeping
each requested subject isolated. Adding or editing subjects changes the
context used by new prompt revisions; historical revisions remain unchanged.

Brand profiles are reusable art-direction and cover-reference records. Editing
a profile affects future prompt preparation and future cover work only. A
book-specific override is combined with the selected profile without changing
the profile itself or any historical prompt revision. Adding or removing a
reference invalidates the extracted cover style so it cannot silently become
stale. Reference cover assets are kept in the private application object store
and are never exposed directly to the browser as storage credentials.

### 5.3 Add subjects

The user can add subjects by:

- uploading CSV;
- pasting one subject per line;
- pasting a mega-prompt;
- adding a later import to an existing book.

Supported CSV fields:

- position;
- subject;
- constraints;
- variant_notes.

The import operation must have an explicit mode:

- Add subjects;
- Review possible duplicates;
- Cancel.

It must never silently replace the existing list.

### 5.4 Import preview and confirmation

Before analysis, show:

- source text;
- additional context detected before the subject list;
- parsed subjects;
- positions;
- local constraints;
- local variant notes;
- duplicate warnings;
- missing/invalid data;
- ambiguous lines.

The publisher can edit, reorder, remove from the import preview, or confirm.

Deterministic parsing is used first. An LLM fallback may propose a draft for
ambiguous input, but it must be visibly marked as an interpretation and
confirmed by the publisher before it changes the book.

After the publisher confirms an import, every newly added subject is queued
automatically for prompt preparation. When a prompt is prepared successfully,
the same subject is automatically queued for its first image generation. A
later import follows the same path for only its new subjects; existing
subjects are not silently regenerated.

### 5.5 Prompt preparation and review

For each subject show in an efficient table/editor:

- original subject;
- normalized name;
- constraints;
- canonical prompt;
- variant prompts;
- warnings;
- prompt revision.

Prompt preparation combines the selected brand profile, the book-specific
override, the book title, the current subject catalog and any additional
context detected during an import. The effective book context is saved on
each prompt revision as a snapshot.

The response contract is system-owned and is not editable through brand or
book text. Prompt preparation returns exactly `subject`,
`specific_instruction`, `canonical_prompt` and `variants`; user-provided
directions are reference data and cannot replace that contract. The canonical
prompt owns shared subject/style/constraint requirements; each variant is a
composition-only instruction that the server compiles with that canonical
prompt before image generation.

Actions:

- edit one subject;
- edit one or more prompts;
- regenerate prompt proposal;
- refresh prompts after changing the title or subject catalog;
- approve selected subjects;
- approve all visible subjects.

Prompt preparation for newly imported subjects does not require a separate
approval or generation click. The generated revision remains visible and
editable here while the first image generation is queued automatically.

No raw browser dialogs or long unstructured stacks of textareas. The UI must
support scanning many subjects efficiently.

### 5.6 Generation

For the initial pass, image generation is queued automatically for every
subject whose prompt preparation succeeds. The publisher can still choose for
an additional generation batch:

- all subjects;
- selected subjects;
- only subjects without a final image;
- only subjects needing regeneration;
- variant count from 1 to 5 per selected model;
- generation settings allowed by the product.

The system creates a generation batch. It must provide:

- overall progress;
- per-subject progress;
- active/queued/completed/failed counts;
- pause/resume/cancel;
- retry of a single candidate;
- retry of a subject;
- retry of failed candidates only.

Successful candidates from previous batches are not regenerated unless the
publisher explicitly requests it.

Both automatic and additional generations use the Book's selected models.
Batch progress counts every candidate across all models. The model is saved
on each candidate before generation starts and is used for every attempt,
even if the application's configured default changes. A single-candidate
retry retains that candidate's model and does not regenerate the other model.

### 5.7 Candidate review

The primary work surface is a professional review gallery:

- subjects grouped clearly;
- candidates displayed side by side in a compact six-column desktop comparison row when space allows;
- clicking a candidate image opens the full image detail/lightbox;
- a prominent model label on every candidate, including queued, failed and
  SVG-conversion previews: blue **2.0**, violet **2.5 Flare**;
- matching colored card borders, with a separate green final-selection marker;
- a temporary staging preview while a raster candidate is being converted to SVG;
- image zoom/lightbox;
- prompt and generation details;
- filters for incomplete subjects;
- filters for failed candidates;
- sort by position, activity or status;
- Set as final action;
- Improve image action;
- visible history of previous generations.

Only one candidate can be final for each subject.
Model labels also appear in the image detail dialog and Improve image chat.
Historical images use their recorded model; unknown models are shown by name,
and missing model metadata is explicitly labelled rather than guessed.

Changing the final image does not delete the previous candidate. It changes
the current selection while preserving export history.

Improve image opens a prompt-editing chat for the chosen candidate. The
publisher describes the requested change in natural language, for example
“simplify the image by removing the feathers from the wings”. The server-side
LLM receives the candidate prompt and the conversation, asks for clarification
when needed, and returns a complete working prompt. When the publisher confirms
it, the system creates a new approved prompt revision and one new generation
candidate per selected model. The source candidate's model is selected by
default, but the publisher can add another public model; the original
candidate and prompt history remain unchanged.

### 5.8 Book progress

The book overview reports:

- total subjects currently in the book;
- subjects without candidates;
- subjects with candidates but no final selection;
- subjects with a final selection;
- failed generation work;
- recently added subjects;
- latest activity.

Progress is expressed against the current book contents, not against 40.

If the publisher wants an informal goal, it may be stored as an optional
number for display only. It must never gate generation or export.

### 5.9 Export

The publisher can export whenever useful:

- after two completed subjects;
- after a partial work session;
- after the whole book is complete;
- repeatedly after later changes.

The default export includes only subjects with a final selection. The user can
explicitly choose **All generated images** to include every successfully
converted candidate, even when it is not final. Failed or still-converting
candidates are omitted. Missing subjects are reported in the manifest and in
the UI for either mode.

The export screen must show a preview:

- included subject count;
- missing subject count;
- exported image list;
- output profile;
- export version;
- warnings.

The user confirms and creates a new version. Earlier exports remain
downloadable and reproducible.

### 5.10 Maze

The main navigation includes **Maze**, a book-associated activity workspace
for creating SVG mazes from an uploaded SVG, a built-in example or a ready
book image. Its controls preserve the original maze-system capabilities,
including native SVG artwork, obstacles, manual openings, labels/colors,
density and repeatable paths. The editor can use `gpt-6-luna` at `max`
reasoning to identify the pictured object and suggest a name automatically
when a new source is loaded. The object-name field keeps the source image's
name by default; the AI suggestion is shown separately and changes the field
only when the publisher applies it. Its download is a ZIP named
`<object-name>-maze.zip` containing separate puzzle and solution SVGs. Saving
new mazes to Books is currently paused; existing saved versions remain readable
and downloadable as immutable ZIPs. Maze activity does not alter image
Candidates, final selections or existing book exports. See [Maze](maze.md) for
the input contract, UI behavior and acceptance checks.

## 6. Composition/export capability

### Loading and export preparation

Review loads ten subject groups at a time, with earlier candidates available
on demand. Subjects, prompt revisions, batches, covers and exports are also
paged; a page size never limits the contents of a book. Full prompts and
attempt details load when opening an editor or image detail. New background
results do not close a prompt draft or discard expanded candidate history.

Export confirmation freezes the snapshot immediately. Preparation continues
in the background and the export list shows queued, running, completed or
failed status. Download becomes available only when complete. Retrying a
failed export prepares the same snapshot and version. Brand cover-style
analysis also continues in the background and can be revisited after leaving
the page. See [API contracts](api-contracts.md) for technical details.

The base final image must remain independent from presentation treatments.

The export currently produces:

- clean line art;
- line art with the `canva_7x9_frame` frame/cornice page profile;
- a matched clean SVG and framed PNG package.

The page profile is implemented server-side and does not semantically interpret
the subject. It reads the SVG canvas geometry, preserves its aspect ratio and
centers the result. Invalid or unreadable SVGs fail the export rather than
being silently guessed or rewritten.

Future composition profiles may add:

- line art with a background;
- other frame/cornice variants;
- a Canva-oriented editable package if the supported format is verified.

Backgrounds and frames are export/composition layers, not replacements for
the base candidate. The final selection remains the same underlying image.
The framed PNG is intended for Canva placement; editable SVG import
compatibility must still be verified against the actual Canva workflow.

## 7. User stories

### Books

- As a publisher, I can create a book without knowing its final subject count.
- I can reopen a book days later and continue from its current state.
- I can see what needs attention without opening every screen.
- I can delete an entire book after explicit confirmation.

### Subjects and imports

- I can add three subjects today and twenty more later.
- I can upload multiple CSV/text lists to the same book.
- I can review duplicate and ambiguous subjects before accepting them.
- I can edit order, subject text and local constraints.
- I can preserve the original source for traceability.

### Prompts

- I can see original input beside the prepared prompt.
- I can edit any prompt before generation.
- I can prepare prompts for only selected subjects.
- I can keep previous prompt revisions.
- The system does not silently alter my requested subject.

### Generation

- I can generate 1, 2, 3, 4 or 5 variants per model and compare both models
  using the same prompts.
- I can generate only missing or selected subjects.
- I can work in multiple generation batches.
- I can retry failed work without regenerating successful images.
- I can see clear progress and errors.

### Review

- I can compare candidates for one subject.
- I can choose exactly one final image per subject.
- I can change my choice later without deleting history.
- I can find subjects with no final selection quickly.

### Export

- I can export partial progress.
- I can export all successfully generated candidates, not only final selections.
- I can export the book again after changes.
- I can download previous export versions.
- I can inspect the prompts and source metadata associated with an export.

## 8. Product-quality requirements

The result must feel like a usable production tool:

- persistent sidebar/header navigation;
- clear information architecture;
- responsive desktop-first layout;
- proper empty, loading, success and error states;
- non-blocking notifications;
- confirmation dialogs for destructive actions;
- accessible form labels and keyboard navigation;
- no raw browser prompts;
- no placeholder copy or prototype-only controls;
- no fixed 40/40 language;
- no single-page form pretending to be a complete application;
- no silent destructive replacement;
- all long-running work resumable.

## 9. Technical boundaries

The application remains standalone:

- separate repository and private MinIO object storage;
- dedicated PostgreSQL schema kdp_image_studio;
- separate web process and worker;
- OpenAI OAuth bridge local-only;
- server-side secrets only;
- server-side MinIO storage for SVG candidates and exports, with transient
  raster staging and an external lifecycle cleanup rule;
- PM2/Caddy deployment on the private PVE environment;
- no YYC database tables or shared code;
- no Etsy, ProductJob or Minimax workflow.

The web app is responsible for interaction and state changes. The worker is
responsible for parsing, prompt preparation, generation, retries, raster
staging, SVG vectorization and export packaging. `ImageVectorizer` and
`ObjectStorage` remain separate server-side adapters.

## 10. Implementation rules for the next session

1. Read this document before changing code.
2. Treat the existing fixed-40 implementation as a prototype to refactor,
   not as the final product design.
3. Remove fixed-40 assumptions from domain rules, UI, API and export logic.
4. Design the database around Book, Subject, PromptRevision,
   GenerationBatch, Candidate, FinalSelection and Export.
5. Preserve history instead of overwriting records.
6. Implement the user journey screen by screen.
7. Keep user-facing terminology free of worker/run jargon.
8. Add tests for incremental work across multiple days and multiple imports.
9. Add tests for partial exports and repeated export versions.
10. Verify the real OpenAI bridge path separately from test adapters.
11. Do not introduce Docker or unrelated integrations unless explicitly
    requested.
12. Do not modify the YYC Studio repository.
13. When a decision is genuinely missing, state the assumption and use the
    smallest reversible choice.
14. Continue until the product-quality acceptance criteria in this document
    are implemented and verified.

## 11. Definition of done

The product is complete when a user can:

1. create a book with no fixed subject count;
2. add 3–4 subjects and work with them immediately;
3. add more subjects days later without losing previous work;
4. import multiple lists without silent replacement;
5. review and edit parsed subjects;
6. prepare and revise prompts;
7. generate 1–5 candidates per selected model and subject;
8. generate multiple batches while preserving all history;
9. select exactly one final image per subject;
10. see clear progress and unresolved work;
11. export partial progress at any time;
12. create multiple immutable export versions;
13. inspect prompt/source metadata in each export;
14. delete an entire book deliberately;
15. use a professional multi-screen interface rather than a draft HTML page;
16. pass lint, typecheck, automated tests and production build checks.
