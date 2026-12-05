/* AIUB Portal Plus — template CAPTCHA solver core (dependency-free).
   Faithful JS port of the offline-validated Python pipeline
   (proto/feats3.py + proto/solver3.py): blueness weight -> blur -> mask ->
   candidate boxes -> tight-crop 16x24 features + shape features ->
   exemplar correlation + grammar DP -> boundary refinement.
   Operates on raw RGBA pixel arrays ({data, width, height}) so the same
   code runs in the browser (canvas ImageData) and in Node tests (pngjs).
   Trained exemplar data lives in solver-templates.js (window.PP_SOLVER_TEMPLATES
   in the browser, module.exports in Node). */
(function (global) {
    "use strict";

    const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
    const OPS = ["+", "-"];
    const CLASSES = DIGITS.concat(OPS, ["=", "?"]);
    const PATTERNS = [
        ["D", "O", "D", "=", "?"],
        ["D", "D", "O", "D", "=", "?"],
        ["D", "O", "D", "D", "=", "?"],
        ["D", "D", "O", "D", "D", "=", "?"],
    ];
    const SYMBOL_PENALTY = 0.45;
    const ASP_W = 0.06;
    const CW = 16, CH = 24;

    /* ---------------- weight + filters (feats3.preprocess) ---------------- */
    function loadWeight(data, w, h) {
        const out = new Float32Array(w * h);
        for (let p = 0, i = 0; p < w * h; p++, i += 4) {
            const mx = Math.max(data[i], data[i + 1]);
            let v = (data[i + 2] - mx) / 255.0;
            out[p] = v < 0 ? 0 : v > 1 ? 1 : v;
        }
        return out;
    }
    // 3-tap box filter, mode 'nearest' (edge clamp), separable
    function uniformFilter3(src, w, h) {
        const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            const row = y * w;
            for (let x = 0; x < w; x++) {
                const xm = x > 0 ? x - 1 : 0, xp = x < w - 1 ? x + 1 : w - 1;
                tmp[row + x] = (src[row + xm] + src[row + x] + src[row + xp]) / 3;
            }
        }
        for (let y = 0; y < h; y++) {
            const ym = y > 0 ? y - 1 : 0, yp = y < h - 1 ? y + 1 : h - 1;
            for (let x = 0; x < w; x++)
                out[y * w + x] = (tmp[ym * w + x] + tmp[y * w + x] + tmp[yp * w + x]) / 3;
        }
        return out;
    }
    // 3x3 maximum filter, scipy default mode 'reflect' (mirror, edge not repeated)
    function maximumFilter3(src, w, h) {
        const out = new Float32Array(w * h);
        const rx = (x) => x < 0 ? -x : x >= w ? 2 * w - 2 - x : x;
        const ry = (y) => y < 0 ? -y : y >= h ? 2 * h - 2 - y : y;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let m = -Infinity;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = ry(y + dy) * w;
                for (let dx = -1; dx <= 1; dx++) {
                    const v = src[yy + rx(x + dx)];
                    if (v > m) m = v;
                }
            }
            out[y * w + x] = m;
        }
        return out;
    }
    // 8-connected components; keep those with >= minSize pixels
    function maskFromWeight(wgt, w, h) {
        const mx = maximumFilter3(wgt, w, h);
        const raw = new Uint8Array(w * h);
        for (let p = 0; p < w * h; p++)
            raw[p] = (wgt[p] > 0.25 || (mx[p] > 0.45 && wgt[p] > 0.08)) ? 1 : 0;
        const seen = new Int32Array(w * h).fill(-1);
        const keep = new Uint8Array(w * h);
        const stack = [];
        let label = 0;
        for (let p = 0; p < w * h; p++) {
            if (!raw[p] || seen[p] >= 0) continue;
            const comp = [];
            stack.length = 0; stack.push(p); seen[p] = label;
            while (stack.length) {
                const q = stack.pop(); comp.push(q);
                const qx = q % w, qy = (q / w) | 0;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                    if (!dx && !dy) continue;
                    const nx = qx + dx, ny = qy + dy;
                    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                    const np = ny * w + nx;
                    if (raw[np] && seen[np] < 0) { seen[np] = label; stack.push(np); }
                }
            }
            if (comp.length >= 12) for (const q of comp) keep[q] = 1;
            label++;
        }
        return keep;
    }
    function preprocess(data, w, h) {
        let wgt = loadWeight(data, w, h);
        wgt = uniformFilter3(wgt, w, h);
        wgt = uniformFilter3(wgt, w, h);
        const m = maskFromWeight(wgt, w, h);
        return { w: wgt, m };
    }

    /* ---------------- band trim (feats3._trim / band_of) ---------------- */
    function trimProfile(profile) {
        let lo = -1, hi = -1;
        for (let i = 0; i < profile.length; i++) if (profile[i] > 0) { if (lo < 0) lo = i; hi = i; }
        let c = 0;
        while (lo < hi && c < 12 && profile[lo] < 6) { c += profile[lo]; lo++; }
        c = 0;
        while (hi > lo && c < 12 && profile[hi] < 6) { c += profile[hi]; hi--; }
        return [lo, hi];
    }

    /* ---------------- PIL-compatible bilinear resize ----------------
       Pillow resamples separably with a triangle kernel whose support is
       scaled by the downscale factor (filterscale = max(1, in/out)). */
    function resampleAxis(get, inSize, outSize) {
        // returns for each output index: [start, weights Float64Array, ]
        const scale = inSize / outSize;
        const filterscale = Math.max(1, scale);
        const support = filterscale; // bilinear support = 1 * filterscale
        const out = new Array(outSize);
        for (let x = 0; x < outSize; x++) {
            const center = (x + 0.5) * scale;
            let xmin = Math.floor(center - support + 0.5);
            if (xmin < 0) xmin = 0;
            let xmax = Math.floor(center + support + 0.5);
            if (xmax > inSize) xmax = inSize;
            const ws = new Float64Array(xmax - xmin);
            let sum = 0;
            for (let i = xmin; i < xmax; i++) {
                const wgt = 1 - Math.abs((i - center + 0.5) / filterscale);
                ws[i - xmin] = wgt > 0 ? wgt : 0;
                sum += ws[i - xmin];
            }
            if (sum > 0) for (let i = 0; i < ws.length; i++) ws[i] /= sum;
            out[x] = [xmin, ws];
        }
        return out;
    }
    // src: Uint8Array of size sw*sh -> Float64Array dw*dh (values 0..255, unrounded)
    function resizeBilinear(src, sw, sh, dw, dh) {
        const cols = resampleAxis(null, sw, dw);
        const rows = resampleAxis(null, sh, dh);
        const tmp = new Float64Array(dw * sh);
        for (let y = 0; y < sh; y++) for (let x = 0; x < dw; x++) {
            const [xmin, ws] = cols[x];
            let s = 0;
            for (let i = 0; i < ws.length; i++) s += src[y * sw + xmin + i] * ws[i];
            tmp[y * dw + x] = s;
        }
        const out = new Float64Array(dw * dh);
        for (let y = 0; y < dh; y++) {
            const [ymin, ws] = rows[y];
            for (let x = 0; x < dw; x++) {
                let s = 0;
                for (let i = 0; i < ws.length; i++) s += tmp[(ymin + i) * dw + x] * ws[i];
                out[y * dw + x] = s;
            }
        }
        return out;
    }

    /* ---------------- per-box features (feats3.box_features) ---------------- */
    function boxFeatures(wgt, m, imgW, y0, y1, a, b) {
        const bw = b - a + 1, H = y1 - y0 + 1;
        // row ink within band rows for this box
        let t = -1, bt = -1;
        const rowInk = new Float64Array(H);
        for (let y = 0; y < H; y++) {
            let n = 0;
            const base = (y0 + y) * imgW;
            for (let x = a; x <= b; x++) n += m[base + x];
            rowInk[y] = n;
            if (n > 0) { if (t < 0) t = y; bt = y; }
        }
        const feat = new Uint8Array(CW * CH);
        const shape = new Float32Array(8);
        if (t < 0) return { feat, shape, aspect: 0 };
        const aspect = bw / (bt - t + 1);
        // tight crop of the (blurred) weight, as uint8 like PIL fromarray
        const ch = bt - t + 1;
        const crop = new Uint8Array(bw * ch);
        for (let y = 0; y < ch; y++) {
            const base = (y0 + t + y) * imgW;
            for (let x = 0; x < bw; x++) crop[y * bw + x] = (wgt[base + a + x] * 255) | 0;
        }
        const rs = resizeBilinear(crop, bw, ch, CW, CH);
        for (let i = 0; i < CW * CH; i++) {
            let v = Math.round(rs[i]);
            feat[i] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
        // shape features from the mask sub-block (band rows x box cols)
        let ink = 0;
        const ri = new Float64Array(H), ci = new Float64Array(bw);
        for (let y = 0; y < H; y++) {
            const base = (y0 + y) * imgW;
            for (let x = 0; x < bw; x++) {
                const v = m[base + a + x];
                ri[y] += v; ci[x] += v; ink += v;
            }
        }
        const third = Math.max(1, Math.floor(H / 3));
        let rowsWith = 0, sTop = 0, sMid = 0, sBot = 0;
        for (let y = 0; y < H; y++) {
            if (ri[y] > 0) rowsWith++;
            if (y < third) sTop += ri[y]; else if (y < 2 * third) sMid += ri[y]; else sBot += ri[y];
        }
        const winR = Math.max(2, Math.floor(H / 6));
        let maxRowWin = 0;
        for (let i = 0; i < H - Math.floor(H / 6); i++) {
            let s = 0;
            for (let j = i; j < i + winR && j < H; j++) s += ri[j];
            if (s > maxRowWin) maxRowWin = s;
        }
        const vwin = Math.max(2, Math.floor(bw / 5));
        let shape7 = 1.0;
        if (bw > vwin) {
            let mx = 0;
            for (let i = 0; i < bw - vwin + 1; i++) {
                let s = 0;
                for (let j = i; j < i + vwin; j++) s += ci[j];
                if (s > mx) mx = s;
            }
            shape7 = mx / ink;
        }
        shape[0] = rowsWith / H;
        shape[1] = sTop / ink; shape[2] = sMid / ink; shape[3] = sBot / ink;
        shape[4] = ink / (H * bw);
        shape[5] = bw / H;
        shape[6] = maxRowWin / ink;
        shape[7] = shape7;
        return { feat, shape, aspect };
    }

    /* ---------------- sample build (feats3.build_sample) ---------------- */
    function buildSample(data, w, h) {
        const { w: wgt, m } = preprocess(data, w, h);
        const rowProf = new Float64Array(h), colProf = new Float64Array(w);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
            if (m[y * w + x]) { rowProf[y]++; colProf[x]++; }
        const [y0, y1] = trimProfile(rowProf);
        const [xs, xe] = trimProfile(colProf);
        const bandH = y1 - y0 + 1;
        const minw = Math.max(4, Math.floor(0.26 * bandH));
        const maxw = Math.floor(1.02 * bandH);
        const boxes = [], feats = [], shapes = [], aspects = [];
        const boxIndex = new Map();
        for (let a = xs; a <= xe; a++) {
            for (let bw = minw; bw <= maxw; bw++) {
                const b = a + bw - 1;
                if (b > xe) break;
                const f = boxFeatures(wgt, m, w, y0, y1, a, b);
                boxIndex.set(a + "," + b, boxes.length);
                boxes.push([a, b]); feats.push(f.feat); shapes.push(f.shape); aspects.push(f.aspect);
            }
        }
        const colink = new Float32Array(w);
        for (let y = y0; y <= y1; y++) for (let x = 0; x < w; x++) colink[x] += m[y * w + x];
        return { y0, y1, xs, xe, bandH, minw, maxw, boxes, feats, shapes, aspects, colink, boxIndex, imgW: w };
    }

    /* ---------------- model (solver3.Model3) ---------------- */
    function normRow(arr, off, len) {
        let mean = 0;
        for (let i = 0; i < len; i++) mean += arr[off + i];
        mean /= len;
        const out = new Float64Array(len);
        let n = 0;
        for (let i = 0; i < len; i++) { out[i] = arr[off + i] - mean; n += out[i] * out[i]; }
        n = Math.sqrt(n);
        if (n === 0) n = 1;
        for (let i = 0; i < len; i++) out[i] /= n;
        return out;
    }
    function kmeans(pts, k, dim) {
        // pts: array of Float64Array(dim), already L2-normalized rows
        if (pts.length <= k) return pts.map((p) => Float64Array.from(p));
        const centers = [pts[0]];
        while (centers.length < k) {
            let bestI = 0, bestD = -1;
            for (let i = 0; i < pts.length; i++) {
                let md = Infinity;
                for (const c of centers) {
                    let s = 0;
                    for (let j = 0; j < dim; j++) { const d = pts[i][j] - c[j]; s += d * d; }
                    if (s < md) md = s;
                }
                if (md > bestD) { bestD = md; bestI = i; }
            }
            centers.push(pts[bestI]);
        }
        const C = centers.map((c) => Float64Array.from(c));
        for (let it = 0; it < 12; it++) {
            const sums = C.map(() => new Float64Array(dim));
            const cnt = new Array(k).fill(0);
            for (const p of pts) {
                let bi = 0, bs = -Infinity;
                for (let j = 0; j < k; j++) {
                    let s = 0;
                    for (let t = 0; t < dim; t++) s += p[t] * C[j][t];
                    if (s > bs) { bs = s; bi = j; }
                }
                cnt[bi]++;
                for (let t = 0; t < dim; t++) sums[bi][t] += p[t];
            }
            for (let j = 0; j < k; j++) {
                if (!cnt[j]) continue;
                const mean = sums[j];
                for (let t = 0; t < dim; t++) mean[t] /= cnt[j];
                C[j] = normRow(mean, 0, dim);
            }
        }
        return C;
    }

    function buildModel(tpl) {
        // tpl: {featsB64, shapesB64, aspectsB64, chars} — decoded by caller into:
        // feats: Uint8Array(n*384), shapes: Float32Array(n*8), aspects: Float32Array(n), chars: [..]
        const n = tpl.chars.length, dim = CW * CH;
        const En = new Array(n);
        for (let i = 0; i < n; i++) {
            const f = new Float64Array(dim);
            for (let j = 0; j < dim; j++) f[j] = tpl.feats[i * dim + j] / 255.0;
            En[i] = normRow(f, 0, dim);
        }
        const byClass = {};
        for (const c of CLASSES) byClass[c] = [];
        tpl.chars.forEach((c, i) => byClass[c].push(i));
        const aspStat = {};
        for (const c of CLASSES) {
            const vals = byClass[c].map((i) => tpl.aspects[i]).filter((a) => a > 0).map((a) => Math.log(a));
            if (vals.length) {
                const mu = vals.reduce((s, v) => s + v, 0) / vals.length;
                const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mu) * (v - mu), 0) / vals.length);
                aspStat[c] = [mu, Math.max(0.16, sd)];
            }
        }
        const opIdx = [];
        tpl.chars.forEach((c, i) => { if (OPS.includes(c)) opIdx.push(i); });
        const shMu = new Float64Array(8), shSd = new Float64Array(8);
        for (let j = 0; j < 8; j++) {
            let mu = 0;
            for (const i of opIdx) mu += tpl.shapes[i * 8 + j];
            mu /= opIdx.length;
            let sd = 0;
            for (const i of opIdx) sd += (tpl.shapes[i * 8 + j] - mu) ** 2;
            shMu[j] = mu; shSd[j] = Math.sqrt(sd / opIdx.length) + 1e-6;
        }
        const EnFlat = new Float64Array(n * dim);
        En.forEach((row, i) => EnFlat.set(row, i * dim));
        // tail norms for exact branch-and-bound in modelScores: for a unit
        // vector, the dot product over dims [k..dim) is bounded by the
        // product of the two tail norms (Cauchy-Schwarz).
        const tail2 = new Float64Array(n), tail3 = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            let s2 = 0, s3 = 0;
            const row = En[i];
            for (let j = 96; j < dim; j++) { s2 += row[j] * row[j]; if (j >= 192) s3 += row[j] * row[j]; }
            tail2[i] = Math.sqrt(s2); tail3[i] = Math.sqrt(s3);
        }
        const opProto = {}, opCent = {};
        for (const c of OPS) {
            const sel = byClass[c].map((i) => En[i]);
            if (sel.length) opProto[c] = kmeans(sel, 5, dim);
            const selS = byClass[c];
            const cent = new Float64Array(8);
            for (let j = 0; j < 8; j++) {
                let mu = 0;
                for (const i of selS) mu += tpl.shapes[i * 8 + j];
                cent[j] = (mu / selS.length - shMu[j]) / shSd[j];
            }
            opCent[c] = cent;
        }
        return { En, EnFlat, tail2, tail3, chars: tpl.chars, byClass, aspStat, shMu, shSd, opProto, opCent, n, dim };
    }

    function modelScores(sample, model) {
        const nb = sample.boxes.length, dim = model.dim;
        // Fn: normalized box features
        const Fn = new Array(nb);
        for (let b = 0; b < nb; b++) {
            const f = new Float64Array(dim);
            const raw = sample.feats[b];
            for (let j = 0; j < dim; j++) f[j] = raw[j] / 255.0;
            Fn[b] = normRow(f, 0, dim);
        }
        // Per-class exemplar maxima with exact branch-and-bound: a dot
        // product is accumulated in ascending-j chunks (identical partial
        // sums to the naive loop); after each chunk, if partial + tail
        // bound (Cauchy-Schwarz on the remaining dims) cannot beat the
        // class best, the exemplar is abandoned. The max is unchanged.
        const EnF = model.EnFlat, tail2 = model.tail2, tail3 = model.tail3;
        const clsScore = {};
        for (const c of CLASSES) clsScore[c] = new Float64Array(nb).fill(-2.0);
        for (let b = 0; b < nb; b++) {
            const fb = Fn[b];
            let bn2 = 0, bn3 = 0;
            for (let j = 96; j < dim; j++) { const v = fb[j]; bn2 += v * v; if (j >= 192) bn3 += v * v; }
            bn2 = Math.sqrt(bn2); bn3 = Math.sqrt(bn3);
            for (const c of CLASSES) {
                const sel = model.byClass[c];
                if (!sel.length) continue;
                let best = -Infinity;
                for (const ei of sel) {
                    const eo = ei * dim;
                    let s = 0;
                    for (let j = 0; j < 96; j++) s += fb[j] * EnF[eo + j];
                    if (s + bn2 * tail2[ei] <= best) continue;
                    for (let j = 96; j < 192; j++) s += fb[j] * EnF[eo + j];
                    if (s + bn3 * tail3[ei] <= best) continue;
                    for (let j = 192; j < dim; j++) s += fb[j] * EnF[eo + j];
                    if (s > best) best = s;
                }
                clsScore[c][b] = best;
            }
        }
        // D set (raw, before aspect gating — as in solver3)
        const dBest = new Float64Array(nb), dSec = new Float64Array(nb), dArg = new Int32Array(nb);
        for (let b = 0; b < nb; b++) {
            let bi = 0, bs = -Infinity, ss = -Infinity;
            for (let ci = 0; ci < DIGITS.length; ci++) {
                const v = clsScore[DIGITS[ci]][b];
                if (v > bs) { ss = bs; bs = v; bi = ci; } else if (v > ss) ss = v;
            }
            dBest[b] = bs; dSec[b] = ss; dArg[b] = bi;
        }
        // aspect gating (digits + '=' + '?')
        const la = new Float64Array(nb);
        for (let b = 0; b < nb; b++) la[b] = Math.log(sample.aspects[b] + 1e-6);
        for (const c of DIGITS.concat(["=", "?"])) {
            if (!(c in model.aspStat)) continue;
            const [mu, sd] = model.aspStat[c];
            const arr = clsScore[c];
            for (let b = 0; b < nb; b++) {
                let z = (la[b] - mu) / sd;
                z = z < -3 ? -3 : z > 3 ? 3 : z;
                arr[b] -= ASP_W * z * z;
            }
        }
        // O set: shape-centroid + prototype blend
        const opScores = {};
        for (const c of OPS) {
            const arr = new Float64Array(nb);
            const cent = model.opCent[c], proto = model.opProto[c];
            for (let b = 0; b < nb; b++) {
                let d2 = 0;
                for (let j = 0; j < 8; j++) {
                    const z = (sample.shapes[b][j] - model.shMu[j]) / model.shSd[j];
                    d2 += (z - cent[j]) ** 2;
                }
                const shapeSc = Math.exp(-d2 / 8.0);
                let protoSc = 0;
                if (proto) {
                    let best = -Infinity;
                    const fb = Fn[b];
                    for (const p of proto) {
                        let s = 0;
                        for (let j = 0; j < dim; j++) s += fb[j] * p[j];
                        if (s > best) best = s;
                    }
                    protoSc = best;
                }
                let sc = 0.65 * shapeSc + 0.35 * protoSc;
                if (c in model.aspStat) {
                    const [mu, sd] = model.aspStat[c];
                    let z = (la[b] - mu) / sd;
                    z = z < -3 ? -3 : z > 3 ? 3 : z;
                    sc -= ASP_W * z * z;
                }
                arr[b] = sc;
            }
            opScores[c] = arr;
        }
        const oBest = new Float64Array(nb), oSec = new Float64Array(nb), oArg = new Int32Array(nb);
        for (let b = 0; b < nb; b++) {
            let bi = 0, bs = -Infinity, ss = -Infinity;
            for (let ci = 0; ci < OPS.length; ci++) {
                const v = opScores[OPS[ci]][b];
                if (v > bs) { ss = bs; bs = v; bi = ci; } else if (v > ss) ss = v;
            }
            oBest[b] = bs; oSec[b] = ss; oArg[b] = bi;
        }
        const clsAll = {};
        for (const c of CLASSES) clsAll[c] = clsScore[c];
        for (const c of OPS) clsAll[c] = opScores[c];
        return {
            D: { best: dBest, arg: dArg, sec: dSec, list: DIGITS },
            O: { best: oBest, arg: oArg, sec: oSec, list: OPS },
            "=": { best: clsScore["="], arg: new Int32Array(nb), sec: new Float64Array(nb).fill(-2.0), list: ["="] },
            "?": { best: clsScore["?"], arg: new Int32Array(nb), sec: new Float64Array(nb).fill(-2.0), list: ["?"] },
            cls: clsAll,
        };
    }

    /* ---------------- grammar DP (solver3.classify) ---------------- */
    function classify(sample, scores, pattern) {
        const xs = sample.xs, xe = sample.xe;
        const W = xe - xs + 1;
        const { minw, maxw, colink, boxIndex } = sample;
        const pats = pattern ? [pattern] : PATTERNS;
        const NEG = -1e18;
        let bestAll = null;
        for (const pat of pats) {
            const K = pat.length;
            let dp = new Float64Array(W + 1).fill(NEG);
            dp[0] = 0;
            const pars = [];
            let feasible = true;
            for (let k = 0; k < K; k++) {
                const sc = scores[pat[k]];
                const ndp = new Float64Array(W + 1).fill(NEG);
                const parJ = new Int32Array(W + 1).fill(-1);
                const parC = new Int32Array(W + 1).fill(-1);
                const parS = new Float64Array(W + 1);
                const parM = new Float64Array(W + 1);
                for (let wdt = minw; wdt <= maxw; wdt++) {
                    for (let i = wdt; i <= W; i++) {
                        if (dp[i - wdt] <= NEG / 2) continue;
                        const bi = boxIndex.get((xs + i - wdt) + "," + (xs + i - 1));
                        if (bi === undefined) continue;
                        let v = dp[i - wdt] + sc.best[bi];
                        if (i < W) v -= 0.02 * (colink[xs + i] + 0.5 * colink[xs + i - 1]);
                        if (v > ndp[i]) {
                            ndp[i] = v; parJ[i] = i - wdt;
                            parC[i] = sc.arg[bi]; parS[i] = sc.best[bi]; parM[i] = sc.best[bi] - sc.sec[bi];
                        }
                    }
                }
                dp = ndp;
                pars.push({ parJ, parC, parS, parM, list: sc.list });
                let any = false;
                for (let i = 0; i <= W; i++) if (dp[i] > NEG / 2) { any = true; break; }
                if (!any) { feasible = false; break; }
            }
            if (!feasible || dp[W] <= NEG / 2) continue;
            const boxes = [], chars = [], scArr = [], mg = [];
            let i = W;
            for (let k = K - 1; k >= 0; k--) {
                const P = pars[k];
                const j = P.parJ[i];
                boxes.push([xs + j, xs + i - 1]);
                chars.push(P.list[P.parC[i]]);
                scArr.push(P.parS[i]); mg.push(P.parM[i]);
                i = j;
            }
            boxes.reverse(); chars.reverse(); scArr.reverse(); mg.reverse();
            const adj = dp[W] - SYMBOL_PENALTY * K;
            if (!bestAll || adj > bestAll.adj)
                bestAll = { total: dp[W], adj, boxes, chars, scores: scArr, margins: mg, pattern: pat };
        }
        return bestAll;
    }

    /* ---------------- boundary refinement (solver3.refine) ---------------- */
    function refine(sample, scores, r, rounds) {
        rounds = rounds === undefined ? 3 : rounds;
        const cls = scores.cls, bidx = sample.boxIndex, colink = sample.colink;
        let boxes = r.boxes.map((b) => [b[0], b[1]]);
        const chars = r.chars;
        function total(bs) {
            let t = 0;
            for (let k = 0; k < bs.length; k++) {
                const bi = bidx.get(bs[k][0] + "," + bs[k][1]);
                if (bi === undefined) return -1e18;
                t += cls[chars[k]][bi];
                if (k < bs.length - 1) {
                    const b = bs[k][1];
                    t -= (b + 1 < colink.length) ? 0.02 * (colink[b + 1] + 0.5 * colink[b]) : 0;
                }
            }
            return t;
        }
        let cur = total(boxes);
        for (let round = 0; round < rounds; round++) {
            let improved = false;
            for (let k = 0; k < boxes.length - 1; k++) {
                for (const delta of [-2, -1, 1, 2]) {
                    const nb = boxes.map((b) => [b[0], b[1]]);
                    nb[k] = [nb[k][0], nb[k][1] + delta];
                    nb[k + 1] = [nb[k + 1][0] + delta, nb[k + 1][1]];
                    if (nb[k][1] < nb[k][0] || nb[k + 1][1] < nb[k + 1][0]) continue;
                    if (!bidx.has(nb[k][0] + "," + nb[k][1]) || !bidx.has(nb[k + 1][0] + "," + nb[k + 1][1])) continue;
                    const t = total(nb);
                    if (t > cur + 1e-9) { boxes = nb; cur = t; improved = true; }
                }
            }
            if (!improved) break;
        }
        const out = Object.assign({}, r, { boxes });
        out.scores = boxes.map((b, k) => cls[chars[k]][bidx.get(b[0] + "," + b[1])]);
        return out;
    }

    /* ---------------- submit-time guards ----------------
       Port of proto/guards.py. Guards never change a read; they only VETO a
       submit candidate (the extension then refreshes for a fresh CAPTCHA).

       Guard 1 "split-digit": an adjacent digit pair inside one operand whose
       second glyph is classified "1" is vetoed when that "1" box looks like
       a fragment of the previous digit: its width is below the 5th
       percentile of true-"1" box widths AND the pair's combined width is
       within the 90th percentile of single-digit widths.
       Guard 2 "7v1": every glyph classified "1" or "7" is rescored by a
       dedicated discriminator over the top ~20% of the glyph's 16x24 tight
       crop (a true "7" carries a wide, heavy top bar; a true "1" is light
       and narrow at the top). Two scores were evaluated offline
       (proto/guards.py): top_span (ink column span in the top band) and
       top_mass (ink mass fraction in the top band). top_mass separated the
       classes far better (LOSO pool accuracy 98.6% vs 94.6%) and is the
       frozen default; top_span is kept for parity with the evaluation.
       The submit is vetoed unless the score sits in the clear zone for
       the classified char: "1" requires score <= bandLo, "7" requires
       score >= bandHi (the band around the decision threshold is the
       ambiguity zone; contradiction OR ambiguity both veto).

       Calibration constants below are FROZEN from the full 109-sample
       training set (proto/guards_calib_top_mass.json). The offline Python
       evaluation instead recalibrates leave-own-sample-out per candidate;
       see GUARDS.md for the exact differences. */
    const GUARD_INK_T = 0.25;   // ink threshold on the 0..1 weight feature
    const GUARD_TOP_ROWS = 5;   // top 5 of 24 rows ~= top 20%
    const GUARD_CALIB = {
        score: "top_mass",  // discriminator score: "top_mass" | "top_span"
        p5OneWidth: 11.0,   // 5th percentile of true-"1" box widths (px)
        p90DigitWidth: 22.0, // 90th percentile of single-digit box widths (px)
        theta: 0.2732011768072321, // 7-vs-1 threshold on the score
        bandLo: 0.23025027760003036, // theta - delta: <= bandLo is clearly "1"
        bandHi: 0.31615207601443385, // theta + delta: >= bandHi is clearly "7"
    };

    function glyphTopSpan(feat) {
        // feat: Uint8Array(CW*CH) 16x24 tight crop, values 0..255
        let lo = -1, hi = -1;
        for (let y = 0; y < GUARD_TOP_ROWS; y++) {
            for (let x = 0; x < CW; x++) {
                if (feat[y * CW + x] / 255 > GUARD_INK_T) {
                    if (lo < 0 || x < lo) lo = x;
                    if (x > hi) hi = x;
                }
            }
        }
        return lo < 0 ? 0 : (hi - lo + 1) / CW;
    }

    function glyphTopMass(feat) {
        // ink mass (raw feature values) in the top band / total ink mass
        let top = 0, tot = 0;
        for (let i = 0; i < CW * CH; i++) {
            tot += feat[i];
            if (i < GUARD_TOP_ROWS * CW) top += feat[i];
        }
        return tot > 0 ? top / tot : 0;
    }

    // sample: buildSample() output; r: classify()/refine() parse result.
    // Returns { veto, reasons } — reasons mirrors the Python diagnostics.
    function applyGuards(sample, r, calib) {
        calib = calib || GUARD_CALIB;
        const chars = r.chars, boxes = r.boxes, pattern = r.pattern;
        const reasons = [];
        // operand digit runs from the parse pattern
        const runs = [];
        let cur = [];
        for (let k = 0; k < pattern.length; k++) {
            if (pattern[k] === "D") cur.push(k);
            else if (cur.length) { runs.push(cur); cur = []; }
        }
        if (cur.length) runs.push(cur);
        // Guard 1: split-digit fragment
        for (const run of runs) {
            for (let j = 0; j + 1 < run.length; j++) {
                const a = run[j], b = run[j + 1];
                if (chars[b] !== "1") continue;
                const w2 = boxes[b][1] - boxes[b][0] + 1;
                const wpair = boxes[b][1] - boxes[a][0] + 1;
                if (w2 < calib.p5OneWidth && wpair <= calib.p90DigitWidth) {
                    reasons.push({
                        guard: "split-digit", slots: [a, b], pair: chars[a] + chars[b],
                        w1: boxes[a][1] - boxes[a][0] + 1, w2, wpair,
                        p5_one: calib.p5OneWidth, p90_digit: calib.p90DigitWidth,
                    });
                }
            }
        }
        // Guard 2: 7-vs-1 discriminator
        for (let k = 0; k < chars.length; k++) {
            if (pattern[k] !== "D" || (chars[k] !== "1" && chars[k] !== "7")) continue;
            const bi = sample.boxIndex.get(boxes[k][0] + "," + boxes[k][1]);
            if (bi === undefined) {
                reasons.push({ guard: "7v1", slot: k, char: chars[k], why: "box-not-in-index" });
                continue;
            }
            const sc = calib.score === "top_span"
                ? glyphTopSpan(sample.feats[bi])
                : glyphTopMass(sample.feats[bi]);
            if (chars[k] === "1" && sc > calib.bandLo) {
                reasons.push({
                    guard: "7v1", slot: k, char: "1", score: sc,
                    band: [calib.bandLo, calib.bandHi],
                    why: sc > calib.bandHi ? "contradiction" : "ambiguous",
                });
            }
            if (chars[k] === "7" && sc < calib.bandHi) {
                reasons.push({
                    guard: "7v1", slot: k, char: "7", score: sc,
                    band: [calib.bandLo, calib.bandHi],
                    why: sc < calib.bandLo ? "contradiction" : "ambiguous",
                });
            }
        }
        return { veto: reasons.length > 0, reasons };
    }

    // solve() + guards: same result as solve(), plus { veto, guardReasons }.
    // A vetoed result must NOT be submitted; refresh for a fresh CAPTCHA.
    function solveGuarded(imageData, calib) {
        const { data, width, height } = imageData;
        const sample = buildSample(data, width, height);
        if (!sample.boxes.length) return null;
        const model = getModel();
        const scores = modelScores(sample, model);
        let r = classify(sample, scores, null);
        if (!r) return null;
        r = refine(sample, scores, r, 3);
        const expr = r.chars.slice(0, -2).join("");
        const m = expr.match(/^(\d{1,2})([+-])(\d{1,2})$/);
        if (!m) return null;
        const a = parseInt(m[1], 10), b = parseInt(m[3], 10);
        const g = applyGuards(sample, r, calib);
        return {
            expr,
            ans: m[2] === "+" ? a + b : a - b,
            chars: r.chars, boxes: r.boxes, scores: r.scores, margins: r.margins,
            veto: g.veto, guardReasons: g.reasons,
        };
    }

    /* ---------------- template decoding + public API ---------------- */
    function b64ToBytes(b64) {
        if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    function decodeTemplates(raw) {
        const feats = b64ToBytes(raw.feats);
        const shBytes = b64ToBytes(raw.shapes);
        const aspBytes = b64ToBytes(raw.aspects);
        const shapes = new Float32Array(shBytes.buffer, shBytes.byteOffset, shBytes.length / 4);
        const aspects = new Float32Array(aspBytes.buffer, aspBytes.byteOffset, aspBytes.length / 4);
        return { feats, shapes, aspects, chars: raw.chars.split("") };
    }

    let cachedModel = null;
    function getModel() {
        if (cachedModel) return cachedModel;
        const raw = global.PP_SOLVER_TEMPLATES || (typeof module !== "undefined" && module.exports ? null : null);
        if (!raw) throw new Error("solver templates not loaded");
        cachedModel = buildModel(decodeTemplates(raw));
        return cachedModel;
    }

    function solve(imageData) {
        const { data, width, height } = imageData;
        const sample = buildSample(data, width, height);
        if (!sample.boxes.length) return null;
        const model = getModel();
        const scores = modelScores(sample, model);
        let r = classify(sample, scores, null);
        if (!r) return null;
        r = refine(sample, scores, r, 3);
        const expr = r.chars.slice(0, -2).join("");
        const m = expr.match(/^(\d{1,2})([+-])(\d{1,2})$/);
        if (!m) return null;
        const a = parseInt(m[1], 10), b = parseInt(m[3], 10);
        return {
            expr,
            ans: m[2] === "+" ? a + b : a - b,
            chars: r.chars, boxes: r.boxes, scores: r.scores, margins: r.margins,
        };
    }

    const api = { solve, solveGuarded, applyGuards, glyphTopSpan, glyphTopMass, GUARD_CALIB, buildSample, buildModel, decodeTemplates, modelScores, classify, refine, _classes: CLASSES };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    global.PP = global.PP || {};
    global.PPSolver = api;
})(typeof window !== "undefined" ? window : globalThis);
