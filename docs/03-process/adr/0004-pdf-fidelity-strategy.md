# ADR-0004 — PDF round-trip via DOCX conversion with disclosed limits

**Status:** Proposed (needs sign-off — open decision O-2) · **Date:** 2026-12-13 · **Deciders:** Architect, Backend, Product Owner

---

## 🎯 Context

A PDF has no editable structure. Text extraction yields a reading order and glyph positions, not
paragraph styles, lists, or tables as objects. Promising byte-identical or layout-identical PDF
output would be false. `R-50`/`R-53` therefore need an explicit fidelity policy and a disclosure
in the UI.

## 🔍 Options

| Option | Flow | Fidelity | Dependencies | Effort |
| --- | --- | --- | --- | --- |
| **A. Text extraction + HTML/PDF re-render** | PDF → text blocks → new PDF via HTML | Medium | Chromium in image | Medium |
| **B. PDF → DOCX conversion, edit, export** | PDF → DOCX → in-place edit (ADR-0003) → PDF | Medium-high | A converter (e.g. LibreOffice headless) | High |
| **C. Best-effort extract, offer DOCX output** | PDF read-only source, tailored output as DOCX | N/A (different format) | None extra | Low |
| **D. Refuse PDF input** | Not supported | — | — | — |

## ✅ Decision

**Proposed:** **B**, with **C** as the automatic fallback when conversion produces a document
that fails the round-trip check. The UI must:

1. Label PDF uploads `fidelityClass: MEDIUM` (or `LOW` when conversion fails).
2. State before download: "Your PDF will be rebuilt from an editable copy; spacing and page
   breaks may shift slightly."
3. Always offer the DOCX fallback and the untouched original.

LibreOffice runs as a sidecar container (`soffice --headless --convert-to docx`), never in the
web container, so a crash cannot take the app down. Conversion has a 30 s timeout and a
memory cap.

## ⚠️ Consequences

- Two conversions per run (PDF→DOCX, DOCX→PDF) plus the fidelity check: expected p95 around
  20–30 s for a two-page resume. It must stay inside the 90 s run budget.
- The renderer pipeline gains an external binary dependency with its own image and CVE surface.
- Users get honest expectations instead of silent layout damage, which protects trust more than
  a prettier promise.
- If B proves unreliable in the spike, C is the shipped behaviour with no API change.

## 📍 Follow-ups

- Spike: 10 PDF fixtures (single column, two column, tables, graphics) through conversion +
  round-trip; measure fidelity pass rate against M-4 (≥ 80%).
- Track `PDF` fidelity failures separately in metrics; if the pass rate stays below 60%, switch
  the default to C and communicate it in the product.
- Document the LibreOffice image hardening (no network, read-only input, tmpfs output).
