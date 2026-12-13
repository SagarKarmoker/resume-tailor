# ADR-0007 — better-auth with email and password only

**Status:** Accepted · **Date:** 2026-12-13 · **Deciders:** Architect, Backend, Security · **Open item:** O-4 (email transport)

---

## 🎯 Context

The stack specifies better-auth, and the current product decision is email/password accounts
with no OAuth or SSO. Auth must scope every record to a user, keep sessions secure, and support
verification and reset when an email transport exists. The auth surface is small but central:
`R-07` (isolation) depends on it.

## 🔍 Options

| Option | Advantage | Disadvantage |
| --- | --- | --- |
| **A. better-auth + Prisma adapter** | Stated stack, batteries included (sessions, hashing, reset, verification), typed | Young library; schema owned by the library |
| **B. Custom credential auth** | Full control | Rebuilds hashing, tokens, expiry, CSRF; high risk of subtle bugs |
| **C. Auth.js / NextAuth credentials** | Familiar | Credentials provider is second-class; more custom persistence |
| **D. Hosted identity provider** | Offloaded security | Cost, external dependency, contradicts a VPS-only stack |

## ✅ Decision

Option **A**:

- `auth` configured once in `src/lib/auth.ts`; mounted at `/api/auth/[...all]`.
- Email/password enabled with a 10-character minimum; sessions 7 days, rolling daily, in
  `httpOnly; Secure; SameSite=Lax` cookies.
- Password reset: single-use, 30-minute token, all sessions revoked on use.
- Verification is implemented but enforced only when `AUTH_REQUIRE_VERIFICATION=true` — that
  flag depends on O-4.
- Authorisation is centralised in `requireUser()`; resource queries always include `userId`,
  and foreign IDs return `404`.
- Library-managed models (`user`, `session`, `account`, `verification`) live in the same
  MongoDB database as application data so deletion can be transactional.

## ⚠️ Consequences

- No bespoke auth code to audit; the risk shifts to configuration and library upgrades.
- The schema is partly owned by better-auth; version upgrades require reading migration notes
  and testing sign-in, reset, and session expiry.
- Adding OAuth later is a configuration change plus a UI affordance, not a redesign, though the
  current scope excludes it.
- No verification means disposable email sign-ups are possible; rate limits and daily caps
  absorb the cost risk until O-4 is resolved.

## 📍 Follow-ups

- Add an auth regression test suite: sign-up, duplicate email, wrong password, reset flow
  (with a log transport), session expiry, cross-user 404.
- Re-run the suite after every better-auth upgrade.
- Document the provider in the privacy notice once O-4 is decided.
