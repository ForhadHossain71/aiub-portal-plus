(() => {
    "use strict";
    const PP = globalThis.PP;

    PP.decodeHtml = (s) =>
        String(s || "")
            .replace(/&nbsp;/g, " ")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&#39;|&#x27;/g, "'")
            .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
            .replace(/&amp;/g, "&");

    PP.stripTags = (s) => PP.decodeHtml(String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ")).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

    const attr = (tag, name) => {
        const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
        return m ? (m[2] ?? m[3] ?? "") : "";
    };

    /* Works without a DOM so the background worker can use it too. */
    PP.parseSectionUpdatesHtml = (html) => {
        const items = [];
        const notesAt = html.indexOf('id="notesTab"');
        const noticesAt = html.indexOf('id="noticesTab"');
        if (notesAt >= 0) {
            const part = html.slice(notesAt, noticesAt > notesAt ? noticesAt : undefined);
            for (const m of part.matchAll(/<a[^>]+href="([^"]*DownloadDocument[^"]*)"[^>]*>([\s\S]*?)<\/a>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) {
                items.push({ type: "note", title: PP.stripTags(m[2]), date: PP.stripTags(m[3]), href: PP.decodeHtml(m[1]) });
            }
        }
        if (noticesAt >= 0) {
            const part = html.slice(noticesAt);
            for (const m of part.matchAll(/<(\w+)\b[^>]*\bclass\s*=\s*"[^"]*\bnotice\b[^"]*"[^>]*>/gi)) {
                const tag = m[0];
                const subject = attr(tag, "data-subject");
                const after = part.slice(m.index + tag.length);
                const inner = /^([\s\S]*?)<\/\w+>/.exec(after);
                const date = /<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(after);
                items.push({
                    type: "notice",
                    title: PP.stripTags(subject ? PP.decodeHtml(subject) : inner ? inner[1] : "") || "Notice",
                    body: PP.stripTags(PP.decodeHtml(attr(tag, "data-description"))).slice(0, 400),
                    date: date ? PP.stripTags(date[1]) : ""
                });
            }
        }
        return items;
    };

    const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    PP.parseLooseDate = (s) => {
        let m = /(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s || "");
        if (m && MON[m[2].toLowerCase()] !== undefined) {
            const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
            return new Date(y, MON[m[2].toLowerCase()], Number(m[1]), Number(m[4] || 0), Number(m[5] || 0));
        }
        m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s || "");
        if (m) return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
        return null;
    };

    PP.updateId = (u) => [u.type, u.code || u.course, u.title, u.date].join("|");
    PP.updateTime = (u) => {
        const d = PP.parseLooseDate(u.date);
        return d ? d.getTime() : u.foundAt || 0;
    };

    PP.mergeUpdates = async (found) => {
        const st = await chrome.storage.local.get({ updates: [], knownIds: null, seenIds: [] });
        const firstRun = st.knownIds === null;
        const known = new Set(st.knownIds || []);
        const seen = new Set(st.seenIds || []);
        const prev = new Map((st.updates || []).map((u) => [u.id, u]));
        const now = Date.now();
        const fresh = [];
        const list = found.map((u) => {
            const id = PP.updateId(u);
            const item = { ...u, id, foundAt: prev.get(id)?.foundAt || (firstRun ? 0 : now) };
            if (!known.has(id)) {
                known.add(id);
                if (firstRun) seen.add(id);
                else fresh.push(item);
            }
            return item;
        });
        list.sort((a, b) => PP.updateTime(b) - PP.updateTime(a));
        await chrome.storage.local.set({
            updates: list.slice(0, 80),
            knownIds: [...known].slice(-800),
            seenIds: [...seen].slice(-800),
            updatesCheckedAt: now
        });
        return fresh;
    };

    PP.markUpdatesSeen = async () => {
        const st = await chrome.storage.local.get({ updates: [], seenIds: [] });
        const seen = new Set(st.seenIds);
        st.updates.forEach((u) => seen.add(u.id));
        await chrome.storage.local.set({ seenIds: [...seen].slice(-800) });
    };

    PP.unseenCount = (updates, seenIds) => {
        const seen = new Set(seenIds || []);
        return (updates || []).filter((u) => !seen.has(u.id)).length;
    };
})();
