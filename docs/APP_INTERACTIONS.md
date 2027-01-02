# App interactions

ReceiptIQ's merchant workspace keeps its parchment surfaces, forest controls,
coral accents, typography, and financial hierarchy. Motion provides feedback,
state indication, and continuity. Financial values stay still. This pass uses
scoped CSS modules and native browser APIs; it adds no dependencies or global
styles. The existing --motion token supplies the 170ms transition and easing.

| Pattern            | Component and placements                                                                                         | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toggle squash      | ui/password-input.tsx, used by existing password fields                                                          | Pointer press compresses only the visibility icon. A short CSS transition retargets on release. Input type, accessible label, and aria-pressed change immediately. Keyboard and reduced motion omit compression.                                                                                                                                                                                                                               |
| Hold to confirm    | ui/hold-confirm-button.tsx, opt-in through ConfirmDialog; demo dashboard reset only                              | Two continuous seconds, linear native fill. A separate timer authorizes the callback. Every attempt starts empty; cancelled timers are invalidated. The always-visible “Reset demo data without holding” action provides an untimed keyboard and assistive-technology path. Other dialogs keep ordinary confirmation.                                                                                                                          |
| Tap pill glide     | ui/filter-group.tsx; demo/live requests, live review, transaction type, receipt status, report presets           | Controlled button group retaining aria-pressed, handlers, labels, and counts. One clipped decorative layer moves across actual measured geometry, keeping foreground contrast correct during travel. Unequal widths work. Font, count, and resize changes snap; selections across wrapped rows snap. Keyboard and reduced motion snap immediately.                                                                                             |
| Skeleton handoff   | ui/skeleton-handoff.tsx; demo/live activity, requests, review, dashboard income/attention, payment request views | Resolved content mounts immediately, with a short opacity handoff. Only an inert, accessibility-hidden skeleton overlaps briefly; completed skeleton markup is removed after 200ms. Loading exposes aria-busy and a status. Loading removes prior actionable records. Ordinary search and content updates do not replay an entrance. Empty and failure results resolve through the same boundary.                                              |
| Button to progress | ui/progress-button.tsx; live reference submission, request creation, transaction creation                        | Uses actual caller pending state. A hidden, noninteractive sizing grid reserves real labels. Native submit semantics, validation, disabled state, and existing duplicate guards remain. An indeterminate track runs only while pending; there are no percentages. Stage announcements are outside the busy button so upload and submit labels remain available to assistive technology. Failure restores the action; success is never delayed. |
| Search expand      | ui/expandable-search.tsx; demo/live requests and live transaction search                                         | On desktop fine pointers, a labelled Search button reveals the existing field using clip and opacity. Space is reserved. Activation focuses the input; empty outside blur or Escape collapses it, with Escape returning focus. Nonempty queries remain expanded and Escape preserves them. Clear retains input focus. Touch and narrow layouts show the input directly. Keyboard and reduced motion reveal immediately.                        |

Demo review has no segmented status filter, and demo receipts, transactions and
reports have no corresponding existing segmented groups; this pass adds none.
The dashboard's existing underlined activity controls keep their presentation.
Synchronous demo actions remain synchronous.

## Cancellation and cleanup

Hold cancellation covers early pointer/key release, pointer cancellation,
movement outside the button even under capture, lost capture, local/window blur,
hidden documents, dialog closure, and unmount. Synthetic clicks cannot call the
action. The untimed alternative and timer share a one-shot completion guard.
Tests cover invalidating callbacks already queued when cancellation occurs.

Filter geometry uses ResizeObserver, font readiness and font load events.
Observers and listeners are removed on cleanup. Hold listeners exist only while
the opt-in dialog control is mounted. Native fill animations and all timers are
cancelled on cleanup. Handoff cleanup never controls when content is usable.

Reduced motion removes compression, sliding fills, filter travel, search reveal
animation, and skeleton fades. Busy buttons retain a static track and readable
stage text. No decorative animation loops while idle.

Live request search still matches description/code only within the currently
loaded page. Transaction search still applies only on form submission; its clear
action keeps its existing immediate clearing behavior. No API, routing, auth,
money arithmetic, or payment-status rules change. Customer evidence stays
pending_review; human decisions remain manually_confirmed.

## Verification

- **npm test** includes deterministic timing/cancellation tests in
  tests/app-interactions.test.ts.
- **node tests/app-interactions.browser.mjs** exercises the real React components
  and workflow forms in a fresh browser context against fictional, intercepted
  responses. It uses an existing Playwright installation, including a local MCP
  cache when available; it never installs packages. It tries the cached browser,
  then installed Edge (override with INTERACTION_BROWSER_CHANNEL).
- The browser script copies the app into a temporary checkout with separate
  build output and a test-only fixture route. No fixture route enters the app.
  It runs on port 3107 by default (INTERACTION_TEST_PORT overrides this), stops
  only its own server, and retains the temporary checkout for inspection.
- Screenshots, server logs, requested mocked API bodies and check results go to
  ignored test-results/app-interactions/. It never opens an existing browser
  profile or submits to hosted services.
- Run **npm run typecheck**, **npm run lint**, and **npm run build** as well. With
  concurrent development, run the build from a fresh temporary copy to preserve
  the other process's .next output.

The browser checks cover desktop and narrow layouts, touch emulation, reduced
motion, rapid selection, search lifecycle, hold cancellation/completion and the
untimed alternative, loading success/empty/error/retry, and real pending labels
on the live forms. Hosted Supabase connectivity, physical touch devices and
screen-reader speech output require separate environment/device testing.

The landing components, landing CSS/page, landing Journey test, design-system
document, shared global styles, layout, dependencies and configuration are
outside this pass.

### Recorded evidence (January 2, 2027)

The Chromium-based Edge run passed 14 browser scenarios, with no captured console
or hydration errors. The report is test-results/app-interactions/results.json;
desktop-controls.png, mobile-controls.png, live-requests.png and
payment-pending-review.png record representative states. The production build
passed in an isolated copy with separate .next output. The existing middleware
deprecation warning remains outside this task.

The unit/database suite passed 142 tests and TypeScript checks passed. The final
unfiltered lint command encountered 13 require-import errors in concurrent,
generated scripts under test-results/landing-text-motion/. Those unrelated
artifacts were left intact; the source check is also run with that generated
directory excluded via the CLI, without changing ESLint configuration.

The final restraint review retains the established palette and geometry, adds no
idle motion or success dwell, and reserves animation for an active press, state
change, load handoff or real pending action. This review follows the unslop skill
by Damir Sokolovsky (@heydamir, CC BY 4.0).
