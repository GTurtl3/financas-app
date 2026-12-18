# Contributing

🌐 **English** · [Português (PT-PT)](CONTRIBUTING.pt.md)

Thanks for your interest! FinançasApp is local-first: each person's data
lives on their own computer. Contributions must preserve that.

## Getting started

```bash
git clone https://github.com/GTurtl3/financas-app.git
cd financas-app
npm run setup   # backend + frontend (Node >= 20)
npm run dev     # backend 127.0.0.1:3001 + frontend 5173
npm test        # backend tests
npm run build   # frontend build
```

Or via Docker: `docker compose up -d --build` → http://localhost:3001

## House rules

- **Never** commit personal data, statements, databases, `.env` files or
  secrets. `.gitignore` blocks the known patterns; CI checks too. Test
  data: synthetic and obvious.
- **Local-only by design:** no external calls, no telemetry, no accounts.
  Features that need the network must be explicit opt-in and discussed in
  an issue first.
- **Security:** don't weaken the local guard (Host/Origin/token) or expose
  the app to the network by default. Vulnerabilities: see `SECURITY.md`.
- **Money in cents** (integers), parameterised SQL, capped and validated
  uploads.
- **Accessibility:** WCAG 2.2 AA (contrast, visible focus, labels,
  targets ≥ 40 px). No new UI dependencies without discussion.
- **i18n:** user-visible strings go through `t('…')` with the PT-PT source
  text as the key; add the English translation to
  `frontend/src/i18n/en.js` (the parity test fails otherwise).
- Tests for new logic (`backend/tests/`), green build.

## Flow

1. Open an issue describing the problem/proposal (or comment on an existing one).
2. Create a branch from `main`: `feat/...`, `fix/...`, `docs/...`.
3. Small, focused PR with the template filled in. CI must pass.
4. Reviews may ask for adjustments — normal and welcome.

By contributing, you agree that your contribution is licensed under the
project's MIT license.
