# ◉ AI Adda — সব AI, এক আড্ডায়

Maruf Bhai-এর নিজের multi-account AI app — Windows + Android, একটাই codebase (Tauri 2 + React/TypeScript)।
MusePrime/Amar AI-এর মতো, কিন্তু নিজের, local-first, zero telemetry, কোনো server নেই।

**নাম ও icon:** "AI Adda" — সব AI এক আড্ডায় বসে। Icon-এ গভীর indigo পটভূমিতে রঙিন বৃত্তগুলো (প্রতিটা AI provider) একটা সাদা কেন্দ্রকে ঘিরে — আড্ডার আসর।

## Features (implemented)

- **Unlimited accounts** — Muse, ChatGPT, Claude, Gemini, DeepSeek, Grok, Manus, Perplexity; কোনো limit/paywall নেই
- **Isolated session (Windows):** প্রতিটা account-এর আলাদা WebView2 data folder (`app-data/accounts/<id>`) — login মেশে না
- **Account cards** provider-এর রঙ/gradient সহ, category tag (Work/Video/Personal/Research/Creator/Other), note, timezone note field, 🌐 Proxy Pool assignment
- **★ Favorite/pinned**, **🕘 Recent** quick-open, **search + filter** (Ctrl+K)
- **📡 Broadcast:** prompt copy + select করা সব account একসাথে খোলা
- **⚖️ Compare:** ২টা account পাশাপাশি খুলে একই prompt-এর উত্তর তুলনা
- **📝 Prompt template library** — তৈরি Bangla template সহ, নিজের যোগ করা যায়
- **📊 Usage counter** — কোন account কতবার খোলা হয়েছে (manual, device-এই থাকে)
- **🔐 PIN lock** (SHA-256 hash, device-এ)
- **🌗 Dark / Light / Auto theme**
- **💾 Backup export/import** — শুধু account তালিকা/note/template; session/password কখনো নয়
- **⌨️ Shortcuts:** Ctrl+K team search, Ctrl+1 Office, Ctrl+2 Broadcast, Ctrl+3 Templates, Ctrl+4 Relay, Ctrl+5 Accounts, Ctrl+6 Proxy Pools


## 🏢 Office mode (নতুন — v0.2.0)

AI account-গুলো এখন তোমার **team**: প্রত্যেকে একজন employee, নিজের desk, role, status আর task নিয়ে। তুমি Boss Cabin থেকে পুরো office চালাও। (ধারণাটা community-তে দেখা office-style multi-AI app থেকে অনুপ্রাণিত, কিন্তু code/design সম্পূর্ণ নিজের — কারো code/asset/branding নেওয়া হয়নি।)

- **🏢 Office Floor:** প্রতিটা account = একটা desk card — avatar, নাম, provider, role (Chief Assistant / Video Editor / Graphics Intern / নিজের লেখা custom role), category, status আর চলতি task
- **📌 Notice Board:** আজকের সব task sticky note হয়ে বোর্ডে — note-এ click করলেই সেই employee-র desk খোলে
- **👑 Boss Cabin panel:** সময় অনুযায়ী greeting, তারিখ, team summary (কে কাজে/বিশ্রামে/ঘুমে), Search team (Ctrl+K), **Hire Employee** (= নতুন account), filter All / Work / Video / Personal
- **🪑 Desk view:** desk বেছে **Assign Task**, **Done**, **Break/Rest**, **Sleep/Wake**, role/category বদলানো, আর এক click-এ সেই account-এর session খোলা
- **💤 Idle sleep:** ৩০ মিনিট idle থাকলে desk **Resting**, ২ ঘণ্টা idle থাকলে **Sleeping** — তখন desk window বন্ধ করে memory বাঁচানো হয় (Windows-এ সত্যিই WebView window close হয়; session data disk-এ থাকে, তাই জাগালে একই login ফিরে আসে)। Android-এ window বন্ধ করা device-নির্ভর, সেখানে status-টাই মূলত visual। এক click-এই desk জেগে **On duty** হয়
- Role/task/status backup export/import-এও থাকে (**backup version 3**); পুরোনো backup import করলেও চলবে

## 🔗 Account-to-account communication (আড্ডা Relay tab)

এক account আরেক account-এর সঙ্গে "কথা" বলতে পারে — app-এর relay দিয়ে:

- **🔗 Relay / Chain:** Account A-এর উত্তর paste করো, style বেছে নাও (যাচাই+ঠিক করো / আরও ভালো করো / সারাংশ / বাংলায় অনুবাদ / এগিয়ে যাও / হুবহু), app লেখাটা copy করে Account B খুলে দেবে — paste করে পাঠাও। B-এর উত্তর paste করে save করলে **A → B → C chain history** তৈরি হয়, চাইলে ওই উত্তরটাই পরের ধাপে নেওয়া যায়
- **🙋 Ask-all + Compare board:** এক প্রশ্ন select করা সব account-কে একে একে পাঠাও, উত্তরগুলো paste করলেই পাশাপাশি compare board
- **⚖️ Debate / Roundtable:** একই প্রশ্নে ২+ account-এর উত্তর নিয়ে app অমিলসহ follow-up prompt বানিয়ে দেয় — সেটা আবার প্রত্যেককে পাঠালে AI-রা একে অপরের উত্তর বিচার করে চূড়ান্ত উত্তর দেয়
- **📌 Shared board:** যেকোনো account-এর উত্তর/note source tag সহ এক জায়গায়; যেকোনো সময় অন্য account-এ পাঠানো যায়। Board + chain backup export/import-এও থাকে

**সৎ সীমাবদ্ধতা:** AI provider-রা নিজেরা সরাসরি একে অপরের সঙ্গে কথা বলে না। এই app **relay** করে — লেখা copy করে পরের account-এর session খুলে দেয়, তুমি paste করে পাঠাও আর উত্তরটা ফিরিয়ে paste করো। কোনো automation/scraping নেই, provider-এর terms ভাঙে এমন কিছু নেই, session/password-এ app-এর কোনো access নেই। সব history শুধু তোমার device-এ (localStorage)।

## 🌐 Proxy Pools (নতুন — v0.3.0)

একটা paid proxy অনেক account-এ share করা — যেমন ৭টা Muse account এক US proxy-তে। (ধারণাটা community video থেকে অনুপ্রাণিত, code সম্পূর্ণ নিজের।)

- **🌐 Proxy Pools tab (Ctrl+6):** pool-এর নাম + proxy line দাও — `socks5://user:pass@host:port` বা `http://user:pass@host:port` (bonus: `host:port:user:pass`-ও চলে)। Format যাচাই হয়ে password **masked** (••••••) দেখায়
- **🧪 Test button:** আসলেই proxy-তে connect করে যাচাই করে — HTTP-তে CONNECT, SOCKS5-এ login + CONNECT। **Error 407 = proxy username/password ভুল বা মেয়াদ শেষ** — provider-এর dashboard থেকে সঠিক login নাও
- **Account link:** checkbox দিয়ে একে একে, বা "সবাইকে link করো" এক click-এ। Pool-এর নাম sidebar team list, desk card আর account card-এ দেখায়। নতুন account যোগের সময় আর desk view থেকেও pool বেছে দেওয়া যায়
- **Windows:** linked account-এর window ওই proxy দিয়ে খোলে (`proxy_url`, প্রতি window আলাদা)। **সৎ সীমা:** WebView2 proxy password নেয় না, শুধু host:port পায় — password-ওয়ালা proxy হলে window-তে login prompt আসতে পারে বা 407 দেখাতে পারে; তখন হাতে login দাও অথবা provider-এর IP-whitelist ব্যবহার করো। Proxy বদলালে খোলা window Sleep করে আবার খোলো
- **Android:** assignment save থাকে, কিন্তু Android WebView-তে per-window proxy API নেই বলে phone-এ proxy প্রয়োগ হয় না (direct চলবে) — Test button phone-এও কাজ করে
- **নিরাপত্তা:** proxy password শুধু নিজের device-এ (localStorage), UI-তে masked, **backup export-এ থাকে না** (backup v4 — import-এর পর password আবার দিতে হবে, pool card-এর Update ঘরে), log/commit-এ কখনো নয়। **Proxy line কাউকে share করো না** — share করলে অন্যরা তোমার paid proxy ব্যবহার করবে

## Future ideas (not yet)

- Android-এ per-account WebView profile isolation (device WebView version-এর ওপর নির্ভরশীল; এখন Android-এ একই provider-এর account session share হতে পারে)
- Android-এ আসল proxy routing (WebView সীমাবদ্ধতা), split-view একই window-তে, auto prompt paste, encrypted backup, app update checker

## নিরাপত্তা / Security

- Login হয় provider-এর **নিজের page-এ** webview-র ভেতরে — app password দেখে না, সংগ্রহ করে না
- Session/cookie থাকে **শুধু তোমার device-এ**; কোনো server, telemetry, analytics নেই
- **Login করা অবস্থায় APK/installer কাউকে দিও না** — session তোমার device-এই থাকে, কিন্তু device হাতে পেলে account খোলা পাবে; PIN lock ব্যবহার করো
- নিজে build করা app unsigned — Windows SmartScreen / Android "unknown app" সতর্কতা আসবে, এটা স্বাভাবিক; নিজের build হলে "Run anyway / Install anyway" দাও, অন্যের পাঠানো ফাইলে দিও না

## Build — সহজ পথ (GitHub Actions, PC-তে কিছু install ছাড়া)

1. এই folder-টা নিজের GitHub repo-তে push করো (private repo হলেও চলবে)
2. GitHub-এ repo → **Actions** tab → "Build Windows + Android" workflow চলবে (push-এই auto)
3. শেষ হলে run-এর নিচে **Artifacts**: `windows-installer` (.msi/.exe) আর `android-apk` (.apk) download করো
4. Windows: .msi install করো (বা portable .exe চালাও)। Android: .apk install করো ("Install unknown apps" অনুমতি লাগতে পারে)

## Build — নিজের Windows PC-তে

Prerequisites: [Node.js 22+](https://nodejs.org), [Rust](https://rustup.rs), Visual Studio Build Tools (C++ workload), WebView2 (Windows 11-এ থাকেই)।

```powershell
npm install
npm run tauri build
# Installer: src-tauri\target\release\bundle\msi\  (.msi) এবং nsis\ (.exe)
# Portable:  src-tauri\target\release\ai-adda.exe
```

Android (JDK 17 + Android Studio/SDK + NDK লাগবে):

```powershell
npm install
npm run tauri android init
npm run tauri android build --apk
# APK: src-tauri\gen\android\app\build\outputs\apk\
```

Dev mode: `npm run tauri dev`

## Verified

- Frontend (React+TypeScript) `npm run build` — সফল, কোনো error নেই (2026-12-27, Linux)
- Windows/Android binary এই Linux environment-এ build করা যায়নি (Rust/cargo + Windows/Android toolchain নেই) — উপরের GitHub Actions workflow বা নিজের PC-তে build করতে হবে

## Structure

```
src/App.tsx            — পুরো UI (accounts, আড্ডা relay/debate/board, broadcast, templates, settings, PIN)
src/styles.css         — dark/light theme, card design
src-tauri/src/lib.rs   — open_account command (isolated session window)
src-tauri/tauri.conf.json — app নাম/identifier/window config
.github/workflows/build.yml — Windows + Android auto-build
```
