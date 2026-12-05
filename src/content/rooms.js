(() => {
    "use strict";
    const PP = globalThis.PP;
    const FULL = /^(?:D[NSEW]\d{4}|\d{4})$/i;
    const INLINE = /(Room\s*:?\s*)(D[NSEW]\d{4}|\d{4})\b/g;
    let pop = null;
    let anchor = null;

    PP.closeRoomPop = () => {
        pop?.remove();
        pop = null;
        anchor = null;
    };

    const chipEl = (code) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pp-room-chip pp-unwrap";
        b.dataset.ppRoom = code;
        b.title = `Where is ${code}?`;
        b.textContent = code;
        return b;
    };

    const open = (el) => {
        if (anchor === el) return PP.closeRoomPop();
        PP.closeRoomPop();
        pop = document.createElement("div");
        pop.className = "pp-room-pop pp-injected";
        pop.setAttribute("role", "dialog");
        pop.innerHTML = PP.roomCard(el.dataset.ppRoom);
        document.body.appendChild(pop);
        anchor = el;
        const r = el.getBoundingClientRect();
        const w = pop.offsetWidth;
        const h = pop.offsetHeight;
        const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2));
        let top = r.bottom + 8;
        if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 8);
        pop.style.left = `${left + window.scrollX}px`;
        pop.style.top = `${top + window.scrollY}px`;
    };

    document.addEventListener(
        "click",
        (e) => {
            const chip = e.target.closest("[data-pp-room]");
            if (chip && document.documentElement.classList.contains("pp-on")) {
                e.preventDefault();
                e.stopPropagation();
                open(chip);
                return;
            }
            if (pop && !e.target.closest(".pp-room-pop")) PP.closeRoomPop();
        },
        true
    );
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") PP.closeRoomPop();
    });

    PP.enhanceRooms = () => {
        const main = document.getElementById("main-content");
        if (!main) return;
        for (const t of main.querySelectorAll("table")) {
            if (t.closest(".pp-injected, .fc")) continue;
            const head = t.rows[0];
            if (!head) continue;
            const idx = [...head.cells].findIndex((c) => /^room/i.test(c.textContent.trim()));
            if (idx < 0) continue;
            for (const row of [...t.rows].slice(1)) {
                const cell = row.cells[idx];
                if (!cell || cell.querySelector(".pp-room-chip")) continue;
                const code = cell.textContent.trim();
                if (!FULL.test(code)) continue;
                cell.textContent = "";
                cell.appendChild(chipEl(code.toUpperCase()));
            }
        }
        const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) => {
                INLINE.lastIndex = 0;
                if (!INLINE.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
                return n.parentElement.closest(".pp-injected, .pp-room-chip, script, style, .fc, select, option, textarea") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const n of nodes) {
            const s = n.nodeValue;
            const frag = document.createDocumentFragment();
            let last = 0;
            INLINE.lastIndex = 0;
            for (const m of s.matchAll(INLINE)) {
                frag.append(s.slice(last, m.index + m[1].length));
                frag.append(chipEl(m[2].toUpperCase()));
                last = m.index + m[0].length;
            }
            frag.append(s.slice(last));
            n.replaceWith(frag);
        }
    };

    PP.unwrapRooms = () => {
        document.querySelectorAll(".pp-unwrap").forEach((b) => b.replaceWith(document.createTextNode(b.textContent)));
        document.getElementById("main-content")?.normalize();
    };
})();
