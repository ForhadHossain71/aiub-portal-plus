(() => {
    "use strict";
    const PP = globalThis.PP;
    const esc = (s) => PP.esc(s);
    const DEFAULT_STATUS = ["Open", "Freshman", "Reserved"];
    const DAY_START = 8 * 60;
    const DAY_END = 21 * 60;
    const PX = 0.9;

    const overlap = (a, b) => a.day === b.day && a.start < b.end && b.start < a.end;
    const slotText = (s) => `${PP.DAYS[s.day]} ${PP.fmtTime(s.start).replace(" ", "")}–${PP.fmtTime(s.end).replace(" ", "")}`;

    PP.renderPlanner = async () => {
        if (document.getElementById("pp-planner")) return;
        const mount = document.querySelector("#main-content > .row > div") || document.getElementById("main-content");
        if (!mount || !PP.parseOffered(document)) return;
        const { icon, head, roomChip } = PP.ui;
        const root = document.createElement("section");
        root.id = "pp-planner";
        root.className = "pp-dash pp-injected";
        root.innerHTML = `<div class="pp-card">${head("grid", "Registration planner")}
            <div class="pp-pl-loading">
                <div class="pp-pl-load-head">
                    <span class="pp-pl-spinner"></span>
                    <div><b>Offered sections load hocche…</b><span>Sob section ene planner sajano hocche — boro list, ektu somoy lagte pare</span></div>
                </div>
                <div class="pp-sk pp-sk-search"></div>
                <div class="pp-pl-load-pills"><i class="pp-sk"></i><i class="pp-sk"></i><i class="pp-sk"></i><i class="pp-sk"></i><i class="pp-sk"></i></div>
                <div class="pp-pl-load-grid">
                    <div class="pp-pl-load-col"><div class="pp-sk pp-sk-card"></div><div class="pp-sk pp-sk-card"></div><div class="pp-sk pp-sk-card"></div></div>
                    <div class="pp-sk pp-sk-side"></div>
                </div>
            </div>
        </div>`;
        mount.prepend(root);

        // The page table is paginated client-side, so read the full list from the server HTML.
        let offered = null;
        try {
            const res = await fetch(location.href, { credentials: "include" });
            offered = PP.parseOffered(new DOMParser().parseFromString(await res.text(), "text/html"));
        } catch {}
        if (!offered || !offered.sections.length) offered = PP.parseOffered(document);
        if (!offered || !offered.sections.length) {
            root.innerHTML = `<div class="pp-card">${head("grid", "Registration planner")}<div class="pp-empty-note">Couldn't read the offered sections.</div></div>`;
            return;
        }
        const storeKey = `plan:${offered.semester || "current"}`;
        const statuses = [...new Set(offered.sections.map((s) => s.status))].filter(Boolean);
        const state = { q: "", status: new Set(DEFAULT_STATUS.filter((s) => statuses.includes(s))), hideFull: false, hideClash: false, plan: [] };

        root.innerHTML = `
            <div class="pp-card pp-pl">
                ${head("grid", "Registration planner", `${offered.sections.length} sections${offered.semester ? ` · ${esc(PP.semLabel(offered.semester))}` : ""}`)}
                <p class="pp-pl-intro">Search courses, add sections to your plan and spot time clashes before registration opens. This only plans; it never registers you.</p>
                <div class="pp-pl-tools">
                    <input type="search" class="pp-input pp-pl-q" placeholder="Search by course name, class ID or section…" aria-label="Search sections">
                    <div class="pp-pl-filters">
                        ${statuses.map((s) => `<label class="pp-pill"><input type="checkbox" value="${esc(s)}" ${state.status.has(s) ? "checked" : ""}><span>${esc(s)}</span></label>`).join("")}
                        <label class="pp-pill"><input type="checkbox" data-opt="hideFull"><span>Hide full</span></label>
                        <label class="pp-pill"><input type="checkbox" data-opt="hideClash"><span>Hide clashes</span></label>
                    </div>
                </div>
                <div class="pp-pl-layout">
                    <div class="pp-pl-results"></div>
                    <div class="pp-pl-side">
                        <div class="pp-pl-side-head"><b>My plan</b><span class="pp-pl-count"></span></div>
                        <div class="pp-pl-list"></div>
                        <div class="pp-pl-actions"><button type="button" class="pp-btn pp-btn-ghost pp-pl-copy">Copy plan</button><button type="button" class="pp-btn pp-btn-ghost pp-pl-image">Image</button><button type="button" class="pp-btn pp-btn-ghost pp-pl-clear">Clear</button></div>
                        <div class="pp-pl-grid"></div>
                    </div>
                </div>
            </div>`;

        const $ = (sel) => root.querySelector(sel);
        const save = () => chrome.storage.local.set({ [storeKey]: state.plan });
        const clashesOf = (sec) => state.plan.filter((p) => p.id !== sec.id && p.title !== sec.title && p.slots.some((ps) => sec.slots.some((s) => overlap(s, ps))));
        const inPlan = (sec) => state.plan.some((p) => p.id === sec.id);
        const sameCourse = (sec) => state.plan.find((p) => p.title === sec.title && p.id !== sec.id);

        const drawResults = () => {
            const q = state.q.trim().toLowerCase();
            const box = $(".pp-pl-results");
            if (q.length < 2) {
                box.innerHTML = `<div class="pp-empty-note">Type at least 2 letters to search, for example “data structure” or “OOAD”.</div>`;
                return;
            }
            const words = q.split(/\s+/);
            const hits = offered.sections.filter((s) => {
                const hay = `${s.title} ${s.section} ${s.id}`.toLowerCase();
                if (!words.every((w) => hay.includes(w))) return false;
                if (!state.status.has(s.status)) return false;
                if (state.hideFull && s.capacity && s.count >= s.capacity) return false;
                if (state.hideClash && !inPlan(s) && clashesOf(s).length) return false;
                return true;
            });
            const groups = new Map();
            for (const s of hits) {
                if (!groups.has(s.title)) groups.set(s.title, []);
                groups.get(s.title).push(s);
            }
            const shown = [...groups.entries()].slice(0, 25);
            box.innerHTML = shown.length
                ? `<div class="pp-pl-hint">${hits.length} section${hits.length === 1 ? "" : "s"} in ${groups.size} course${groups.size === 1 ? "" : "s"}${groups.size > shown.length ? ` · showing first ${shown.length}` : ""}</div>` +
                  shown
                      .map(
                          ([title, secs]) => `<div class="pp-pl-group">
                            <div class="pp-pl-gh"><b>${esc(PP.titleCase(title))}</b><span>${secs.length} section${secs.length === 1 ? "" : "s"}</span></div>
                            <div class="pp-pl-secs">${secs
                                .map((s) => {
                                    const added = inPlan(s);
                                    const clash = added ? [] : clashesOf(s);
                                    const swap = !added && sameCourse(s);
                                    const full = s.capacity && s.count >= s.capacity;
                                    const label = added ? "✓ Added" : clash.length ? `Clash · ${esc(PP.titleCase(clash[0].title).slice(0, 18))} [${esc(clash[0].section)}]` : swap ? `Swap for [${esc(swap.section)}]` : "+ Add";
                                    return `<div class="pp-pl-sec ${added ? "is-added" : ""} ${clash.length ? "is-clash" : ""} ${full ? "is-full" : ""}" data-id="${esc(s.id)}">
                                        <div class="pp-pl-sec-top"><b>[${esc(s.section)}]</b><span class="pp-st st-${esc(s.status.toLowerCase())}">${esc(s.status)}</span><span class="pp-seats" title="Students / capacity">${s.count}/${s.capacity}</span></div>
                                        <div class="pp-pl-times">${s.slots.map((x) => `<span>${slotText(x)} · ${roomChip(x.room)}</span>`).join("") || "<span>Time TBA</span>"}</div>
                                        <button type="button" class="pp-pl-add" data-act="${added ? "remove" : "add"}" ${clash.length ? "disabled" : ""}>${label}</button>
                                    </div>`;
                                })
                                .join("")}</div>
                        </div>`
                      )
                      .join("")
                : `<div class="pp-empty-note">No sections match. Try another name or turn on more statuses.</div>`;
        };

        const seatLine = (p) => {
            if (!p.capacity) return "";
            const left = p.capacity - p.count;
            return `<span class="pp-pl-item-seats ${left <= 0 ? "is-full" : ""}">Seats ${p.count}/${p.capacity} · ${left > 0 ? `left ${left}` : "Full"}</span>`;
        };

        const drawPlan = () => {
            $(".pp-pl-count").textContent = state.plan.length ? `${state.plan.length} course${state.plan.length === 1 ? "" : "s"}` : "";
            root.querySelectorAll(".pp-pl-copy, .pp-pl-image").forEach((b) => (b.disabled = !state.plan.length));
            const clashIds = new Set();
            state.plan.forEach((a) => state.plan.forEach((b) => a.id !== b.id && a.slots.some((x) => b.slots.some((y) => overlap(x, y))) && clashIds.add(a.id)));
            $(".pp-pl-list").innerHTML = state.plan.length
                ? state.plan
                      .map(
                          (p) => `<div class="pp-pl-item ${clashIds.has(p.id) ? "is-clash" : ""}">
                            <div><b>${esc(PP.titleCase(p.title))} [${esc(p.section)}]</b><span>${p.slots.map(slotText).join(" · ") || "Time TBA"}</span>${seatLine(p)}</div>
                            <button type="button" class="pp-pl-del" data-id="${esc(p.id)}" aria-label="Remove">×</button>
                          </div>`
                      )
                      .join("")
                : `<div class="pp-empty-note">Add sections from the search results.</div>`;

            const used = new Set(state.plan.flatMap((p) => p.slots.map((s) => s.day)));
            const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => d <= 4 || used.has(d));
            const lo = Math.min(DAY_START, ...state.plan.flatMap((p) => p.slots.map((s) => s.start)));
            const hi = Math.max(17 * 60, ...state.plan.flatMap((p) => p.slots.map((s) => s.end)), lo + 60);
            const end = Math.min(DAY_END + 60, Math.ceil(hi / 60) * 60);
            const height = (end - lo) * PX;
            const hours = [];
            for (let t = Math.ceil(lo / 60) * 60; t <= end; t += 60) hours.push(t);
            $(".pp-pl-grid").innerHTML = !state.plan.length
                ? ""
                : `<div class="pp-tt" style="--cols:${days.length}">
                    <div class="pp-tt-head"><span></span>${days.map((d) => `<span>${PP.DAYS[d]}</span>`).join("")}</div>
                    <div class="pp-tt-body" style="height:${height}px">
                        <div class="pp-tt-axis">${hours.map((t) => `<span style="top:${(t - lo) * PX}px">${PP.fmtTime(t).replace(":00", "")}</span>`).join("")}</div>
                        ${days
                            .map(
                                (d) => `<div class="pp-tt-col">${hours.map((t) => `<i style="top:${(t - lo) * PX}px"></i>`).join("")}${state.plan
                                    .flatMap((p) => p.slots.filter((s) => s.day === d).map((s) => ({ p, s })))
                                    .map(
                                        ({ p, s }) => `<div class="pp-tt-block ${clashIds.has(p.id) ? "is-clash" : ""}" style="top:${(s.start - lo) * PX}px;height:${Math.max(18, (s.end - s.start) * PX)}px" title="${esc(PP.titleCase(p.title))} [${esc(p.section)}] · ${slotText(s)} · ${esc(s.room)}">
                                            <b>${esc(PP.titleCase(p.title))}</b><span>${PP.fmtTime(s.start)} · ${esc(s.room)}</span></div>`
                                    )
                                    .join("")}</div>`
                            )
                            .join("")}
                    </div>
                  </div>
                  ${clashIds.size ? `<div class="pp-pl-warn">⚠ Some classes overlap. Pick another section for the red ones.</div>` : `<div class="pp-pl-ok">✓ No time clashes</div>`}`;
        };

        const redraw = () => {
            drawResults();
            drawPlan();
        };

        /* Plan as a shareable PNG: one card per course — name + section,
           time/room lines, and the seat count on the right
           ("38/40" with "left 2" under it). Same look as the routine export. */
        const exportPlanImage = () => {
            if (!state.plan.length) return;
            const clashIds = new Set();
            state.plan.forEach((a) => state.plan.forEach((b) => a.id !== b.id && a.slots.some((x) => b.slots.some((y) => overlap(x, y))) && clashIds.add(a.id)));
            const W = 920, PAD = 40, ROW_H = 88, GAP = 12, SCALE = 2;
            const H = 132 + state.plan.length * (ROW_H + GAP) + 52;
            const c = document.createElement("canvas");
            c.width = W * SCALE;
            c.height = H * SCALE;
            const x = c.getContext("2d");
            x.scale(SCALE, SCALE);
            x.fillStyle = "#ffffff";
            x.fillRect(0, 0, W, H);
            const grad = x.createLinearGradient(0, 0, W, 0);
            grad.addColorStop(0, "#1d6ff2");
            grad.addColorStop(1, "#4f46e5");
            x.fillStyle = grad;
            x.fillRect(0, 0, W, 8);
            x.fillStyle = "#0f172a";
            x.font = "800 30px system-ui, 'Segoe UI', Roboto, sans-serif";
            x.fillText("My Registration Plan", PAD, 58);
            x.font = "400 16px system-ui, 'Segoe UI', Roboto, sans-serif";
            x.fillStyle = "#64748b";
            const sub = [PP.semLabel(offered.semester || ""), `${state.plan.length} course${state.plan.length === 1 ? "" : "s"}`, clashIds.size ? `${clashIds.size} clash` : "no clashes"].filter(Boolean).join(" · ");
            x.fillText(sub || "AIUB Portal Plus", PAD, 86);
            const rr = (rx, ry, rw, rh, r) => {
                x.beginPath();
                x.moveTo(rx + r, ry);
                x.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
                x.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
                x.arcTo(rx, ry + rh, rx, ry, r);
                x.arcTo(rx, ry, rx + rw, ry, r);
                x.closePath();
            };
            const fit = (text, maxW) => {
                let t = String(text);
                if (x.measureText(t).width <= maxW) return t;
                while (t.length && x.measureText(t + "…").width > maxW) t = t.slice(0, -1);
                return t + "…";
            };
            let y = 112;
            for (const p of state.plan) {
                const clash = clashIds.has(p.id);
                rr(PAD, y, W - PAD * 2, ROW_H, 14);
                x.fillStyle = clash ? "#fef2f2" : "#f8fafc";
                x.fill();
                x.strokeStyle = clash ? "#fca5a5" : "#e2e8f0";
                x.lineWidth = 1.5;
                x.stroke();
                x.fillStyle = "#0f172a";
                x.font = "700 19px system-ui, 'Segoe UI', Roboto, sans-serif";
                x.fillText(fit(`${PP.titleCase(p.title)} [${p.section}]`, W - PAD * 2 - 150), PAD + 18, y + 34);
                x.font = "400 14.5px system-ui, 'Segoe UI', Roboto, sans-serif";
                x.fillStyle = "#64748b";
                const times = p.slots.map((s) => `${slotText(s)} · ${s.room}`).join("   ");
                x.fillText(fit(times || "Time TBA", W - PAD * 2 - 150), PAD + 18, y + 62);
                if (p.capacity) {
                    const left = p.capacity - p.count;
                    x.textAlign = "right";
                    x.fillStyle = "#0f172a";
                    x.font = "800 21px system-ui, 'Segoe UI', Roboto, sans-serif";
                    x.fillText(`${p.count}/${p.capacity}`, W - PAD - 18, y + 36);
                    x.font = "700 13.5px system-ui, 'Segoe UI', Roboto, sans-serif";
                    x.fillStyle = left > 0 ? "#059669" : "#dc2626";
                    x.fillText(left > 0 ? `left ${left}` : "FULL", W - PAD - 18, y + 62);
                    x.textAlign = "left";
                }
                if (clash) {
                    x.fillStyle = "#dc2626";
                    x.font = "700 12px system-ui, 'Segoe UI', Roboto, sans-serif";
                    x.fillText("⚠ TIME CLASH", PAD + 18, y + 80);
                }
                y += ROW_H + GAP;
            }
            x.fillStyle = "#94a3b8";
            x.font = "400 13px system-ui, 'Segoe UI', Roboto, sans-serif";
            x.fillText("Made with AIUB Portal Plus · Plan only — actual registration happens on the portal", PAD, H - 18);
            const a = document.createElement("a");
            a.download = `registration-plan-${(offered.semester || "aiub").replace(/[^\w]+/g, "-").toLowerCase()}.png`;
            a.href = c.toDataURL("image/png");
            a.click();
        };

        let t = null;
        $(".pp-pl-q").addEventListener("input", (e) => {
            state.q = e.target.value;
            clearTimeout(t);
            t = setTimeout(drawResults, 140);
        });
        root.querySelector(".pp-pl-filters").addEventListener("change", (e) => {
            const opt = e.target.dataset.opt;
            if (opt) state[opt] = e.target.checked;
            else if (e.target.checked) state.status.add(e.target.value);
            else state.status.delete(e.target.value);
            drawResults();
        });
        root.addEventListener("click", (e) => {
            const add = e.target.closest(".pp-pl-add");
            const del = e.target.closest(".pp-pl-del");
            if (add) {
                const id = add.closest(".pp-pl-sec").dataset.id;
                const sec = offered.sections.find((s) => s.id === id);
                if (add.dataset.act === "remove") state.plan = state.plan.filter((p) => p.id !== id);
                else if (sec) state.plan = [...state.plan.filter((p) => p.title !== sec.title), sec];
                save();
                redraw();
            } else if (del) {
                state.plan = state.plan.filter((p) => p.id !== del.dataset.id);
                save();
                redraw();
            } else if (e.target.closest(".pp-pl-clear")) {
                state.plan = [];
                save();
                redraw();
            } else if (e.target.closest(".pp-pl-copy")) {
                const seatTxt = (p) => (p.capacity ? ` · Seats ${p.count}/${p.capacity} (${p.capacity - p.count > 0 ? `left ${p.capacity - p.count}` : "Full"})` : "");
                const text = state.plan.map((p) => `${PP.titleCase(p.title)} [${p.section}] (${p.id}) — ${p.slots.map((s) => `${slotText(s)} ${s.room}`).join(", ")}${seatTxt(p)}`).join("\n");
                navigator.clipboard
                    .writeText(text || "Empty plan")
                    .then(() => {
                        const b = e.target.closest(".pp-pl-copy");
                        b.textContent = "Copied ✓";
                        setTimeout(() => (b.textContent = "Copy plan"), 1500);
                    })
                    .catch(() => {
                        const b = e.target.closest(".pp-pl-copy");
                        b.textContent = "Copy failed";
                        setTimeout(() => (b.textContent = "Copy plan"), 1500);
                    });
            } else if (e.target.closest(".pp-pl-image")) {
                exportPlanImage();
            }
        });

        chrome.storage.local.get({ [storeKey]: [] }, (r) => {
            state.plan = Array.isArray(r[storeKey]) ? r[storeKey] : [];
            redraw();
        });
    };
})();
