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
| `--forest` | `#103d30` | Primary text, sidebar, dark panels, pending-review text |
| `--forest-deep` | `#0d3027` | Button text on coral, toast surface, pressed states |
| `--forest-mid` | `#245746` | Hover on forest surfaces |
| `--forest-muted` | `#50645a` | Secondary text, captions, table headers |
| `--sage` | `#e5eee4` | Quiet hover fill, icon tiles, avatars |
| `--sage-light` | `#c6dcd0` | Nav count pill, muted text on forest |
| `--ivory` | `#fff9ed` | Page background, inverse text |
| `--ivory-surface` | `#fffcf5` | Cards, panels, inputs |
| `--parchment` | `#f4efdf` | Muted surface, table headers, dialog detail |
| `--coral` | `#ff8068` | Primary action background |
| `--coral-light` | `#ff9780` | Primary hover |
| `--coral-pressed` | `#f5735c` | Primary active |
| `--coral-deep` | `#b73925` | Focus ring on light surfaces, link hover |

### Semantic and state roles

| Role | Text | Background | Paired with |
| --- | --- | --- | --- |
| Neutral | `--neutral` `#48564e` | `--neutral-bg` `#eeeee6` | `created`, `expired`, `cancelled` |
| Warning | `--warning` `#75460a` | `--warning-bg` `#faedcd` | `pending_review`, `submitted`, notices |
| Success | `--success` `#14543b` | `--success-bg` `#dff1e2` | `manually_confirmed`, match notes |
| Info | `--info` `#284f70` | `--info-bg` `#e3eef5` | `verified` (reserved for provider confirmation) |
| Danger | `--danger` `#972337` | `--danger-bg` `#fce6e7` | `rejected`, errors, destructive confirm |

Borders: `--border` `#dfdfcf`, `--border-strong` `#808a7e` (field borders),
`--inverse-border` `#487061` (dividers on forest). Scrim: `rgb(9 35 28 / 57%)`.

### Contrast notes

- Body text `--forest` on `--ivory` / `--ivory-surface` is high contrast; muted
  text `--forest-muted` is checked by axe on every audited page.
- Coral is an **action background only**; button text uses `--forest-deep`,
  never white-on-coral. Coral is not used for body text on light surfaces
  (`--coral-deep` is the text-safe coral for link hover and focus rings).
- On forest surfaces (sidebar, auth aside, income card), the local `--focus`
  is overridden to `--ivory` so focus rings stay visible.

## 2. Typography

- Single family: **Geist** via `next/font/google` (`--font-geist`), with
  `system-ui, sans-serif` fallback. Replaces the former IBM Plex Sans/Mono pair.
- Body: `0.9375rem / 1.5`, tabular numerals enabled globally
  (`font-variant-numeric: tabular-nums`) so money columns align.
- Headings: `text-wrap: balance`, weight `620`, tight tracking.
  - `h1`: `2.125rem` desktop, `1.75rem` at `<= 639px`.
  - `h2`: `1.1875rem`; `h3`: `1rem`.
- Utility sizes: `--caption` `.8125rem` (helpers, badges, table headers),
  `--label` `.875rem` (buttons, fields, nav).
- Hero figures: income value `3rem` (`2.5rem` under 1200px), step/review/pay
  amounts `2rem`, pay summary `1.75rem` on mobile.
- No uppercase tracking clichés; labels are sentence case.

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
  | `verified` | Provider verified | shield-check | info |
  | `manually_confirmed` | Manually confirmed | user-check | success |
  | `rejected` | Rejected | x-circle | danger |
  | `expired` | Expired | calendar | neutral |
  | `cancelled` | Cancelled | ban | neutral |

  `manually_confirmed` and `verified` are deliberately different in label,
  icon, and tone. No current UI path can produce `verified`; it is reserved for
  a future authenticated provider confirmation. Manual review is never shown as
  bank verification.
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
- `prefers-reduced-motion: reduce` removes all animation, transitions, and
  smooth scrolling.
- No parallax, autoplay, or looping motion other than loading skeletons.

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

All three are imported in `src/app/layout.tsx`. Any new component should reuse
the tokens and primitives above instead of introducing a parallel palette.

## 9. What this system does not change

- Domain logic, validation rules, status values, Supabase auth/workspace
  behaviour, schema/migrations, and the `receiptiq-demo-v1` localStorage shape.
- Trust language: the "Browser demo" notice, the manual-confirmation
  disclaimer, and the rule that only a trusted provider can mark a payment
  `verified`. There is still no bank/provider integration.
