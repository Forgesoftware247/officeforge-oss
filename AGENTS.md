# OfficeForge contributor notes

The app lives in `app-v1/`. Run npm scripts from `app-v1/`.

## Safety

- Do not commit secrets, keys, database strings, passwords, or personal data.
- Copy `app-v1/.env.example` to `.env.local` and fill placeholders locally.
- Never set `OF_DEMO_SETUP` on a shared or production database.
- Flags stay off by default.
- Do not send webhooks or customer messages unless that send is explicitly configured and approved.

## Commands

```
npm run dev
npm run build
npm start
npm run typecheck
npm test
npm run test:integration
npm run db:local
npm run db:demo
```

There is no `lint` script. Use `npm run typecheck`.
