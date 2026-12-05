(() => {
    "use strict";
    const PP = (globalThis.PP = globalThis.PP || {});

    PP.GRADE_POINTS = { "A+": 4, A: 3.75, "B+": 3.5, B: 3.25, "C+": 3, C: 2.75, "D+": 2.5, D: 2.25, F: 0 };
    PP.GRADES = Object.keys(PP.GRADE_POINTS);
    PP.DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    PP.DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    PP.MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    PP.PORTAL = "https://portal.aiub.edu/";
    PP.DEFAULT_SETTINGS = {
        enabled: true,
        hideTeamsPassword: true,
        hideMoney: false,
        rememberId: true,
        autoLogin: false,
        notifyUpdates: true
    };
    // Credits needed to graduate, used for the "credits earned" bar. The
    // curriculum page computes the exact figure from your own programme.
    PP.DEGREE_CREDITS = 148;

    PP.getSettings = () => new Promise((resolve) => chrome.storage.sync.get(PP.DEFAULT_SETTINGS, resolve));
    PP.setSettings = (patch) => new Promise((resolve) => chrome.storage.sync.set(patch, resolve));
    PP.getData = () => new Promise((resolve) => chrome.storage.local.get({ data: null, syncedAt: 0, syncError: "" }, resolve));

    PP.esc = (value) =>
        String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    PP.fmtGpa = (n) => (Number.isFinite(n) ? n.toFixed(2) : "–");
    PP.fmtMoney = (n) => "৳" + Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

    const SMALL_WORDS = new Set(["and", "of", "to", "the", "in", "for", "on", "with", "a", "an", "or"]);
    PP.titleCase = (s) => {
        let first = true;
        return String(s || "")
            .replace(/\s+/g, " ")
            .trim()
            .replace(/\[[^\]]*\]|[A-Za-z][A-Za-z']*/g, (tok) => {
                if (tok[0] === "[") {
                    first = false;
                    return tok.toUpperCase();
                }
                const w = tok.toLowerCase();
                const out = !first && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1);
                first = false;
                return out;
            });
    };

    const HONORIFIC = /^(md\.?|mohammad|mohammed|muhammad|mohd\.?|mst\.?|most\.?|mr\.?|mrs\.?|ms\.?|sk\.?|sheikh|syed)$/i;
    PP.firstName = (full) => {
        const parts = String(full || "").trim().split(/\s+/).filter((p) => !HONORIFIC.test(p));
        return PP.titleCase(parts[0] || "");
    };

    PP.semLabel = (raw) => {
        const m = /(\d{4})-(\d{4}),\s*([A-Za-z]+)/.exec(raw || "");
        return m ? `${m[3]} ${m[1]}-${m[2].slice(2)}` : raw || "";
    };
    PP.semShort = (raw) => {
        const m = /(\d{4})-(\d{4}),\s*([A-Za-z]+)/.exec(raw || "");
        if (!m) return raw || "";
        const season = m[3].toLowerCase();
        const year = season === "fall" ? m[1] : m[2];
        const name = { fall: "Fall", spring: "Spr", summer: "Sum" }[season] || m[3].slice(0, 4);
        return `${name} '${year.slice(2)}`;
    };

    PP.toMinutes = (h, m, ampm) => {
        h = Number(h);
        m = Number(m);
        if (ampm) {
            const pm = ampm.toUpperCase() === "PM";
            if (pm && h < 12) h += 12;
            if (!pm && h === 12) h = 0;
        } else if (h < 8) {
            h += 12;
        }
        return h * 60 + m;
    };

    PP.fmtTime = (min) => {
        const h = Math.floor(min / 60);
        const m = min % 60;
        return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
    };

    PP.fmtIn = (mins) => {
        if (mins < 1) return "now";
        if (mins < 60) return `${mins} min`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
        const d = Math.round(h / 24);
        return `${d} day${d > 1 ? "s" : ""}`;
    };

    PP.dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    PP.parseKey = (key) => {
        const [y, m, d] = key.split("-").map(Number);
        return new Date(y, m - 1, d);
    };
    PP.addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
    PP.fmtDate = (d) => `${PP.DAYS[d.getDay()]}, ${d.getDate()} ${PP.MONTHS[d.getMonth()]}`;

    PP.timeAgo = (ts, now = Date.now()) => {
        const mins = Math.round((now - ts) / 60000);
        if (mins < 1) return "just now";
        if (mins < 60) return `${mins} min ago`;
        const h = Math.round(mins / 60);
        if (h < 24) return `${h}h ago`;
        const d = Math.round(h / 24);
        return `${d} day${d > 1 ? "s" : ""} ago`;
    };

    /* ---------- Grades ---------- */

    PP.completedSemesters = (grades) => (grades?.semesters || []).filter((s) => s.ecr > 0);

    PP.base = (grades) => {
        let tgp = 0;
        let ecr = 0;
        for (const s of PP.completedSemesters(grades)) {
            tgp += s.tgp;
            ecr += s.ecr;
        }
        return { tgp, ecr, cgpa: ecr ? tgp / ecr : NaN };
    };

    PP.latestCgpa = (grades) => {
        const done = PP.completedSemesters(grades);
        const last = done[done.length - 1];
        return last && last.cgpa > 0 ? last.cgpa : PP.base(grades).cgpa;
    };

    PP.pendingCourses = (grades) => {
        const sems = grades?.semesters || [];
        const last = sems[sems.length - 1];
        if (!last || last.ecr > 0) return [];
        return last.courses.filter((c) => c.counted && c.credits > 0 && !(c.fg in PP.GRADE_POINTS) && c.fg !== "W");
    };

    /* Same grading tables and formula as the official calculator at aiub.edu/cgpa-calculator */
    PP.GRADING = {
        V3: {
            label: "Version 3 (Spring 2016-17 onwards)",
            scale: [
                { min: 90, max: 100, grade: "A+", points: 4.0 },
                { min: 85, max: 89.99, grade: "A", points: 3.75 },
                { min: 80, max: 84.99, grade: "B+", points: 3.5 },
                { min: 75, max: 79.99, grade: "B", points: 3.25 },
                { min: 70, max: 74.99, grade: "C+", points: 3.0 },
                { min: 65, max: 69.99, grade: "C", points: 2.75 },
                { min: 60, max: 64.99, grade: "D+", points: 2.5 },
                { min: 50, max: 59.99, grade: "D", points: 2.25 },
                { min: 0, max: 49.99, grade: "F", points: 0 }
            ]
        },
        V2: {
            label: "Version 2 (up to Fall 2016-17)",
            scale: [
                { min: 94, max: 100, grade: "A+", points: 4.0 },
                { min: 90, max: 93.99, grade: "A", points: 3.75 },
                { min: 86, max: 89.99, grade: "A-", points: 3.5 },
                { min: 82, max: 85.99, grade: "B+", points: 3.25 },
                { min: 78, max: 81.99, grade: "B", points: 3.0 },
                { min: 74, max: 77.99, grade: "B-", points: 2.75 },
                { min: 70, max: 73.99, grade: "C+", points: 2.5 },
                { min: 66, max: 69.99, grade: "C", points: 2.25 },
                { min: 62, max: 65.99, grade: "C-", points: 2.0 },
                { min: 58, max: 61.99, grade: "D+", points: 1.75 },
                { min: 54, max: 57.99, grade: "D", points: 1.5 },
                { min: 50, max: 53.99, grade: "D-", points: 1.0 },
                { min: 0, max: 49.99, grade: "F", points: 0 }
            ]
        }
    };

    PP.round2 = (n) => Math.round(n * 100) / 100;
    PP.fmt2 = (n) => (Number.isFinite(n) ? PP.round2(n).toFixed(2) : "–");

    PP.pointsFor = (grade, sys = "V3") => {
        const g = PP.GRADING[sys].scale.find((x) => x.grade === grade);
        return g ? g.points : null;
    };

    PP.gradeFromMarks = (marks, sys = "V3") => {
        if (marks === "" || marks === null || marks === undefined) return null;
        // Same floor rule as the official calculator ("85 - < 90" is A), but
        // rounded to 6 decimals first so float noise like 49.99999999999999
        // (mid 23.6 + final 67.6 at 40/60 = exactly 50) can't drop a grade.
        const n = Math.floor(Math.round(parseFloat(marks) * 1e6) / 1e6);
        if (Number.isNaN(n)) return null;
        const scale = PP.GRADING[sys].scale;
        return scale.find((g) => n >= g.min && n <= g.max) || scale[scale.length - 1];
    };

    PP.totalMarks = (mid, final, midWeight = 40) => {
        if (mid === "" || final === "" || mid == null || final == null) return null;
        const mw = Number.isFinite(Number(midWeight)) ? Number(midWeight) : 40;
        return (Number(mid) || 0) * (mw / 100) + (Number(final) || 0) * ((100 - mw) / 100);
    };

    PP.calcAiub = ({ currentCgpa, completedCredits, courses }) => {
        let semCredits = 0;
        let semPoints = 0;
        for (const c of courses) {
            const cr = parseFloat(c.credits) || 0;
            if (cr > 0 && c.grade && Number.isFinite(c.points)) {
                semCredits += cr;
                semPoints += c.points * cr;
            }
        }
        const gpa = semCredits ? semPoints / semCredits : 0;
        const cur = parseFloat(currentCgpa) || 0;
        const done = parseFloat(completedCredits) || 0;
        const hasPrev = cur > 0 && done > 0;
        const cgpa = hasPrev ? (cur * done + gpa * semCredits) / (done + semCredits) : gpa;
        return { gpa, cgpa, semCredits, totalCredits: (hasPrev ? done : 0) + semCredits, hasPrev };
    };

    PP.required = (currentCgpa, completedCredits, semCredits, target) =>
        semCredits > 0 ? (target * (completedCredits + semCredits) - currentCgpa * completedCredits) / semCredits : NaN;

    PP.gradeFor = (gpa, sys = "V3") => {
        if (!Number.isFinite(gpa) || gpa > 4 + 1e-9) return null;
        const asc = [...PP.GRADING[sys].scale].sort((a, b) => a.points - b.points);
        return (asc.find((g) => g.points >= gpa - 1e-9) || asc[asc.length - 1]).grade;
    };

    /* ---------- Schedule ---------- */

    PP.activeCourses = (reg) => (reg?.courses || []).filter((c) => !c.dropped);

    PP.slotsForDay = (reg, day) =>
        PP.activeCourses(reg)
            .flatMap((course) => course.slots.filter((s) => s.day === day).map((slot) => ({ course, slot })))
            .sort((a, b) => a.slot.start - b.slot.start);

    PP.dayStatus = (data, date) => {
        const status = data?.homeSchedule?.days?.[PP.dateKey(date)];
        return typeof status === "string" ? status : "";
    };

    PP.isNoClassStatus = (status) => /no class|exam|holiday|closed|vacation|off day/i.test(status || "");

    PP.nextClass = (data, now = new Date()) => {
        const mins = now.getHours() * 60 + now.getMinutes();
        for (let off = 0; off < 8; off++) {
            const date = PP.addDays(now, off);
            if (PP.isNoClassStatus(PP.dayStatus(data, date))) continue;
            const list = PP.slotsForDay(data?.registration, date.getDay()).filter((x) => off > 0 || x.slot.end > mins);
            if (list.length) {
                const x = list[0];
                return {
                    ...x,
                    date,
                    dayOffset: off,
                    startsIn: off * 1440 + x.slot.start - mins,
                    ongoing: off === 0 && x.slot.start <= mins
                };
            }
        }
        return null;
    };

    PP.examStart = (e) => {
        const d = PP.parseKey(e.date);
        d.setMinutes(e.start || 0);
        return d;
    };

    PP.upcomingExams = (exams, now = new Date()) =>
        (exams || [])
            .filter((e) => {
                const end = PP.parseKey(e.date);
                end.setMinutes(e.end || 24 * 60);
                return end >= now;
            })
            .sort((a, b) => PP.examStart(a) - PP.examStart(b));

    PP.examPlace = (e) => {
        const parts = [
            ["Room", e.room],
            ["Col", e.column],
            ["Seat", e.seat]
        ];
        const known = parts.filter(([, v]) => v && !/^tba$/i.test(v)).map(([k, v]) => `${k} ${v}`);
        if (known.length) return known.join(" · ");
        return parts.some(([, v]) => v) ? "Room & seat TBA" : "";
    };

    PP.examsOn = (exams, date) => (exams || []).filter((e) => e.date === PP.dateKey(date)).sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9));

    PP.daysUntil = (date, now = new Date()) => {
        const a = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        return Math.round((b - a) / 86400000);
    };

    PP.relDay = (date, now = new Date()) => {
        const n = PP.daysUntil(date, now);
        if (n === 0) return "Today";
        if (n === 1) return "Tomorrow";
        if (n > 1 && n < 7) return PP.DAY_NAMES[date.getDay()];
        return `${date.getDate()} ${PP.MONTHS[date.getMonth()]}`;
    };

    /* ---------- Calendar export ---------- */

    PP.buildIcs = (reg, now = new Date(), weeks = 16) => {
        const pad = (n) => String(n).padStart(2, "0");
        const stamp = (d, min) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(Math.floor(min / 60))}${pad(min % 60)}00`;
        const clean = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
        const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AIUB Portal Plus//EN", "CALSCALE:GREGORIAN"];
        let i = 0;
        for (const course of PP.activeCourses(reg)) {
            for (const slot of course.slots) {
                const first = PP.addDays(now, (slot.day - now.getDay() + 7) % 7);
                lines.push(
                    "BEGIN:VEVENT",
                    `UID:pp-${Date.now()}-${i++}@aiub-portal-plus`,
                    `DTSTAMP:${stamp(now, now.getHours() * 60 + now.getMinutes())}`,
                    `DTSTART:${stamp(first, slot.start)}`,
                    `DTEND:${stamp(first, slot.end)}`,
                    `RRULE:FREQ=WEEKLY;COUNT=${weeks}`,
                    `SUMMARY:${clean(PP.titleCase(course.title))} [${clean(course.section)}]`,
                    `LOCATION:${clean("Room " + slot.room)}`,
                    `DESCRIPTION:${clean(slot.type + " class")}`,
                    "END:VEVENT"
                );
            }
        }
        lines.push("END:VCALENDAR");
        return lines.join("\r\n");
    };

    /* ---------- Semesters ---------- */

    PP.nextSemester = (raw) => {
        const m = /(\d{4})-(\d{4}),\s*([A-Za-z]+)/.exec(raw || "");
        if (!m) return "";
        const [a, b, s] = [Number(m[1]), Number(m[2]), m[3].toLowerCase()];
        if (s === "fall") return `${a}-${b}, Spring`;
        if (s === "spring") return `${a}-${b}, Summer`;
        return `${a + 1}-${b + 1}, Fall`;
    };

    /* ---------- Rooms ---------- */

    const WING = { N: "North", S: "South", E: "East", W: "West" };
    PP.ROOM_RE = /\b(?:D[NSEW]\d{4}|\d{4})\b/;

    PP.roomInfo = (raw) => {
        const code = String(raw || "").trim().toUpperCase();
        const floorName = (f) => (f === 0 ? "Ground floor" : `Floor ${f}`);
        let m = /^D([NSEW])(\d{2})(\d{2})$/.exec(code);
        if (m) {
            const floor = Number(m[2]);
            return { code, building: "D", buildingLabel: "D Building", wing: WING[m[1]], wingKey: m[1], floor, room: m[3], label: `D Building · ${WING[m[1]]} wing · ${floorName(floor)} · Room ${m[3]}` };
        }
        m = /^(\d)(\d)(\d{2})$/.exec(code);
        if (m) {
            const floor = Number(m[2]);
            return { code, building: m[1], buildingLabel: `Building ${m[1]}`, wing: "", wingKey: "", floor, room: m[3], label: `Building ${m[1]} · ${floorName(floor)} · Room ${m[3]}` };
        }
        if (!code || code === "TBA") return { code: code || "TBA", unknown: true, label: "Room not announced yet" };
        return { code, special: true, label: PP.titleCase(code) };
    };

    PP.roomCard = (raw) => {
        const r = PP.roomInfo(raw);
        if (r.unknown || r.special) {
            return `<div class="pp-room"><div class="pp-room-head"><b>${PP.esc(r.code)}</b><span>${PP.esc(r.label)}</span></div><div class="pp-room-note">${r.unknown ? "Check the portal again closer to the class or exam." : "Ask at the department office for directions."}</div></div>`;
        }
        const top = Math.min(14, Math.max(r.floor + 1, r.building === "D" ? 10 : 6));
        const floors = Array.from({ length: top + 1 }, (_, i) => top - i)
            .map((f) => `<div class="pp-floor ${f === r.floor ? "is-here" : ""}"><span>${f === 0 ? "G" : f}</span>${f === r.floor ? `<b>Room ${PP.esc(r.room)}</b>` : ""}</div>`)
            .join("");
        const compass = r.wingKey
            ? `<div class="pp-compass" aria-label="${PP.esc(r.wing)} wing">${["N", "E", "S", "W"].map((k) => `<i class="pp-cmp-${k} ${k === r.wingKey ? "is-on" : ""}">${k}</i>`).join("")}<span>D</span></div>`
            : `<div class="pp-bldg"><span>${PP.esc(r.building)}</span><small>Building</small></div>`;
        return `<div class="pp-room">
            <div class="pp-room-head"><b>${PP.esc(r.code)}</b><span>${PP.esc(r.buildingLabel)}${r.wing ? ` · ${PP.esc(r.wing)} wing` : ""}</span></div>
            <div class="pp-room-body"><div class="pp-floors">${floors}</div>${compass}</div>
            <div class="pp-room-foot"><b>${r.floor === 0 ? "Ground floor" : `Floor ${r.floor}`}</b> · Room ${PP.esc(r.room)}</div>
            <div class="pp-room-note">Decoded from the room code.</div>
        </div>`;
    };

    /* ---------- Shared UI ---------- */

    PP.gpaChart = (grades) => {
        const sems = PP.completedSemesters(grades);
        if (!sems.length) return `<div class="pp-empty-note">Your semester results will appear here.</div>`;
        const W = 340;
        const H = 150;
        const top = 18;
        const bottom = 26;
        const left = 26;
        const right = 8;
        const plotH = H - top - bottom;
        const slot = (W - left - right) / sems.length;
        const barW = Math.min(34, slot * 0.5);
        const y = (v) => top + plotH * (1 - v / 4);
        const grid = [1, 2, 3, 4]
            .map((v) => `<line class="pp-chart-grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"/><text class="pp-chart-axis" x="${left - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`)
            .join("");
        const bars = sems
            .map((s, i) => {
                const cx = left + slot * i + slot / 2;
                const barH = Math.max(0, y(0) - y(s.gpa));
                const inside = barH >= 22;
                return `<rect class="pp-chart-bar" x="${cx - barW / 2}" y="${y(s.gpa)}" width="${barW}" height="${barH}" rx="5"><title>${PP.esc(PP.semLabel(s.name))}: GPA ${PP.fmtGpa(s.gpa)}</title></rect>
                <text class="pp-chart-value ${inside ? "" : "is-out"}" x="${cx}" y="${inside ? y(s.gpa) + 14 : y(s.gpa) - 5}" text-anchor="middle">${PP.fmtGpa(s.gpa)}</text>
                <text class="pp-chart-axis" x="${cx}" y="${H - 8}" text-anchor="middle">${PP.esc(PP.semShort(s.name))}</text>`;
            })
            .join("");
        const pts = sems.map((s, i) => [left + slot * i + slot / 2, y(s.cgpa)]);
        const line = pts.length > 1 ? `<polyline class="pp-chart-line" points="${pts.map((p) => p.join(",")).join(" ")}"/>` : "";
        const dots = pts.map(([x, yy], i) => `<circle class="pp-chart-dot" cx="${x}" cy="${yy}" r="3.5"><title>CGPA ${PP.fmtGpa(sems[i].cgpa)}</title></circle>`).join("");
        return `<svg class="pp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="GPA by semester">${grid}${bars}${line}${dots}</svg>
            <div class="pp-chart-legend"><span><i class="pp-key-bar"></i>Semester GPA</span><span><i class="pp-key-line"></i>CGPA</span></div>`;
    };

    PP.renderCalculator = (root, grades) => {
        const esc = PP.esc;
        const portalCgpa = PP.latestCgpa(grades);
        const portalCredits = PP.base(grades).ecr;
        const fromPortal = Number.isFinite(portalCgpa) && portalCgpa > 0 && portalCredits > 0;
        const pending = PP.pendingCourses(grades);
        const newRow = (name, credits = 3) => ({ name, credits, grade: "", mid: "", final: "", midW: 40 });
        const state = {
            sys: "V3",
            mode: "grades",
            current: fromPortal ? PP.round2(portalCgpa) : "",
            completed: fromPortal ? portalCredits : "",
            rows: pending.length ? pending.map((c) => newRow(PP.titleCase(c.title), c.credits)) : [newRow("Course 1")]
        };
        const RULES = { credits: [1, 100], mid: [0, 100], final: [0, 100], midW: [0, 100], current: [0, 4], completed: [0, Infinity] };

        root.classList.add("pp-calc");
        root.innerHTML = `
            <div class="pp-calc-prev">
                <label><span class="pp-calc-k">Current CGPA</span><input type="number" class="pp-input" data-f="current" min="0" max="4" step="0.01" placeholder="0.00" value="${state.current}"></label>
                <label><span class="pp-calc-k">Completed credits</span><input type="number" class="pp-input" data-f="completed" min="0" step="1" placeholder="0" value="${state.completed}"></label>
            </div>
            ${fromPortal ? `<div class="pp-calc-note">Filled from your portal results. You can change them.</div>` : ""}
            <div class="pp-calc-ctrl">
                <div class="pp-seg" role="group" aria-label="Assessment"><button type="button" data-mode="grades" class="is-on">Grades</button><button type="button" data-mode="marks">Mid &amp; Final</button></div>
                <select class="pp-input pp-calc-sys" aria-label="Grading system" title="V3: Spring 2016-17 onwards · V2: up to Fall 2016-17">
                    <option value="V3">V3 (2017 onwards)</option>
                    <option value="V2">V2 (up to 2016)</option>
                </select>
            </div>
            <div class="pp-calc-rows"></div>
            <div class="pp-calc-actions">
                <button type="button" class="pp-btn pp-btn-ghost pp-calc-add">+ Add course</button>
                <span class="pp-calc-skip"></span>
            </div>
            <div class="pp-calc-result">
                <div><span class="pp-calc-k">Semester GPA</span><b class="pp-calc-sem">–</b><small class="pp-calc-sem-d">Pick grades to calculate</small></div>
                <div><span class="pp-calc-k">Cumulative CGPA</span><b class="pp-calc-cgpa">–</b><small class="pp-calc-cgpa-d"></small></div>
            </div>
            <div class="pp-calc-section">
                <div class="pp-calc-title">Target CGPA</div>
                <div class="pp-calc-target">
                    <input type="number" class="pp-input pp-calc-goal" min="0" max="4" step="0.01" placeholder="e.g. 3.25" aria-label="Target CGPA">
                    <div class="pp-calc-need">Enter a target to see the GPA you need.</div>
                </div>
            </div>
            <details class="pp-calc-ref"><summary>Grading reference</summary><div class="pp-calc-ref-grid"></div></details>
            <div class="pp-calc-foot"><span>Same formula as the official AIUB CGPA calculator</span><button type="button" class="pp-calc-link pp-calc-csv">Export CSV</button></div>`;

        const rowsEl = root.querySelector(".pp-calc-rows");

        const effective = () =>
            state.rows.map((r) => {
                if (state.mode === "marks") {
                    const total = PP.totalMarks(r.mid, r.final, r.midW);
                    const g = total === null ? null : PP.gradeFromMarks(total, state.sys);
                    return { credits: r.credits, grade: g ? g.grade : "", points: g ? g.points : null, total };
                }
                return { credits: r.credits, grade: r.grade, points: PP.pointsFor(r.grade, state.sys), total: null };
            });

        const drawRef = () => {
            root.querySelector(".pp-calc-ref-grid").innerHTML = PP.GRADING[state.sys].scale
                .map((g) => `<span>${g.grade}</span><span>${g.min}${g.max >= 100 ? "–100" : `–${Math.floor(g.max)}`}%</span><span>${g.points.toFixed(2)}</span>`)
                .join("");
        };

        const drawRows = () => {
            const marks = state.mode === "marks";
            const options = (sel) =>
                `<option value="">Grade</option>` +
                PP.GRADING[state.sys].scale.map((g) => `<option value="${g.grade}" ${g.grade === sel ? "selected" : ""}>${g.grade} · ${g.points.toFixed(2)}</option>`).join("");
            rowsEl.classList.toggle("is-marks", marks);
            rowsEl.innerHTML = state.rows
                .map(
                    (r, i) => `<div class="pp-calc-row" data-i="${i}">
                        <input class="pp-input pp-calc-name" data-f="name" value="${esc(r.name)}" aria-label="Course name" title="${esc(r.name)}">
                        <input class="pp-input pp-calc-cr" data-f="credits" type="number" min="1" max="100" step="1" value="${r.credits || ""}" aria-label="Credits" title="Credits">
                        ${marks ? "" : `<select class="pp-input pp-calc-gr" data-f="grade" aria-label="Grade">${options(r.grade)}</select>`}
                        <button type="button" class="pp-calc-del" aria-label="Remove course" title="Remove course">×</button>
                        ${
                            marks
                                ? `<div class="pp-calc-marks">
                                    <label><span>Mid</span><input class="pp-input" data-f="mid" type="number" min="0" max="100" step="0.01" placeholder="0–100" value="${r.mid}"></label>
                                    <label><span>Final</span><input class="pp-input" data-f="final" type="number" min="0" max="100" step="0.01" placeholder="0–100" value="${r.final}"></label>
                                    <label><span>Mid %</span><input class="pp-input" data-f="midW" type="number" min="0" max="100" step="1" value="${r.midW}"></label>
                                    <span class="pp-calc-out" data-out>–</span>
                                  </div>`
                                : ""
                        }
                    </div>`
                )
                .join("");
            update();
        };

        const update = () => {
            const eff = effective();
            if (state.mode === "marks") {
                rowsEl.querySelectorAll(".pp-calc-row").forEach((el, i) => {
                    const x = eff[i];
                    const out = el.querySelector("[data-out]");
                    out.textContent = x.total === null ? "–" : `${x.grade} · ${x.points.toFixed(2)}`;
                    out.title = x.total === null ? "Enter mid and final marks" : `Total ${x.total.toFixed(2)} marks`;
                    out.dataset.grade = x.grade === "F" ? "f" : x.grade ? "ok" : "";
                });
            }
            const res = PP.calcAiub({ currentCgpa: state.current, completedCredits: state.completed, courses: eff });
            const semEl = root.querySelector(".pp-calc-sem");
            const cgEl = root.querySelector(".pp-calc-cgpa");
            semEl.textContent = res.semCredits ? PP.fmt2(res.gpa) : "–";
            root.querySelector(".pp-calc-sem-d").textContent = res.semCredits ? `for ${res.semCredits} credits` : state.mode === "marks" ? "Enter marks to calculate" : "Pick grades to calculate";
            cgEl.textContent = res.semCredits || res.hasPrev ? PP.fmt2(res.cgpa) : "–";
            root.querySelector(".pp-calc-cgpa-d").textContent = res.hasPrev ? `overall ${res.totalCredits} credits` : res.semCredits ? "same as semester GPA" : "";
            const cur = parseFloat(state.current);
            cgEl.dataset.trend = res.hasPrev && res.semCredits ? (PP.round2(res.cgpa) >= PP.round2(cur) ? "up" : "down") : "";

            const skipped = eff.filter((x) => (parseFloat(x.credits) || 0) > 0 && !x.grade).length;
            root.querySelector(".pp-calc-skip").textContent = skipped && res.semCredits ? `${skipped} course${skipped > 1 ? "s" : ""} without a grade not counted` : "";

            const goal = parseFloat(root.querySelector(".pp-calc-goal").value);
            const need = root.querySelector(".pp-calc-need");
            const planned = state.rows.reduce((a, r) => a + (parseFloat(r.credits) || 0), 0);
            need.dataset.state = "";
            if (!Number.isFinite(goal)) {
                need.textContent = "Enter a target to see the GPA you need.";
                return;
            }
            if (goal < 0 || goal > 4) {
                need.textContent = "Target must be between 0 and 4.00.";
                need.dataset.state = "bad";
                return;
            }
            const done = res.hasPrev ? parseFloat(state.completed) : 0;
            const req = PP.required(res.hasPrev ? cur : 0, done, planned, goal);
            const g = PP.gradeFor(req, state.sys);
            if (!Number.isFinite(req)) {
                need.textContent = "Add at least one course first.";
            } else if (req <= 0) {
                need.textContent = `You'll stay at or above ${goal.toFixed(2)} whatever you get. Keep going!`;
                need.dataset.state = "good";
            } else if (!g) {
                need.textContent = `You'd need a GPA of ${req.toFixed(2)} over ${planned} credits, which isn't possible this semester. Try a smaller target.`;
                need.dataset.state = "bad";
            } else {
                need.innerHTML = `You need a semester GPA of <b>${req.toFixed(2)}</b> (about <b>${g}</b> in every course) across ${planned} credits.`;
                need.dataset.state = "ok";
            }
        };

        const readNum = (el, f) => {
            const raw = el.value.trim();
            if (raw === "") {
                el.classList.remove("is-invalid");
                return "";
            }
            const v = Number(raw);
            const [lo, hi] = RULES[f];
            const ok = Number.isFinite(v) && v >= lo && v <= hi;
            el.classList.toggle("is-invalid", !ok);
            return ok ? v : null;
        };

        const exportCsv = () => {
            const eff = effective();
            const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
            const lines = [["Course Name", "Credits", "Mid %", "Mid-term", "Final %", "Final", "Total", "Grade", "Points"].join(",")];
            state.rows.forEach((r, i) => {
                const x = eff[i];
                lines.push([q(r.name), r.credits, r.midW, r.mid, 100 - r.midW, r.final, x.total === null ? "" : x.total.toFixed(2), x.grade, (x.points ?? 0).toFixed(2)].join(","));
            });
            const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "aiub-cgpa.csv";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        };

        root.addEventListener("input", (e) => {
            const f = e.target.dataset.f;
            if (!f) {
                if (e.target.classList.contains("pp-calc-goal")) update();
                return;
            }
            const rowEl = e.target.closest(".pp-calc-row");
            const target = rowEl ? state.rows[Number(rowEl.dataset.i)] : state;
            if (f === "name") {
                target.name = e.target.value;
                e.target.title = e.target.value;
                return;
            }
            if (f === "grade") {
                target.grade = e.target.value;
                update();
                return;
            }
            const v = readNum(e.target, f);
            if (f === "credits") target.credits = typeof v === "number" ? v : 0;
            else if (f === "midW") target.midW = typeof v === "number" ? v : 40;
            else target[f] = typeof v === "number" ? v : "";
            update();
        });

        root.addEventListener("change", (e) => {
            if (!e.target.classList.contains("pp-calc-sys")) return;
            state.sys = e.target.value;
            state.rows.forEach((r) => (r.grade = ""));
            drawRef();
            drawRows();
        });

        root.addEventListener("click", (e) => {
            const seg = e.target.closest("[data-mode]");
            if (seg && seg.dataset.mode !== state.mode) {
                state.mode = seg.dataset.mode;
                root.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("is-on", b === seg));
                drawRows();
            }
            if (e.target.closest(".pp-calc-add")) {
                state.rows.push(newRow(`Course ${state.rows.length + 1}`));
                drawRows();
                rowsEl.querySelector(".pp-calc-row:last-child .pp-calc-name")?.select();
            }
            const del = e.target.closest(".pp-calc-del");
            if (del) {
                state.rows.splice(Number(del.closest(".pp-calc-row").dataset.i), 1);
                if (!state.rows.length) state.rows.push(newRow("Course 1"));
                drawRows();
            }
            if (e.target.closest(".pp-calc-csv")) exportCsv();
        });

        drawRef();
        drawRows();
    };
})();
