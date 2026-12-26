# Accessibility + mobile pass

Scanned the production build at a Pixel 7 viewport (412×915 CSS pixels)
against local Postgres with fake demo data using **axe-core 4.14.1**, tags
`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`.

| Route | Before: affected nodes | After: affected nodes |
| --- | ---: | ---: |
| Dashboard | 20 | 0 |
| Pipeline | 21 | 0 |
| Workspace | 77 | 0 |
| Company record | 18 | 0 |
| Contact record | 16 | 0 |
| **Total** | **152** | **0** |

Machine results: `axe-before.json`, `axe-after.json`.
This is an automated scan, **not** a claim of full WCAG conformance. Manual
screen-reader testing still matters, especially repeated edit controls on
long workspace lists. Keyboard tabbing, skip-link, and focus visibility
were checked manually in the browser.

## Changes

- 81 form controls get persistent accessible names (aria-label), including
  selects, date/time fields, the dynamic intake form fields, and edit forms.
  Placeholders are kept for sighted users but no longer serve as the only label.
- Current page is exposed with `aria-current="page"`.
- Keyboard skip-link to a focusable main landmark, visible focus rings,
  reduced-motion support.
- Muted text changes from `#6b7b87` (3.8–4.4:1) to `#52616b` (5.6–6.4:1
  against the white/gray surfaces). White-on-orange primary button goes
  from 3.2:1 to 4.8:1. These are base palette fixes, not new theme choices;
  If OF#9 is merged, check the final CSS order and rescan with that theme on.
- All text controls/selects/buttons have a 44px minimum height. Checkboxes
  remain 22px visually but their wrapping label is a 44px hit area.
- On phones, form fields stack full-width with 16px input text (no focus
  zoom) and more space between controls. Long list content wraps.

## Regression guard

`tests/a11y-labels.test.mjs` fails if a shared form control is added without
an accessible name, and checks the skip-link and current-page marker.

`npm run release:check` repeats an axe-core scan (tags `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa`) at a 390×844 viewport against a throwaway local
database, with every feature flag unset. The screens are sign-in, the
dashboard, the workspace, a contact, a company, the pipeline, and search.
The same pass fails on horizontal overflow, a nav label that does not fit,
a control or record link under 44px, or a focused field hidden under the
bottom nav. This is still an automated scan, not a claim of full conformance.

## How to repeat the scan

Run the production build against a local seeded DB, open each of the five
routes above in the browser, and run axe DevTools (WCAG 2.1 AA). The JSON
here is the result of the same `axe.run(document, {runOnly:{type:'tag',
values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})` call.
