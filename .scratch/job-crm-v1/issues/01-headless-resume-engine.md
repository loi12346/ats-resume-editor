# 01 — Extract the Headless Resume Engine

**What to build:** Make resume PDF generation available as a backend capability that accepts validated ResumeData and returns PDF bytes plus layout analysis without requiring the legacy browser editor.

**Blocked by:** None — can start immediately.

**Unblocks:** 02 — Prove the First CRM Tracer.

**Status:** ready-for-agent

- [ ] A documented engine contract accepts normalized ResumeData and an explicit server-side font source.
- [ ] The contract returns valid PDF bytes and layout analysis in a Node runtime without depending on `window`, `document`, browser-relative font URLs, or implicit global fetch behavior.
- [ ] Missing or invalid font data produces a clear typed failure instead of a corrupt PDF.
- [ ] Existing one-page and multi-page layout behavior remains externally compatible.
- [ ] Generated PDFs retain embedded fonts and extractable English text.
- [ ] Existing PDF layout, pagination, health, and font tests continue to pass through the new engine boundary.
- [ ] At least one test proves the headless contract from ResumeData input to readable PDF output.

## Comments

**Status:** done. Commit `17f2511` on `ticket/01-headless-resume-engine`. Typecheck passes; `npm test` 28/28 (21 pre-existing tests untouched and passing, 7 new).

### Summary

All PDF layout and rendering logic moved verbatim into a new pure module, `src/lib/resumePdfEngine.ts`, exposing the headless contract:

```ts
generateResumePdf({ data: ResumeData, fonts: PdfFontBytes | (() => PdfFontBytes | Promise<PdfFontBytes>) })
  => Promise<{ pdf: Uint8Array<ArrayBuffer>, layout: PdfLayout }>
```

The engine does no I/O, never calls `fetch`, and references no browser globals; the caller supplies TrueType bytes for regular/bold/italic explicitly.

### Design decisions

- **Engine/adapter split instead of one file:** `pdf.ts` stays as the legacy browser adapter (`buildPdf` fetches `/fonts/calibri-*.ttf` then delegates to the engine) so `ResumeEditor.tsx` keeps working unchanged until Ticket 12 removes it. Crucially, `pdf.ts` no longer imports `node:fs/promises` — that would have pulled Node builtins into the client bundle via the `"use client"` editor.
- **Node font loading lives in `src/lib/resumePdfNode.ts`:** exports `loadNodePdfFonts(publicDir?)` (reads shipped `public/fonts/*.ttf` from disk) and convenience wrapper `generateResumePdfFromDisk({ data, publicDir? })`.
- **Both font-source forms supported:** raw bytes object or async loader function; documented in the engine's docblock with an example.
- **Typed failure:** `PdfFontError extends Error` is thrown (before any bytes are produced) for missing style keys, non-`Uint8Array` values, truncated (<12 byte) data, wrong sfnt magic (`00 01 00 00`), and structurally broken TTF tables (parse errors are wrapped with `cause`, message names the failing style).
- **Layout code copied unchanged** from the old `pdf.ts` — zero behavioral drift for one-page/multi-page fitting, pagination at the physical boundary, and analysis semantics.

### Files touched

- `src/lib/resumePdfEngine.ts` (new — pure engine + contract)
- `src/lib/pdf.ts` (rewritten as thin re-export layer + browser font adapter)
- `src/lib/resumePdfNode.ts` (new — Node font loader + disk convenience wrapper)
- `tests/resumePdfEngine.test.ts` (new — 7 contract tests)

### Acceptance criteria

- Documented contract accepting normalized ResumeData + explicit font source — engine docblock documents inputs, both font-source forms, error behavior, and output; data runs through `normalizeResumeData` defensively. Test: `generates a valid single-page PDF...`
- Valid PDF + layout in Node without window/document/fetch/browser URLs — behavioral proof: `accepts an async font loader...` stubs `fetch` to throw and generation still succeeds; static proof: `contains no window, document, or fetch references...` scans the engine source. No font URL strings exist in the engine.
- Typed failure on bad fonts — `rejects a missing font style...`, `rejects non-TrueType and truncated font bytes...`, `reports which style failed and never returns partial bytes` all assert `PdfFontError` instances.
- One-page/multi-page compatibility — legacy suite passes untouched; new `produces multi-page output through the same headless entry point` mirrors legacy pagination assertions through the new API.
- Embedded fonts + extractable English text — first test asserts `/BaseFont /CalibriPDF-{Regular,Bold,Italic}`, `/Subtype /TrueType`, `/FontFile2`, ToUnicode CMaps, and literal `(KATHERINE JOHNSON)` text in the byte stream.
- Existing layout/pagination/health/font tests pass through the new boundary — `resumeHealth.test.ts` unmodified (still imports from `../src/lib/pdf`, which now re-exports the engine); 5 files / 28 tests green.
- End-to-end headless test — `generates a valid single-page PDF with embedded fonts and extractable text from plain ResumeData` goes ResumeData → bytes → header/EOF/page-count/font/text checks with no fetch stub present.

### Deviations

None functional. Two notes: (1) result type is `Uint8Array<ArrayBuffer>` rather than bare `Uint8Array` to satisfy TS 5.7+ `BlobPart` variance for the legacy Blob download path; (2) `loadNodePdfFonts` was placed outside the engine file purely to keep the engine import-graph free of Node builtins.
Review fixes (unused Node imports in pdf.ts, no-op assertion, loader-rejection wrapping, browser font cache restored, test dedupe, codex.md pointer, removed speculative generateResumePdfFromDisk) landed in follow-up commit noted here: PENDING-SHA.
