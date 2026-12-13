# Sample resumes + job descriptions

Realistic, fictional scenarios for trying the app end to end. Every person, company and
metric below is invented — no real personal data. Regenerate anytime with:

```bash
node scripts/generate-sample-resumes.mjs
```

## Scenarios

| Folder | Resume formats | Posting | What to try |
| --- | --- | --- | --- |
| `01-backend-engineer` | DOCX, PDF, LaTeX | Senior Backend Engineer, Payments Platform | The happy path in all three formats. Strong overlap (TypeScript, PostgreSQL, Redis, AWS, latency results); Kubernetes is a nice-to-have the candidate lacks — watch the coverage gaps name it honestly instead of the tailor inventing it. |
| `02-frontend-engineer` | DOCX, LaTeX | Senior Frontend Engineer, Product Design Engineering | Design-systems + accessibility story. Posting asks for Vue as a nice-to-have; candidate is React-only. |
| `03-data-analyst` | PDF, DOCX | Product Data Analyst (Growth) | PDF in → rebuilt PDF out (medium fidelity disclosure). Candidate is Tableau-based; posting standardizes on Looker — a genuine gap to discuss in chat. |
| `04-product-manager-gap-example` | DOCX | Senior Technical PM, Cloud Platform | Deliberate mismatch: posting demands Kubernetes/infra depth and ML features the candidate doesn't have. Use it to see gaps reported, rewrites stay factual, and chat refuse to invent experience. |

## How to run a scenario

1. Sign up / sign in, go to **Resumes**, upload `resume.*` from a scenario folder.
2. Open the resume, paste the matching `job-description.txt` into the job description box
   (or use **Upload job description file**, or **Save to library** first and pick it from
   the saved list), then **Tailor this resume**.
3. Review the accepted changes and coverage result, open the new version to compare
   original vs tailored block by block, and download it — same format as uploaded.
4. Ask chat things like:
   - "Which must-have requirements are not evidenced in my resume?"
   - "Rewrite the Helios bullet to lead with the latency result." then **Apply as new version**
   - (scenario 04) "Add Kubernetes experience to my summary." — it should refuse to invent it.

## Notes

- PDF resumes parse as low fidelity by design: text is extracted and the tailored PDF is
  rebuilt from it, so spacing/page breaks may shift. The app discloses this in the UI.
- LaTeX output is edited source only — compile it yourself (no server-side TeX).
- DOCX resumes edit in place: styles, numbering and untouched package parts are preserved.
