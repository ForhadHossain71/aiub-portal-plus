<div align="center">

<img src="icons/icon128.png" alt="AIUB Portal Plus logo" width="96" height="96">

# AIUB Portal Plus

**A faster, cleaner and smarter AIUB student portal — right inside Chrome.**

Auto-login with a built-in CAPTCHA solver · smart dashboard · marks & final targets · CGPA tools · registration planner

![Version](https://img.shields.io/badge/version-1.0.0-1d6ff2)
![Manifest](https://img.shields.io/badge/manifest-v3-4f46e5)
![Chrome](https://img.shields.io/badge/Chrome-111%2B-059669)
![License](https://img.shields.io/badge/license-MIT-0f172a)

</div>

> [!NOTE]
> This is an **unofficial**, student-made helper. It is not affiliated with or endorsed by American International University-Bangladesh (AIUB).

---

## Table of contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Installation](#installation)
- [Tutorial — how to use it](#tutorial--how-to-use-it)
- [Updating to a new version](#updating-to-a-new-version)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)
- [How the CAPTCHA solver works](#how-the-captcha-solver-works)
- [Project structure](#project-structure)
- [Changelog](#changelog)
- [Author](#author)
- [License](#license)

---

## Features

| | Feature | What it does |
|---|---|---|
| 🔐 | **Auto-login help** | Solves the portal's maths CAPTCHA and fills in the answer. It only fills an answer it is sure about, and you still click **Log In** yourself. Your password is **never stored**. |
| 🏠 | **Smart dashboard** | Next class with a live countdown, today's classes, weekly routine (export as PNG), upcoming exams with seat plan, notes & notices, and the academic-calendar timeline. |
| 🎯 | **Marks & final targets** | Clear per-course cards: your Mid score, the grade it earns, and exactly how many Final marks you need for every grade from A+ to D. Includes a what-if slider and faculty bonus handling. |
| 📊 | **CGPA calculator** | Calculate from grades or from mid/final marks, plan a target CGPA, see your GPA trend chart and export to CSV. |
| 🗓️ | **Registration planner** | Browse all offered sections with live seat counts, build a clash-free plan, then copy it or save it as an image. |
| 🎓 | **Degree progress** | On the Curriculum page: credits done, in progress and remaining, plus an estimated graduation semester. |
| 🔔 | **Notes & notice alerts** | Checks your courses every 30 minutes and shows a badge + notification when teachers post something new. |
| 🧭 | **Room decoder & calendar export** | Click any room code to see its building, floor and wing; add your class routine to Google/Outlook calendar with an `.ics` file. |
| ⚡ | **Theme on / off** | One power button switches the new look off and returns the portal to its original design instantly. |
| 🛠️ | **Error auto-recovery** | When the portal shows an ASP.NET server error (the common anti-forgery error after login), it refreshes once and then reopens the home page — never loops. |

---

## Screenshots

> All screenshots use **demo data** — no real student information.

### Portal dashboard

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Portal dashboard with CGPA, credits, today's classes, upcoming exams, notices, weekly routine and academic calendar" width="900">
</p>

### Registration planner (Offered Courses page)

<p align="center">
  <img src="docs/screenshots/planner.png" alt="Registration planner: search offered sections, add them to a plan, see seat counts, clashes and a weekly timetable" width="900">
</p>

### Toolbar popup

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/popup-home.png" alt="Popup home tab" width="200"><br><sub><b>Home</b> — CGPA, current class, next exam</sub></td>
    <td align="center"><img src="docs/screenshots/popup-routine.png" alt="Popup routine tab" width="200"><br><sub><b>Routine</b> — day view with rooms</sub></td>
    <td align="center"><img src="docs/screenshots/popup-marks.png" alt="Popup marks tab" width="200"><br><sub><b>Marks</b> — Final marks needed per grade</sub></td>
    <td align="center"><img src="docs/screenshots/popup-cgpa.png" alt="Popup CGPA calculator tab" width="200"><br><sub><b>CGPA</b> — what-if calculator</sub></td>
  </tr>
</table>

---

## Installation

Portal Plus is installed as an *unpacked* extension. It takes about one minute.

### Step 1 — Download

- Download **[aiub-portal-plus-v1.0.0.zip](https://github.com/ForhadHossain71/aiub-portal-plus/releases/latest/download/aiub-portal-plus-v1.0.0.zip)** from the latest [**release**](../../releases/latest),
  **or** click the green **Code** button at the top of this page → **Download ZIP**.
- Unzip it anywhere you like (for example `Documents\aiub-portal-plus`).

> [!IMPORTANT]
> Keep this folder — Chrome loads the extension from it. If you delete or move the folder, the extension stops working.

### Step 2 — Open the extensions page

Type this in Chrome's address bar and press **Enter**:

```
chrome://extensions
```

*(Edge: `edge://extensions` · Brave: `brave://extensions`)*

### Step 3 — Turn on Developer mode

Switch on **Developer mode** in the top-right corner of the page.

### Step 4 — Load the extension

Click **Load unpacked** and select the unzipped folder — the one that contains `manifest.json` directly inside it.

> [!TIP]
> If Chrome says *"Manifest file is missing"*, you selected the outer folder. Open it and pick the inner folder that has `manifest.json`.

### Step 5 — Pin it

Click the puzzle-piece icon 🧩 in the Chrome toolbar and pin **AIUB Portal Plus** so the icon is always visible.

### Step 6 — Sign in once

Open [portal.aiub.edu](https://portal.aiub.edu/) and log in. Your routine, exams, results and marks sync automatically within a few seconds. ✅

---

## Tutorial — how to use it

### 1. Logging in faster

1. Open the popup → **⚙ Settings** → turn on **Auto login**.
2. Go to the portal login page. Type your ID and password (or let Chrome autofill them).
3. Portal Plus reads the CAPTCHA and fills in the answer automatically — you will see *"Captcha solved — please click Log In."*
4. Click **Log In**.

Turn on **Remember student ID** in Settings so your ID is pre-filled next time.

### 2. The portal dashboard

After login, the portal home page becomes a dashboard:

- **Header** — CGPA ring, credits earned, last-semester GPA and account balance. Use **Refresh** to sync now, and the arrow button to collapse the header.
- **Today** — your classes with *Now / In 25 min / Done* chips, plus what's on tomorrow.
- **Upcoming exams** — date, time and seat/room.
- **Notes & notices** — the latest posts from your teachers; **Mark all read** clears the badge.
- **Weekly routine** — the whole week at a glance; **Export image** saves it as a PNG to share.
- **Marks & final targets**, **GPA trend**, **CGPA calculator** and **This semester** course cards.

### 3. Reading the Marks tab

Open the popup → **Marks**. Each course has one card:

- **Mid** — your mid-term score in large type, the grade it earns (colour-coded), and the course points it gives you (e.g. `27.6 / 40 pts`). Any faculty bonus is shown in green.
- **Final** — shows *Not published* until your teacher uploads it.
- **Final marks needed for** — one tile per grade. The big number is how many marks (out of 100) you need in the Final to get that grade.
  - ✓ **secured** — you already have that grade, whatever happens in the Final.
  - ✗ **not possible** — that grade can no longer be reached.
- **If Final = …** — drag the slider to see your total and final grade for any Final score.
- **Marks breakdown** — expand to see each quiz, assignment and exam.

Tile colours: 🟢 A range · 🔵 B range · 🟠 C range · 🔴 D range.

### 4. CGPA calculator

Popup → **CGPA**, or the calculator card on the dashboard / Grade Report page.

1. Your current CGPA and completed credits are filled in automatically.
2. Add this semester's courses with their credits and an expected grade — or switch to **Mid & Final** mode and enter marks instead.
3. The new semester GPA and CGPA update instantly.
4. Use **Target CGPA** to find the GPA you need this semester.

### 5. Registration planner

Open **Registration → Offered Courses** on the portal. A planner panel appears above the list:

1. Search by course name, class ID or section (e.g. *"data structure"* or *"OOAD"*) and click **+ Add** — time clashes are flagged automatically (tick **Hide clashes** to hide them).
2. Seat counts (students / capacity) are shown for every section, so you can see which ones are filling up.
3. Check the weekly timetable preview, then **Copy plan** or save it as an **Image** to keep it handy on registration day.

The planner only plans — it never registers you for anything.

### 6. Popup at a glance

| Tab | What you'll find |
|---|---|
| **Home** | CGPA, credits, next class, next exam, account balance, notices, GPA trend |
| **Routine** | Day-by-day classes with rooms; **Add to calendar (.ics)** |
| **Exams** | Full exam routine with countdowns |
| **Marks** | Marks & final targets for every course |
| **CGPA** | What-if calculator and semester history |
| **⚙** | Settings, sync and data controls |

### 7. Settings

| Setting | Description |
|---|---|
| Portal Plus theme | New look and dashboard on the portal (same as the power button) |
| Hide Teams password | Blurs the Teams password on the home page — click **Show** to reveal |
| Notice & notes alerts | Badge and desktop notification when teachers post |
| Remember student ID | Pre-fills your ID on the login page |
| Auto login | Solves the CAPTCHA automatically on the login page |
| Hide money amounts | Blurs your account balance (hover to reveal) |
| Sync now / Clear saved data | Refresh everything, or wipe all data stored by the extension |

---

## Updating to a new version

1. Download the new version and unzip it.
2. Replace the files in your existing extension folder with the new ones (keep the same folder).
3. Open `chrome://extensions` and click the **⟳ reload** icon on the AIUB Portal Plus card.

Your settings and synced data are kept.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Popup says *"Let's set up your dashboard"* | Open the portal and sign in once, then click the sync button ⟳ in the popup. |
| *"Reload the portal tab, then try again"* | The portal tab was open before the extension was installed or updated. Refresh that tab. |
| Marks don't appear | Your teachers may not have published them yet. Open the portal, then press **Sync now**. |
| CAPTCHA isn't solved | Make sure **Auto login** is on. After 10 unclear CAPTCHAs it stops and lets you type the answer yourself. |
| The portal looks broken | Click the power button in the popup to turn the theme off, then report the page in [Issues](../../issues). |

---

## Privacy

- Your portal **password is never stored** — not in settings, not in sync, nowhere.
- Everything the extension shows is read from the portal while you are signed in and is stored **only in your own browser** (Chrome storage).
- The only other page it fetches is AIUB's public academic calendar (`www.aiub.edu/academic-calendar`) to build your deadline timeline.
- No analytics, no tracking, no servers — no data ever leaves your browser.

### Permissions

| Permission | Why it's needed |
|---|---|
| `storage` | Save your settings and synced portal data locally |
| `alarms` | Check for new notes & notices every 30 minutes |
| `notifications` | Show a desktop alert when a teacher posts |
| `portal.aiub.edu` | Read your routine, results and marks; enhance the portal pages |
| `www.aiub.edu` | Read the public academic calendar |

---

## How the CAPTCHA solver works

The portal's CAPTCHA is a small maths sum (e.g. `17 + 47 = ?`) shown as an image. Portal Plus first reads it with a template solver trained offline on 159 real portal CAPTCHAs — it recognises the portal's own dot-matrix glyphs in about a second — then cross-checks that reading with the bundled OCR engine ([Tesseract.js](https://github.com/naptha/tesseract.js), running entirely in your browser).

An answer is filled in **only** when both independent readings agree exactly and pass a set of shape checks. Otherwise it quietly loads a fresh CAPTCHA and tries again (up to 10 times). Portal Plus never clicks **Log In** for you, and no image ever leaves your computer.

---

## Project structure

```
aiub-portal-plus/
├── manifest.json            Extension manifest (MV3)
├── icons/                   Extension icons
└── src/
    ├── background.js        Service worker: 30-min sync, badge, notifications
    ├── popup/               Toolbar popup (HTML, CSS, JS)
    ├── shared/              Code shared by popup and portal pages
    │   ├── core.js          Settings, dates, grading, calculator
    │   ├── marks.js         Marks & final-target cards
    │   ├── updates.js       Notes & notices parser
    │   └── components.css   Shared UI components
    ├── content/             Scripts and styles injected into portal.aiub.edu
    │   ├── content.js       Dashboard, login page, sync
    │   ├── parser.js        Reads portal pages into structured data
    │   ├── planner.js       Registration planner
    │   ├── degree.js        Degree progress
    │   ├── rooms.js         Room-code decoder
    │   ├── autologin.js     CAPTCHA auto-solve on the login page
    │   ├── solver-*.js      Template CAPTCHA solver
    │   └── errorguard.js    Server-error auto-recovery
    └── vendor/tesseract/    Tesseract.js OCR engine (bundled, offline)
```

No build step — the folder is loaded into Chrome as-is.

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

---

## Author

**Forhad Hossain**
Telegram: [@NicknameNai](https://t.me/NicknameNai)

Found a bug or have an idea? Please open an [issue](../../issues).

If Portal Plus saves you time, consider giving the repository a ⭐ — it helps other AIUB students find it.

---

## License

Released under the [MIT License](LICENSE) © 2026 Forhad Hossain.

Bundled third-party software: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0).
