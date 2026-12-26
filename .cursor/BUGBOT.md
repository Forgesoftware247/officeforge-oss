# OfficeForge review rules

- Flag secrets, keys, database strings, passwords, card numbers, or personal identifiers.
- Flag live Stripe keys or enabling `OF_DEMO_SETUP` by default.
- Flag any change that points this app at another product's database.
- Ask for `npm run typecheck` and `npm test` from `app-v1/`. There is no lint script.
