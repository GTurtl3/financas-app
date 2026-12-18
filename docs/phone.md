# FinançasApp on your phone (PWA via Tailscale)

🌐 **English** · [Português (PT-PT)](telemovel.md)

Your data lives on your home PC/server. Your phone reaches it over a
private network (Tailscale) — **never** expose the app to the open
internet or port-forward it on your router.

## Honest limits

- The PC/server must be **on** (with Docker running) to see data. Offline,
  the PWA shows only the interface, without data — by design, the service
  worker never caches API responses or financial data.
- Authentication is your tailnet: only devices on your Tailscale account
  can reach the app. Don't share the tailnet with anyone who shouldn't see
  your finances.

## Step by step

### 1. Tailscale on both sides
1. Install [Tailscale](https://tailscale.com/download) on the PC and on the
   phone (Android/iOS), **on the same account** (free personal plan).
2. Confirm both show as connected in the Tailscale app/console.
3. Note the PC's name, e.g. `my-pc.tail1234.ts.net`
   (Tailscale console → Machines, or `tailscale status` on the PC).

### 2. Allow that name in the app
In the install folder (`FinancasApp`), create/edit the `.env` file:

```ini
ALLOWED_HOSTS=my-pc.tail1234.ts.net
ALLOWED_ORIGIN=https://my-pc.tail1234.ts.net
TRUST_PROXY=loopback
```

`ALLOWED_HOSTS` is an exact list (comma-separated), no wildcard: any other
Host/Origin gets a 403 from the local guard. Restart the app:

```powershell
docker compose -f compose.release.yml up -d
```

### 3. Publish inside the tailnet only (HTTPS)
On the PC:

```powershell
tailscale serve --bg 3001
```

This serves `https://my-pc.tail1234.ts.net` → `localhost:3001`, visible
**only** inside your tailnet (not the public internet). To turn it off:
`tailscale serve --https=443 off`.

### 4. Install the PWA on the phone
1. Open `https://my-pc.tail1234.ts.net` in the phone's browser.
2. On the PC, open the app from the launcher, go to Maintenance Center →
   Backup & Local Security → **Generate pairing code** (valid 2 minutes,
   single use), then enter it on the phone. Sessions are revocable there.
3. **Android/Chrome:** ⋮ menu → "Install app" / "Add to Home screen".
4. **iOS/Safari:** Share → "Add to Home Screen".

You get its own icon and full screen, like a native app.

## Common problems

- **403:** the name in `ALLOWED_HOSTS` doesn't match the URL (no
  `https://`, no port), or you didn't restart the app after the `.env`.
- **Won't open:** PC off/asleep, Docker stopped, or Tailscale off on one
  side. Test `http://localhost:3001` on the PC first.
- **No data offline:** expected — data is never cached on the phone.
