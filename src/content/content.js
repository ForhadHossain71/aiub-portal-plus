(() => {
    "use strict";
    const PP = globalThis.PP;
    if (!PP || PP.contentLoaded) return;
    PP.contentLoaded = true;

    const STALE_MS = 30 * 60 * 1000;
    const root = document.documentElement;
    const path = location.pathname;
    const isHome = /^\/Student\/?(Home(\/Index(\/\d+)?)?)?\/?$/i.test(path);
    const isGradeBySemester = /^\/Student\/GradeReport\/BySemester/i.test(path);
    const isCoursePage = /^\/Student\/Course\/?$/i.test(path);
    const isOffered = /^\/Student\/Section\/Offered/i.test(path);
    const isCurriculum = /^\/Student\/Curriculum\/?$/i.test(path);

    let settings = { ...PP.DEFAULT_SETTINGS };
    let store = { data: null, syncedAt: 0, syncError: "" };
    let heroCollapsed = false;
    let syncing = false;
    let tick = null;
    let calcStamp = -1;

    const ICON = {
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        exam: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
        grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
        chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
        calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/>',
        book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
        refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
        chevU: '<path d="M18 15l-6-6-6 6"/>',
        pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
        eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
        copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
        megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
        target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>'
    };
    const roomChip = (code) => {
        const r = String(code || "").trim();
        if (!r || /^tba$/i.test(r)) return PP.esc(r || "TBA");
        return `<button type="button" class="pp-room-chip" data-pp-room="${PP.esc(r)}" title="Where is ${PP.esc(r)}?">${PP.esc(r)}</button>`;
    };
    const icon = (name, cls = "") =>
        `<svg class="pp-i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

    const esc = PP.esc;
    PP.ui = {
        icon: (...a) => icon(...a),
        head: (...a) => head(...a),
        roomChip: (...a) => roomChip(...a)
    };
    const isLoggedIn = () => !!document.querySelector('a[href^="/Login/Logout"]');
    const findLink = (re) => {
        const a = [...document.querySelectorAll("a[href]")].find((el) => re.test(el.getAttribute("href")));
        return a ? a.getAttribute("href") : null;
    };

    /* ---------- Settings & theme ---------- */

    function applyClasses() {
        const on = settings.enabled;
        root.classList.toggle("pp-on", on);
        root.classList.remove("pp-dark");
        root.classList.toggle("pp-hide-secret", on && settings.hideTeamsPassword);
        root.classList.toggle("pp-hide-money", on && settings.hideMoney);
        try {
            localStorage.setItem("pp:enabled", on ? "1" : "0");
            localStorage.removeItem("pp:dark");
            localStorage.removeItem("pp:darkauto");
            localStorage.setItem("pp:secret", settings.hideTeamsPassword ? "1" : "0");
        } catch {}
    }

    /* ---------- Sync ---------- */

    async function fetchDoc(url) {
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) throw new Error(`Portal returned ${res.status}`);
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        if (!doc.querySelector('a[href^="/Login/Logout"]')) throw new Error("You're signed out of the portal");
        return doc;
    }

    async function sync() {
        if (syncing || !isLoggedIn()) return;
        syncing = true;
        renderSyncState();
        try {
            const links = {
                grades: findLink(/^\/Student\/GradeReport\/BySemester/i),
                registration: findLink(/^\/Student\/Registration\?/i),
                accounts: findLink(/^\/Student\/Accounts/i),
                exams: "/Student/ExamRoutineSchedule"
            };
            const results = await Promise.allSettled(
                Object.entries(links)
                    .filter(([, url]) => url)
                    .map(async ([key, url]) => [key, await fetchDoc(url)])
            );
            const data = { ...(store.data || {}) };
            const errors = [];
            let ok = 0;
            for (const r of results) {
                if (r.status !== "fulfilled") {
                    errors.push(r.reason?.message || "Request failed");
                    continue;
                }
                const [key, doc] = r.value;
                ok++;
                if (key === "grades") {
                    data.profile = PP.parseProfile(doc) || data.profile;
                    data.grades = PP.parseGrades(doc) || data.grades;
                } else if (key === "registration") {
                    // Guarded like hydrateFromBg: a page that passes the
                    // login check but parses empty (markup change,
                    // interstitial) must not wipe the last good data.
                    const r = PP.parseRegistration(doc);
                    if (r?.courses?.length) data.registration = r;
                } else if (key === "exams") {
                    const e = PP.parseExams(doc);
                    if (e?.length) data.exams = e;
                } else if (key === "accounts") data.accounts = PP.parseAccounts(doc) || data.accounts;
            }
            if (isHome) data.homeSchedule = PP.parseHomeSchedule(document) || data.homeSchedule;
            if (!ok) throw new Error(errors[0] || "Could not reach the portal");
            data.marks = (await fetchMarks(data.registration).catch(() => null)) || data.marks;
            await chrome.storage.local.set({ data, syncedAt: Date.now(), syncError: "", forceSync: false });
            scanUpdates(data.registration).catch(() => {});
        } catch (e) {
            await chrome.storage.local.set({ syncError: String(e.message || e), forceSync: false });
        } finally {
            syncing = false;
            renderSyncState();
        }
    }

    async function fetchMarks(reg) {
        const url = findLink(/^\/Student\/Course\?/i);
        if (!url) return null;
        const first = PP.parseCourseMarks(await fetchDoc(url));
        const dropped = new Set((reg?.courses || []).filter((c) => c.dropped).map((c) => c.title.toUpperCase()));
        const courses = [];
        if (first.course) courses.push({ ...first.course, url: first.sections.find((s) => s.selected)?.url || url });
        for (const s of first.sections.filter((x) => !x.selected)) {
            try {
                const p = PP.parseCourseMarks(await fetchDoc(s.url));
                if (p.course) courses.push({ ...p.course, url: s.url });
            } catch {}
        }
        const kept = courses.filter((c) => !dropped.has(c.title.toUpperCase()));
        return kept.length ? { semester: first.semester, courses: kept, fetchedAt: Date.now() } : null;
    }

    async function scanUpdates(reg) {
        const courses = PP.activeCourses(reg).filter((c) => c.href);
        if (!courses.length) return;
        const items = [];
        let scanned = false;
        for (const c of courses) {
            const href = c.href.split("#")[0];
            const res = await fetch(href, { credentials: "include" }).catch(() => null);
            if (!res || !res.ok) continue; // one bad course page must not abort the whole scan
            const html = await res.text();
            if (!html.includes("/Login/Logout")) continue;
            scanned = true;
            for (const u of PP.parseSectionUpdatesHtml(html)) items.push({ ...u, code: c.code, course: PP.titleCase(c.title), courseHref: href });
        }
        if (!scanned) return;
        await chrome.runtime.sendMessage({ type: "pp-updates-found", items });
    }

    async function saveHomeSchedule() {
        if (!isHome || !store.data) return;
        const hs = PP.parseHomeSchedule(document);
        if (hs && JSON.stringify(hs) !== JSON.stringify(store.data.homeSchedule)) {
            await chrome.storage.local.set({ data: { ...store.data, homeSchedule: hs } });
        }
    }

    /* ---------- Teams password ---------- */

    function decorateSecrets() {
        for (const row of document.querySelectorAll("#main-content tr")) {
            const cells = row.cells;
            if (cells.length < 3 || !/^password$/i.test(cells[0].textContent.trim())) continue;
            const cell = cells[cells.length - 1];
            if (!cell.querySelector(".pp-secret-text")) {
                const span = document.createElement("span");
                span.className = "pp-secret-text";
                span.textContent = cell.textContent.trim();
                cell.textContent = "";
                cell.appendChild(span);
                cell.classList.add("pp-secret-cell");
            }
            if (!settings.enabled || cell.querySelector(".pp-secret-actions")) continue;
            const actions = document.createElement("span");
            actions.className = "pp-secret-actions pp-injected";
            actions.innerHTML = `<button type="button" class="pp-mini-btn" data-act="show">${icon("eye")}<span>Show</span></button><button type="button" class="pp-mini-btn" data-act="copy">${icon("copy")}<span>Copy</span></button>`;
            actions.addEventListener("click", async (e) => {
                const btn = e.target.closest("button");
                if (!btn) return;
                const secret = cell.querySelector(".pp-secret-text").textContent;
                if (btn.dataset.act === "show") {
                    const shown = cell.classList.toggle("pp-revealed");
                    btn.querySelector("span").textContent = shown ? "Hide" : "Show";
                } else {
                    try {
                        await navigator.clipboard.writeText(secret);
                        btn.querySelector("span").textContent = "Copied";
                        setTimeout(() => (btn.querySelector("span").textContent = "Copy"), 1500);
                    } catch {}
                }
            });
            cell.appendChild(actions);
        }
    }

    /* ---------- Dashboard ---------- */

    const card = (part, extra = "") => `<div class="pp-card ${extra}" data-part="${part}"></div>`;
    const head = (ico, title, meta = "") =>
        `<div class="pp-card-head"><div class="pp-card-title">${icon(ico)}<span>${title}</span></div>${meta ? `<div class="pp-card-meta">${meta}</div>` : ""}</div>`;

    function ensureDashboard() {
        let dash = document.getElementById("pp-dash");
        if (dash) return dash;
        const mount = document.querySelector("#main-content > .row > div") || document.querySelector("#main-content");
        if (!mount) return null;
        dash = document.createElement("section");
        dash.id = "pp-dash";
        dash.className = "pp-dash pp-injected";
        dash.innerHTML = `
            ${card("hero", "pp-hero")}
            <div class="pp-grid pp-grid-3">${card("today")}${card("exams")}${card("updates")}</div>
            ${card("week")}
            ${card("calendar")}
            ${card("marks")}
            <div class="pp-grid pp-grid-2">${card("trend")}${card("calc")}</div>
            ${card("courses")}
            <div class="pp-foot">AIUB Portal Plus · Unofficial helper · Your data stays on this device</div>`;
        dash.addEventListener("click", (e) => {
            if (e.target.closest(".pp-refresh")) sync();
            if (e.target.closest(".pp-hero-toggle")) {
                heroCollapsed = !heroCollapsed;
                chrome.storage.local.set({ heroCollapsed });
                dash.querySelector(".pp-hero")?.classList.toggle("is-collapsed", heroCollapsed);
            }
            if (e.target.closest(".pp-mark-read")) PP.markUpdatesSeen();
            if (e.target.closest(".pp-export-routine")) exportRoutineImage();
        });
        mount.prepend(dash);
        return dash;
    }

    const part = (dash, name) => dash.querySelector(`[data-part="${name}"]`);

    function ring(value) {
        const pct = Number.isFinite(value) ? Math.max(0, Math.min(1, value / 4)) : 0;
        const C = 2 * Math.PI * 26;
        return `<svg class="pp-ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="pp-ring-track" cx="32" cy="32" r="26"/><circle class="pp-ring-fill" cx="32" cy="32" r="26" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}"/></svg>`;
    }

    function renderHero(dash, now) {
        const d = store.data || {};
        const name = PP.firstName(d.profile?.name) || "there";
        const h = now.getHours();
        const greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
        const cgpa = PP.latestCgpa(d.grades);
        const base = PP.base(d.grades);
        const total = PP.DEGREE_CREDITS;
        const pct = Math.min(100, Math.round((base.ecr / total) * 100));
        const done = PP.completedSemesters(d.grades);
        const last = done[done.length - 1];
        const prev = done[done.length - 2];
        const diff = last && prev ? last.gpa - prev.gpa : 0;
        const bal = d.accounts?.balance;
        const sem = PP.semLabel(d.registration?.semester || "");
        const meta = [d.profile?.id, d.profile?.program].filter(Boolean).map(esc).join(" · ");

        const balTile =
            bal === undefined || bal === null
                ? `<div class="pp-stat"><span class="pp-stat-k">Account</span><b class="pp-stat-v">–</b><span class="pp-stat-s">Not synced yet</span></div>`
                : `<div class="pp-stat ${bal > 0 ? "is-warn" : "is-good"}"><span class="pp-stat-k">Account balance</span><b class="pp-stat-v"><span class="pp-money">${bal > 0 ? PP.fmtMoney(bal) : "No dues"}</span></b><span class="pp-stat-s">${bal > 0 ? "Payable" : bal < 0 ? `<span class="pp-money">${PP.fmtMoney(bal)}</span> advance` : "All clear"}</span></div>`;

        const heroEl = part(dash, "hero");
        heroEl.classList.toggle("is-collapsed", heroCollapsed);
        heroEl.innerHTML = `
            <div class="pp-hero-top">
                <div>
                    <div class="pp-eyebrow">${esc([sem, PP.fmtDate(now)].filter(Boolean).join(" · "))}</div>
                    <h2 class="pp-hello">${greet}, ${esc(name)} 👋</h2>
                    ${meta ? `<div class="pp-sub">${meta}</div>` : ""}
                </div>
                <div class="pp-hero-actions">
                    <span class="pp-sync-note"></span>
                    <button type="button" class="pp-btn pp-btn-ghost pp-refresh">${icon("refresh")}<span>Refresh</span></button>
                    <button type="button" class="pp-btn pp-btn-ghost pp-hero-toggle" title="Show or hide this header" aria-label="Show or hide dashboard header">${icon("chevU")}</button>
                </div>
            </div>
            <div class="pp-stats">
                <div class="pp-stat pp-stat-ring">
                    ${ring(cgpa)}
                    <div><span class="pp-stat-k">CGPA</span><b class="pp-stat-v">${PP.fmtGpa(cgpa)}</b><span class="pp-stat-s">out of 4.00</span></div>
                </div>
                <div class="pp-stat">
                    <span class="pp-stat-k">Credits earned</span>
                    <b class="pp-stat-v">${base.ecr}<small> / ${total}</small></b>
                    <div class="pp-bar"><i style="width:${pct}%"></i></div>
                    <span class="pp-stat-s">${pct}% of your degree</span>
                </div>
                <div class="pp-stat">
                    <span class="pp-stat-k">Last semester GPA</span>
                    <b class="pp-stat-v">${last ? PP.fmtGpa(last.gpa) : "–"}</b>
                    <span class="pp-stat-s">${last ? esc(PP.semLabel(last.name)) : "No results yet"}${prev ? ` <span class="pp-delta ${diff >= 0 ? "up" : "down"}">${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff).toFixed(2)}</span>` : ""}</span>
                </div>
                ${balTile}
            </div>`;
        renderSyncState();
    }

    function renderToday(dash, now) {
        const d = store.data || {};
        const mins = now.getHours() * 60 + now.getMinutes();
        const status = PP.dayStatus(d, now);
        const list = PP.isNoClassStatus(status) ? [] : PP.slotsForDay(d.registration, now.getDay());
        const next = PP.nextClass(d, now);
        const examsToday = PP.examsOn(d.exams, now).filter((e) => e.end == null || e.end > mins);
        const examLines = examsToday
            .map((e) => `<span class="pp-banner-line">📝 <b>${esc(PP.titleCase(e.title))}</b>${e.start != null ? ` at ${PP.fmtTime(e.start)}` : ""}${PP.examPlace(e) ? ` · ${esc(PP.examPlace(e))}` : ""}</span>`)
            .join("");
        let body;
        if (PP.isNoClassStatus(status)) {
            const exam = /exam/i.test(status);
            const sub = examsToday.length ? examLines : `<span>${exam ? "Regular classes are off today. Good luck! 💪" : "Enjoy your free day 🎉"}</span>`;
            body = `<div class="pp-banner ${exam || examsToday.length ? "is-warn" : "is-good"}"><b>${esc(status)}</b>${sub}</div>`;
        } else if (!list.length) {
            body = examsToday.length
                ? `<div class="pp-banner is-warn"><b>Exam day</b>${examLines}</div>`
                : `<div class="pp-banner is-good"><b>No classes today</b><span>Enjoy your free day 🎉</span></div>`;
        } else {
            body = `<ul class="pp-timeline">${list
                .map(({ course, slot }) => {
                    const state = slot.end <= mins ? "done" : slot.start <= mins ? "now" : "next";
                    const chip = state === "done" ? "Done" : state === "now" ? "Now" : `In ${PP.fmtIn(slot.start - mins)}`;
                    return `<li class="pp-tl-item is-${state}">
                        <div class="pp-tl-time">${PP.fmtTime(slot.start)}<small>${PP.fmtTime(slot.end)}</small></div>
                        <div class="pp-tl-body"><b>${esc(PP.titleCase(course.title))}</b><span>${icon("pin")}Room ${roomChip(slot.room)} · ${esc(slot.type)} · Sec ${esc(course.section)}</span></div>
                        <span class="pp-chip is-${state}">${chip}</span>
                    </li>`;
                })
                .join("")}</ul>`;
        }
        const showNext = next && next.dayOffset > 0;
        const nextBox = showNext
            ? `<div class="pp-next">
                <span class="pp-next-k">Next class · ${esc(PP.relDay(next.date, now))}</span>
                <b>${esc(PP.titleCase(next.course.title))}</b>
                <span>${PP.fmtTime(next.slot.start)} – ${PP.fmtTime(next.slot.end)} · Room ${esc(next.slot.room)} · in ${PP.fmtIn(next.startsIn)}</span>
               </div>`
            : "";
        const tomorrow = PP.addDays(now, 1);
        const tStatus = PP.dayStatus(d, tomorrow);
        const tSlots = PP.isNoClassStatus(tStatus) ? [] : PP.slotsForDay(d.registration, tomorrow.getDay());
        const tExams = PP.examsOn(d.exams, tomorrow);
        const tText = tExams.length
            ? `${PP.titleCase(tExams[0].title)} exam${tExams[0].start != null ? ` at ${PP.fmtTime(tExams[0].start)}` : ""}`
            : PP.isNoClassStatus(tStatus)
              ? tStatus
              : tSlots.length
                ? `${tSlots.length} class${tSlots.length > 1 ? "es" : ""} from ${PP.fmtTime(tSlots[0].slot.start)}`
                : "No classes";
        const showTomorrow = !(showNext && next.dayOffset === 1);
        const tomorrowRow = showTomorrow ? `<div class="pp-tomorrow"><span>Tomorrow · ${esc(PP.fmtDate(tomorrow))}</span><b>${esc(tText)}</b></div>` : "";
        const quiet = !next && !list.length ? `<div class="pp-quiet">No regular classes in the next 7 days.</div>` : "";
        part(dash, "today").innerHTML = head("clock", "Today", esc(PP.fmtDate(now))) + body + nextBox + tomorrowRow + quiet;
    }

    function renderExams(dash, now) {
        const list = PP.upcomingExams(store.data?.exams, now).slice(0, 4);
        const body = list.length
            ? `<ul class="pp-exams">${list
                  .map((e) => {
                      const d = PP.parseKey(e.date);
                      const n = PP.daysUntil(d, now);
                      const when = n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
                      const place = PP.examPlace(e);
                      return `<li class="pp-exam ${n <= 1 ? "is-soon" : ""}">
                        <div class="pp-exam-date"><b>${d.getDate()}</b><span>${PP.MONTHS[d.getMonth()]}</span></div>
                        <div class="pp-exam-body"><b>${esc(PP.titleCase(e.title))}</b><span>${e.start != null ? `${PP.fmtTime(e.start)} – ${PP.fmtTime(e.end)}` : esc(e.timeText) || "Time TBA"}${place ? " · " + esc(place) : ""}</span></div>
                        <span class="pp-chip ${n <= 1 ? "is-now" : ""}">${when}</span>
                      </li>`;
                  })
                  .join("")}</ul>`
            : `<div class="pp-empty-note">No upcoming exams in your exam routine.</div>`;
        part(dash, "exams").innerHTML = head("exam", "Upcoming exams", `<a href="/Student/ExamRoutineSchedule">Full routine →</a>`) + body;
    }

    function renderWeek(dash, now) {
        const reg = store.data?.registration;
        const days = PP.DAYS.map((_, i) => i).filter((i) => PP.slotsForDay(reg, i).length);
        const body = days.length
            ? `<div class="pp-week" style="--cols:${days.length}">${days
                  .map(
                      (day) => `<div class="pp-day ${day === now.getDay() ? "is-today" : ""}">
                        <div class="pp-day-name">${PP.DAYS[day]}${day === now.getDay() ? " · Today" : ""}</div>
                        ${PP.slotsForDay(reg, day)
                            .map(
                                ({ course, slot }) => `<div class="pp-slot">
                                    <span class="pp-slot-time">${PP.fmtTime(slot.start)} – ${PP.fmtTime(slot.end)}</span>
                                    <b>${esc(PP.titleCase(course.title))}</b>
                                    <span class="pp-slot-room">${icon("pin")}${roomChip(slot.room)} · ${esc(course.section)}</span>
                                </div>`
                            )
                            .join("")}
                    </div>`
                  )
                  .join("")}</div>`
            : `<div class="pp-empty-note">Your weekly routine will appear after registration.</div>`;
        const meta = `${esc(PP.semLabel(reg?.semester || ""))}${days.length ? ` · <button type="button" class="pp-link-btn pp-export-routine">Export image</button>` : ""}`;
        part(dash, "week").innerHTML = head("grid", "Weekly routine", meta) + body;
    }

    /* Render the weekly routine to a PNG so it can be shared with friends. */
    function exportRoutineImage() {
        const reg = store.data?.registration;
        const days = PP.DAYS.map((_, i) => i).filter((i) => PP.slotsForDay(reg, i).length);
        if (!days.length) return;
        const W = 1240, PAD = 48, ROW_GAP = 18, SLOT_H = 58, DAY_HEAD = 40;
        let H = 150;
        for (const d of days) H += DAY_HEAD + PP.slotsForDay(reg, d).length * (SLOT_H + 10) + ROW_GAP;
        H += 46;
        const c = document.createElement("canvas");
        c.width = W; c.height = H;
        const x = c.getContext("2d");
        x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
        x.fillStyle = "#2563eb"; x.fillRect(0, 0, W, 8);
        x.fillStyle = "#0f172a";
        x.font = "700 40px system-ui, 'Segoe UI', Roboto, sans-serif";
        x.fillText("Weekly Routine", PAD, 72);
        x.font = "400 24px system-ui, 'Segoe UI', Roboto, sans-serif";
        x.fillStyle = "#64748b";
        const sub = [PP.semLabel(reg?.semester || ""), store.data?.profile?.name || ""].filter(Boolean).join(" · ");
        x.fillText(sub || "AIUB Portal Plus", PAD, 112);
        let y = 150;
        const rr = (rx, ry, rw, rh, r) => {
            x.beginPath();
            x.moveTo(rx + r, ry);
            x.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
            x.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
            x.arcTo(rx, ry + rh, rx, ry, r);
            x.arcTo(rx, ry, rx + rw, ry, r);
            x.closePath();
        };
        const wrap = (text, maxW) => {
            const words = String(text).split(/\s+/);
            const lines = [];
            let line = "";
            for (const w of words) {
                const t = line ? line + " " + w : w;
                if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; }
                else line = t;
            }
            if (line) lines.push(line);
            return lines.slice(0, 2);
        };
        for (const d of days) {
            const slots = PP.slotsForDay(reg, d);
            const isToday = d === new Date().getDay();
            x.font = "700 26px system-ui, 'Segoe UI', Roboto, sans-serif";
            x.fillStyle = isToday ? "#2563eb" : "#0f172a";
            x.fillText(PP.DAY_NAMES[d] + (isToday ? " · Today" : ""), PAD, y + 28);
            y += DAY_HEAD;
            for (const { course, slot } of slots) {
                x.fillStyle = "#eef2ff"; rr(PAD, y, W - PAD * 2, SLOT_H, 12); x.fill();
                x.fillStyle = "#2563eb"; rr(PAD, y, 8, SLOT_H, 4); x.fill();
                x.font = "600 23px system-ui, 'Segoe UI', Roboto, sans-serif";
                x.fillStyle = "#1e293b";
                x.fillText(`${PP.fmtTime(slot.start)} – ${PP.fmtTime(slot.end)}`, PAD + 28, y + 37);
                x.font = "600 24px system-ui, 'Segoe UI', Roboto, sans-serif";
                x.fillStyle = "#0f172a";
                const title = wrap(PP.titleCase(course.title), 560)[0] || "";
                x.fillText(title, PAD + 330, y + 37);
                x.font = "400 22px system-ui, 'Segoe UI', Roboto, sans-serif";
                x.fillStyle = "#64748b";
                const right = `Room ${slot.room || "TBA"} · Sec ${course.section || ""}`;
                x.fillText(right, W - PAD - x.measureText(right).width - 16, y + 37);
                y += SLOT_H + 10;
            }
            y += ROW_GAP;
        }
        x.font = "400 20px system-ui, 'Segoe UI', Roboto, sans-serif";
        x.fillStyle = "#94a3b8";
        x.fillText("Made with AIUB Portal Plus", PAD, H - 22);
        c.toBlob((blob) => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "aiub-weekly-routine.png";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
        }, "image/png");
    }

    function renderUpdates(dash) {
        const el = part(dash, "updates");
        if (!el) return;
        const list = store.updates || [];
        const seen = new Set(store.seenIds || []);
        const unseen = list.filter((u) => !seen.has(u.id)).length;
        const meta = unseen ? `<span class="pp-badge-new">${unseen} new</span>` : "";
        const rows = list
            .slice(0, 6)
            .map((u) => {
                const isNew = !seen.has(u.id);
                const href = u.courseHref ? `${u.courseHref}#${u.type === "note" ? "notesTab" : "noticesTab"}` : "#";
                return `<li class="pp-up ${isNew ? "is-new" : ""}">
                    <span class="pp-up-ico is-${u.type}">${icon(u.type === "note" ? "file" : "megaphone")}</span>
                    <a class="pp-up-body" href="${esc(href)}" title="${esc(u.body || u.title)}"><b>${esc(u.title)}</b><span>${esc(u.course || "")}${u.date ? ` · ${esc(u.date.split(" ")[0])}` : ""}</span></a>
                    ${isNew ? `<i class="pp-up-dot" aria-label="New"></i>` : ""}
                </li>`;
            })
            .join("");
        const checked = store.updatesCheckedAt ? `Checked ${PP.timeAgo(store.updatesCheckedAt)}` : "Checking your courses…";
        el.innerHTML =
            head("bell", "Notes & notices", meta) +
            (rows ? `<ul class="pp-ups">${rows}</ul>` : `<div class="pp-empty-note">No notes or notices from your teachers yet.</div>`) +
            `<div class="pp-up-foot"><span>${checked}</span>${unseen ? `<button type="button" class="pp-link-btn pp-mark-read">Mark all read</button>` : ""}</div>`;
    }

    let marksStamp = -1;
    /* Academic calendar card: the timeline is fetched from aiub.edu by
       the background sync; which of the two calendars applies is picked
       automatically from the student's programme (B.Pharm & LL.B have
       their own; everyone else shares the other). */
    function renderAcad(dash, now) {
        const el = part(dash, "calendar");
        if (!el) return;
        const cal = store.data?.acadCalendar;
        const group = PP.calendarGroup(store.data?.profile);
        const sub = cal?.semester
            ? `${esc(cal.semester)} · ${group === "pharm" ? "B.Pharm & LL.B" : "Except B.Pharm & LL.B"} · <a href="https://www.aiub.edu/academic-calendar" target="_blank" rel="noopener">aiub.edu ↗</a>`
            : "from aiub.edu";
        el.innerHTML = head("calendar", "Academic calendar", sub) + (cal ? PP.acadTimelineHTML(cal, group, now) : `<div class="pp-empty-note">Syncing the academic calendar…</div>`);
    }

    function renderMarksCard(dash) {
        const el = part(dash, "marks");
        const m = store.data?.marks;
        const stamp = m?.fetchedAt || 0;
        if (marksStamp === stamp && el.childElementCount) return;
        marksStamp = stamp;
        el.innerHTML = head("target", "Marks & final targets", m?.semester ? esc(PP.semLabel(m.semester)) : "") + `<div class="pp-marks-mount"></div>`;
        PP.renderMarks(el.querySelector(".pp-marks-mount"), m?.courses, { emptyText: m ? "Marks will appear once your teachers publish them." : "Syncing your marks…" });
    }

    function renderTrend(dash) {
        part(dash, "trend").innerHTML = head("chart", "GPA trend") + PP.gpaChart(store.data?.grades);
    }

    function renderCalc(dash) {
        if (calcStamp === store.syncedAt) return;
        calcStamp = store.syncedAt;
        const el = part(dash, "calc");
        el.innerHTML = head("calc", "CGPA calculator") + `<div class="pp-calc-mount"></div>`;
        PP.renderCalculator(el.querySelector(".pp-calc-mount"), store.data?.grades);
    }

    function renderCourses(dash) {
        const reg = store.data?.registration;
        const active = PP.activeCourses(reg);
        const dropped = (reg?.courses || []).length - active.length;
        const days = (c) => [...new Set(c.slots.map((s) => PP.DAYS[s.day]))].join(" & ");
        const body = active.length
            ? `<div class="pp-courses">${active
                  .map((c) => {
                      const link = (hash, label) => (c.href ? `<a href="${esc(c.href)}#${hash}">${label}</a>` : "");
                      return `<div class="pp-course">
                        <div class="pp-course-top"><span class="pp-code">${esc(c.code)}</span><span class="pp-sec">Sec ${esc(c.section)}</span></div>
                        <b>${esc(PP.titleCase(c.title))}</b>
                        <span class="pp-course-meta">${c.credits ? `${c.credits} credits · ` : ""}${esc(days(c))}${c.slots[0] ? ` · ${PP.fmtTime(c.slots[0].start)}` : ""}</span>
                        <div class="pp-course-links">${link("notesTab", "Notes")}${link("noticesTab", "Notice")}${link("tsfTab", "TSF")}</div>
                      </div>`;
                  })
                  .join("")}</div>`
            : `<div class="pp-empty-note">No registered courses found for this semester.</div>`;
        const meta = active.length ? `${active.length} course${active.length > 1 ? "s" : ""}${dropped ? ` · ${dropped} dropped` : ""}` : "";
        part(dash, "courses").innerHTML = head("book", "This semester", meta) + body;
    }

    function renderSyncState() {
        const note = document.querySelector("#pp-dash .pp-sync-note");
        const btn = document.querySelector("#pp-dash .pp-refresh");
        if (btn) btn.classList.toggle("is-busy", syncing);
        if (!note) return;
        note.classList.toggle("is-error", !syncing && !!store.syncError);
        note.textContent = syncing ? "Syncing…" : store.syncError ? store.syncError : store.syncedAt ? `Synced ${PP.timeAgo(store.syncedAt)}` : "";
    }

    function renderDashboard() {
        const dash = ensureDashboard();
        if (!dash) return;
        const now = new Date();
        dash.classList.toggle("is-empty", !store.data);
        if (!store.data) {
            const loadingHero = part(dash, "hero");
            loadingHero.classList.toggle("is-collapsed", heroCollapsed);
            loadingHero.innerHTML = `<div class="pp-hero-top"><div><div class="pp-eyebrow">AIUB Portal Plus</div><h2 class="pp-hello">Setting up your dashboard…</h2><div class="pp-sub">Reading your courses, routine and results. This takes a few seconds.</div></div><div class="pp-hero-actions"><span class="pp-sync-note"></span><button type="button" class="pp-btn pp-btn-ghost pp-refresh">${icon("refresh")}<span>Refresh</span></button></div></div>`;
            renderSyncState();
            return;
        }
        renderHero(dash, now);
        renderToday(dash, now);
        renderExams(dash, now);
        renderWeek(dash, now);
        renderAcad(dash, now);
        renderUpdates(dash);
        renderMarksCard(dash);
        renderTrend(dash);
        renderCalc(dash);
        renderCourses(dash);
        if (!tick) {
            tick = setInterval(() => {
                const d = document.getElementById("pp-dash");
                if (!d || !store.data) return;
                const t = new Date();
                renderToday(d, t);
                renderExams(d, t);
                renderSyncState();
            }, 30000);
        }
    }

    /* ---------- Grade report tools ---------- */

    function renderGradeTools() {
        if (document.getElementById("pp-grade-tools")) return;
        const grades = PP.parseGrades(document);
        const table = [...document.querySelectorAll("#main-content table")].find((t) => /Class ID/.test(t.rows[0]?.textContent || ""));
        if (!grades || !table) return;
        const box = document.createElement("section");
        box.id = "pp-grade-tools";
        box.className = "pp-dash pp-injected";
        box.innerHTML = `<div class="pp-grid pp-grid-2">
            <div class="pp-card">${head("chart", "GPA trend")}${PP.gpaChart(grades)}</div>
            <div class="pp-card">${head("calc", "CGPA calculator")}<div class="pp-calc-mount"></div></div>
        </div>`;
        const anchor = table.closest(".table-responsive") || table;
        anchor.parentNode.insertBefore(box, anchor);
        PP.renderCalculator(box.querySelector(".pp-calc-mount"), grades);
    }

    /* ---------- Login page ---------- */

    let loginWired = false;

    const LOGIN_ICON = {
        user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
        lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
        eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/>',
        shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
        cap: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/>',
        clock: ICON.clock,
        exam: ICON.exam,
        calc: ICON.calc,
        power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>'
    };
    const svg = (name, cls = "") =>
        `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LOGIN_ICON[name]}</svg>`;

    function decorateLogin(form, user, pass) {
        const card = form.closest(".login-form");
        if (card && card.parentElement && !document.querySelector(".pp-login-hero")) {
            const hero = document.createElement("aside");
            hero.className = "pp-login-hero pp-injected";
            hero.innerHTML = `
                <span class="pp-hero-badge"><i>${svg("cap")}</i>AIUB Portal Plus</span>
                <h1>Your semester,<br><span>at a glance.</span></h1>
                <p>Sign in to see today's classes, upcoming exams and your CGPA in one clean dashboard.</p>
                <ul class="pp-hero-list">
                    <li><i style="--c:#1d6ff2">${svg("clock")}</i><div><b>Today's classes</b><span>Live countdown to your next class</span></div></li>
                    <li><i style="--c:#d97706">${svg("exam")}</i><div><b>Exam countdown</b><span>Date, time and seat in one place</span></div></li>
                    <li><i style="--c:#7c3aed">${svg("calc")}</i><div><b>CGPA calculator</b><span>Same formula as the official AIUB calculator</span></div></li>
                    <li><i style="--c:#059669">${svg("power")}</i><div><b>Theme on / off</b><span>One power button in the popup turns the new look on or off</span></div></li>
                </ul>
                <div class="pp-hero-foot">Unofficial helper · your data stays on this device</div>`;
            card.parentElement.insertBefore(hero, card);
        }

        if (!form.parentElement.querySelector(".pp-login-head")) {
            const head = document.createElement("div");
            head.className = "pp-login-head pp-injected";
            head.innerHTML = `<h2>Welcome back 👋</h2><p>Sign in with your AIUB ID and password.</p>`;
            form.parentElement.insertBefore(head, form);
        }

        for (const [input, name] of [[user, "user"], [pass, "lock"]]) {
            const group = input.closest(".form-group");
            if (group && !group.querySelector(".pp-field-icon")) group.insertAdjacentHTML("afterbegin", svg(name, "pp-field-icon pp-injected"));
        }

        const passGroup = pass.closest(".form-group");
        if (passGroup && !passGroup.querySelector(".pp-eye")) {
            const eye = document.createElement("button");
            eye.type = "button";
            eye.className = "pp-eye pp-injected";
            eye.setAttribute("aria-label", "Show password");
            eye.innerHTML = svg("eye", "pp-eye-on") + svg("eyeOff", "pp-eye-off");
            eye.addEventListener("click", () => {
                const show = pass.type === "password";
                pass.type = show ? "text" : "password";
                eye.classList.toggle("is-on", show);
                eye.setAttribute("aria-label", show ? "Hide password" : "Show password");
                pass.focus();
            });
            pass.insertAdjacentElement("afterend", eye);
        }

        if (!form.querySelector(".pp-login-note")) {
            const note = document.createElement("div");
            note.className = "pp-login-note pp-injected";
            note.innerHTML = `${svg("shield")}<span>Portal Plus never stores your password</span>`;
            form.appendChild(note);
        }
    }

    function enhanceLogin() {
        const form = document.getElementById("loginForm");
        const user = document.getElementById("username");
        const pass = document.getElementById("password");
        if (!form || !user || !pass) return;
        root.classList.add("pp-login");
        const first = !loginWired;
        const captchaBox = document.getElementById("captcha");
        const captcha = document.getElementById("CaptchaInputText");
        const captchaShown = () => !!captchaBox && getComputedStyle(captchaBox).display !== "none";

        const focusNext = () => {
            if (!user.value.trim()) user.focus();
            else if (captchaShown() && captcha && !captcha.value.trim()) captcha.focus();
            else pass.focus();
        };

        const showRemembered = (id) => {
            form.querySelector(".pp-remembered")?.remove();
            if (!id || !settings.enabled) return;
            const chip = document.createElement("div");
            chip.className = "pp-remembered pp-injected";
            chip.innerHTML = `<span>Remembered ID</span><button type="button">Forget</button>`;
            chip.querySelector("button").addEventListener("click", () => {
                chrome.storage.local.remove("savedId");
                user.value = "";
                chip.remove();
                user.focus();
            });
            user.closest(".form-group").appendChild(chip);
        };

        chrome.storage.local.get({ savedId: "" }, ({ savedId }) => {
            if (settings.rememberId && savedId && !user.value) {
                user.value = savedId;
                user.dispatchEvent(new Event("input", { bubbles: true }));
                user.dispatchEvent(new Event("change", { bubbles: true }));
            }
            if (settings.rememberId && savedId && user.value === savedId) showRemembered(savedId);
            if (first) focusNext();
        });

        decorateLogin(form, user, pass);

        if (loginWired) return;
        loginWired = true;
        user.setAttribute("autocomplete", "username");
        pass.setAttribute("autocomplete", "current-password");

        user.addEventListener("change", () => {
            const id = user.value.trim();
            if (!settings.enabled || !settings.rememberId) return;
            if (id && id.length <= 40 && !/\s/.test(id)) chrome.storage.local.set({ savedId: id });
        });

        pass.addEventListener("keydown", (e) => {
            if (!settings.enabled || e.key !== "Enter") return;
            if (captchaShown() && captcha && !captcha.value.trim()) {
                e.preventDefault();
                captcha.focus();
            }
        });

        if (captchaBox) {
            new MutationObserver(() => {
                if (settings.enabled && captchaShown() && captcha && !captcha.value.trim() && document.activeElement !== captcha) captcha.focus();
            }).observe(captchaBox, { attributes: true, attributeFilter: ["style", "class"] });
        }
    }

    /* ---------- Course page marks tool ---------- */

    function renderCourseTool() {
        if (document.getElementById("pp-course-tool")) return;
        const parsed = PP.parseCourseMarks(document);
        const anchor = document.querySelector("#main-content .list-group");
        if (!parsed.course || !anchor) return;
        const box = document.createElement("section");
        box.id = "pp-course-tool";
        box.className = "pp-dash pp-injected";
        box.innerHTML = `<div class="pp-card">${head("target", "Marks & final targets", esc(PP.semLabel(parsed.semester)))}<div class="pp-marks-mount"></div></div>`;
        anchor.parentNode.insertBefore(box, anchor);
        PP.renderMarks(box.querySelector(".pp-marks-mount"), [parsed.course], { compact: true });
    }

    /* ---------- Lifecycle ---------- */

    function removeInjected() {
        document.querySelectorAll(".pp-injected").forEach((n) => n.remove());
        document.querySelectorAll(".pp-secret-cell.pp-revealed").forEach((n) => n.classList.remove("pp-revealed"));
        clearInterval(tick);
        tick = null;
        calcStamp = -1;
        marksStamp = -1;
        PP.closeRoomPop?.();
        PP.unwrapRooms?.();
    }

    function render() {
        applyClasses();
        if (!settings.enabled || !isLoggedIn()) {
            removeInjected();
            root.classList.remove("pp-login");
            const pw = document.getElementById("password");
            if (pw && pw.type === "text") pw.type = "password";
            decorateSecrets();
            if (settings.enabled) enhanceLogin();
            return;
        }
        root.classList.remove("pp-login");
        decorateSecrets();
        if (isHome) renderDashboard();
        if (isGradeBySemester) renderGradeTools();
        if (isCoursePage) renderCourseTool();
        PP.enhanceRooms?.();
        if (isOffered) PP.renderPlanner?.(settings);
        if (isCurriculum) PP.renderDegree?.(settings, store.data);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "sync") {
            for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue ?? PP.DEFAULT_SETTINGS[k];
            render();
        } else if (area === "local") {
            for (const k of ["data", "syncedAt", "syncError"]) if (k in changes) store[k] = changes[k].newValue ?? (k === "data" ? null : k === "syncedAt" ? 0 : "");
            for (const k of ["updates", "seenIds", "updatesCheckedAt"]) if (k in changes) store[k] = changes[k].newValue ?? (k === "updatesCheckedAt" ? 0 : []);
            if ("forceSync" in changes && changes.forceSync.newValue) sync();
            if ("bgSync" in changes) hydrateFromBg();
            if ("heroCollapsed" in changes) {
                heroCollapsed = !!changes.heroCollapsed.newValue;
                document.querySelector("#pp-dash .pp-hero")?.classList.toggle("is-collapsed", heroCollapsed);
            }
            if (settings.enabled && isHome && ("updates" in changes || "seenIds" in changes || "updatesCheckedAt" in changes)) {
                const d = document.getElementById("pp-dash");
                if (d && store.data) renderUpdates(d);
            }
            if (settings.enabled && isHome && ("data" in changes || "syncedAt" in changes)) renderDashboard();
            else renderSyncState();
        }
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg?.type !== "pp-sync") return;
        if (!isLoggedIn()) {
            sendResponse({ ok: false, error: "Sign in to the portal first" });
            return;
        }
        sync().then(() => sendResponse({ ok: true }));
        return true;
    });

    /* The background worker periodically fetches the portal pages as raw
       HTML (it has no DOM). If that copy is newer than our last live sync,
       parse it right away so the dashboard paints fresh instantly; the
       normal live sync then runs as usual and overwrites it. */
    async function hydrateFromBg() {
        try {
            const { bgSync } = await chrome.storage.local.get({ bgSync: null });
            if (!bgSync || !bgSync.pages || Date.now() - bgSync.at > 40 * 60 * 1000) return;
            if (store.data && bgSync.at <= store.syncedAt) return;
            const parse = (html) => new DOMParser().parseFromString(html, "text/html");
            const data = { ...(store.data || {}) };
            const P = bgSync.pages;
            if (P.grades) {
                const doc = parse(P.grades);
                data.profile = PP.parseProfile(doc) || data.profile;
                data.grades = PP.parseGrades(doc) || data.grades;
            }
            if (P.registration) {
                const r = PP.parseRegistration(parse(P.registration));
                if (r?.courses?.length) data.registration = r;
            }
            if (P.accounts) data.accounts = PP.parseAccounts(parse(P.accounts)) || data.accounts;
            if (P.exams) {
                const e = PP.parseExams(parse(P.exams));
                if (e?.length) data.exams = e;
            }
            if (P.home) data.homeSchedule = PP.parseHomeSchedule(parse(P.home)) || data.homeSchedule;
            if (P.calendar) data.acadCalendar = PP.parseAcadCalendar(parse(P.calendar)) || data.acadCalendar;
            // A live sync may have landed while we parsed; never let this
            // older background snapshot overwrite fresher data.
            const cur = (await chrome.storage.local.get({ syncedAt: 0 })).syncedAt;
            if (cur > bgSync.at) return;
            store.data = data;
            store.syncedAt = bgSync.at;
            await chrome.storage.local.set({ data, syncedAt: bgSync.at });
        } catch {}
    }

    (async () => {
        settings = await PP.getSettings();
        const local = await new Promise((resolve) =>
            chrome.storage.local.get({ data: null, syncedAt: 0, syncError: "", forceSync: false, updates: [], seenIds: [], updatesCheckedAt: 0, heroCollapsed: false }, resolve)
        );
        store = { data: local.data, syncedAt: local.syncedAt, syncError: local.syncError, updates: local.updates, seenIds: local.seenIds, updatesCheckedAt: local.updatesCheckedAt };
        heroCollapsed = !!local.heroCollapsed;
        await hydrateFromBg();
        render();
        try { chrome.storage.sync.remove(["dark", "darkAuto", "totalCredits"]); } catch {}
        if (!isLoggedIn()) {
            // On the login page: arm the login refresh, so the first
            // logged-in page after signing in syncs once (below).
            try { sessionStorage.removeItem("pp:loginSync"); } catch {}
            return;
        }
        await saveHomeSchedule();
        /* Fresh login -> refresh once. The flag lives in sessionStorage,
           so it fires exactly once per tab session after a login (the
           login page clears it) and never on later in-session navigation;
           a brand-new tab also counts as a fresh arrival and syncs once. */
        let freshLogin = false;
        try {
            freshLogin = !sessionStorage.getItem("pp:loginSync");
            if (freshLogin) sessionStorage.setItem("pp:loginSync", String(Date.now()));
        } catch {}
        if (local.forceSync || freshLogin || !store.data || Date.now() - store.syncedAt > STALE_MS) sync();
        // No calendar yet (e.g. right after installing): ask the
        // background to fetch everything now instead of waiting for
        // the 30-minute alarm. When it lands, the storage listener
        // hydrates and the dashboard re-renders on its own.
        if (!store.data?.acadCalendar) chrome.runtime.sendMessage({ type: "pp-check-now" }).catch(() => {});
    })();
})();
