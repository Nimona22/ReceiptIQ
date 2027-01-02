# ReceiptIQ Design System

This document describes the visual system implemented in the app today. It is
grounded in the CSS and components in `src/app` and `src/components`, not in an
aspirational palette. The auto-generated `design-system/receiptiq/MASTER.md` is
a tool artifact and is **not** the source of truth (it lists a dark-mode palette
that the app does not use).

Design intent: a calm, trustworthy merchant ledger. Deep forest ink for trust
and structure, warm ivory surfaces for readability, coral for primary action,
and sage for quiet emphasis. No purple gradients, no glassmorphism, no
decorative clutter. Money figures are always text (never colour-only) and every
state carries an explicit word label plus icon.

## 1. Colour tokens

Defined once in `src/app/globals.css` (`:root`). The app is light-scheme only
(`color-scheme: light`); `themeColor` in `src/app/layout.tsx` is `#103D30`.

### Brand palette

| Token | Value | Use |
| --- | --- | --- |
| `--forest` | `#103d30` | Primary text, sidebar, dark panels, active filters |
| `--forest-deep` | `#0a261f` | Button text on coral, toast surface, pressed states |
| `--forest-mid` | `#1f5041` | Hover on forest surfaces |
| `--forest-soft` | `#17493a` | Secondary forest tone |
| `--forest-muted` | `#4e6257` | Secondary text, captions, table headers |
| `--sage` | `#e4ede3` | Quiet hover fill, icon tiles, avatars |
| `--sage-light` | `#c8ddd2` | Muted text on forest, engraving lines |
| `--ivory` | `#fff9ed` | Main workspace canvas, inverse text |
| `--ivory-surface` | `#fffdf7` | Elevated cards, voucher body, forms, inputs |
| `--parchment` | `#f3ecdc` | Table headers, filter track, dialog detail wells |
| `--coral` | `#ff8068` | Primary focal action background, logo fold, voucher corner accent |
| `--coral-light` | `#ff9682` | Primary hover |
| `--coral-pressed` | `#f06d55` | Primary active |
| `--coral-deep` | `#ad311d` | Focus ring on light surfaces, link hover |

### Semantic and state roles

| Role | Text | Background | Paired with |
| --- | --- | --- | --- |
| Neutral | `--neutral` `#4a554e` | `--neutral-bg` `#ecece4` | `created`, `expired`, `cancelled` |
| Warning | `--warning` `#734408` | `--warning-bg` `#faedcd` | `pending_review`, `submitted`, notices |
| Success | `--success` `#14543b` | `--success-bg` `#dff1e2` | `manually_confirmed`, match notes |
| Info | `--info` `#1e4b6e` | `--info-bg` `#e2edf5` | `verified` (reserved for provider confirmation) |
| Danger | `--danger` `#8f1f33` | `--danger-bg` `#fce6e7` | `rejected`, errors, destructive confirm |

Borders: `--border` `#dcd4c2`, `--border-subtle` `#e9e2d2`, `--border-strong` `#6e7a70`
(field borders), `--inverse-border` `#3a6355` (dividers on forest). Scrim:
`rgb(10 38 31 / 56%)`.

### Contrast notes

- Body text `--forest` on `--ivory` / `--ivory-surface` is >12:1; muted
  text `--forest-muted` exceeds WCAG AA on both `--ivory` and `--parchment`.
- Coral is an **action background and tiny fold accent only**; button text uses
  `--forest-deep` (`#0a261f`, >6.2:1 on coral), never white-on-coral. Coral is
  not used for body text on light surfaces (`--coral-deep` is the text-safe
  coral for link hover and focus rings).
- On forest surfaces (sidebar, auth aside, income voucher), the local `--focus`
  is overridden to `--ivory` so focus rings stay visible.

## 2. Typography

- Two deliberate families loaded via `next/font/google`:
  - **Instrument Sans** (`--font-display`): display headings, brand wordmark,
    hero recorded income, and voucher amounts.
  - **Geist** (`--font-geist`): body copy, controls, forms, dense tables, and
    tabular numerals (`font-variant-numeric: tabular-nums`) so ETB columns align.
- Body: `0.9375rem / 1.5`, tabular numerals enabled globally.
- Headings: `text-wrap: balance`, weight `640`, tight tracking.
  - `h1`: `clamp(1.75rem, 2.5vw, 2.25rem)`.
  - `h2`: `1.125rem`; `h3`: `0.96875rem`.
- Utility sizes: `--caption` `.8125rem` (helpers, badges, table headers),
  `--label` `.875rem` (buttons, fields, nav).
- Hero figures: income value `clamp(2.5rem, 3.8vw, 3.25rem)`, voucher preview
  and review amounts `2rem`, pay summary `2.25rem` (`1.9rem` on mobile).
- Sentence case everywhere; no uppercase tracked eyebrow clichés and no
  trailing decorative arrows on action buttons.

## 3. Signature motif

- **Folded-corner voucher & perforated tear seam** (`.voucher-fold`,
  `.voucher-tear`): echoes the folded coral corner in `BrandMark` on the
  dashboard recorded-income card, the live request preview slip, and the
  customer payment page. Active sidebar navigation mirrors the motif with a
  subtle 3px coral left tick.

## 3. Spacing, radius, elevation

- Spacing scale: `4, 8, 12, 16, 20, 24, 32px` (`--space-xs` … `--space-xl`).
- Page gutter: `clamp(24px, 4vw, 64px)`; `16px` at `<= 639px`. Content column
  is capped at `1344px + 2 * gutter`.
- Radius: `8px` controls, `12px` banners/tiles, `16px` cards/panels.
- Elevation is used sparingly: only floating surfaces (dialog, toast) get
  `--shadow-float: 0 16px 48px rgb(13 48 39 / 20%)`. Panels are flat with a
  1px border.

## 4. Layout and responsive breakpoints

| Area | Behaviour |
| --- | --- |
| Merchant shell | Fixed forest sidebar (`248px`) at `>= 1024px`; collapses to a mobile header + slide-in drawer below `1024px`. Sidebar narrows to `232px` at `1024–1199px`. |
| Overview | Two-column `income + attention` at `>= 720px`, stacked below. |
| Tables | Real `<table>` at wide widths. Under `1240px`, `.responsive-table` becomes a labelled grid of cards (`data-label` pseudo-labels); under `720px`, `thead` is removed via `display: none` and the activity table reflows to two columns. |
| Request form | Single column; at `>= 1160px` splits into form + sticky live receipt preview. |
| Review card | Stacked; at `>= 900px` two columns (details / decision) with the heading spanning both. |
| Auth | Single column under `960px`; at `>= 960px` a `42%` forest aside with engraved-line motif and the form beside it. |
| Workspace | Two cards at `>= 960px`, stacked below. |
| Touch targets | All interactive controls have a minimum of `44px` on at least one axis (`--target`); full-width primary buttons on small screens. |

Small-screen refinements (`<= 639px`): `--inset` drops to `16px`, dialog actions
reverse to a vertical stack with full-width buttons, form actions flex to fill,
and pay/status panels tighten padding.

## 5. Components and primitives

- **Buttons**: `.button` + `-primary` (coral), `-forest` (dark confirm),
  `-secondary` (bordered), `-danger` (bordered danger), `-danger-solid`,
  `-full`, `-sm`; `.text-link`, `.text-button`, `.icon-button-sm`.
- **Fields**: `.field`, `.field-label`, `.text-input` (`48px` min height,
  `16px` font to avoid iOS zoom), `.input-with-affix` (ETB prefix),
  `.password-input` with `.password-toggle`. Errors use `aria-invalid`,
  `.field-error`, and a focusable `.error-summary` banner.
- **Form feedback**: `.form-error`, `.form-success`, `.setup-notice`,
  `.match-note`, `.dialog-warning`, `.error-summary`.
- **Status badges**: `StatusBadge` (`src/components/status-badge.tsx`) pairs an
  icon, the word label, and the semantic tone. Labels are fixed:

  | Value | Label | Icon | Tone |
  | --- | --- | --- | --- |
  | `created` | Awaiting payment | dashed circle | neutral |
  | `submitted` | Submitted | send | warning |
  | `pending_review` | Pending review | clock | warning |
  | `verified` | Provider status recorded | shield-check | info |
  | `manually_confirmed` | Manually confirmed | user-check | success |
  | `rejected` | Rejected | x-circle | danger |
  | `expired` | Expired | calendar | neutral |
  | `cancelled` | Cancelled | ban | neutral |

  `manually_confirmed` and `verified` are deliberately different in label,
  icon, and tone. No current UI path can produce `verified`; it is reserved for
  a future authenticated provider confirmation. With no live integration connected,
  existing `verified` values are labelled as recorded statuses, without asserting
  settlement. "Provider verified" language is reserved for an authorized live
  integration. Manual review is never shown as bank verification.
- **Panels and lists**: `.panel`, `.panel-heading`, `.data-table` /
  `.responsive-table`, `.filter-chip` (`aria-pressed`), `.search-field`,
  `.empty-state`, `.created-banner`.
- **Transient surfaces**: native `<dialog>` via `ConfirmDialog` (focus-trapped,
  Escape to close, restores focus), `Toast` region (`aria-live` polite, dark
  forest, error toast in danger), skeletons for loading states.
- **Brand**: `Brand` lockup + `BrandMark` (original ReceiptIQ "R" receipt mark
  with coral fold) and `Engraving` (decorative engraved-line SVG clipped by an
  `overflow: hidden` parent). Engravings are hidden from assistive tech and
  from forced-colors mode.
- **Shell**: `AppShell` (skip link, sidebar, mobile drawer with `inert` focus
  handling, single "Browser demo" notice inside `<main>`), `AuthLayout`,
  `WorkspaceShell`.

## 6. Motion

- Standard transition: `180ms ease-out` on colour/border only.
- Entrance: `arrive` (`opacity .6 -> 1`, `translateY(6px)`) for dialog, toast,
  pay-state, created banner; `slide-in` for the mobile drawer; `pulse` for
  skeletons.
- Hover affordances: 3px arrow nudge on text links, underline on rows.
- **Public landing experiences (`src/components/landing/`)**:
  - **Compact three-card 3D hero (`three-card-hero.tsx`, `three-card-scene.ts`)**:
    restored centered copy above the forest showcase frame, preserving the
    original card materials, lighting, sizing, and Verify, Organize, Understand
    animation. Includes workspace CTAs (`/sign-up`, `/sign-in`) and a visible
    payment-code form (`/pay/[code]`). Uses Three.js `WebGLRenderer` + `CSS3DRenderer` with
    React-safe DOM handoff, an automatic 24-second card sequence, interruptible
    manual switching that plays the incoming card's counters at natural reading
    pace without rewinding the outgoing card, fine-pointer parallax, CSS3D
    fallback when WebGL is unavailable, and offscreen/hidden-tab suspension.
    External text uses the isolated `HeroTextMotion` helper: measured visual
    headline lines rise through masks for 550ms with 70ms stagger (620ms for the
    current two lines), while the supporting paragraph fades from 2px blur over
    300ms after 120ms, using the existing hero ease-out. A pre-paint initializer
    preserves natural text layout and one accessible heading; decorative lines
    live in an inert, aria-hidden shadow layer and are removed afterward. Late
    fonts/initialization, reduced motion, and unavailable JavaScript retain
    immediately readable source text. Resize, scroll, font loading, visibility
    changes, and unmount cancel the entrance without replay. Card timing is independent.
  - **Full-width scroll-driven Journey footer (`journey-experience.tsx`, `journey-scene.ts`)**:
    edge-to-edge forest `<footer>` at `#receipt-journey` serving as the page's
    only footer. Uses native document scrolling (no wheel interception or Lenis)
    across a `240svh` sticky stage on desktop viewports where the complete stage
    fits (`usableHeight >= 600px`), mapping one normalized progress value `[0..1]`
    through receipt hold (0–12%), receipt-to-archive (12–42%), archive hold
    (42–52%), archive-to-ledger (52–82%), and settled ledger + closing footer
    composition (82–100%). Automatically falls back to a normal-flow layout on
    short landscape viewports, high zoom, mobile (`<= 860px`), WebGL failure,
    and `prefers-reduced-motion: reduce`. Heavy WebGL initialization starts
    early via `IntersectionObserver` (`rootMargin: "600px 0px"`). Preserves
    curved cubic Bézier camera paths, staggered receipt travel with GPU
    morph-target paper flex, damped spring turning (`mass: 1, stiffness: 100,
    damping: 10`), an illustrative manual-review stamp whose settled ink bakes
    into the receipt texture, interruptible archive fanning, interactive ledger
    bar selection, and studio PMREM lighting recovery after WebGL context
    restoration.
    Only external chapter-heading lines move through masks, derived directly
    from the existing story/copy transition progress; headings settle throughout
    the holds and reverse without queued tweens. Parent-copy translation is
    removed so descriptions and controls stay in place. Mobile/normal-flow and
    reduced-motion headings display their selected state immediately. Scroll
    length, chapter thresholds, geometry, camera paths, and scene behavior are unchanged.
- `prefers-reduced-motion: reduce` switches Journey to normal-flow presentation,
  pauses the hero loop at completed card states, removes ambient/spring/stamp
  motion, and switches chapter navigation and state updates to immediate
  transitions while keeping all text and controls usable.
- No parallax, autoplay, or looping motion in merchant app workspaces other
  than loading skeletons.

## 7. Accessibility baseline

- Skip link to `#main-content`; semantic landmarks; one `h1` per screen.
- Visible `3px` focus ring (`:focus-visible`) using `--focus` (coral-deep on
  light, ivory on forest), `outline-offset: 3px`.
- Dialog: `aria-modal`, labelled title/description, initial focus, Escape,
  focus restore. Mobile drawer: `aria-expanded` trigger, Escape, backdrop
  click, `inert` on background, focus return to trigger.
- Icons are decorative (`aria-hidden`); icon-only buttons have `aria-label`
  that contains their visible tooltip/text where applicable.
- Status is never colour-only (icon + label). Form errors are announced and
  linked to fields. Touch targets `>= 44px`.
- `forced-colors: active` adds system borders to buttons/badges/chips/toast/
  dialog/active nav, marks pressed/active state with `Highlight`, and hides
  decorative engravings.
- Light-scheme only; no flashing content; text scales with browser zoom.

## 8. CSS file structure

| File | Scope |
| --- | --- |
| `src/app/globals.css` | Tokens, reset, typography, focus, buttons, fields, validation, badges, panels, empty state, dialog, toast, skeletons, reduced-motion, forced-colors. |
| `src/app/merchant.css` | Sidebar and mobile drawer, page heading, overview dashboard, tabs, tables, filters, request form/preview, review queue, merchant responsive rules. |
| `src/app/account.css` | Customer pay page, pay/status states, auth layout, workspace header/cards, account responsive rules. |
| `src/app/landing.css` | Unauthenticated landing shell: sticky forest header, workflow section, trust boundary, closing workspace CTA band, footer, and responsive rules. |
| `src/components/landing/three-card-hero.module.css` | Scoped CSS Module for the compact three-card 3D hero, concept tabs, caption bar, reduced-motion, and forced-colors styles. |
| `src/components/landing/journey-experience.module.css` | Scoped CSS Module for the section-contained sticky 3D Journey stage, chapters, chapter navigation, compact mobile presentation, reduced-motion, and WebGL fallback. |

All three are imported in `src/app/layout.tsx`. Any new component should reuse
the tokens and primitives above instead of introducing a parallel palette.

## 9. What this system does not change

- Domain logic, validation rules, status values, Supabase auth/workspace
  behaviour, schema/migrations, and the `receiptiq-demo-v1` localStorage shape.
- Trust language: the "Browser demo" notice, the manual-confirmation
  disclaimer, and the rule that only a trusted provider can mark a payment
  `verified`. There is still no bank/provider integration.
