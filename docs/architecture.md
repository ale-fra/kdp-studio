# Production architecture

The application is intentionally independent from YYC Studio. The production
deployment uses a dedicated LXC and the existing PostgreSQL service; it does
not create a new PostgreSQL server or share application tables.

```text
browser
  │ HTTP polling
  ▼
Next.js web (:3010) ── PostgreSQL schema kdp_image_studio
  │                         │
  │ local job state         │ source of truth for statuses/prompts/selections
  ▼                         │
Node worker ────────────────┘
  │
  ├─ parser and prompt preparation
  ├─ OpenAI OAuth bridge on loopback only
  ├─ image normalization with Sharp
  └─ ZIP export
```

The database stores workflow state and metadata. Original model files,
normalized PNGs and exports live below `KDP_STORAGE_ROOT`. The browser never
calls the OAuth bridge directly.

Whole-book deletion first quiesces the book, removes its related workflow
records in a transaction, and then removes the complete book directory under
`KDP_STORAGE_ROOT`. Workers do not claim work for a book marked for deletion,
and asset cleanup errors are surfaced instead of being silently ignored.

The worker claims prompt work and image candidates with short leases. Imported
subjects enter the prompt queue as part of the import transaction. Once a
prompt revision is prepared, the worker moves that subject into a separate
automatic-generation queue and reuses the normal generation-batch action.
Automatic generation claims are short-lived and recoverable, so a worker
restart cannot leave a subject between prompt preparation and image
generation. The worker processes up to `GENERATION_CONCURRENCY` candidates in
parallel (default 5), and each candidate gets two automatic retries after its
first attempt. Every generation action creates new candidate history; it never
replaces an earlier candidate.

The review gallery's Generate more chat is handled by a server-side Next.js
route. It sends the current candidate prompt and the bounded conversation to
the configured AI provider; the browser never calls the OpenAI OAuth bridge.
Confirming the revised prompt creates a new prompt revision and a one-candidate
generation batch in one database transaction.
