# Design System: Money Manager

Generated and curated using `ui-ux-pro-max` guidance and the 21st.dev `Emerald Slate` theme (`https://21st.dev/community/themes/emerald-slate`).

## Direction & Principles

- **Product:** Mobile-first personal and household money management PWA (`360px` minimum viewport width, desktop responsive rail).
- **Theme Tokens (`Emerald Slate`):**
  - **Light Mode:** Warm alabaster background (`#fcfaf7`), crisp slate foreground (`#0f172a`), emerald primary (`#059669`), muted slate (`#f1f5f9` / `#64748b`), subtle border (`#e2e8f0`).
  - **Dark Mode:** Deep slate-obsidian background (`#0a0e1a`), soft off-white foreground (`#f1f5f9`), high-contrast emerald primary (`#10b981`), elevated border (`#1e293b`).
  - **Semantic Finance Signals:** Income emerald (`#059669` light / `#34d399` dark), Expense rose (`#e11d48` light / `#fb7185` dark), Warning amber (`#d97706` light / `#fbbf24` dark).
- **Typography:** `Inter` (`--font-sans`) for crisp mobile legibility + `JetBrains Mono` (`--font-mono`) with `tabular-nums` for amounts and timestamps. Supports `normal`, `large`, and `xl` user text-size presets.
- **Accessibility & Mobile UX (`ui-ux-pro-max`):**
  - Tap targets >= `44px x 44px` (`48px` for primary actions and bottom navigation items) with `>= 8px` gaps.
  - Safe-area inset support (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`).
  - Contrast >= `4.5:1` for text in both light and dark themes.
  - Vector SVG icons only (`lucide-react`); no structural emojis.
  - Full `prefers-reduced-motion` compliance.

## 21st.dev References

- Theme: `Emerald Slate` (`https://21st.dev/community/themes/emerald-slate`)
- Auth Component: `Magic Link and OTP Code Login Form` (`https://21st.dev/r/dhxwhy/magic-link-otp-login`)
- Navigation Inspiration: `Bottom Nav Bar` (`https://21st.dev/r/arunachalam/bottom-nav-bar`)
