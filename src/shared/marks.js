(() => {
    "use strict";
    const PP = globalThis.PP;
    const esc = (s) => PP.esc(s);
    const TARGETS = ["A+", "A", "B+", "B", "C+", "C", "D+", "D"];

    const fmt1 = (n) => (Math.round(n * 10) / 10).toString();

    PP.courseDone = (course) => !!course && course.terms.length > 0 && course.terms.every((t) => Number.isFinite(t.pct));

    PP.defaultAssume = (term) => {
        if (term.partial && term.partial.max > 0) return Math.round((term.partial.got / term.partial.max) * 100);
        return 70;
    };

    PP.courseTotal = (course, assumed = {}) => {
        let total = 0;
        for (const t of course.terms) {
            const pct = Number.isFinite(t.pct) ? t.pct : assumed[t.key];
            if (!Number.isFinite(pct) || !Number.isFinite(t.contrib)) return null;
            total += (t.contrib * pct) / 100;
        }
        return total;
    };

    PP.finalNeeds = (course, assumed = {}) => {
        const open = course.terms.filter((t) => !Number.isFinite(t.pct) && !Number.isFinite(assumed[t.key]));
        let known = 0;
        for (const t of course.terms) {
            const pct = Number.isFinite(t.pct) ? t.pct : assumed[t.key];
            if (Number.isFinite(pct)) known += ((t.contrib || 0) * pct) / 100;
        }
        const openContrib = open.reduce((a, t) => a + (t.contrib || 0), 0);
        const target = open.length === 1 ? open[0] : null;
        return TARGETS.map((grade) => {
            const min = PP.GRADING.V3.scale.find((g) => g.grade === grade).min;
            if (!openContrib) return { grade, state: known >= min ? "secured" : "missed" };
            // Rounded to 6 decimals so float noise (71.00000000001) can't
            // push the Math.ceil shown on the tile one mark too high.
            const pct = Math.round(((min - known) / openContrib) * 100 * 1e6) / 1e6;
            if (pct <= 0) return { grade, state: "secured" };
            if (pct > 100) return { grade, state: "impossible", pct };
            return { grade, state: "need", pct, raw: target && target.total ? (pct / 100) * target.total : null, outOf: target ? target.total : null };
        });
    };

    const itemRows = (items, depth = 0) =>
        items
            .map((it) => {
                const val = Number.isFinite(it.score) ? `${fmt1(it.score)}<small>/${fmt1(it.total)}</small>` : `<small>–/${fmt1(it.total || 0)}</small>`;
                const pct = Number.isFinite(it.score) && it.total ? Math.min(100, (it.score / it.total) * 100) : 0;
                return `<div class="pp-mk-item" style="--d:${depth}"><span>${esc(it.title)}</span><i class="pp-mk-mini"><b style="width:${pct}%"></b></i><em>${val}</em></div>${it.items?.length ? itemRows(it.items, depth + 1) : ""}`;
            })
            .join("");

    // Colour family for a letter grade: A+/A green, B+/B blue, C+/C amber, D+/D/F red.
    const tier = (grade) => ({ A: "a", B: "b", C: "c", D: "d" })[String(grade || "").charAt(0)] || "f";

    const termRow = (t, assumed, isTarget) => {
        const pct = Number.isFinite(t.pct) ? t.pct : null;
        const meta = `${t.contrib ?? "?"}% of course${t.bonus > 0 ? ` · <span class="pp-mk-bonus">+${fmt1(t.bonus)} bonus</span>` : ""}`;
        let right;
        if (pct !== null) {
            const grade = t.grade || PP.gradeFromMarks(pct)?.grade || "";
            // The pct is the score inside this term (marks out of 100, in %).
            // What lands in the course total is pct x the term's weight —
            // e.g. Mid 69% at 40% weight = 27.6 out of 40 course points.
            const pts = Number.isFinite(t.contrib) ? (t.contrib * pct) / 100 : null;
            right = `<div class="pp-mk-score"><b>${fmt1(pct)}</b><em>marks</em>${grade ? `<span class="pp-mk-g is-${tier(grade)}">${esc(grade)}</span>` : ""}</div>${pts !== null ? `<small>${fmt1(pts)} / ${fmt1(t.contrib)} pts</small>` : ""}`;
        } else if (isTarget) {
            right = `<span class="pp-mk-pending">${t.partial ? `so far ${fmt1(t.partial.got)}/${fmt1(t.partial.max)}` : "Not published"}</span>`;
        } else {
            const so = t.partial ? `so far ${fmt1(t.partial.got)}/${fmt1(t.partial.max)}` : "not published";
            right = `<label class="pp-mk-assume" title="Expected ${esc(t.label)} marks out of 100"><span>${so} · expect</span><input type="number" class="pp-input" data-term="${esc(t.key)}" min="0" max="100" step="1" value="${assumed[t.key] ?? ""}"> marks</label>`;
        }
        return `<div class="pp-mk-term${pct === null ? " is-open" : ""}">
            <div class="pp-mk-term-top">
                <div class="pp-mk-term-name"><b>${esc(t.label)}</b><span>${meta}</span></div>
                <div class="pp-mk-term-val">${right}</div>
            </div>
            <div class="pp-bar"><i style="width:${pct ?? 0}%"></i></div>
        </div>`;
    };

    const block = (c, i, assumed, compact = false) => {
        const done = PP.courseDone(c);
        const split = c.terms.map((t) => `${t.label} ${t.contrib ?? "?"}%`).join(" · ");
        const parts = c.terms.flatMap((t) => (t.items?.length ? [`<div class="pp-mk-group">${esc(t.label)}</div>${itemRows(t.items)}`] : []));
        const openTerms = c.terms.filter((t) => !Number.isFinite(t.pct));
        const final = openTerms[openTerms.length - 1] || c.terms[c.terms.length - 1];
        return `<div class="pp-mk${compact ? " pp-mk-compact" : ""}" data-i="${i}">
            <div class="pp-mk-head">
                <div class="pp-mk-title"><b title="${esc(PP.titleCase(c.title))}">${esc(PP.titleCase(c.title))}</b><span>${c.section ? `Sec ${esc(c.section)} · ` : ""}${esc(split)}</span></div>
                ${done && c.grade ? `<span class="pp-mk-grade">${esc(c.grade)}${Number.isFinite(c.score) ? ` · ${fmt1(c.score)}` : ""}</span>` : `<span class="pp-mk-grade is-live">In progress</span>`}
            </div>
            <div class="pp-mk-terms">${c.terms.map((t) => termRow(t, assumed, !done && t === final)).join("")}</div>
            ${parts.length ? `<details class="pp-mk-parts"><summary>Marks breakdown</summary>${parts.join("")}</details>` : ""}
            ${
                done
                    ? ""
                    : `<div class="pp-mk-need-wrap">
                        <div class="pp-mk-label">${esc(final?.label || "Final")} marks needed for</div>
                        <div class="pp-mk-need"></div>
                      </div>
                      ${
                          compact
                              ? ""
                              : `<div class="pp-mk-whatif">
                        <span>If ${esc(final?.label || "Final")} =</span>
                        <input type="range" min="0" max="100" step="1" value="70" aria-label="Expected ${esc(final?.label || "final")} score">
                        <b class="pp-mk-wi-pct">70 marks</b>
                        <span class="pp-mk-wi-out"></span>
                      </div>`
                      }`
            }
        </div>`;
    };

    PP.renderMarks = (root, courses, { emptyText = "Marks will appear once your teachers publish them.", compact = false } = {}) => {
        root.classList.add("pp-marks");
        const list = (courses || []).filter((c) => c && c.terms?.length);
        if (!list.length) {
            root.innerHTML = `<div class="pp-empty-note">${esc(emptyText)}</div>`;
            return;
        }
        const assumed = list.map((c) => {
            const a = {};
            const open = c.terms.filter((t) => !Number.isFinite(t.pct));
            open.slice(0, Math.max(0, open.length - 1)).forEach((t) => (a[t.key] = PP.defaultAssume(t)));
            return a;
        });
        root.innerHTML = list.map((c, i) => block(c, i, assumed[i], compact)).join("");

        const update = (el) => {
            const i = Number(el.dataset.i);
            const c = list[i];
            if (PP.courseDone(c)) return;
            const a = assumed[i];
            const needs = PP.finalNeeds(c, a);
            el.querySelector(".pp-mk-need").innerHTML = needs
                .map((n) => {
                    const body =
                        n.state === "secured"
                            ? `<b>✓</b><em>secured</em>`
                            : n.state === "impossible" || n.state === "missed"
                              ? `<b>✗</b><em>not possible</em>`
                              : `<b>${Math.ceil(n.pct)}</b><em>marks</em><small>${n.raw !== null && n.outOf ? `${fmt1(Math.ceil(n.raw * 10) / 10)}/${fmt1(n.outOf)} pts` : "of final"}</small>`;
                    return `<div class="pp-mk-chip is-${n.state} is-${tier(n.grade)}"><span>${n.grade}</span>${body}</div>`;
                })
                .join("");
            const range = el.querySelector('input[type="range"]');
            if (!range) return; // compact cards have no what-if slider
            const open = c.terms.filter((t) => !Number.isFinite(t.pct) && !Number.isFinite(a[t.key]));
            const wi = Number(range.value);
            const trial = { ...a };
            open.forEach((t) => (trial[t.key] = wi));
            const total = PP.courseTotal(c, trial);
            el.querySelector(".pp-mk-wi-pct").textContent = `${wi} marks`;
            const g = total === null ? null : PP.gradeFromMarks(total, "V3");
            el.querySelector(".pp-mk-wi-out").innerHTML = total === null ? "" : `→ total <b>${fmt1(total)}</b> · <b class="pp-mk-wi-grade" data-f="${g.grade === "F" ? "1" : ""}">${g.grade}</b>`;
        };

        root.querySelectorAll(".pp-mk").forEach(update);
        root.addEventListener("input", (e) => {
            const el = e.target.closest(".pp-mk");
            if (!el) return;
            if (e.target.dataset.term) {
                const v = parseFloat(e.target.value);
                const ok = e.target.value === "" || (v >= 0 && v <= 100);
                e.target.classList.toggle("is-invalid", !ok);
                const a = assumed[Number(el.dataset.i)];
                if (ok && e.target.value !== "") a[e.target.dataset.term] = v;
                else delete a[e.target.dataset.term];
            }
            update(el);
        });
    };
})();
