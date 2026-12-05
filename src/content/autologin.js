/* AIUB Portal Plus — Auto Login + CAPTCHA Solver
   Built from a full analysis of real AIUB CAPTCHAs
   (17+25, 80-11, 52-36, 26+12, 75-39, 14+26). What the CAPTCHA really is:
   blue serif-italic glyphs made of dot clusters, punched by a light dot
   lattice, with scattered blue noise, and the whole line sometimes sits
   on a wavy baseline (glyphs at different heights / slight rotations).
   Local tests of every stage (same algorithms as below) showed:
   - A blur + threshold at full resolution turns the dot clusters into
     solid glyphs and the lattice vanishes; small specks are removed by
     connected-component size filtering. Threshold 165 segments best,
     185/200 recover faint glyphs (75-39, 14+26 are faint).
   - No single read wins on every CAPTCHA: glyph-by-glyph voting solved
     17+25 and 80-11 exactly, whole-line reads solved 75-39, and reads
     disagree on hard ones. So the solver only fills in on CONSENSUS:
       (a) the glyph-assembled expression equals a line-read expression, or
       (b) every glyph slot won its vote strongly AND the operator shape
           checks out (+ / − verified from the ink itself), or
       (c) the same expression was read from >=2 different thresholds.
     Anything else is NOT submitted (a wrong submit is what produced the
     "correct math but Invalid Captcha" failures) — instead a fresh
     CAPTCHA is fetched and the next try runs, max 10 tries per page.
   - Operands are at most 2 digits and must be terminated by = / ? / end,
     which kills merged reads like "80-112?" (the ? misread as a digit).
   - No password is stored: the user types it or the browser autofills
     it. The solver only FILLS a consensus answer into the box — it
     never clicks Log In; the user reviews the answer and clicks the
     button themselves. */
(() => {
    "use strict";
    if (!/^\/([Ll]ogin(\/.*)?)?$/.test(location.pathname)) return;

    const $ = (id) => document.getElementById(id);

    const setValue = (el, value) => {
        if (!el || !value) return;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(el, value); else el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
    };

    /* ---------- solving UI ----------
       A minimal Portal Plus card under the CAPTCHA box (styles in
       login.css, #pp-solver): spinning badge + ONE status line —
       "Captcha Auto Solving..." while it works, a short result line
       when it finishes. No timers, no try counters, no step dots.
       While a solve runs, the CAPTCHA box itself gets a scanning
       sweep so the user can SEE it working. */
    const ICON_SPIN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/></svg>`;
    const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
    const ICON_ALERT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V13"/><path d="M12 16.6h.01"/></svg>`;
    let ui = null;

    function uiEnsure() {
        if (ui && document.contains(ui.card)) return ui;
        const form = $("loginForm");
        if (!form) return null;
        const card = document.createElement("div");
        card.id = "pp-solver";
        card.className = "pp-injected";
        card.dataset.state = "scan";
        card.innerHTML = `
            <div class="pp-sv-head">
                <span class="pp-sv-spin">${ICON_SPIN}</span>
                <span class="pp-sv-title">Portal Plus Auto Login</span>
            </div>
            <div class="pp-sv-msg" data-msg>Captcha Auto Solving...</div>`;
        const box = $("captcha");
        if (box && box.parentElement === form) box.after(card);
        else form.appendChild(card);
        ui = {
            card,
            msg: card.querySelector("[data-msg]"),
            spin: card.querySelector(".pp-sv-spin"),
        };
        return ui;
    }

    function setScanning(on) {
        const box = $("captcha");
        if (!box) return;
        box.classList.toggle("pp-scanning", !!on);
        let ov = box.querySelector(".pp-scanline");
        if (on && !ov) { ov = document.createElement("div"); ov.className = "pp-scanline"; box.appendChild(ov); }
        if (!on && ov) ov.remove();
    }

    // phase: "scan" | "read" | "solve" (working) · "ok" | "warn" | "err" (terminal)
    const status = (msg, phase) => {
        const u = uiEnsure();
        if (!u) return;
        if (msg) u.msg.textContent = msg;
        if (!phase) return;
        u.card.dataset.state = phase;
        if (phase === "scan" || phase === "read" || phase === "solve") {
            u.spin.innerHTML = ICON_SPIN;
            setScanning(true);
        } else {
            if (phase === "ok") u.spin.innerHTML = ICON_CHECK;
            if (phase === "warn" || phase === "err") u.spin.innerHTML = ICON_ALERT;
            setScanning(false);
        }
    };

    /* ---------- expression parsing ----------
       Operands are 1-2 digits. A read only counts as "bounded" when the
       second operand is terminated by = ? or the end of the text — that
       rejects merged garbage like "80-112?" or "52-365". */
    const parseExpr = (text) => {
        if (!text) return null;
        let t = String(text).replace(/\s+/g, "").replace(/[—–−]/g, "-").replace(/÷/g, "/");
        // First expression in the text; an operand directly followed by
        // another digit is a merged 3-digit read and is rejected outright.
        const m = t.match(/(?<!\d)(\d{1,2})([+\-x×*\/])(\d{1,2})(?!\d)/);
        if (!m) return null;
        const after = t.slice(m.index + m[0].length, m.index + m[0].length + 2);
        const bounded = after === "" || after.startsWith("=") || after.startsWith("?");
        const a = parseInt(m[1], 10), b = parseInt(m[3], 10);
        let op = m[2];
        if (op === "x" || op === "×") op = "*";
        let ans = null;
        if (op === "+") ans = a + b;
        else if (op === "-") ans = a - b;
        else if (op === "*") ans = a * b;
        else if (op === "/") { if (!b || a % b) return null; ans = a / b; }
        if (ans === null || !Number.isInteger(ans)) return null;
        return { key: `${a}${op}${b}`, ans, bounded };
    };

    /* ---------- OCR workers (LSTM + legacy, both bundled) ---------- */
    let workersPromise = null;
    function getWorkers() {
        if (!workersPromise) {
            workersPromise = (async () => {
                if (typeof Tesseract === "undefined") throw new Error("OCR engine load hoyni");
                const base = chrome.runtime.getURL("src/vendor/tesseract");
                const opts = {
                    workerPath: `${base}/worker.min.js`,
                    corePath: `${base}/core`,
                    langPath: `${base}/lang`,
                    cacheMethod: "none",
                    gzip: true,
                };
                const lstm = await Tesseract.createWorker("eng", 1, opts);   // OEM.LSTM_ONLY
                const legacy = await Tesseract.createWorker("eng", 0, opts); // OEM.TESSERACT_ONLY
                return { lstm, legacy };
            })();
            workersPromise.catch(() => { workersPromise = null; });
        }
        return workersPromise;
    }

    async function ocr(worker, image, psm, whitelist) {
        await worker.setParameters({ tessedit_char_whitelist: whitelist, tessedit_pageseg_mode: psm });
        const { data } = await worker.recognize(image);
        return (data.text || "").trim();
    }

    /* ---------- image analysis: blur -> threshold -> despeckle ----------
       Works at the CAPTCHA's natural resolution (200x70). Two 3x3 box
       blurs approximate a Gaussian: the dot lattice and the holes inside
       the glyphs average away, glyph strokes become solid. Connected
       components smaller than 20 px are noise and are removed. */
    function boxBlur(src, w, h) {
        const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let s = 0, n = 0;
            for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
            tmp[y * w + x] = s / n;
        }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let s = 0, n = 0;
            for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
            out[y * w + x] = s / n;
        }
        return out;
    }

    function despeckle(bin, w, h, minSize) {
        const seen = new Uint8Array(w * h), keep = new Uint8Array(w * h);
        const stack = [];
        for (let p = 0; p < w * h; p++) {
            if (!bin[p] || seen[p]) continue;
            const comp = [];
            stack.length = 0; stack.push(p); seen[p] = 1;
            while (stack.length) {
                const q = stack.pop(); comp.push(q);
                const qx = q % w, qy = (q / w) | 0;
                if (qx > 0 && bin[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1); }
                if (qx < w - 1 && bin[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1); }
                if (qy > 0 && bin[q - w] && !seen[q - w]) { seen[q - w] = 1; stack.push(q - w); }
                if (qy < h - 1 && bin[q + w] && !seen[q + w]) { seen[q + w] = 1; stack.push(q + w); }
            }
            if (comp.length >= minSize) for (const q of comp) keep[q] = 1;
        }
        return keep;
    }

    function analyze(img) {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        let lum = new Float32Array(w * h);
        for (let i = 0, p = 0; i < d.length; i += 4, p++)
            lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        lum = boxBlur(boxBlur(lum, w, h), w, h); // blur twice ≈ gaussian
        const variants = {};
        for (const thr of [165, 185, 200]) {
            const raw = new Uint8Array(w * h);
            for (let p = 0; p < w * h; p++) raw[p] = lum[p] < thr ? 1 : 0;
            variants[thr] = despeckle(raw, w, h, 20);
        }
        return { blur: lum, variants, w, h };
    }

    function canvasFromBinary(bin, w, h, scale) {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        const im = ctx.createImageData(w, h);
        for (let p = 0, i = 0; p < bin.length; p++, i += 4) {
            const v = bin[p] ? 0 : 255;
            im.data[i] = v; im.data[i + 1] = v; im.data[i + 2] = v; im.data[i + 3] = 255;
        }
        ctx.putImageData(im, 0, 0);
        if (!scale || scale === 1) return c;
        const big = document.createElement("canvas");
        big.width = w * scale; big.height = h * scale;
        const bctx = big.getContext("2d");
        bctx.fillStyle = "#fff"; bctx.fillRect(0, 0, big.width, big.height);
        bctx.imageSmoothingEnabled = true;
        bctx.drawImage(c, 0, 0, big.width, big.height);
        return big;
    }

    /* ---------- symbol segmentation on the 165 variant ----------
       Column groups of ink. Then:
       - merge neighbours with gap <=4 when the combined width stays
         <=24 (a digit split in two by a faint middle, e.g. "0");
       - split groups wider than 26 at their thinnest column (two
         glyphs touching, e.g. "14" or "26"). */
    function segment(bin, w, h) {
        const col = new Array(w).fill(0);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bin[y * w + x]) col[x]++;
        const raw = [];
        let s = -1;
        for (let x = 0; x < w; x++) {
            if (col[x] > 0 && s < 0) s = x;
            if (col[x] === 0 && s >= 0) { raw.push([s, x - 1]); s = -1; }
        }
        if (s >= 0) raw.push([s, w - 1]);
        const groups = raw.filter(([a, b]) => b - a + 1 >= 3);
        const merged = [];
        for (const g of groups) {
            const prev = merged[merged.length - 1];
            if (prev && g[0] - prev[1] - 1 <= 4 && g[1] - prev[0] + 1 <= 24) prev[1] = g[1];
            else merged.push([...g]);
        }
        const out = [];
        for (const [x0, x1] of merged) {
            if (x1 - x0 + 1 > 26) {
                let cut = x0 + 5, best = Infinity;
                for (let x = x0 + 5; x <= x1 - 4; x++) if (col[x] < best) { best = col[x]; cut = x; }
                out.push([x0, cut - 1], [cut, x1]);
            } else out.push([x0, x1]);
        }
        return out.map(([x0, x1]) => {
            let y0 = h, y1 = -1;
            const rows = {}, cols = {};
            for (let y = 0; y < h; y++) {
                let n = 0;
                for (let x = x0; x <= x1; x++) if (bin[y * w + x]) n++;
                if (n) { rows[y] = n; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            }
            for (let x = x0; x <= x1; x++) {
                let n = 0;
                for (let y = 0; y < h; y++) if (bin[y * w + x]) n++;
                if (n) cols[x - x0] = n;
            }
            return { x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, rows, cols };
        }).filter((g) => g.y1 >= 0);
    }

    /* Operator by ink shape. "-" : >=70% of the ink sits in a <=4-row
       band with <=20% outside it. "+" : that band exists AND a vertical
       band of similar strength crosses it. "=" : two separate horizontal
       bands (handled by the caller: it is the symbol before "?"). */
    function shapeOp(g) {
        const rows = Object.entries(g.rows).map(([y, n]) => [+y, n]).sort((a, b) => a[0] - b[0]);
        const total = rows.reduce((sum, r) => sum + r[1], 0);
        if (!total) return null;
        let band = null;
        for (let i = 0; i < rows.length; i++) {
            let acc = 0;
            for (let j = i; j < rows.length; j++) {
                acc += rows[j][1];
                if (acc >= 0.7 * total) {
                    if (rows[j][0] - rows[i][0] + 1 <= 4 && (total - acc) / total <= 0.2) band = [rows[i][0], rows[j][0]];
                    break;
                }
            }
            if (band) break;
        }
        if (!band) return null;
        // vertical bar? ink concentrated in a <=5-col band spanning most rows
        const cols = Object.entries(g.cols).map(([x, n]) => [+x, n]).sort((a, b) => a[0] - b[0]);
        let hasVertical = false;
        for (let i = 0; i < cols.length; i++) {
            let acc = 0;
            for (let j = i; j < cols.length; j++) {
                acc += cols[j][1];
                if (acc >= 0.6 * total) {
                    if (cols[j][0] - cols[i][0] + 1 <= 5 && (total - acc) / total <= 0.35) hasVertical = true;
                    break;
                }
            }
            if (hasVertical) break;
        }
        return hasVertical ? "+" : "-";
    }

    function glyphCanvas(an, g, binary) {
        const { blur, variants, w } = an;
        const bin = variants[165];
        const x0 = Math.max(0, g.x0 - 3), y0 = Math.max(0, g.y0 - 3);
        const x1 = Math.min(w - 1, g.x1 + 3), y1 = Math.min(an.h - 1, g.y1 + 3);
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
        const crop = document.createElement("canvas");
        crop.width = cw; crop.height = ch;
        const cctx = crop.getContext("2d");
        const im = cctx.createImageData(cw, ch);
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const p = (y0 + y) * w + (x0 + x), i = (y * cw + x) * 4;
            let v = 255;
            if (bin[p]) v = binary ? 0 : Math.max(0, Math.min(255, Math.round(blur[p])));
            im.data[i] = v; im.data[i + 1] = v; im.data[i + 2] = v; im.data[i + 3] = 255;
        }
        cctx.putImageData(im, 0, 0);
        const scale = 220 / ch;
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(cw * scale)) + 60;
        out.height = 280;
        const octx = out.getContext("2d");
        octx.fillStyle = "#fff"; octx.fillRect(0, 0, out.width, out.height);
        octx.imageSmoothingEnabled = true;
        octx.drawImage(crop, 30, 30, cw * scale, 220);
        return out;
    }

    /* ---------- template fast path ----------
       A template reader (solver-core.js, trained offline on 109 real
       CAPTCHAs) reads the sum directly from the pixels. Its read is only
       ever submitted when an independent OCR line read AGREES with it
       exactly (LSTM first, legacy as the tie-break) AND the submit-time
       guards inside the core do not veto it — the guards catch the two
       correlated shape confusions all readers share (a split italic "2"
       read as "21", a "7" read as "1"). Offline validation: 109 training
       samples + 50 fresh holdout CAPTCHAs, every submitted read correct
       (60/60), ~36-39% of CAPTCHAs decided by this path per try, the
       rest refreshed (max 10 tries). When the template reader cannot
       parse the image at all, the Tesseract consensus solver below
       takes over. A template read that
       parses but finds no agreement is NOT submitted. */
    function voteWinnerKey(entries) {
        const counts = new Map();
        for (const k of entries) counts.set(k, (counts.get(k) || 0) + 1);
        let best = null, bestN = 0;
        for (const k of entries) { const n = counts.get(k); if (n > bestN) { bestN = n; best = k; } }
        return best;
    }

    async function lineReadKey(worker, an) {
        const entries = [];
        for (const thr of [165, 185, 200]) {
            const line = canvasFromBinary(an.variants[thr], an.w, an.h, 4);
            for (const psm of ["6", "7"]) {
                const p = parseExpr(await ocr(worker, line, psm, "0123456789+-x*/= ?"));
                if (p && p.bounded) entries.push(p.key);
            }
        }
        return voteWinnerKey(entries);
    }

    // -> { state: "submit", ans } | { state: "skip" } | { state: "fallback" }
    async function solveTemplateFast(img) {
        if (typeof PPSolver === "undefined" || !PPSolver.solveGuarded) return { state: "fallback" };
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) return { state: "fallback" };
        let t = null;
        try {
            const c = document.createElement("canvas");
            c.width = w; c.height = h;
            const ctx = c.getContext("2d", { willReadFrequently: true });
            ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const id = ctx.getImageData(0, 0, w, h);
            t = PPSolver.solveGuarded({ data: id.data, width: w, height: h });
        } catch { return { state: "fallback" }; }
        if (!t || !t.expr) return { state: "fallback" };
        if (t.veto) return { state: "skip" };
        const { lstm, legacy } = await getWorkers();
        const an = analyze(img);
        status("Captcha Auto Solving...", "scan");
        const L = await lineReadKey(lstm, an);
        if (L === t.expr) return { state: "submit", ans: t.ans };
        const G = await lineReadKey(legacy, an);
        if (G === t.expr) return { state: "submit", ans: t.ans };
        return { state: "skip" };
    }

    async function solveCaptcha(img) {
        if (!img.complete || !img.naturalWidth)
            await new Promise((r) => {
                img.addEventListener("load", r, { once: true });
                img.addEventListener("error", r, { once: true });
            });
        const fast = await solveTemplateFast(img);
        if (fast.state === "submit") return { ans: fast.ans, confident: true };
        if (fast.state === "skip") return { ans: null, confident: false };
        return solveCaptchaFallback(img);
    }

    /* ---------- the solver: line reads + glyph reads -> consensus ---------- */
    async function solveCaptchaFallback(img) {
        if (!img.complete || !img.naturalWidth)
            await new Promise((r) => {
                img.addEventListener("load", r, { once: true });
                img.addEventListener("error", r, { once: true });
            });
        const { lstm, legacy } = await getWorkers();
        const an = analyze(img);
        const votes = new Map(); // key -> {ans, lineThr:Set, lineW, glyphW}
        const addVote = (parsed, kind, thr) => {
            if (!parsed) return;
            const cur = votes.get(parsed.key) || { ans: parsed.ans, lineThr: new Set(), lineW: 0, glyphW: 0 };
            if (kind === "line") { if (parsed.bounded) { cur.lineW++; if (thr) cur.lineThr.add(thr); } }
            else cur.glyphW++;
            votes.set(parsed.key, cur);
        };

        /* whole-line reads on all three thresholds */
        status("Captcha Auto Solving...", "scan");
        for (const thr of [165, 185, 200]) {
            const line = canvasFromBinary(an.variants[thr], an.w, an.h, 4);
            for (const psm of ["6", "7"]) {
                addVote(parseExpr(await ocr(lstm, line, psm, "0123456789+-x*/= ?")), "line", thr);
                addVote(parseExpr(await ocr(legacy, line, psm, "0123456789+-x*/= ?")), "line", thr);
            }
        }

        /* glyph-by-glyph reads on the 165 segmentation */
        const symbols = segment(an.variants[165], an.w, an.h);
        let glyphExpr = null, glyphStrong = false;
        if (symbols.length >= 5 && symbols.length <= 8) {
            status("Captcha Auto Solving...", "read");
            // The last two symbols should be "=" and "?": drop them when
            // there are enough symbols; the expression is what precedes.
            const core = symbols.length >= 7 ? symbols.slice(0, 5) : symbols.slice(0, symbols.length);
            const readGlyph = async (g, digitOnly) => {
                const wl = digitOnly ? "0123456789" : "0123456789+-x*/=";
                const pool = new Map();
                const add = (txt, wgt) => {
                    const ch = (txt || "")[0];
                    if (ch) pool.set(ch, (pool.get(ch) || 0) + wgt);
                };
                for (const binary of [false, true])
                    for (const psm of ["8", "10", "13"])
                        add(await ocr(lstm, glyphCanvas(an, g, binary), psm, wl), 1);
                for (const psm of ["10", "13"])
                    add(await ocr(legacy, glyphCanvas(an, g, false), psm, wl), 2);
                let best = "", bestW = 0, secondW = 0;
                for (const [ch, wgt] of pool) {
                    if (wgt > bestW) { secondW = bestW; bestW = wgt; best = ch; }
                    else if (wgt > secondW) secondW = wgt;
                }
                return { ch: best, w: bestW, margin: bestW - secondW };
            };
            if (core.length === 5) {
                const chars = [];
                let strong = true;
                for (let i = 0; i < 5; i++) {
                    if (i === 2) {
                        const shape = shapeOp(core[i]);
                        if (shape) { chars.push(shape); continue; }
                        const r = await readGlyph(core[i], false);
                        chars.push(r.ch);
                        if (!(r.w >= 3 && r.margin >= 2)) strong = false;
                    } else {
                        const r = await readGlyph(core[i], true);
                        chars.push(r.ch);
                        if (!(r.w >= 3 && r.margin >= 2)) strong = false;
                    }
                }
                glyphExpr = parseExpr(chars.join(""));
                glyphStrong = strong && !!glyphExpr;
                if (glyphExpr) addVote(glyphExpr, "glyph");
            }
        }

        /* consensus decision */
        let best = null;
        for (const [key, v] of votes) {
            const consensus =
                (glyphExpr && glyphExpr.key === key && v.lineW >= 1) || // glyph ∩ line
                (glyphStrong && glyphExpr && glyphExpr.key === key) ||  // glyph, all slots strong
                v.lineThr.size >= 2;                                     // line, >=2 thresholds agree
            const score = v.lineW + v.glyphW * 2;
            if (consensus && (!best || score > best.score)) best = { key, ans: v.ans, score };
        }
        return { ans: best ? best.ans : null, confident: !!best };
    }

    /* ---------- main flow ---------- */
    let wired = false, busy = false, done = false, solvedSrc = "__none__";
    let settingsCache = null, loginObserver = null;

    /* The solver NEVER clicks Log In — the user wants the final click
       to stay manual. Once our filled answer + ID + password are all
       present, we just say the answer is ready and stop solving. */
    function maybeSubmit() {
        if (done) return;
        const form = $("loginForm"), user = $("username"), pass = $("password"), captcha = $("CaptchaInputText");
        if (!form || !user || !pass || !captcha) return;
        if (!user.value.trim() || !pass.value || !captcha.value.trim()) return;
        if (captcha.dataset.ppSolved !== "1") return;
        done = true;
        status("Captcha solved — please click Log In.", "ok");
    }

    /* Auto-detect -> analyze -> calculate -> auto-put the answer.
       Only a consensus answer is ever filled in. When a CAPTCHA cannot
       be read confidently it is refreshed for a fresh one — max 10
       tries per page load, hard-capped, counter only increases. */
    const MAX_TRIES = 10;
    let triesUsed = 0, engineDead = false;

    const waitForImage = async (prevSrc) => {
        for (let i = 0; i < 30; i++) {
            const cur = $("CaptchaImage");
            if (cur && cur.src && cur.src !== prevSrc && cur.complete && cur.naturalWidth) return cur;
            await new Promise((r) => setTimeout(r, 200));
        }
        return $("CaptchaImage");
    };

    function refreshCaptcha() {
        const btn = document.querySelector('#captcha a[href="#CaptchaInputText"], #captcha .btn, a[href="#CaptchaInputText"]');
        if (btn) { btn.click(); return true; }
        return false;
    }

    async function attemptSolve() {
        if (busy || done || engineDead) return;
        const captcha = $("CaptchaInputText");
        let img = $("CaptchaImage");
        if (!captcha || !img || !img.src) { maybeSubmit(); return; }
        if (img.src === solvedSrc) { maybeSubmit(); return; }
        if (captcha.dataset.ppSolved === "1") {
            // The displayed CAPTCHA changed after we filled the box
            // (e.g. a manual refresh) — that answer is stale now, and
            // the portal does not clear the box itself. Clear it so it
            // can never be clicked through against the new image.
            captcha.value = "";
            delete captcha.dataset.ppSolved;
        }
        busy = true;
        try {
            status("Captcha Auto Solving...", "scan");
            while (triesUsed < MAX_TRIES && !done) {
                img = await waitForImage(null) || img;
                if (!img || img.src === solvedSrc) break;
                const srcThisTry = img.src;
                triesUsed++;
                if (triesUsed > 1) status("Captcha Auto Solving...", "scan");
                const { ans, confident } = await solveCaptcha(img);
                solvedSrc = srcThisTry;
                if (ans !== null && confident) {
                    setValue(captcha, String(ans));
                    captcha.dataset.ppSolved = "1";
                    status("Captcha solved — please click Log In.", "ok");
                    maybeSubmit();
                    return;
                }
                // Not confident: never fill in a possibly wrong answer.
                // Fetch a fresh CAPTCHA and try again.
                if (triesUsed >= MAX_TRIES) break;
                status("Captcha Auto Solving...", "scan");
                if (!refreshCaptcha()) break;
                img = await waitForImage(srcThisTry);
                if (!img || img.src === srcThisTry) break;
            }
            if (!done) {
                status("Couldn't solve the captcha — please type the answer manually.", "warn");
                captcha.focus();
            }
        } catch (e) {
            engineDead = true;
            status("Captcha solver hit a problem — please type the answer manually.", "err");
        } finally { busy = false; }
    }

    async function run() {
        if (wired) { attemptSolve(); return; }
        const form = $("loginForm");
        if (!form || !$("username") || !$("password")) return;
        // The MutationObserver below fires run() on every DOM mutation;
        // cache the settings so that doesn't become a storage read each time.
        const settings = settingsCache || (settingsCache = await PP.getSettings());
        if (!settings.enabled || !settings.autoLogin) return;
        wired = true;
        if (loginObserver) { loginObserver.disconnect(); loginObserver = null; }

        getWorkers().catch(() => {});
        attemptSolve();

        const poll = setInterval(() => {
            if (done) { clearInterval(poll); return; }
            const img = $("CaptchaImage");
            if (img && img.src !== solvedSrc && !busy) attemptSolve();
            maybeSubmit();
        }, 600);
        setTimeout(() => clearInterval(poll), 3 * 60 * 1000);
        form.addEventListener("input", () => setTimeout(maybeSubmit, 50));
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
    loginObserver = new MutationObserver(() => run());
    loginObserver.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(run, 1200);
})();
