(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const esc = PP.esc;
    const PORTAL_MATCH = "https://portal.aiub.edu/*";

    let settings = { ...PP.DEFAULT_SETTINGS };
    let store = { data: null, syncedAt: 0, syncError: "" };
    let currentTab = "overview";
    let routineDay = new Date().getDay();
    let calcStamp = -1;
    let marksStamp = -1;
    let toastTimer = null;
    let feed = { updates: [], seenIds: [] };

    const roomShort = (code) => {
        const r = PP.roomInfo(code);
        if (r.unknown) return "Room TBA";
        if (r.special) return r.code;
        const where = r.building === "D" ? `D-${r.wingKey}` : `Bldg ${r.building}`;
        return `${r.code} · ${where}, ${r.floor === 0 ? "ground" : `floor ${r.floor}`}`;
    };

    function updatesCard() {
        const seen = new Set(feed.seenIds);
        const list = (feed.updates || []).slice(0, 4);
        const unseen = (feed.updates || []).filter((u) => !seen.has(u.id)).length;
        if (!list.length) return `<div class="card"><div class="card-title">Notes &amp; notices</div><div class="s">Nothing new from your teachers yet.</div></div>`;
        return `<div class="card"><div class="card-title">Notes &amp; notices${unseen ? `<span class="pp-badge-new">${unseen} new</span>` : ""}</div>
            <ul class="pp-ups">${list
                .map((u) => {
                    const href = u.courseHref ? `https://portal.aiub.edu${u.courseHref}#${u.type === "note" ? "notesTab" : "noticesTab"}` : "https://portal.aiub.edu/";
                    const isNew = !seen.has(u.id);
                    return `<li class="pp-up ${isNew ? "is-new" : ""}"><span class="pp-up-ico is-${u.type}">${u.type === "note" ? "📄" : "📢"}</span><a class="pp-up-body" href="${esc(href)}" target="_blank" rel="noopener"><b>${esc(u.title)}</b><span>${esc(u.course || "")}${u.date ? ` · ${esc(u.date.split(" ")[0])}` : ""}</span></a>${isNew ? `<i class="pp-up-dot"></i>` : ""}</li>`;
                })
                .join("")}</ul></div>`;
    }

    function renderMarksTab(d) {
        const stamp = d.marks?.fetchedAt || 0;
        if (marksStamp === stamp && $("marks").childElementCount) return;
        marksStamp = stamp;
        $("marks").innerHTML = `<div class="card-title" style="margin:0 2px">Marks &amp; final targets<span>${esc(PP.semLabel(d.marks?.semester || ""))}</span></div><div id="marksMount"></div>`;
        PP.renderMarks($("marksMount"), d.marks?.courses, { emptyText: d.marks ? "Marks will appear once your teachers publish them." : "Open the portal once to sync your marks." });
    }

    const toast = (msg) => {
        const t = $("toast");
        t.textContent = msg;
        t.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
    };

    function applyTheme() {
        // The popup always uses the light theme.
        document.documentElement.dataset.theme = "light";
        document.documentElement.classList.toggle("hide-money", !!settings.hideMoney);
        const btn = $("powerBtn");
        if (btn) {
            const on = !!settings.enabled;
            btn.classList.toggle("is-on", on);
            btn.classList.toggle("is-off", !on);
            btn.setAttribute("aria-pressed", String(on));
            btn.title = on ? "Portal Plus theme: ON — click to turn off" : "Portal Plus theme: OFF — click to turn on";
        }
    }

    function showTab(name) {
        currentTab = name;
        const hasData = !!store.data;
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
        document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
        const target = !hasData && name !== "settings" ? $("empty") : $(name);
        target.hidden = false;
        target.classList.add("active");
    }

    const ring = (value) => {
        const pct = Number.isFinite(value) ? Math.max(0, Math.min(1, value / 4)) : 0;
        const C = 2 * Math.PI * 26;
        return `<svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="ring-track" cx="32" cy="32" r="26"/><circle class="ring-fill" cx="32" cy="32" r="26" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}"/></svg>`;
    };

    function nextHero(d, now) {
        const status = PP.dayStatus(d, now);
        const next = PP.nextClass(d, now);
        if (PP.isNoClassStatus(status)) {
            const exam = /exam/i.test(status);
            const after = next ? `Next class: ${esc(PP.titleCase(next.course.title))} · ${esc(PP.relDay(next.date, now))} ${PP.fmtTime(next.slot.start)}` : "No regular classes today";
            return `<div class="hero-next ${exam ? "is-warn" : "is-calm"}"><span class="label">Today</span><b>${esc(status)}</b><span>${after}</span></div>`;
        }
        if (!next) return `<div class="hero-next is-calm"><span class="label">Classes</span><b>No upcoming classes</b><span>Your routine will show here after registration.</span></div>`;
        const label = next.ongoing ? "Happening now" : `Next class · ${PP.relDay(next.date, now)}`;
        const when = next.ongoing ? `ends at ${PP.fmtTime(next.slot.end)}` : `in ${PP.fmtIn(next.startsIn)}`;
        return `<div class="hero-next"><span class="label">${esc(label)}</span><b>${esc(PP.titleCase(next.course.title))}</b><span>${PP.fmtTime(next.slot.start)} – ${PP.fmtTime(next.slot.end)} · Room ${esc(next.slot.room)} · ${when}</span></div>`;
    }

    function renderOverview(d, now) {
        const cgpa = PP.latestCgpa(d.grades);
        const base = PP.base(d.grades);
        const total = PP.DEGREE_CREDITS;
        const pct = Math.min(100, Math.round((base.ecr / total) * 100));
        const done = PP.completedSemesters(d.grades);
        const last = done[done.length - 1];
        const prev = done[done.length - 2];
        const diff = last && prev ? last.gpa - prev.gpa : 0;
        const exam = PP.upcomingExams(d.exams, now)[0];
        const bal = d.accounts?.balance;

        let examMini = `<div class="mini"><span class="k">Next exam</span><b>None</b><span class="s">Nothing scheduled</span></div>`;
        if (exam) {
            const date = PP.parseKey(exam.date);
            const n = PP.daysUntil(date, now);
            examMini = `<div class="mini ${n <= 1 ? "is-warn" : ""}"><span class="k">Next exam · ${n === 0 ? "Today" : n === 1 ? "Tomorrow" : `in ${n} days`}</span><b title="${esc(PP.titleCase(exam.title))}">${esc(PP.titleCase(exam.title))}</b><span class="s">${date.getDate()} ${PP.MONTHS[date.getMonth()]} · ${PP.fmtTime(exam.start)}</span></div>`;
        }
        const balMini =
            bal === undefined || bal === null
                ? `<div class="mini"><span class="k">Account</span><b>–</b><span class="s">Not synced</span></div>`
                : `<div class="mini ${bal > 0 ? "is-warn" : "is-good"}"><span class="k">Account balance</span><b class="money">${bal > 0 ? PP.fmtMoney(bal) : "No dues"}</b><span class="s">${bal > 0 ? "Payable" : "All clear"}</span></div>`;

        $("overview").innerHTML = `
            <div class="card stats">
                <div class="stat-main">${ring(cgpa)}<div class="stat-col"><span class="k">CGPA</span><span class="v">${PP.fmtGpa(cgpa)}</span><span class="s">${last ? `GPA ${PP.fmtGpa(last.gpa)} last sem${prev ? ` <span class="delta ${diff >= 0 ? "up" : "down"}">${diff >= 0 ? "▲" : "▼"}${Math.abs(diff).toFixed(2)}</span>` : ""}` : "No results yet"}</span></div></div>
                <div class="stat-col"><span class="k">Credits earned</span><span class="v">${base.ecr}<small> / ${total}</small></span><div class="bar"><i style="width:${pct}%"></i></div><span class="s">${pct}% complete</span></div>
            </div>
            ${nextHero(d, now)}
            <div class="card mini-row">${examMini}${balMini}</div>
            ${updatesCard()}
            <div class="card"><div class="card-title">GPA trend</div>${PP.gpaChart(d.grades)}</div>`;
    }

    function renderRoutine(d, now) {
        const reg = d.registration;
        const today = now.getDay();
        const offset = (routineDay - today + 7) % 7;
        const date = PP.addDays(now, offset);
        const status = PP.dayStatus(d, date);
        const slots = PP.slotsForDay(reg, routineDay);
        const mins = now.getHours() * 60 + now.getMinutes();

        const days = PP.DAYS.map(
            (name, i) => `<button class="day ${i === routineDay ? "active" : ""} ${i === today ? "today" : ""} ${PP.slotsForDay(reg, i).length ? "has" : ""}" data-day="${i}">${name}</button>`
        ).join("");

        const off = PP.isNoClassStatus(status);
        const live = offset === 0 && !off;
        const exams = PP.examsOn(d.exams, date);
        let body = "";
        if (off || exams.length) {
            const lines = exams.map((e) => `<span class="notice-line">📝 ${esc(PP.titleCase(e.title))} · ${PP.fmtTime(e.start)}</span>`).join("");
            body += `<div class="notice ${/exam/i.test(status) || exams.length ? "is-warn" : ""}"><b>${esc(status || "Exam day")}</b>${lines || (off ? "No regular classes on this day." : "")}</div>`;
        }
        if (!slots.length) {
            if (!off) body += `<div class="notice"><b>No classes</b>${esc(PP.DAY_NAMES[routineDay])} is free 🎉</div>`;
        } else {
            body += `${off ? `<div class="card-title" style="margin:4px 2px 0">Regular routine</div>` : ""}<ul class="list ${off ? "is-muted" : ""}">${slots
                .map(({ course, slot }) => {
                    const state = !live ? "next" : slot.end <= mins ? "done" : slot.start <= mins ? "now" : "next";
                    const chip = !live ? `Sec ${esc(course.section)}` : state === "done" ? "Done" : state === "now" ? "Now" : `In ${PP.fmtIn(slot.start - mins)}`;
                    return `<li class="item is-${state}"><div class="item-time">${PP.fmtTime(slot.start)}<small>${PP.fmtTime(slot.end)}</small></div><div class="item-body"><b title="${esc(PP.titleCase(course.title))}">${esc(PP.titleCase(course.title))}</b><span>${esc(roomShort(slot.room))} · ${esc(slot.type)}</span></div><span class="chip ${live && state !== "done" ? "is-" + state : ""}">${chip}</span></li>`;
                })
                .join("")}</ul>`;
        }

        $("routine").innerHTML = `
            <div class="days">${days}</div>
            <div class="card-title" style="margin:2px 2px 0">${esc(PP.DAY_NAMES[routineDay])} · ${offset === 0 ? "Today" : `${date.getDate()} ${PP.MONTHS[date.getMonth()]}`}<span>${esc(PP.semLabel(reg?.semester || ""))}</span></div>
            ${body}
            <div class="row-actions">
                <button class="pp-btn pp-btn-ghost" id="icsBtn">Add to calendar (.ics)</button>
            </div>`;
    }

    function renderExams(d, now) {
        const all = [...(d.exams || [])].sort((a, b) => PP.examStart(a) - PP.examStart(b));
        const upcoming = new Set(PP.upcomingExams(all, now));
        $("exams").innerHTML = all.length
            ? `<div class="card-title" style="margin:0 2px">Exam routine<a href="https://portal.aiub.edu/Student/ExamRoutineSchedule" target="_blank" rel="noopener">Open in portal ↗</a></div>
               <ul class="list">${all
                   .map((e) => {
                       const date = PP.parseKey(e.date);
                       const n = PP.daysUntil(date, now);
                       const up = upcoming.has(e);
                       const when = !up ? "Done" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
                       const place = PP.examPlace(e);
                       return `<li class="item exam ${up ? "" : "is-done"}"><div class="date-box"><b>${date.getDate()}</b><span>${PP.MONTHS[date.getMonth()]}</span></div><div class="item-body"><b title="${esc(PP.titleCase(e.title))}">${esc(PP.titleCase(e.title))}</b><span>${PP.fmtTime(e.start)} – ${PP.fmtTime(e.end)}${place ? " · " + esc(place) : ""}</span></div><span class="chip ${up && n <= 1 ? "is-now" : up ? "is-next" : ""}">${when}</span></li>`;
                   })
                   .join("")}</ul>`
            : `<div class="notice"><b>No exams scheduled</b>Your exam routine will appear here once it's published.</div>`;
    }

    function renderCgpa(d) {
        if (calcStamp === store.syncedAt && $("cgpa").childElementCount) return;
        calcStamp = store.syncedAt;
        const sems = PP.completedSemesters(d.grades);
        const rows = sems
            .map((s) => `<li class="item" style="grid-template-columns:1fr auto auto"><div class="item-body"><b>${esc(PP.semLabel(s.name))}</b><span>${s.ecr} credits</span></div><span class="chip is-next">GPA ${PP.fmtGpa(s.gpa)}</span><span class="chip">CGPA ${PP.fmtGpa(s.cgpa)}</span></li>`)
            .reverse()
            .join("");
        $("cgpa").innerHTML = `
            <div class="card"><div class="card-title">What-if calculator</div><div id="calcMount"></div></div>
            ${rows ? `<div class="card-title" style="margin:2px 2px 0">Semester history</div><ul class="list">${rows}</ul>` : ""}`;
        PP.renderCalculator($("calcMount"), d.grades);
    }

    function renderSettings() {
        document.querySelectorAll("[data-setting]").forEach((el) => {
            const v = settings[el.dataset.setting];
            if (el.type === "checkbox") el.checked = !!v;
            else if (document.activeElement !== el) el.value = v;
        });
        $("syncedLabel").textContent = store.syncError ? store.syncError : store.syncedAt ? `${PP.timeAgo(store.syncedAt)}` : "Never";
    }

    function render() {
        applyTheme();
        const d = store.data;
        const now = new Date();
        document.body.classList.toggle("no-data", !d);
        if (d?.profile) {
            const name = PP.titleCase(d.profile.name || "");
            $("who").textContent = [name, d.profile.id].filter(Boolean).join(" · ");
        } else {
            $("who").textContent = "AIUB student portal";
        }
        $("emptyMsg").textContent = store.syncError || "";
        if (d) {
            renderOverview(d, now);
            renderRoutine(d, now);
            renderExams(d, now);
            renderMarksTab(d);
            renderCgpa(d);
        }
        renderSettings();
        showTab(currentTab);
    }

    async function syncNow() {
        const btn = $("syncBtn");
        btn.classList.add("is-busy");
        try {
            const tabs = await chrome.tabs.query({ url: PORTAL_MATCH });
            if (tabs.length) {
                // Try every open portal tab — the first one may be a
                // logged-out tab while another is signed in.
                let res = null;
                for (const t of tabs) {
                    res = await chrome.tabs.sendMessage(t.id, { type: "pp-sync" }).catch(() => null);
                    if (res) break;
                }
                if (!res) toast("Reload the portal tab, then try again");
                else if (!res.ok) toast(res.error || "Sync failed");
                else {
                    const s = await PP.getData();
                    toast(s.syncError ? s.syncError : "Synced just now");
                }
            } else {
                await chrome.storage.local.set({ forceSync: true });
                await chrome.tabs.create({ url: PP.PORTAL });
            }
        } finally {
            btn.classList.remove("is-busy");
        }
    }

    function downloadIcs() {
        const ics = PP.buildIcs(store.data?.registration);
        const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "aiub-class-routine.ics";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        toast("Calendar file downloaded");
    }

    document.querySelector(".tabs").addEventListener("click", (e) => {
        const tab = e.target.closest(".tab");
        if (tab) showTab(tab.dataset.tab);
    });

    $("routine").addEventListener("click", (e) => {
        const day = e.target.closest(".day");
        if (day) {
            routineDay = Number(day.dataset.day);
            renderRoutine(store.data, new Date());
        }
        if (e.target.closest("#icsBtn")) downloadIcs();
    });

    $("powerBtn").addEventListener("click", async () => {
        const on = !settings.enabled;
        await PP.setSettings({ enabled: on });
        toast(on ? "Portal Plus theme ON" : "Portal Plus theme OFF — original portal look");
    });
    $("syncBtn").addEventListener("click", syncNow);
    $("syncNow").addEventListener("click", syncNow);
    $("openPortal").addEventListener("click", async () => {
        await chrome.storage.local.set({ forceSync: true });
        await chrome.tabs.create({ url: PP.PORTAL });
    });
    $("clearData").addEventListener("click", async () => {
        await chrome.storage.local.clear();
        toast("Saved data cleared");
    });

    // Auto login needs no saved password: make sure none is ever kept in
    // storage, so Portal Plus truly never stores it.
    chrome.storage.local.remove("savedPass");

    document.querySelectorAll("[data-setting]").forEach((el) => {
        el.addEventListener("change", () => {
            const key = el.dataset.setting;
            const value = el.type === "checkbox" ? el.checked : Number(el.value);
            if (key === "rememberId" && !value) chrome.storage.local.remove("savedId");
            PP.setSettings({ [key]: value });
        });
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "sync") for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue ?? PP.DEFAULT_SETTINGS[k];
        if (area === "local") for (const k of ["data", "syncedAt", "syncError"]) if (k in changes) store[k] = changes[k].newValue ?? (k === "data" ? null : k === "syncedAt" ? 0 : "");
        if (area === "local") for (const k of ["updates", "seenIds"]) if (k in changes) feed[k] = changes[k].newValue || [];
        render();
    });

    (async () => {
        settings = await PP.getSettings();
        store = await PP.getData();
        feed = await chrome.storage.local.get({ updates: [], seenIds: [] });
        // Version + theme state, so "which build is running, and is the
        // Portal Plus theme on?" is always answerable from the header.
        const verEl = document.getElementById("verLine");
        if (verEl) verEl.textContent = `Portal Plus v${chrome.runtime.getManifest().version} · theme ${settings.enabled ? "on" : "off"}`;
        // Remove unused setting keys so storage stays tidy.
        try { chrome.storage.sync.remove(["dark", "darkAuto", "totalCredits"]); chrome.storage.local.remove("ppDiag"); } catch {}
        render();
        setTimeout(() => PP.markUpdatesSeen(), 2500);
        setInterval(() => store.data && currentTab === "overview" && renderOverview(store.data, new Date()), 30000);
    })();
})();
