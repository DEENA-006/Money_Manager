# Manual Test Checklist (Mobile Devices & Multi-User Matrix)

Run these tests against a production-like **HTTPS** deployment (`vercel.app` or custom domain) before public launch. **Never** run destructive account deletion or wipe tests on the owner's real account or primary `test1` account — use dedicated throwaway test accounts.

---

## 1. Real Android Phone (Chrome)

- [ ] **PWA Install & Launch**
  - Steps: Visit `/` in Android Chrome while signed in -> open `/install` -> tap **Install app** (or Chrome menu **Install app**).
  - Expected: App installs with the green launcher icon, opens standalone without browser URL chrome, and shows **App already installed** badge on `/install`.
- [ ] **Push Permission & Reminder Within Chosen 15-Min Window**
  - Steps: Open `/settings` -> set Reminder time ~10–15 minutes ahead of local device time -> tap **Enable notifications** -> allow permission -> close the app and wait for the cron window.
  - Expected: Notification arrives within 15 minutes in the device's language with green icon; tapping opens `/add`; bell badge count increments by 1 and stores the notification.
- [ ] **2-Hour Nudge Skip**
  - Steps: Log one expense (or tap **No spending today** on `/today`) before the 2-hour follow-up cron runs.
  - Expected: Second nudge is NOT sent for that local date.
- [ ] **Offline Cold Reload & Duplicate-Safe Sync**
  - Steps: Visit `/`, `/today`, `/history`, `/add` online once -> switch Android to **Airplane Mode** -> force-close Chrome completely -> reopen the installed app from home screen -> add a 250 expense offline -> turn Wi-Fi/Mobile data back on -> pull/wait for sync.
  - Expected: App shell loads offline cleanly with cached workspace data, queued entry shows pending badge then `Synced`, totals match across `/`, `/today`, and `/history`, and zero duplicate rows appear even after toggling offline/online repeatedly.
- [ ] **Voice Entry in Smart Bar**
  - Steps: Open `/add` -> tap microphone icon inside Smart Bar -> speak `"petrol 600 yesterday"`.
  - Expected: Amount (`600`), note/merchant (`petrol`), category suggestion (`Transport/Fuel`), and date (`yesterday`) populate the form for confirmation without auto-saving.
- [ ] **Biometric & PIN App Lock + Direct URL Gate**
  - Steps: In `/security`, set a 4–6 digit PIN and register fingerprint/device biometric -> set auto-lock to immediate/1 min -> lock or reload app -> try pasting `/history`, `/security`, `/account` directly into URL bar.
  - Expected: Every route stops at the full-screen App Lock screen; wrong PIN shakes once cleanly with error message; valid PIN or biometric unlocks straight to the target page.
- [ ] **Receipts Upload & Cross-User Isolation**
  - Steps: On `/add` -> open **More details** -> attach a compressed photo or PDF (`<= 5 MB`) -> save -> open transaction edit view.
  - Expected: Thumbnail/preview loads via short-lived signed URL; copying the image URL or querying as User B fails access.
- [ ] **24-Hour Signed Report Share Link & Revoke**
  - Steps: Open `/reports` -> create a temporary share link -> open in incognito window -> revoke link on `/reports` -> refresh incognito window.
  - Expected: Shared view works before revocation, hides private items, expires cleanly, and immediately shows revoked/unavailable after revocation.
- [ ] **Language Switching & Layout Check (`360px`)**
  - Steps: Switch English -> Tamil -> Hindi in `/settings`; browse `/`, `/analytics`, `/reports`, `/budget`, `/goals`, `/account`, `/help`.
  - Expected: All labels translate (zero raw dot-keys like `analytics.title`), zero missing glyphs/tofu boxes, zero card overlap, zero horizontal scroll.

---

## 2. Real iPhone (Safari, iOS 16.4+)

- [ ] **Share -> Add to Home Screen**
  - Steps: Open `/install` in iOS Safari -> tap **Share** -> **Add to Home Screen** -> launch from Home Screen icon.
  - Expected: Standalone PWA opens cleanly without URL bar. (Note: web push option must activate only when opened from Home Screen, and explain clearly inside Safari tab beforehand.)
- [ ] **iOS Web Push Delivery & Bell Sync**
  - Steps: From the installed Home Screen app -> open `/settings` -> tap **Enable notifications** -> grant iOS notification prompt -> schedule reminder 10–15 min ahead.
  - Expected: Push arrives on iPhone Lock Screen at local time, appears inside top-bar notification bell, and opens `/add` on tap.
- [ ] **Voice Entry Unsupported Fallback**
  - Steps: Open `/add` in iOS Safari (where Web Speech API is unavailable).
  - Expected: Microphone button is hidden or gracefully disabled with a clear explanation message; Smart Bar typing, calculator pad, and category tiles remain fully usable.
- [ ] **PIN / Biometric Lock & Sticky Thumb Zone**
  - Steps: Configure App Lock PIN (and Face ID/Touch ID if WebAuthn platform authenticator enabled) -> tap `/add` -> test sticky **Save** button with mobile keyboard open.
  - Expected: Lock cannot be bypassed via direct URL; sticky Save button remains reachable and responsive (`>= 44px` tap target, bottom nav uncluttered).
- [ ] **Offline Mode & Sync on iPhone PWA**
  - Steps: Visit online -> enable Airplane Mode -> close & relaunch PWA -> add an entry -> reconnect.
  - Expected: App opens offline, queues entry, and syncs once online without creating duplicates.
- [ ] **Receipts Upload (iPhone Photo Library / Camera)**
  - Steps: Attach a HEIC/JPG photo or PDF in `/add` -> **More details** -> confirm client compression stays `<= 5 MB` and views cleanly in edit view.
  - Expected: Upload succeeds cleanly with signed preview.

---

## 3. Three-User Cross-Timezone, Language & Currency Matrix

Create 3 dedicated non-owner test accounts (`qa-india`, `qa-uk`, `qa-us`) with real profiles:

| Test User          | Language       | Currency    | Timezone                             | Week Start | Reminder Time (Local) |
| ------------------ | -------------- | ----------- | ------------------------------------ | ---------- | --------------------- |
| **User A (India)** | Tamil (`ta`)   | `INR` (`₹`) | `Asia/Kolkata` (`UTC+05:30`)         | Monday     | e.g. `20:30` IST      |
| **User B (UK)**    | English (`en`) | `GBP` (`£`) | `Europe/London` (`UTC+0` / `BST`)    | Monday     | e.g. `09:00` UK       |
| **User C (US)**    | English (`en`) | `USD` (`$`) | `America/New_York` (`UTC-5` / `EDT`) | Sunday     | e.g. `19:00` ET       |

### Matrix Verification Cases

- [ ] **Locale, Currency & Script Accuracy**
  - Steps: Sign into each account separately and add sample income + food expense entries.
  - Expected: User A sees Tamil UI + `₹` formatting; User B sees English + `£`; User C sees English + `$` with Sunday-first weekly buckets matching User C's setting.
- [ ] **PDF Export Symbol & Script Rendering**
  - Steps: Export a monthly PDF from `/reports` (and `/settings`) for User A (`₹` + Tamil), User B (`£`), and User C (`$`).
  - Expected: PDF shows actual `₹`, `£`, and `$` symbols (never `"INR"` or broken boxes), Tamil strings render legibly, and PDF totals match on-screen totals identically.
- [ ] **Local Midnight Boundary Accuracy**
  - Steps: Log an entry at `23:50` local time and another at `00:10` next local day in `Asia/Kolkata` vs `America/New_York`.
  - Expected: Each entry lands on its own local calendar date, week, and month across `/`, `/today`, `/history`, `/analytics`, and `/calendar`.
- [ ] **Independent Timezone Reminder Arrival**
  - Steps: Let `/api/cron/reminders` run for each user's scheduled local time.
  - Expected: User A receives push at `20:30` IST, User B at `09:00` London, User C at `19:00` ET, with zero cross-user leakage or duplicate entries in `reminder_log`.
- [ ] **Household Mode & Private Entry Isolation**
  - Steps: User B creates a household and invites User C. User C adds one shared expense and one **Private** expense.
  - Expected: User B sees only User C's shared expense in member filter `"All"` and `"User C"`; User B's totals never include User C's private item; after owner removes User C, User C loses household access immediately.
- [ ] **Throwaway Account Deletion & 7-Day Grace Window**
  - Steps: Create a temporary **4th throwaway user** (`qa-throwaway`) -> request deletion on `/account` -> verify login still shows **Cancel deletion** banner -> cancel once -> re-request deletion -> expire grace date in test DB & run `/api/cron/account-deletions`.
  - Expected: Cancel keeps everything intact; after expiration + cron run (twice for idempotency check), zero DB rows, storage files, push subscriptions, or auth user remain for `qa-throwaway`, while Users A/B/C are untouched.

---

## 4. Accessibility & Motion Checks

- [ ] **200% Text Scaling at `360px` Width**: Switch Text Size to **Extra large** in `/settings` AND increase OS/browser font scaling -> visit `/`, `/add`, `/today`, `/history`, `/analytics`, `/reports`, `/help`. Expected: No overlapping buttons/labels, no clipped text, zero horizontal page scroll.
- [ ] **Keyboard-Only Navigation**: Navigate header, sidebar, More sheet (`Escape` restores focus to More button), Smart Bar, dialogs, and `/help` using only `Tab`, `Shift+Tab`, `Enter`, `Space`, and `Escape`. Expected: Visible focus ring on every interactive control; skip-to-main link skips sidebar smoothly.
- [ ] **Animation Modes (`Full` / `Reduced` / `Off`)**: Switch between all three modes in `/settings` and verify reduced/off stops rolling numbers and motion shakes immediately.
