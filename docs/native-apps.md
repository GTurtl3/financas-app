# Desktop and mobile apps

The same Vue UI produces three clients: web/PWA, desktop (Tauri), and
mobile (Capacitor). The database stays on the PC/home server; native apps
are paired clients, not database copies.

## Server

1. Keep the app running on the PC (Docker or installer).
2. For the phone, expose it only through Tailscale HTTPS
   (`https://your-pc.ts.net`), never public port forwarding.
3. Generate a code in **More → System → Generate pairing code**.
4. In the native app, enter the server address and code (2 minutes).

Desktop on the same PC may use `http://localhost:3001`. Public HTTP
addresses are refused by the app.

## Desktop (Tauri)

Requires Rust and the platform Tauri dependencies.

```bash
npm install --prefix apps/desktop
npm run build --prefix apps/desktop
```

## Mobile (Capacitor)

Requires Android Studio (Android) or Xcode/macOS (iOS). The `android/`
and `ios/` projects are generated locally and are not kept in the repo.

```bash
npm install --prefix apps/mobile
npm run sync --prefix apps/mobile
npm run add:android --prefix apps/mobile
npm run open:android --prefix apps/mobile
```

## Security and limits

- Pairing remains single-use; the native session lasts 30 days, is
  revocable, and respects PIN/auto-lock.
- The native session token stays in the app WebView storage; only its
  hash is stored on the server. Do not share an unlocked device.
- With the PC/server off there is no data: encrypted sync is a separate
  decision and is not implemented yet.
- Signed installers/store releases are not configured yet.
