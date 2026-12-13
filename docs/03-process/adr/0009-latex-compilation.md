# ADR-0009 — LaTeX source output first, optional TeX sidecar

**Status:** Accepted (O-3: source output only, `FEATURE_TEX_COMPILE` stays off) · **Date:** 2026-12-13 · **Deciders:** Architect, AI Engineer, DevOps

---

## 🎯 Context

LaTeX users care about compilability and preamble fidelity more than about a rendered PDF from
our server. Serving a compiled PDF requires a TeX distribution, which is large and has a
meaningful CVE surface. The `.tex` file itself is the durable artifact; users already compile it
locally or in Overleaf.

## 🔍 Options

| Option | Output | Image size | Risk |
| --- | --- | --- | --- |
| **A. `.tex` only** | Edited source; user compiles | None added | Lowest |
| **B. TeX Live sidecar compiles PDF** | `.tex` + `.pdf` | +1–2 GB image, separate container | Compiler exploits, runaway jobs, package downloads |
| **C. HTML/Chromium approximation** | `.tex` + approximate PDF | +300 MB | Misleading output that does not match the user's class file |

## ✅ Decision

**Proposed:** Option **A** for MVP, with the renderer interface ready for **B**.

- Parsing separates preamble from body; the preamble is preserved byte-for-byte (R-54).
- The generated artifact is `resume.tex`; the UI states "compile locally or in Overleaf" and
  shows the expected command (`pdflatex`/`xelatex` chosen from the source's document class).
- If B is approved: a `tex` sidecar runs with `--no-shell-escape`, a read-only input mount, a
  tmpfs output, a 30 s timeout, a 1 CPU / 512 MB cap, and **no network access**. Compilation
  failures are reported with the compiler's log excerpt (bounded to 4 kB).
- C is rejected because a PDF that does not match the template's class file is worse than no PDF.

## ⚠️ Consequences

- Zero extra attack surface in MVP; LaTeX users keep full control of their toolchain.
- Users who want a PDF must compile; the UI copy must set that expectation clearly.
- The `RenderedFile` contract already carries `format` and warnings, so adding B does not change
  the pipeline or the API.
- If B is added later, the sidecar must be pinned by digest and scanned like the web image.

## 📍 Follow-ups

- Spike: compile 8 sample `.tex` templates (moderncv, altacv, custom) with a TeX Live image to
  measure image size, cold compile time, and failure modes before approving B.
- Add a parser fixture that asserts the preamble hash is unchanged after generation.
- Document the local compile command per document class in the results screen help text.
