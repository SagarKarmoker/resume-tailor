# ADR-0003 — DOCX in-place editing with structural fallback

**Status:** Accepted (O-1, default strategy confirmed by the owner 2026-12-13) · **Date:** 2026-12-13 · **Deciders:** Architect, AI Engineer, Backend

---

## 🎯 Context

"Same format" for DOCX means the file must still open with the user's original page setup,
styles, fonts, spacing, headers, footers, numbering, and section order. Two families of
technique exist: mutate the original OOXML parts, or rebuild a document from a parsed model.

DOCX is a ZIP of XML parts. Text lives in runs (`w:r`) grouped by paragraphs (`w:p`), and a
single visible sentence is often split across several runs because of spell-check markers,
formatting changes, or proofing state. Replacing sentence text therefore requires merging runs
and re-applying their properties — the main source of subtle corruption.

## 🔍 Options

| Option | How it works | Fidelity | Effort | Risk |
| --- | --- | --- | --- | --- |
| **A. In-place run editing** | Parse `document.xml`, map blocks to paragraph indices, replace run text, merge/split runs preserving `rPr`, rewrite the ZIP with untouched parts | Highest | High | Run splitting, revision marks, text boxes |
| **B. Structure-preserving rebuild** | Build a new document from the parsed tree using `docx`, copying style definitions from the source | High | Medium | Style inheritance drift, numbering restarts |
| **C. Template re-render** | Render into a house template | Low | Low | Fails the product promise |

## ✅ Decision

**Proposed:** implement **A** as the primary renderer, with **B** as the automatic fallback when
A cannot produce a valid document (encrypted parts, unsupported constructs, repair failure).
Both paths feed the same round-trip validator (R-56); a version that fails is stored `INVALID`
and download requires explicit confirmation.

Not chosen: C. It contradicts R-50/R-52 and would require informing users that their format is
replaced.

### Implementation outline for A

1. Unzip into memory; never write to the original artifact.
2. Parse `word/document.xml` into a block map (paragraph index → run list → `rPr` fingerprint).
3. For each changed block, replace text in the first run and clear the rest, preserving the
   first run's properties; if the block mixes link and non-link runs, split at the boundary.
4. Preserve `sectPr`, `header*.xml`, `footer*.xml`, `numbering.xml`, `styles.xml` byte-for-byte.
5. Re-zip with deterministic entry order; recompute nothing else.
6. Validate: re-parse the output with the same parser and compare the structure skeleton.

### Spike before commitment

| Task | Output | Time |
| --- | --- | --- |
| Fixture set of 12 real-world-style DOCX layouts (columns, tables, headers, bullets) | `tests/fixtures/docx/` | 1 day |
| Paragraph/run mapper with property preservation | Module + unit tests | 2 days |
| Round-trip comparator producing a fidelity report | Module + golden test | 1 day |
| Decision review with evidence | ADR update to Accepted or flip to B | 0.5 day |

## ⚠️ Consequences

- Highest fidelity, and the diff can be expressed at block level for R-60.
- The renderer is the most test-heavy module; it needs a golden corpus and per-fixture assertions.
- Some word processors produce constructs (content controls, tracked changes, embedded objects)
  that must be preserved untouched rather than interpreted — the mapper must pass through
  unknown parts unchanged.
- Estimated 6–8 points of the DOCX story (US-45) plus the spike.

## 📍 Follow-ups

- Add fixtures from LibreOffice, Google Docs export, and Word with tracked changes.
- Record which constructs route to fallback B, and surface that in the fidelity report.
- Re-run the golden corpus on every release; a fidelity regression is a P1 defect.
