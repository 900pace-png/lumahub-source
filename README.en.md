# LumaHub

[简体中文](README.md) · **English**

### Signing is just the beginning. Sources, cloud-drive parsing, multi-instance apps, cleanup and gallery — in one toolbox.

**LumaHub is a liquid-glass super toolbox for iPhone.** Built around certificate signing, it brings source subscriptions, cloud-drive parsing, app multi-instancing, cache cleanup and gallery management into one interface, so you stop switching between tools, re-importing files and re-entering the same settings.

> **Free · iOS 15+ · Unsigned IPA · Sign with your own certificate**
>
> Feature unlock codes are free: join the Telegram channel and group for automatic delivery. No Telegram? Join the QQ group and contact an admin.

## Download (v1.4.09)

**Latest: v1.4.09 (build 311) · Unsigned IPA · iOS 15+ · 6.1 MB**

- **GitHub Release**: [v1.4.09](https://github.com/900pace-png/lumahub-source/releases/tag/v1.4.09) · [Direct download](https://github.com/900pace-png/lumahub-source/releases/download/v1.4.09/LumaHub_v1.4.09_personal.ipa)
- **jsDelivr CDN mirror**: [LumaHub_v1.4.09_personal.ipa](https://cdn.jsdelivr.net/gh/900pace-png/lumahub-source@main/releases/LumaHub_v1.4.09_personal.ipa)

SHA-256: `ebe7bd8981ef4ee1eb4689c9fdcaf25f75bdb0471fcc544f817696abcd329efc`

Sign and install with your own certificate. **Keep PlugIns — do not enable "Remove all app extensions"**, or the widget and share extension will be deleted. Existing users can update in-app.

**Works worldwide.** LumaHub's download and update lines are not tied to any single region: packages are fetched directly from global mirrors (GitHub, jsDelivr and additional range-capable mirrors) with multi-mirror sharded downloading, wherever you are. The server only handles lightweight requests such as the update manifest and unlock checks — large files never detour through a relay.

---

## Why LumaHub

Existing signing tools already sign an IPA well. Real use, however, rarely stops at signing:

- Resources live in one app; after downloading you export and re-import into a signer.
- Cloud-drive links mean jumping to web pages and switching parser tools, and every platform logs in differently.
- Multi-instancing means repeatedly changing bundle IDs and names, signing one by one, returning to the list to install one by one.
- Signing settings are re-entered for every app.
- Updating means leaving the app to find a package, download it, then come back to sign.
- Cache cleanup and gallery organising need two more apps.

LumaHub is not another reskinned signer. It brings the whole chain into one product: **find it, download it fast, sign it reliably, install it smoothly — and maintain it without leaving.**

## Highlights

### 1. A super toolbox, not a single-purpose signer

Five tabs: **Resources / Cloud / Cleanup / Gallery / Me**, with signing woven into the resource and file flows.

- **Resources**: official source and the LumaHub library built in out of the box; subscribe to your own sources too. Everything aggregates into one app library with search, filters and swipe-to-delete.
- **Cloud**: Quark, UC, Xunlei, Guangya, 115, PikPak and more — paste a share link and the platform is recognised automatically.
- **Cleanup**: cache scanning with per-category usage.
- **Gallery**: import, export and organise without another app.

### 2. Cloud login, the way each platform actually works

Platforms do not share one login form, so LumaHub does not force one:

- **SMS, account/password, web and manual** methods, with a sensible default per platform;
- SMS-first where that is native (e.g. Quark), email account where that is native (e.g. PikPak);
- Credentials are stored once and shared by parsing, capacity and personal files;
- Share links are parsed with your own account; credentials stay in your device keychain.

### 3. Multi-instance, configured once, done in a batch

- Quantity is yours to set, **up to 99**, default 1;
- Optional numeric name suffixes `1 / 2 / 3 …`;
- The whole batch signs on one page — no bouncing back to settings;
- Extensions, Watch apps and App Group identifiers are handled together to avoid conflicts with the original;
- Installs are submitted serially. iOS requires confirming each app individually; LumaHub presents them one after another — you just tap Install.

### 4. Signing settings that remember your habits

The basics are complete: IPA import, P12 + provisioning profile pairing, rename, bundle ID and version changes, icon replacement, Info.plist editing, removing app extensions / Watch apps / existing libraries.

On top of that:

- **Default signing template**: set your usual options once, reuse them forever;
- **Per-app memory**: each app's modifications are saved separately and restored next time;
- **dylib / deb injection**: optional weak injection, substrate dependencies bundled and rewritten automatically;
- **Multiple install engines racing automatically**: the fastest available line wins, and line addresses are never exposed in the UI.

### 5. Downloads built for speed, everywhere

- Sources, icons and packages are read directly from their original global lines — no relay in the middle for large files;
- Multi-mirror sharded downloading with connections maxed out;
- Background downloads continue with the screen locked;
- Finished downloads land in the unsigned list, ready to sign.

This works the same worldwide: mirrors are global, sharding picks whichever lines are fastest from where you are, and the server only carries lightweight requests (update manifest, unlock checks).

### 6. Updates without leaving the app, in one card

LumaHub checks for updates on every entry. When a new version is available, **Prepare → Download → Sign → Submit** all happen in a single card — no page jumps, no logs.

No certificate imported yet? Import a P12, profile or ZIP right inside the update card, then continue where you left off.

### 7. Liquid glass and feather themes

- The tab bar uses system liquid glass, with early fusion of the selected state and a spring on switching;
- Headers, cards, dialogs, the unlock page and the update card share one design language;
- **12 feather themes**: Sky Blue, Obsidian Black, Cloud White, Nebula Purple, Sakura Pink, Coral Red, Sunset Orange, Lemon Yellow, Mint Green, Caramel Brown, Mist Grey, Champagne Gold;
- Pick an icon and the whole app changes colour; home-screen and in-app feather icons can follow;
- Custom colours via the palette, plus follow-system light/dark.

### 8. Your package, guarded

- Feature unlock and library unlock use **two fully isolated code systems** — codes are not interchangeable;
- Codes are bound to your UDID and verified server-side; they can be unbound and revoked;
- Strings and built-in resources are encrypted; no plaintext in the package;
- Launch, foreground and periodic checks watch for secondary injection; a detected injected plugin, stray Mach-O or integrity failure locks the app full-screen immediately.

## How it differs

Different tools solve different problems. LumaHub focuses on one complete chain: certificate signing plus everyday power-user workflows.

| Capability | LumaHub | Certificate signers (Feather / KSign / RyukSign / NexStore) | Apple ID sideloaders (AltStore / SideStore / openSSS / Signer) |
| --- | --- | --- | --- |
| Primary signing | Your own P12 + profile | Your own certificate | Apple ID personal certificate |
| Source subscriptions | Built-in official source + library, plus your own | Mostly AltStore sources | Mostly app sources |
| Cloud login & parsing | Built in, multi-platform, four login methods | Usually not built in | Usually not built in |
| Multi-instance | Custom quantity up to 99, batch signing | Varies | Varies |
| Cleanup & gallery | Built in | Usually not built in | Usually not built in |
| In-app updates | One card: download, sign, submit | Varies | Varies |
| Design | Liquid glass + 12 feather themes | Varies | Varies |
| Minimum iOS | iOS 15 | Varies | Varies |

> Newer tools such as SideKite focus on Apple ID signing, auto-refresh, JIT, downgrades and AI assistants. Before choosing, confirm whether you need **certificate signing** or **Apple ID sideloading** — they are different workflows.

## Install

1. Download the latest **unsigned LumaHub IPA**.
2. Sign and install it with your own certificate.
   - **Keep PlugIns; do not enable "Remove all app extensions"**, or the widget and share extension will be deleted.
3. On first launch, follow the guide to get your UDID.
4. Join the Telegram channel and group to claim your free permanent feature unlock code; no Telegram, join the QQ group and contact an admin.
5. Import your P12 and provisioning profile, and start signing.

**Requires iOS 15 or later. Works worldwide — no region-specific lines.**

## FAQ

### Is LumaHub free? Why an unlock code?

Yes, free. Codes cost nothing: join the Telegram channel and group for automatic permanent-code delivery, or ask an admin in the QQ group. The mechanism binds devices, prevents resale and abuse, and keeps feature unlock separate from library unlock.

### Does it need a jailbreak?

No. LumaHub is built for non-jailbroken devices and is signed with your own certificate.

### Does it need a computer?

Daily signing, downloading, updating and cloud parsing all happen on the phone. The first install needs your existing signing method to sign LumaHub itself onto the device.

### Can it sign with a free Apple ID?

LumaHub is a **certificate signing tool**: its core flow uses a P12 + provisioning profile. If you need free Apple ID signing with 7-day auto-refresh, use AltStore, SideStore, openSSS, Signer or SideKite instead.

### Are my certificate and password uploaded?

No. They stay on your device. Unlock checks submit only the device identifier and code information needed for verification. Never share your certificate, password or unlock code with anyone.

### Why can't multi-instance install with one confirmation?

That is an iOS restriction: each app's install confirmation must be tapped by the user. LumaHub automates the batch signing and submission; you confirm each install prompt in turn.

### Why must PlugIns be kept when signing LumaHub itself?

LumaHub ships a widget and a share extension. Removing app extensions deletes them and breaks share import. Keep PlugIns when signing LumaHub.

### Why does updating have download, sign and submit steps?

LumaHub is distributed as an unsigned IPA, so a new version must be signed on-device with your certificate before submission. The update card keeps the whole process in one place.

### Where do library apps come from?

The official source and library are maintained by LumaHub; you can also subscribe to your own sources. Only download, sign and install apps you have the right to use.

## Community

- **Telegram channel**: https://t.me/LumaHubRelease
- **Telegram group**: https://t.me/LumaHubcommunicate
- **QQ group**: 1051107727

Releases, library updates and support are posted in the channel and groups first.

## Notes

- LumaHub is free, unlock codes are free, and **resale is prohibited**.
- Only sign, install and use apps and plugins you have the right to use.
- Keep your certificate, password and account credentials safe; never share them.
- This tool is not affiliated with Apple Inc. Apple, iPhone and iOS are trademarks of Apple Inc.

---

### LumaHub — one toolbox for your whole power-user routine.
