(() => {
    "use strict";
    const PP = globalThis.PP;
    const esc = (s) => PP.esc(s);
    const PASS = new Set(["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-"]);

    const statusOf = (rec) => {
        if (!rec || !rec.attempts.length) return { state: "todo" };
        const passed = [...rec.attempts].reverse().find((a) => PASS.has(a.grade));
        if (passed) return { state: "done", grade: passed.grade, semester: passed.semester };
        const last = rec.attempts[rec.attempts.length - 1];
        if (!last.grade || last.grade === "-") return { state: "ongoing", semester: last.semester };
        return { state: "retry", grade: last.grade };
    };

    async function getDoc(url) {
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) throw new Error(`Portal returned ${res.status}`);
        return new DOMParser().parseFromString(await res.text(), "text/html");
    }

    PP.renderDegree = async (settings, data) => {
        if (document.getElementById("pp-degree")) return;
        const mount = document.querySelector("#main-content > .row > div") || document.getElementById("main-content");
        const buttons = [...document.querySelectorAll(".btnShowCurriculumCourses[curriculumID], [curriculumID]")];
        if (!mount || !buttons.length) return;
        const { icon, head } = PP.ui;
        const root = document.createElement("section");
        root.id = "pp-degree";
        root.className = "pp-dash pp-injected";
        root.innerHTML = `<div class="pp-card">${head("chart", "Degree progress")}<div class="pp-empty-note">Reading your curriculum and results…</div></div>`;
        mount.prepend(root);

        try {
            const typeOf = (b) => {
                for (let el = b.parentElement; el && el !== document.body; el = el.parentElement) {
                    if (/Curriculum Type:/i.test(el.textContent) && el.querySelectorAll("[curriculumID]").length === 1) return /Curriculum Type:\s*Elective/i.test(el.textContent) ? "elective" : "core";
                }
                return "core";
            };
            const lists = [];
            const ids = new Set();
            for (const b of buttons) {
                const id = b.getAttribute("curriculumID");
                if (!id || ids.has(id)) continue;
                ids.add(id);
                const doc = await getDoc(`/Common/Curriculum?ID=${encodeURIComponent(id)}`);
                lists.push({ elective: typeOf(b) === "elective", courses: PP.parseCurriculumCourses(doc) });
            }
            const byCurLink = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).find((h) => /GradeReport\/ByCurriculum/i.test(h));
            const status = byCurLink ? PP.parseCurriculumStatus(await getDoc(byCurLink)) : {};

            const isSlot = (c) => /[*#]/.test(c.code);
            const core = lists.filter((l) => !l.elective).flatMap((l) => l.courses);
            const electives = lists.filter((l) => l.elective).flatMap((l) => l.courses);
            const seen = new Set();
            const coreUnique = core.filter((c) => !isSlot(c) && !seen.has(c.code) && seen.add(c.code));
            const withStatus = (c) => ({ ...c, ...statusOf(status[c.code]) });
            const coreS = coreUnique.map(withStatus);
            const elecS = electives.filter((c) => !coreUnique.some((x) => x.code === c.code)).map(withStatus);
            const doneCodes = new Set([...coreS, ...elecS].filter((c) => c.state === "done").map((c) => c.code));
            const ongoingCodes = new Set([...coreS, ...elecS].filter((c) => c.state === "ongoing").map((c) => c.code));

            const sum = (arr) => arr.reduce((a, c) => a + (c.credits || 0), 0);
            const fill = [...elecS.filter((c) => c.state === "done"), ...elecS.filter((c) => c.state === "ongoing")];
            const slots = core.filter(isSlot).map((s, i) => {
                const by = fill[i];
                return by ? { ...s, code: by.code, name: `${PP.titleCase(s.name)} · ${PP.titleCase(by.name)}`, state: by.state, grade: by.grade } : { ...s, name: PP.titleCase(s.name), state: "todo", slot: true };
            });
            const totalNeeded = sum(core) || PP.DEGREE_CREDITS;
            const electiveNeeded = sum(core.filter(isSlot));
            const doneCore = coreS.filter((c) => c.state === "done");
            const doneElec = elecS.filter((c) => c.state === "done");
            const ongoing = [...coreS, ...slots].filter((c) => c.state === "ongoing");
            const doneCredits = sum(doneCore) + Math.min(electiveNeeded, sum(doneElec));
            const ongoingCredits = sum(ongoing);
            const remaining = Math.max(0, totalNeeded - doneCredits - ongoingCredits);
            const pct = Math.min(100, Math.round((doneCredits / totalNeeded) * 100));

            const sems = PP.completedSemesters(data?.grades);
            const perSem = sems.length ? Math.max(6, sems.reduce((a, s) => a + s.ecr, 0) / sems.length) : 12;
            const left = Math.ceil(remaining / perSem);
            let gradSem = data?.registration?.semester || "";
            for (let i = 0; i < left && gradSem; i++) gradSem = PP.nextSemester(gradSem);

            const prereqState = (c) => {
                const missing = c.prereq.filter((p) => !doneCodes.has(p) && !ongoingCodes.has(p));
                const waiting = c.prereq.filter((p) => ongoingCodes.has(p));
                return { missing, waiting };
            };
            const open = coreS.filter((c) => c.state === "todo" || c.state === "retry");
            const standing = sems.length + 1;
            const ready = open.filter((c) => !prereqState(c).missing.length).sort((a, b) => a.semester - b.semester);
            const soon = ready.filter((c) => c.state === "retry" || c.semester <= standing + 1);
            const later = ready.filter((c) => !soon.includes(c));

            const pill = (c) => {
                const { missing, waiting } = c.state === "todo" || c.state === "retry" ? prereqState(c) : { missing: [], waiting: [] };
                const locked = missing.length > 0;
                const cls = locked ? "is-locked" : `is-${c.state}`;
                const tag = c.state === "done" ? esc(c.grade) : c.state === "ongoing" ? "Now" : c.state === "retry" ? esc(c.grade || "Retake") : locked ? "🔒" : c.slot ? "Pick" : "";
                const tip = [c.slot ? `Elective slot · ${c.credits} cr · choose from the elective list` : `${c.code} · ${c.credits} cr`, c.prereq.length ? `Needs: ${c.prereq.join(", ")}` : "No prerequisite", locked ? `Missing: ${missing.join(", ")}` : "", waiting.length ? `Waiting on: ${waiting.join(", ")}` : ""].filter(Boolean).join("\n");
                return `<div class="pp-dg-pill ${cls}" title="${esc(tip)}"><span><b>${esc(c.code)}</b>${esc(PP.titleCase(c.name))}</span>${tag ? `<em>${tag}</em>` : ""}</div>`;
            };
            const bySem = new Map();
            [...coreS, ...slots].sort((a, b) => a.semester - b.semester).forEach((c) => bySem.set(c.semester, [...(bySem.get(c.semester) || []), c]));

            const C = 2 * Math.PI * 30;
            root.innerHTML = `
                <div class="pp-card pp-dg-hero">
                    ${head("chart", "Degree progress", esc(data?.profile?.program || ""))}
                    <div class="pp-dg-top">
                        <div class="pp-dg-ring">
                            <svg viewBox="0 0 72 72" aria-hidden="true"><circle class="pp-ring-track" cx="36" cy="36" r="30"/><circle class="pp-ring-fill" cx="36" cy="36" r="30" stroke-dasharray="${((C * pct) / 100).toFixed(1)} ${C.toFixed(1)}"/></svg>
                            <div><b>${pct}%</b><span>done</span></div>
                        </div>
                        <div class="pp-dg-stats">
                            <div class="pp-stat"><span class="pp-stat-k">Credits done</span><b class="pp-stat-v">${doneCredits}<small> / ${totalNeeded}</small></b><span class="pp-stat-s">${ongoingCredits ? `+${ongoingCredits} in progress` : "Nothing in progress"}</span></div>
                            <div class="pp-stat"><span class="pp-stat-k">Core courses</span><b class="pp-stat-v">${doneCore.length}<small> / ${coreS.length}</small></b><span class="pp-stat-s">+ ${slots.length} elective slots</span></div>
                            <div class="pp-stat"><span class="pp-stat-k">Credits left</span><b class="pp-stat-v">${remaining}</b><span class="pp-stat-s">after this semester</span></div>
                            <div class="pp-stat is-good"><span class="pp-stat-k">Estimated graduation</span><b class="pp-stat-v pp-dg-grad">${gradSem ? esc(PP.semLabel(gradSem)) : "–"}</b><span class="pp-stat-s">≈ ${left} more semester${left === 1 ? "" : "s"} at ${Math.round(perSem)} credits each</span></div>
                        </div>
                    </div>
                </div>
                <div class="pp-card">
                    ${head("target", "Ready for next semester", `${soon.length} recommended`)}
                    ${soon.length ? `<div class="pp-dg-ready">${soon.map(pill).join("")}</div>` : `<div class="pp-empty-note">No core courses are unlocked yet. Finish the ones in progress first.</div>`}
                    ${later.length ? `<details class="pp-dg-later"><summary>Also unlocked: ${later.length} later-semester course${later.length === 1 ? "" : "s"}</summary><div class="pp-dg-ready">${later.map(pill).join("")}</div></details>` : ""}
                    <div class="pp-dg-note">Recommended = your current stage of the curriculum plus courses to retake. Prerequisites you're taking now count as met. Hover a course to see what it needs.</div>
                </div>
                <div class="pp-card">
                    ${head("grid", "Core curriculum")}
                    <div class="pp-dg-legend"><span class="is-done">Done</span><span class="is-ongoing">In progress</span><span class="is-retry">Retake</span><span class="is-todo">Not taken</span><span class="is-locked">Locked</span></div>
                    <div class="pp-dg-sems">${[...bySem.entries()]
                        .map(([n, list]) => `<div class="pp-dg-sem"><div class="pp-dg-sem-h">Semester ${n}<span>${list.filter((c) => c.state === "done").length}/${list.length}</span></div>${list.map(pill).join("")}</div>`)
                        .join("")}</div>
                </div>
                <div class="pp-card">
                    ${head("book", "Electives", `${Math.min(electiveNeeded, sum(doneElec))} / ${electiveNeeded} credits`)}
                    ${doneElec.length || elecS.some((c) => c.state === "ongoing") ? `<div class="pp-dg-ready">${elecS.filter((c) => c.state !== "todo").map(pill).join("")}</div>` : `<div class="pp-empty-note">No electives taken yet. You need about ${electiveNeeded} elective credits.</div>`}
                </div>`;
        } catch (e) {
            root.innerHTML = `<div class="pp-card">${head("chart", "Degree progress")}<div class="pp-empty-note">Couldn't read your curriculum: ${esc(e.message || e)}</div></div>`;
        }
    };
})();
