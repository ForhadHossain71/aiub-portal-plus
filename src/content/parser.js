(() => {
    "use strict";
    const PP = globalThis.PP;

    const txt = (el) => (el ? el.textContent : "").replace(/\s+/g, " ").trim();
    const num = (s) => {
        const n = parseFloat(String(s).replace(/[^\d.\-]/g, ""));
        return Number.isFinite(n) ? n : 0;
    };
    const tables = (doc) => [...doc.querySelectorAll("table")];
    const findTable = (doc, test) => tables(doc).find((t) => t.rows.length && test([...t.rows[0].cells].map(txt)));

    const MONTH_INDEX = Object.fromEntries(PP.MONTHS.map((m, i) => [m.toLowerCase(), i]));
    const parseDayMonYear = (s) => {
        const m = /(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{4})/.exec(s || "");
        if (!m) return null;
        const mon = MONTH_INDEX[m[2].toLowerCase()];
        return mon === undefined ? null : new Date(Number(m[3]), mon, Number(m[1]));
    };

    PP.parseProfile = (doc) => {
        const t = findTable(doc, (cells) => cells.includes("Student ID"));
        if (!t) return null;
        const map = {};
        for (const row of t.rows) {
            const c = [...row.cells].map(txt);
            for (let i = 0; i + 2 < c.length; i += 3) if (c[i] && c[i + 1] === ":") map[c[i]] = c[i + 2];
        }
        const core = map["Core"] || "";
        return {
            id: map["Student ID"] || "",
            name: map["Student Name"] || "",
            program: (core.split(",")[0] || "").replace(/^BSc(?=[A-Z])/, "BSc ").replace(/^MSc(?=[A-Z])/, "MSc ").trim(),
            curriculum: core,
            major: map["Major"] && map["Major"] !== "-" ? map["Major"] : ""
        };
    };

    PP.parseGrades = (doc) => {
        const t = findTable(doc, (cells) => cells.includes("Class ID") && cells.includes("CGPA"));
        if (!t) return null;
        const semesters = [];
        let cur = null;
        for (const row of [...t.rows].slice(1)) {
            const cells = [...row.cells];
            const first = txt(cells[0]);
            if (cells.length === 1 && /^\*+/.test(first)) {
                cur = { name: first.replace(/^\*+\s*/, ""), courses: [], tgp: 0, ecr: 0, gpa: 0, cgpa: 0 };
                semesters.push(cur);
            } else if (cur && cells[0].colSpan > 1) {
                const v = cells.slice(1, 5).map((c) => num(txt(c)));
                [cur.tgp, cur.ecr, cur.gpa, cur.cgpa] = v;
            } else if (cur && cells.length >= 11) {
                const c = cells.map(txt);
                cur.courses.push({
                    id: c[0],
                    title: c[1],
                    credits: num(c[2]),
                    counted: !/\(/.test(c[2]),
                    mtg: c[3],
                    ftg: c[4],
                    fg: c[5],
                    tgp: num(c[6]),
                    status: c[10]
                });
            }
        }
        return { semesters };
    };

    const SLOT_RE = /\(([^)]+)\)\s*Time:\s*([A-Za-z]{3})\s+(\d{1,2}):(\d{1,2})\s*(AM|PM)?\s*-\s*(?:[A-Za-z]{3}\s+)?(\d{1,2}):(\d{1,2})\s*(AM|PM)?\s*Room:\s*(.*)$/i;

    PP.parseSlot = (text) => {
        const m = SLOT_RE.exec(text);
        if (!m) return null;
        const day = PP.DAYS.findIndex((d) => d.toLowerCase() === m[2].toLowerCase());
        if (day < 0) return null;
        let start = PP.toMinutes(m[3], m[4], m[5]);
        const end = PP.toMinutes(m[6], m[7], m[8]);
        if (end - start > 6 * 60 && start < 12 * 60) start += 12 * 60;
        return { type: m[1].trim(), day, start, end, room: m[9].trim() };
    };

    PP.parseRegistration = (doc) => {
        const t = findTable(doc, (cells) => cells[0] === "Registered");
        const sel = doc.querySelector("#SemesterDropDown");
        const semester = sel ? txt(sel.options[sel.selectedIndex]) : "";
        if (!t) return { semester, courses: [] };
        const courses = [];
        for (const row of [...t.rows].slice(1)) {
            const cell = row.cells[0];
            const a = cell && cell.querySelector("a");
            if (!a) continue;
            const m = /^(\d+)\s*-\s*(.*?)\s*\[([^\]]+)\]\s*$/.exec(txt(a));
            const slots = [...cell.querySelectorAll("span")].map((s) => PP.parseSlot(txt(s))).filter(Boolean);
            const dropText = (/Dropped\s*\([^)]*\)/i.exec(txt(cell)) || [""])[0];
            courses.push({
                code: m ? m[1] : "",
                title: m ? m[2] : txt(a),
                section: m ? m[3] : "",
                href: a.getAttribute("href") || "",
                credits: num((txt(row.cells[1]).split("-")[0] || "").trim()),
                dropped: !!dropText,
                dropText,
                slots
            });
        }
        return { semester, courses };
    };

    PP.parseExams = (doc) => {
        const t = findTable(doc, (cells) => cells.includes("Exam Date"));
        if (!t) return [];
        const head = [...t.rows[0].cells].map(txt);
        const col = (name) => head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
        const idx = { sec: col("Section"), date: col("Exam Date"), time: col("Exam Time"), room: col("Room No"), column: col("Column No"), seat: col("Seat No") };
        const exams = [];
        for (const row of [...t.rows].slice(1)) {
            const c = [...row.cells].map(txt);
            const date = parseDayMonYear(c[idx.date]);
            if (!date) continue;
            const sm = /^\[(\d+)\]\s*(.*?)(?:\s*\[([^\]]+)\])?$/.exec(c[idx.sec] || "");
            const tm = /(\d{1,2}):(\d{2})\s*(AM|PM)?\s*(?:to|-)\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(c[idx.time] || "");
            exams.push({
                code: sm ? sm[1] : "",
                title: sm ? sm[2] : c[idx.sec] || "",
                section: sm && sm[3] ? sm[3] : "",
                date: PP.dateKey(date),
                start: tm ? PP.toMinutes(tm[1], tm[2], tm[3]) : null,
                end: tm ? PP.toMinutes(tm[4], tm[5], tm[6]) : null,
                timeText: c[idx.time] || "",
                room: c[idx.room] || "",
                column: idx.column >= 0 ? c[idx.column] : "",
                seat: idx.seat >= 0 ? c[idx.seat] : ""
            });
        }
        return exams;
    };

    PP.parseAccounts = (doc) => {
        const t = findTable(doc, (cells) => cells.includes("Balance") && cells.includes("Particulars"));
        if (!t) return null;
        const head = [...t.rows[0].cells].map(txt);
        const bi = head.indexOf("Balance");
        const di = head.indexOf("Date");
        let balance = null;
        let asOf = "";
        for (const row of [...t.rows].slice(1)) {
            const c = [...row.cells].map(txt);
            if (c.length <= bi || !/\d/.test(c[bi] || "")) continue;
            balance = num(c[bi]);
            const d = parseDayMonYear(c[di]);
            if (d) asOf = PP.dateKey(d);
        }
        return balance === null ? null : { balance, asOf };
    };

    PP.parseHomeSchedule = (doc, now = new Date()) => {
        const panel = [...doc.querySelectorAll(".panel")].find((p) => /Class Schedule/i.test(txt(p.querySelector(".panel-heading"))));
        if (!panel) return null;
        const days = {};
        for (const row of panel.querySelectorAll(".scheduleTable .row")) {
            const label = txt(row.querySelector("label"));
            let date = null;
            if (/^today$/i.test(label)) date = now;
            else if (/^tomorrow$/i.test(label)) date = PP.addDays(now, 1);
            else date = parseDayMonYear(label);
            if (!date) continue;
            const items = [...row.querySelectorAll(".col-md-10 > div, .col-xs-12 + div > div")].map(txt).filter(Boolean);
            days[PP.dateKey(date)] = [...new Set(items)].join(" · ");
        }
        return { capturedAt: PP.dateKey(now), days };
    };

    /* ---------- Courses & Results ---------- */

    const META_RE = /Total\s*:?\s*([\d.]+)\s*;\s*Pass(?:ing Mark)?\s*:?\s*([\d.]+)\s*;\s*Contributes\s*:?\s*([\d.]+)\s*%/i;
    const readVal = (s) => {
        s = (s || "").trim();
        // Portal term values look like "C (66/+3)": grade, marks, and an
        // optional "/+N" faculty bonus printed right in the same cell.
        const m = /^([A-F][+-]?)\s*\(\s*([\d.]+)(?:\s*\/\s*\+([\d.]+))?/.exec(s);
        if (m) return { grade: m[1], num: Number(m[2]), bonus: m[3] ? Number(m[3]) : null };
        const n = parseFloat(s);
        return Number.isFinite(n) ? { num: n } : null;
    };
    const rowInfo = (row) => {
        const h = row.querySelector(".col-md-8 h4, .col-md-8 h6") || row.querySelector(".col-md-8") || row;
        const small = h.querySelector("small");
        const clone = h.cloneNode(true);
        clone.querySelectorAll("small").forEach((s) => s.remove());
        const m = META_RE.exec(txt(small));
        return {
            title: txt(clone),
            total: m ? Number(m[1]) : null,
            pass: m ? Number(m[2]) : null,
            contrib: m ? Number(m[3]) : null,
            val: readVal(txt(row.querySelector(".col-md-4")))
        };
    };
    const readItems = (container) => {
        const items = [];
        for (const el of container.children) {
            if (el.classList.contains("row")) {
                const r = rowInfo(el);
                items.push({ title: r.title, total: r.total, contrib: r.contrib, score: r.val ? r.val.num : null, items: [] });
            } else if (el.classList.contains("margin-left-20") && items.length) {
                items[items.length - 1].items = readItems(el);
            }
        }
        return items;
    };

    PP.parseCourseMarks = (doc) => {
        const secSel = doc.querySelector("#SectionDropDown");
        const semSel = doc.querySelector("#SemesterDropDown");
        const sections = secSel ? [...secSel.options].map((o) => ({ title: txt(o), url: o.value, selected: o.selected })) : [];
        const semester = semSel && semSel.selectedIndex >= 0 ? txt(semSel.options[semSel.selectedIndex]) : "";
        const head = doc.querySelector("#main-content .list-group > .list-group-item.active");
        if (!head) return { semester, sections, course: null };
        const label = txt(head.querySelector("label"));
        const lm = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(label);
        const gv = readVal(txt(head.querySelector(".text-right h4, .col-md-4 h4")));
        const teacherEm = [...head.querySelectorAll("em")].find((e) => /Course Teacher/i.test(e.textContent));
        const terms = [...doc.querySelectorAll("#main-content .list-group .margin-l5.list-group-item")].map((t) => {
            const r = rowInfo(t.querySelector(".row.bg-info") || t.querySelector(".row"));
            /* Item rows live in .margin-left-20 containers under the term,
               but the portal does not always keep them as a direct child —
               take every top-level one inside the term (a container nested
               inside another container belongs to readItems' recursion). */
            const holders = [...t.querySelectorAll(".margin-left-20")].filter((c) => {
                let p = c.parentElement;
                while (p && p !== t) {
                    if (p.classList.contains("margin-left-20")) return false;
                    p = p.parentElement;
                }
                return true;
            });
            const items = holders.flatMap((h) => readItems(h));
            const label = /^mid/i.test(r.title) ? "Mid" : /^final/i.test(r.title) ? "Final" : r.title.split(" for ")[0];
            let got = 0;
            let max = 0;
            let allKnown = items.length > 0;
            for (const it of items) {
                if (!Number.isFinite(it.contrib) || !it.total) continue;
                if (!Number.isFinite(it.score)) {
                    allKnown = false;
                    continue;
                }
                got += (it.score / it.total) * it.contrib;
                max += it.contrib;
            }
            /* Faculty bonus: a "Bonus" row whose marks are NOT already inside
               got (no Contributes/Total of its own). The term is evaluated
               out of its Total (usually 100) and the bonus is added to the
               obtained marks BEFORE the percentage is taken — e.g. 66 + 3
               bonus = 69%, and only then is the term's 40%/60% weight
               applied (that weighting happens later, via contrib). */
            const counted = (it) => Number.isFinite(it.contrib) && !!it.total && Number.isFinite(it.score);
            /* The header bonus ("C (66/+3)") is the portal's own total for
               the term, so it wins. Item rows are scanned only when the
               header has none — never both, or the same bonus would be
               added twice. */
            let bonus = r.val && Number.isFinite(r.val.bonus) ? r.val.bonus : 0;
            if (!bonus) {
                const walkBonus = (list) => {
                    for (const it of list || []) {
                        if (/bonus/i.test(it.title || "") && Number.isFinite(it.score) && !counted(it)) bonus += it.score;
                        if (it.items?.length) walkBonus(it.items);
                    }
                };
                walkBonus(items);
            }
            const T = r.total || 100;
            let pct = null;
            if (r.val && Number.isFinite(r.val.num)) {
                const n = r.val.num;
                const fallback = T !== 100 && n <= T ? (n / T) * 100 : n;
                const cands = [n, (n / T) * 100];
                pct = r.val.grade ? cands.find((p) => PP.gradeFromMarks(p)?.grade === r.val.grade) ?? (allKnown && max ? (got / max) * 100 : fallback) : fallback;
            } else if (allKnown && max) {
                pct = (got / max) * 100;
            }
            if (pct !== null && bonus > 0) pct = Math.min(100, pct + (bonus / T) * 100);
            const partial = max ? { got: got + (bonus > 0 ? (bonus / T) * max : 0), max } : null;
            return { key: label.toLowerCase(), label, title: r.title, total: r.total, pass: r.pass, contrib: r.contrib, grade: r.val?.grade || "", pct, bonus, partial, items };
        });
        return {
            semester,
            sections,
            course: {
                title: lm ? lm[1] : label,
                section: lm ? lm[2] : "",
                grade: gv?.grade || "",
                score: gv ? gv.num : null,
                teacher: teacherEm ? txt(teacherEm).replace(/^Course Teacher\(s\):\s*/i, "") : "",
                terms
            }
        };
    };

    /* ---------- Academic calendar (www.aiub.edu) ----------
       The public calendar page holds two tables — "B.Pharm. & LL.B" and
       "Except B.Pharm. & LL.B" — in one layout: Month | Week range |
       Week no. | Day | Events. Blank cells inherit from the rows above
       (and with rowspan they can be missing entirely), so every cell is
       classified by its shape, not its position. An event's date is its
       Day cell when it has one, else its week range, else the week above
       it. The year rolls over when the month wraps (Dec -> Jan).
       Week ranges come in several shapes, and the Day cell must win over
       the week range (e.g. "22 – 28" + Day "28" is 28 Nov, not 22–28 Nov;
       "29 – Dec 5" ends 5 Dec, not 5 Nov; "27 – Jan 3" ends 3 Jan 2027). */
    const MON_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monOf = (s) => {
        const k = (s || "").trim().slice(0, 3).toLowerCase();
        return k in MON_IDX ? MON_IDX[k] : null;
    };
    const keyOf = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

    // Week ranges on the live page (verified 2026-12-03): "26 Jul – 01 Aug",
    // "19 – 25 Jul", "29 – Dec 5", "27 – Jan 3", "22 – 28", "18 Jul".
    // `fb` is the current (inherited) month, used when the range names no month.
    const parseWeekRange = (s, fb) => {
        let m = /^(\d{1,2})\s+([A-Za-z]{3,})\s*(?:–|—|-|to)\s*(\d{1,2})\s+([A-Za-z]{3,})$/.exec(s);
        if (m) {
            const sm = monOf(m[2]), em = monOf(m[4]);
            return sm === null || em === null ? null : { sd: Number(m[1]), sm, ed: Number(m[3]), em };
        }
        m = /^(\d{1,2})\s*(?:–|—|-|to)\s*(\d{1,2})\s+([A-Za-z]{3,})$/.exec(s);
        if (m) {
            const em = monOf(m[3]);
            return em === null ? null : { sd: Number(m[1]), sm: em, ed: Number(m[2]), em };
        }
        m = /^(\d{1,2})\s*(?:–|—|-|to)\s*([A-Za-z]{3,})\s+(\d{1,2})$/.exec(s);
        if (m) {
            const em = monOf(m[2]);
            if (em === null || fb === null || fb === undefined) return null;
            return { sd: Number(m[1]), sm: fb, ed: Number(m[3]), em };
        }
        m = /^(\d{1,2})\s*(?:–|—|-|to)\s*(\d{1,2})$/.exec(s);
        if (m) {
            if (fb === null || fb === undefined) return null;
            return { sd: Number(m[1]), sm: fb, ed: Number(m[2]), em: fb };
        }
        m = /^(\d{1,2})\s+([A-Za-z]{3,})$/.exec(s);
        if (m) {
            const sm = monOf(m[2]);
            return sm === null ? null : { sd: Number(m[1]), sm, ed: Number(m[1]), em: sm };
        }
        return null;
    };

    PP.parseAcadCalendar = (doc) => {
        const tables = [...doc.querySelectorAll("table")].filter((t) => {
            const h = t.rows[0] ? txt(t.rows[0]) : "";
            return /week/i.test(h) && /day/i.test(h) && /event|activit/i.test(h);
        });
        if (!tables.length) return null;
        const headings = [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((e) => /academic calendar/i.test(e.textContent || ""));
        const semMatch = /(Fall|Spring|Summer)\s+(\d{4}-\d{2})/i.exec(doc.body ? txt(doc.body).slice(0, 4000) : "");
        const semester = semMatch ? `${semMatch[1][0].toUpperCase()}${semMatch[1].slice(1).toLowerCase()} ${semMatch[2]}` : "";

        const parseTable = (table, startYear) => {
            const events = [];
            let curMonth = null, curYear = startYear, lastMon = null, curWeek = null;
            const bump = (m) => { if (lastMon !== null && m < lastMon) curYear++; lastMon = m; };
            for (const row of [...table.rows].slice(1)) {
                const cells = [...row.cells].map(txt).filter((c) => c !== "");
                if (!cells.length) continue;
                let month = null, week = null, dayTxt = null, title = null, rowMonth = null;
                for (const c of cells) {
                    if (month === null && /^[A-Za-z]+$/.test(c) && monOf(c) !== null) { month = monOf(c); rowMonth = month; continue; }
                    // The week-range cell follows the Month cell in the row, so
                    // use this row's month (not the stale inherited one) as the
                    // fallback for ranges that name no month ("22 – 28").
                    if (week === null) { const w = parseWeekRange(c, rowMonth !== null ? rowMonth : curMonth); if (w) { week = w; continue; } }
                    if (/^week\s*\d+$/i.test(c)) continue;
                    if (dayTxt === null && c.length <= 14 && /^[\d\s&–—(),.\-a-z]+$/i.test(c) && /\d/.test(c)) { dayTxt = c; continue; }
                    title = c;
                }
                if (title === null) continue;
                if (/government holiday|reserves the right|syndicate/i.test(title) || title.length > 90) continue;
                if (month !== null) { bump(month); curMonth = month; }
                if (week) {
                    bump(week.sm);
                    const sy = curYear;
                    bump(week.em);
                    curWeek = { start: keyOf(sy, week.sm, week.sd), end: keyOf(curYear, week.em, week.ed) };
                }
                let start = null, end = null;
                if (dayTxt && curMonth !== null) {
                    // The Day cell sometimes names its own month ("Oct 1 & Oct 4",
                    // "11, 2027" has no month) — use it when present, else the
                    // inherited month. "6 (Sunday)" names no month.
                    const dm = monOf((dayTxt.match(/[A-Za-z]{3,}/) || [])[0] || "");
                    const dmth = dm !== null ? dm : curMonth;
                    if (dm !== null) bump(dmth);
                    // A Day cell can carry a year ("11, 2027") — strip it so
                    // its digits are not mistaken for days.
                    const days = (dayTxt.replace(/,?\s*\d{4}\b/g, "").match(/\d{1,2}/g) || []).map(Number).filter((d) => d >= 1 && d <= 31);
                    if (days.length) { start = keyOf(curYear, dmth, days[0]); end = keyOf(curYear, dmth, days[days.length - 1]); }
                }
                if (!start && curWeek) { start = curWeek.start; end = curWeek.end; }
                if (!start) continue;
                for (const piece of title.split("|")) {
                    const t = piece.replace(/\*+$/, "").trim();
                    if (!t || /^scheduled classes$/i.test(t)) continue;
                    events.push({ title: t, start, end });
                }
            }
            const seen = new Set();
            return events
                .filter((e) => { const k = `${e.title}|${e.start}`; if (seen.has(k)) return false; seen.add(k); return true; })
                .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
        };

        const groups = { pharm: [], general: [] };
        tables.forEach((table, i) => {
            const before = headings.filter((h) => h.compareDocumentPosition(table) & 4); // DOCUMENT_POSITION_FOLLOWING
            const headTxt = before.length ? before[before.length - 1].textContent : "";
            const group = /except/i.test(headTxt) ? "general" : /pharm/i.test(headTxt) ? "pharm" : i === 0 ? "pharm" : "general";
            const yearM = /(\d{4})/.exec(table.rows[0] ? txt(table.rows[0]) : "") || /(\d{4})/.exec(semester);
            groups[group] = parseTable(table, yearM ? Number(yearM[1]) : 2026);
        });
        if (!groups.pharm.length && !groups.general.length) return null;
        return { semester, groups };
    };

    /* Which of the two calendars applies to this student: B.Pharm and
       LL.B follow their own calendar; every other programme shares the
       "Except B.Pharm. & LL.B" one. Detected from the portal profile. */
    PP.calendarGroup = (profile) => {
        const s = `${profile?.program || ""} ${profile?.curriculum || ""}`;
        return /pharm|\bll\.?b\b|bachelor of laws/i.test(s) ? "pharm" : "general";
    };

    const fmtCalKey = (k) => {
        const [, m, d] = k.split("-").map(Number);
        return `${d} ${MON_SHORT[m - 1]}`;
    };
    const fmtCalRange = (e) => {
        if (e.start === e.end) return fmtCalKey(e.start);
        const [y1, m1, d1] = e.start.split("-").map(Number);
        const [, m2, d2] = e.end.split("-").map(Number);
        return m1 === m2 ? `${d1}–${d2} ${MON_SHORT[m1 - 1]}` : `${d1} ${MON_SHORT[m1 - 1]} – ${d2} ${MON_SHORT[m2 - 1]}`;
    };

    /* Timeline body for the dashboard card: what is running now and the
       next few events up front, the whole semester in a collapsible list. */
    PP.acadTimelineHTML = (cal, group, now = new Date()) => {
        const events = cal?.groups?.[group] || [];
        if (!events.length) return `<div class="pp-empty-note">No calendar events found for your programme yet.</div>`;
        const today = PP.dateKey(now);
        const dayDiff = (k) => Math.round((Date.parse(k) - Date.parse(today)) / 86400000);
        const badge = (e) => {
            if (e.start <= today && today <= e.end) return e.start === e.end ? `<span class="pp-cal-badge is-now">Today</span>` : `<span class="pp-cal-badge is-now">Running · ends ${fmtCalKey(e.end)}</span>`;
            const n = dayDiff(e.start);
            if (n === 1) return `<span class="pp-cal-badge">Tomorrow</span>`;
            if (n > 1) return `<span class="pp-cal-badge">in ${n} days</span>`;
            return "";
        };
        const row = (e, past) => `
            <div class="pp-cal-ev ${e.start <= today && today <= e.end ? "is-now" : ""} ${past ? "is-past" : ""}">
                <span class="pp-cal-date">${PP.esc(fmtCalRange(e))}</span>
                <span class="pp-cal-rail"><i></i></span>
                <span class="pp-cal-main"><b>${PP.esc(e.title)}</b>${past ? "" : badge(e)}</span>
            </div>`;
        const upcoming = events.filter((e) => e.end >= today);
        const next = upcoming.slice(0, 7);
        return `
            <div class="pp-cal-list">${next.length ? next.map((e) => row(e, false)).join("") : `<div class="pp-empty-note">No events left this semester.</div>`}</div>
            <details class="pp-cal-all">
                <summary>Full semester timeline (${events.length} events)</summary>
                <div class="pp-cal-list">${events.map((e) => row(e, e.end < today)).join("")}</div>
            </details>`;
    };

    /* ---------- Offered sections ---------- */

    const DAY_FULL = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const clock = (s) => {
        const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(s || "");
        return m ? PP.toMinutes(m[1], m[2], m[3]) : null;
    };

    PP.parseOffered = (doc) => {
        const t = [...doc.querySelectorAll("#main-content table")].find((x) => /Class ID/i.test(x.rows[0]?.textContent || "") && /Cap/i.test(x.rows[0]?.textContent || ""));
        if (!t) return null;
        const heading = [...doc.querySelectorAll("#main-content *")].map((e) => (e.children.length ? "" : txt(e))).find((s) => /Offered Sections\s*-\s*\S/i.test(s)) || "";
        const semester = (/Offered Sections\s*-\s*(.+)$/i.exec(heading) || [])[1] || "";
        const sections = [];
        for (const r of t.rows) {
            if (r.cells.length < 6 || r.cells[0].tagName === "TH") continue;
            const c = r.cells;
            const title = txt(c[1]);
            const m = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(title);
            const slots = [...c[5].querySelectorAll("tr")]
                .map((s) => {
                    const x = [...s.cells].map(txt);
                    const day = DAY_FULL.indexOf((x[1] || "").toLowerCase());
                    const start = clock(x[2]);
                    const end = clock(x[3]);
                    return day < 0 || start === null || end === null ? null : { type: x[0], day, start, end, room: x[4] || "" };
                })
                .filter(Boolean);
            sections.push({ id: txt(c[0]), title: m ? m[1] : title, section: m ? m[2] : "", status: txt(c[2]), capacity: num(c[3].textContent), count: num(c[4].textContent), slots });
        }
        return { semester, sections };
    };

    /* ---------- Curriculum ---------- */

    PP.parseCurriculumCourses = (doc) => {
        const tables = [...doc.querySelectorAll("table")].filter((t) => /Pre-?Requisite/i.test(t.rows[0]?.textContent || ""));
        const courses = [];
        tables.forEach((t, i) => {
            for (const r of [...t.rows].slice(1)) {
                const c = [...r.cells].map(txt);
                if (!c[0]) continue;
                const credits = parseFloat((c[2].match(/\d+(?:\.\d+)?/) || ["0"])[0]);
                const prereq = (c[3] || "").match(/[A-Z]{2,4}\s?\d{4}/g) || [];
                courses.push({ code: c[0].replace(/\s+/g, ""), name: c[1], credits, prereq: prereq.map((x) => x.replace(/\s+/g, "")), semester: i + 1 });
            }
        });
        return courses;
    };

    PP.parseCurriculumStatus = (doc) => {
        const map = {};
        for (const t of doc.querySelectorAll("#main-content table")) {
            if (!/Attended/i.test(t.rows[0]?.textContent || "")) continue;
            for (const r of [...t.rows].slice(1)) {
                const c = [...r.cells].map(txt);
                if (!c[0]) continue;
                const attempts = [...(c[2] || "").matchAll(/\(([^)]+)\)\s*\[\s*([^\]]*?)\s*\]/g)].map((m) => ({ semester: m[1], grade: m[2] }));
                map[c[0].replace(/\s+/g, "")] = { name: c[1], attempts };
            }
        }
        return map;
    };
})();
