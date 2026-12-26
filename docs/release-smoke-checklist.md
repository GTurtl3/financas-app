# Release smoke manual checklist

Without Docker, on Windows, macOS and Linux, using test data:

- [ ] Download the OS bundle, extract it and open the launcher; confirm startup and home screen.
- [ ] Confirm unauthenticated requests are refused and one-click startup signs in.
- [ ] Create an account, import a test statement and reconcile transaction count and sum.
- [ ] Classify a triage group in bulk, undo it and confirm identical count/sum.
- [ ] Download an encrypted backup and Recovery Kit; store them outside the app folder.
- [ ] On a clean install, import the Kit and restore; confirm count/sum and integrity.
- [ ] Enable the Vault, lock it, try a wrong passphrase, unlock and disable it.
- [ ] Upgrade a copy of v1.1.4 data; confirm `.pre-v3.bak`, startup and count/sum.
- [ ] Check mobile and desktop screens: navigation, readable text and tappable buttons.
- [ ] Verify `SHA256SUMS.txt` and SmartScreen/Gatekeeper prompts per the portable guide.
