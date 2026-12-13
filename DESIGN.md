---
version: alpha
name: shadcn.io
description: "Dark monochrome interface measured from shadcn.io: Hanken Grotesk type, tonal surfaces and 16px corners."
colors:
  background: "#0A0A0A"
  surface: "#0A0A0A"
  on-surface: "#FAFAFA"
  on-background: "#FAFAFA"
  on-surface-variant: "#CACACA"
  on-surface-muted: "#A1A1A1"
  surface-container-low: "#1A1A1A"
  overlay: "#26262699"
  overlay-strong: "#1A1A1ACC"
  outline: "#FAFAFA1A"
  outline-variant: "#FFFFFF1A"
  primary: "#E5E5E5"
  on-primary: "#171717"
  secondary: "#58C4DC"
  tertiary: "#42B883"
typography:
  headline-display:
    fontFamily: Hanken Grotesk
    fontSize: 72px
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: -0.05em
  headline-lg:
    fontSize: 36px
    fontWeight: 600
    lineHeight: 1.11
    letterSpacing: -0.05em
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.33
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Hanken Grotesk
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Hanken Grotesk
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.33
  label-lg:
    fontFamily: Hanken Grotesk
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: -0.05em
  label-md:
    fontFamily: Hanken Grotesk
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.43
  label-sm:
    fontFamily: Hanken Grotesk
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
  headline-display-mobile:
    fontFamily: Hanken Grotesk
    fontSize: 36px
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: -0.05em
  headline-lg-mobile:
    fontFamily: Hanken Grotesk
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.05em
rounded:
  sm: 16px
  md: 40px
  lg: 64px
  xl: 88px
  full: 9999px
spacing:
  xs: 2px
  sm: 8px
  md: 16px
  lg: 20px
  xl: 48px
  gutter: 8px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    padding: 0px 14px
    height: 30px
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 0px 24px
    height: 44px
  button-ghost:
    rounded: "{rounded.full}"
    padding: 0px 14px
  card:
    typography: "{typography.body-lg}"
    rounded: "{rounded.sm}"
    padding: 0px
  link:
    textColor: "{colors.on-surface}"
---

# shadcn.io Design System

## Overview

shadcn.io describes itself as: "6,241 blocks, 14 templates and 175 components for React, Vue, Svelte and Solid. Ask your agent, and it installs them in your theme." The interface is dark, built on **Near Black (#0A0A0A)** with **Snow (#FAFAFA)** text and almost no color: actions are carried by contrast, not hue.

Type is set in **Hanken Grotesk**. Headlines run large with tight negative tracking; body text is 14px. Depth comes from soft drop shadows. Corners are mostly 16px.

Measured from [shadcn.io](https://www.shadcn.io/) on December 13, 2026 at 1440×900 and 390×844 from 440 rendered elements. Values are computed styles from the live page, not the original source files.

## Colors

The palette has 13 roles.

- **Near Black (#0A0A0A):** Page background, seen 34 times. Token `background`.
- **Snow (#FAFAFA):** Primary text and headings, seen 44 times. Token `on-surface`.
- **Silver (#CACACA):** Secondary text, seen 9 times. Token `on-surface-variant`.
- **Gray (#A1A1A1):** Muted text and metadata, seen 38 times. Token `on-surface-muted`.
- **Charcoal (#1A1A1A):** Raised areas one step from the page, seen 1 time. Token `surface-container-low`.
- **Graphite 60% (#26262699):** Translucent fill for cards and controls, seen 1 time. Token `overlay`.
- **Charcoal 80% (#1A1A1ACC):** Stronger translucent fill, seen 1 time. Token `overlay-strong`.
- **Snow 10% (#FAFAFA1A):** Borders and dividers, seen 38 times. Token `outline`.
- **White 10% (#FFFFFF1A):** Secondary dividers, seen 23 times. Token `outline-variant`.
- **Mist (#E5E5E5):** Primary buttons and calls to action, seen 8 times. Token `primary`.
- **Charcoal (#171717):** Text and icons on primary. Token `on-primary`.
- **Cyan (#58C4DC):** Accent, seen 3 times. Token `secondary`.
- **Teal (#42B883):** Accent, seen 3 times. Token `tertiary`.

## Typography

**Hanken Grotesk** carries the whole interface. Fallback stack: `Hanken Grotesk, Hanken Grotesk Fallback, ui-sans-serif, system-ui`.

- **headline-display:** Hanken Grotesk 72px at weight 600, line height 1.05, tracking -0.05em (36px on mobile). Page title (h1).
- **headline-lg:** Hanken Grotesk 36px at weight 600, line height 1.11, tracking -0.05em (30px on mobile). Section headings (h2).
- **body-md:** Hanken Grotesk 14px at weight 400, line height 1.33, tracking -0.01em. Body text.
- **body-lg:** Hanken Grotesk 16px at weight 400, line height 1.5. Lead paragraphs.
- **body-sm:** Hanken Grotesk 12px at weight 400, line height 1.33. Secondary and small text.
- **label-lg:** Hanken Grotesk 16px at weight 500, line height 1.5, tracking -0.05em. Large buttons and tabs.
- **label-md:** Hanken Grotesk 15px at weight 500, line height 1.43. Buttons, navigation and labels.
- **label-sm:** Hanken Grotesk 14px at weight 500, line height 1.43. Small labels and badges.

## Layout

Spacing is mostly on a 4px grid (71% of measured values), with some off-grid steps. Match the measured scale rather than rounding everything.

- **Scale:** xs 2px, sm 8px, md 16px, lg 20px, xl 48px.
- **Gaps:** 8px is the most common gap in flex and grid layouts.
- **Breakpoints:** 1023.98px, 1024px.

## Elevation & Depth

Raised elements use soft drop shadows. The most used recipes:

- `rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, oklab(0.985 0 0 / 0.09) 0px 1px 0px 0px inset, rgba(0, 0, 0, 0.6) 0px 4px 14px -2px`

Hairline rings and inset highlights also appear: `oklch(1 0 0 / 0.1) 0px -1px 0px 0px inset`.

## Shapes

Most elements use 16px corners. Measured radii, most used first:

- **sm (16px):** 128 elements.
- **full (9999px):** 36 elements.
- **md (40px):** 24 elements.
- **lg (64px):** 64px.
- **xl (88px):** 88px.

## Components

Measured from the rendered page. Token values reference the tokens above.

- **button-primary ("Sign in"):** #E5E5E5 fill, #171717 text, 12.8px/500, 1000px radius, padding 0px 14px.
- **button-outline ("Browse blocks"):** #0A0A0A fill, #FAFAFA text, 15px/500, 1000px radius, padding 0px 24px, border 1px solid #FFFFFF26.
- **button-ghost ("Sign in"):** transparent fill, 12.8px/500, 1000px radius, padding 0px 14px.
- **card:** transparent fill, 16px/400, 16px radius, padding 0px, shadow `rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, oklab(0.985 0 0 / 0.09) 0px 1px 0px 0px inset, rgba(0, 0, 0, 0.6) 0px 4px 14px -2px`.
- **link:** transparent fill, #FAFAFA text, padding 0px.

## Do's and Don'ts

- Do use #0A0A0A for the page and lift surfaces in small steps: #1A1A1A.
- Do keep text in 3 levels: #FAFAFA, #CACACA, #A1A1A1.
- Do let contrast carry emphasis; primary actions use #E5E5E5 on #0A0A0A.
- Do set headlines in Hanken Grotesk with tight tracking (-0.05em).
- Do reuse the measured spacing steps (8px, 16px, 20px).
- Do use 16px corners on most elements; larger surfaces also use 40px, 64px and 88px.
- Don't introduce new font families beyond Hanken Grotesk.
- Don't add saturated accent colors; the measured palette is almost entirely neutral.
- Don't make interface transitions slower than 0.3s.

## Motion

Interface transitions are quick: 0.3s, 0.15s, 0.2s.

- **Easing:** `cubic-bezier(0, 0, 0.2, 1)`, `ease-out`, `cubic-bezier(0.4, 0, 0.2, 1)`.
- **Reduced motion:** the page responds to `prefers-reduced-motion`.

Generated by [Sitepeel](https://sitepeel.dev/design-md/shadcn.io/), the free DESIGN.md generator (engine 2026.10.29+f0c146f7cdfd).

## Adoption notes (this repo)

Applied 2026-12-13 from the measured spec above, mapped onto the existing token system in `src/app/globals.css`:

- **Dark mode = spec values verbatim:** background `#0A0A0A`, surfaces lifted toward `#1A1A1A`, text `#FAFAFA` / `#CACACA` / `#A1A1A1`, borders `rgba(250,250,250,0.1)`, primary button `#E5E5E5` on `#171717`, cyan `#58C4DC` reserved for focus rings, teal `#42B883` informs the success token.
- **Light mode = monochrome inverse:** white surfaces, near-black text (`#0A0A0A`), primary button near-black on snow, borders `rgba(10,10,10,0.1)`. The mode follows `prefers-color-scheme`; there is no theme toggle.
- **Type:** Hanken Grotesk (via `next/font/google`) is the single UI family. The legacy `--font-serif` token resolves to the same Hanken stack so existing `font-serif` title classes render in-brand without touching every page.
- **Shape:** buttons are pills (`rounded-full`); inputs, cards and alerts use 16px corners via the radius tokens.
- **Semantic colors kept, muted:** success/destructive/warning remain for diff marks, badges and alerts only — the monochrome rule governs chrome and actions.
