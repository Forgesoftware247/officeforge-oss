# Sign-in and account forms: autofill checklist

Oak Office must work with any standards-based password manager or passkey
provider: Apple Passwords, Google Password Manager, Samsung Pass, 1Password,
Bitwarden and others. They all key off the same HTML signals, so every
sign-in, sign-up, password-reset, change-password and invite-accept form
ships with all of these. `app-v1/tests/autofill.test.mjs` and the flags-off
browser smoke (`scripts/e2e-flags-off-parity.mjs`) enforce the parts that
exist today.

## Checklist for every new or changed auth form

- [ ] A real `<form method="post">` with a `<button type="submit">`. Enter
      in any field submits it. If JavaScript handles the submit, call
      `preventDefault()` in `onSubmit`; never drive sign-in from a button
      `onClick` alone. Never put a credential in the URL (no GET forms).
- [ ] The account field is `type="email"` (or `type="text"` for a
      non-email username) with `name="email"` or `name="username"` and
      `autocomplete="username"`, placed before the password field. On a
      password-only form, include a hidden username field with a fixed
      value so the saved credential has a label (see the exception below).
- [ ] Sign-in password: `autocomplete="current-password"`.
- [ ] One request per attempt while a request is in flight: ignore a second
      submit until the first finishes, so Enter plus a click (or a manager's
      auto-submit) does not burn two lockout attempts. Mark the button
      `aria-disabled` (not `disabled`, which drops keyboard focus to the
      page). After a failure, release the lock, move focus back to the
      password field and select it. Catch network errors and show a retry
      message. Never log or store the password.
- [ ] Status and error messages go in a live region that is always
      rendered (`role="alert"` / `aria-live="assertive"`), referenced by
      the field's `aria-describedby`, so screen readers announce them while
      focus returns to the field.
- [ ] Sign-up, reset and change-password new password:
      `autocomplete="new-password"`, plus `passwordrules="..."` when the
      app enforces rules. A change-password form also has the old password
      as `current-password`.
- [ ] One-time codes (email or SMS): `autocomplete="one-time-code"`,
      `inputmode="numeric"`.
- [ ] Every visible field has a stable `name` and `id`, and a visible
      `<label>`. The only exception is the hidden fixed username on a
      password-only form (see "Exception" below), which has a `name`, an
      `aria-label` and no visible label. Never `autocomplete="off"` on a
      credential field or its form.
- [ ] Sign-in happens on the one canonical production origin (today
      `officeforge-demo.vercel.app`). Credentials and passkeys are saved
      per domain, so moving hosts later means users re-save them.
- [ ] If a change-password page exists, `/.well-known/change-password`
      redirects to it.
- [ ] Once passkeys land: the sign-in account field uses
      `autocomplete="username webauthn"` and the page starts a conditional
      WebAuthn request (`mediation: "conditional"`) on load, so autofill
      offers saved passkeys next to passwords. The password stays as a
      fallback.

## Exception: hidden fixed username on a password-only form

The office sign-in (`app-v1/app/unlock/page.tsx`) has no account name, so it
carries `<input type="text" name="username" autocomplete="username"
value="OfficeForge" readOnly hidden tabIndex={-1}>` before the password. This
is the only allowed hidden credential field. Rules:

- Fixed, non-empty value; `readOnly`, `hidden`, `tabIndex={-1}`, no
  `onChange`. It is not in the accessibility tree or the tab order.
- With JavaScript on, it is never sent: the submit handler posts only
  `{ password }` as JSON to `/api/office-gate`.
- With JavaScript off (or before hydration), the browser posts the form
  natively to `/unlock` as `username=OfficeForge&password=...` in the
  request body, never the URL. The page ignores the body and just renders
  sign-in again; nothing is stored or logged.
- Remove it once real user accounts exist; the account field then becomes
  the visible `type="email"` username.

## Current forms

| Form | File | Notes |
| --- | --- | --- |
| Office sign-in (shared passcode) | `app-v1/app/unlock/page.tsx` | One shared office passcode, no user accounts. Hidden fixed `username` (exception above), `current-password`, one request per attempt in flight (`lib/unlock-submit.mjs`). |

There is no sign-up, reset, change-password, invite or one-time-code form
today. The shared passcode is changed in the Vercel project settings, so
there is no `/.well-known/change-password` target yet.
