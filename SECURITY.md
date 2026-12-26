# Security

🌐 **English** · [Português (PT-PT)](SECURITY.pt.md)

FinançasApp stores personal financial data **locally**. The threat model
assumes: the app runs on loopback (or behind a private network such as
Tailscale), with no user accounts, and the user's operating system/disk is
the trust boundary.

## Reporting a vulnerability

Do not open a public issue with exploitable details. Use **GitHub →
Security → Report a vulnerability** (private vulnerability reporting) in
this repository. Best-effort response from a personal project.

## Already mitigated

- Local guard: loopback Host/exact `ALLOWED_HOSTS`, validated Origin,
  `Sec-Fetch-Site: cross-site` rejected, optional `API_TOKEN` (≥16 chars)
  required for non-loopback binds.
- Docker port published on `127.0.0.1` only; non-root container.
- Parameterised SQL, capped uploads (5 MB), Helmet, strict CORS.
- Backups (manual, automatic and pre-restore) are encrypted by default
  (AES-256-GCM envelope) with a local `backup.key` outside `backups/`;
  an optional passphrase adds a second decryption path. Export the
  Recovery Kit and keep it off the machine.
- The PWA service worker never caches API responses/data.

## Known limits

- The SQLite DB is encrypted at rest only with the opt-in Vault enabled
  (AES-256-GCM + scrypt, KEK/DEK envelope, mandatory Recovery Key shown
  once, in-memory DB while unlocked, atomic persistence with a previous
  generation for corruption fallback). Without the Vault, use OS disk
  encryption. Forgetting both the Vault passphrase and Recovery Key is
  unrecoverable by design.
- Per-device local sessions (HttpOnly cookie, single-use pairing code,
  revocable, optional PIN). Sessions persist across restarts for up to
  30 days; only the SHA-256 hash of each token is stored
  (`auth-sessions.json`, 0600), and sensitive-operation re-authentication
  does not survive a restart. Whoever can read the disk/volume can mint a
  startup code — the OS remains the trust boundary.
  Do not expose it to the open internet or port-forward it.

## Supply chain & updates

- Node 24 LTS; Docker base image pinned by digest; container non-root,
  `cap_drop: [ALL]` + `cap_add: [CHOWN, DAC_READ_SEARCH, SETUID, SETGID]` (entrypoint fixes volume ownership then drops to `node`; the app never runs as root), `no-new-privileges`, read-only rootfs (writes only
  to the `/data` volume and `/tmp` tmpfs).
- GitHub Actions pinned by commit SHA; Dependabot grouped updates
  (npm, Docker, Actions); CodeQL; GHCR image with build-provenance
  attestation and Cosign keyless signature (verify with
  `cosign verify ghcr.io/gturtl3/financas-app --certificate-identity-regexp 'https://github.com/GTurtl3/financas-app/.*' --certificate-oidc-issuer https://token.actions.githubusercontent.com`).
- Update by re-running the installer / `docker compose pull`; data
  volume is never deleted. Check `SHA256SUMS.txt` for release bundles.
- Recommended branch protection for `main` (owner setting, solo repo):
  require pull request + CI status check, block force-push/deletion,
  no second reviewer required.

## Verifying release checksums

Download `SHA256SUMS.txt` beside the bundle, then, in that folder:

```powershell
# Windows PowerShell: compare with the line for your file
Get-FileHash .\financas-app-v1.2.0-windows-x64-portable.zip -Algorithm SHA256
```

```bash
# Linux
sha256sum -c SHA256SUMS.txt
# macOS
shasum -a 256 -c SHA256SUMS.txt
```

## Rolling back an upgrade

1. Stop the app/container. Keep a copy of the current data folder.
2. In the data folder, move the current database files aside (the `.sqlite`
   file plus any `-wal`/`-shm` companions — never delete only one of them).
3. Copy the verified `.pre-v<N>.bak` created before the migration back to
   the database filename, with no `-wal`/`-shm` companions beside it.
4. Start the previous version and confirm the data; if anything looks
   wrong, restore instead from an encrypted backup v2 + Recovery Kit.
