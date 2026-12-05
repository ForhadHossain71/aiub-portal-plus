importScripts("shared/core.js", "shared/updates.js");

const PORTAL = "https://portal.aiub.edu";
const ALARM = "pp-check-updates";

const ensureAlarm = () => chrome.alarms.create(ALARM, { periodInMinutes: 30, delayInMinutes: 1 });
chrome.runtime.onInstalled.addListener(() => { ensureAlarm(); fullSyncFromBackground().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { ensureAlarm(); fullSyncFromBackground().catch(() => {}); });

async function refreshBadge() {
    const { updates, seenIds } = await chrome.storage.local.get({ updates: [], seenIds: [] });
    const n = PP.unseenCount(updates, seenIds);
    await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    await chrome.action.setBadgeText({ text: n ? String(Math.min(n, 99)) : "" });
}

async function notify(fresh) {
    const settings = await PP.getSettings();
    if (!settings.enabled || settings.notifyUpdates === false || !fresh.length) return;
    const targets = (await chrome.storage.session.get({ notifTargets: {} })).notifTargets;
    const show = fresh.slice(0, 3);
    for (const u of show) {
        const id = `pp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        targets[id] = u.courseHref ? PORTAL + u.courseHref + (u.type === "note" ? "#notesTab" : "#noticesTab") : PORTAL;
        chrome.notifications.create(id, {
            type: "basic",
            iconUrl: chrome.runtime.getURL("icons/icon128.png"),
            title: `${u.type === "note" ? "New note" : "New notice"} · ${u.course || "AIUB"}`,
            message: u.title || "Open the portal to see it.",
            priority: 1
        });
    }
    if (fresh.length > show.length) {
        chrome.notifications.create(`pp-more-${Date.now()}`, {
            type: "basic",
            iconUrl: chrome.runtime.getURL("icons/icon128.png"),
            title: "AIUB Portal Plus",
            message: `${fresh.length - show.length} more new notes or notices`,
            priority: 0
        });
    }
    await chrome.storage.session.set({ notifTargets: targets });
}

async function handleFound(items) {
    const fresh = await PP.mergeUpdates(items);
    await notify(fresh);
    await refreshBadge();
    return fresh.length;
}

async function checkFromBackground() {
    const settings = await PP.getSettings();
    if (!settings.enabled) return;
    const { data } = await chrome.storage.local.get({ data: null });
    const courses = PP.activeCourses(data?.registration).filter((c) => c.href);
    if (!courses.length) return;
    const all = [];
    let scanned = false;
    for (const c of courses) {
        const url = PORTAL + c.href.split("#")[0];
        const res = await fetch(url, { credentials: "include" }).catch(() => null);
        if (!res || !res.ok) continue; // skip a broken course page, keep scanning the rest
        const html = await res.text();
        if (!html.includes("/Login/Logout")) continue;
        scanned = true;
        for (const u of PP.parseSectionUpdatesHtml(html)) all.push({ ...u, code: c.code, course: PP.titleCase(c.title), courseHref: c.href.split("#")[0] });
    }
    if (!scanned) return;
    await handleFound(all);
}

/* Full sync: fetch the main portal pages as raw HTML and stash them.
   The service worker has no DOM, so parsing happens later in the content
   script (hydrateFromBg), which makes the dashboard paint fresh data
   instantly instead of waiting for a page-by-page live sync. */
async function fetchText(url) {
    const res = await fetch(url, { credentials: "include" }).catch(() => null);
    if (!res || !res.ok) return null;
    const html = await res.text();
    return html.includes("/Login/Logout") ? html : null;
}

const hrefIn = (html, re) => {
    const m = new RegExp(`href="(${re.source})[^"]*"`, "i").exec(html);
    return m ? m[1].replace(/&amp;/g, "&") : null;
};

async function fullSyncFromBackground() {
    const settings = await PP.getSettings();
    if (!settings.enabled) return;
    const home = await fetchText(PORTAL + "/");
    if (!home) return;
    const pages = { home };
    const jobs = [
        ["grades", hrefIn(home, /\/Student\/GradeReport\/BySemester/i)],
        ["registration", hrefIn(home, /\/Student\/Registration\?/i)],
        ["accounts", hrefIn(home, /\/Student\/Accounts/i)],
        ["exams", "/Student/ExamRoutineSchedule"]
    ];
    for (const [key, url] of jobs) {
        if (!url) continue;
        const html = await fetchText(url.startsWith("http") ? url : PORTAL + url);
        if (html) pages[key] = html;
    }
    // The academic calendar is a public page on www.aiub.edu (no login
    // marker in it), so it is fetched separately and parsed by the
    // content script during hydration, like the portal pages above.
    try {
        const calRes = await fetch("https://www.aiub.edu/academic-calendar");
        if (calRes && calRes.ok) {
            const calHtml = await calRes.text();
            if (/academic calendar/i.test(calHtml) && /events|activities/i.test(calHtml)) pages.calendar = calHtml;
        }
    } catch {}
    if (Object.keys(pages).length > 1) {
        // bgSync is the biggest storage.local consumer (raw HTML of up to
        // 6 pages). If the write hits the quota, retry once without the
        // (large, public) calendar page instead of losing the whole sync.
        try {
            await chrome.storage.local.set({ bgSync: { at: Date.now(), pages } });
        } catch {
            try {
                const { calendar, ...rest } = pages;
                if (Object.keys(rest).length > 1) await chrome.storage.local.set({ bgSync: { at: Date.now(), pages: rest } });
            } catch {}
        }
    }
}

chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) {
        checkFromBackground().catch(() => {});
        fullSyncFromBackground().catch(() => {});
    }
});

chrome.notifications.onClicked.addListener(async (id) => {
    const { notifTargets } = await chrome.storage.session.get({ notifTargets: {} });
    chrome.tabs.create({ url: notifTargets[id] || PORTAL + "/" });
    chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "pp-updates-found" && Array.isArray(msg.items)) {
        handleFound(msg.items).then((n) => sendResponse({ ok: true, fresh: n }));
        return true;
    }
    if (msg?.type === "pp-check-now") {
        Promise.allSettled([checkFromBackground(), fullSyncFromBackground()]).then(() => sendResponse({ ok: true }));
        return true;
    }
});

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && ("updates" in changes || "seenIds" in changes)) refreshBadge();
});
