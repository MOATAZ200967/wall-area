/* wall-area math: metric area of a wall from one photo.
   Two estimators, both exact under perfect marks:
   A) reference-anchored: homography ref-quad(image) -> known rectangle.
   B) wall-anchored: the wall's 4 corners are a rectangle; search its true aspect ratio so the
      reference rectifies to a rectangle of the right aspect. Stable when the reference is small.
   Works in browser (window.WallMath) and node (module.exports). */
(function (root) {
  'use strict';

  function solveLinear(A, b) {
    var n = b.length, i, j, k;
    var M = [], row;
    for (i = 0; i < n; i++) { row = A[i].slice(); row.push(b[i]); M.push(row); }
    for (i = 0; i < n; i++) {
      var piv = i;
      for (j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[piv][i])) piv = j;
      if (Math.abs(M[piv][i]) < 1e-12) return null;
      if (piv !== i) { var t = M[i]; M[i] = M[piv]; M[piv] = t; }
      for (j = i + 1; j < n; j++) {
        var f = M[j][i] / M[i][i];
        if (f === 0) continue;
        for (k = i; k <= n; k++) M[j][k] -= f * M[i][k];
      }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) {
      var s = M[i][n];
      for (j = i + 1; j < n; j++) s -= M[i][j] * x[j];
      x[i] = s / M[i][i];
    }
    return x;
  }

  // Homography mapping src[i] -> dst[i] for 4 points. Row-major 9 numbers, h8 = 1.
  function homography(src, dst) {
    var A = [], b = [], i;
    for (i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    var h = solveLinear(A, b);
    if (!h) return null;
    h.push(1);
    return h;
  }

  function applyH(h, p) {
    var x = p[0], y = p[1];
    var w = h[6] * x + h[7] * y + h[8];
    if (!isFinite(w) || Math.abs(w) < 1e-9) return null;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  }

  function applyHAll(h, pts) {
    var out = [], i, q;
    for (i = 0; i < pts.length; i++) { q = applyH(h, pts[i]); if (!q) return null; out.push(q); }
    return out;
  }

  function polyArea(pts) {
    var a = 0, i, n = pts.length, p, q;
    for (i = 0; i < n; i++) { p = pts[i]; q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
    return Math.abs(a) / 2;
  }

  function rectCorners(w, h) { return [[0, 0], [w, 0], [w, h], [0, h]]; }

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  function metricArea(h, poly) {
    var m = applyHAll(h, poly);
    if (!m) return NaN;
    return polyArea(m);
  }

  function isConvex(pts) {
    var sign = 0, i, n = pts.length, a, b, c, cr, s;
    for (i = 0; i < n; i++) {
      a = pts[i]; b = pts[(i + 1) % n]; c = pts[(i + 2) % n];
      cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) < 1e-9) continue;
      s = cr > 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
    return true;
  }

  function minAngle(pts) {
    var min = Infinity, n = pts.length, i, a, b, c, v1, v2, l1, l2, cs;
    for (i = 0; i < n; i++) {
      a = pts[i]; b = pts[(i + 1) % n]; c = pts[(i + 2) % n];
      v1 = [a[0] - b[0], a[1] - b[1]]; v2 = [c[0] - b[0], c[1] - b[1]];
      l1 = Math.hypot(v1[0], v1[1]); l2 = Math.hypot(v2[0], v2[1]);
      if (l1 < 1e-9 || l2 < 1e-9) return 0;
      cs = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2);
      cs = Math.max(-1, Math.min(1, cs));
      min = Math.min(min, Math.acos(cs) * 180 / Math.PI);
    }
    return min;
  }

  function localScale(h, p, stepPx) {
    var s = stepPx || 8;
    var c = applyH(h, p), px = applyH(h, [p[0] + s, p[1]]), py = applyH(h, [p[0], p[1] + s]);
    if (!c || !px || !py) return null;
    return { x: dist(c, px) / s, y: dist(c, py) / s };
  }

  // ratio of largest to smallest local scale over a polygon (how much the photo is foreshortened)
  function scaleSpread(h, poly) {
    var mn = Infinity, mx = 0, bad = false, i, ls, vals, k, v;
    for (i = 0; i < poly.length; i++) {
      ls = localScale(h, poly[i]);
      if (!ls) { bad = true; continue; }
      vals = [ls.x, ls.y];
      for (k = 0; k < 2; k++) {
        v = vals[k];
        if (!isFinite(v) || v <= 0) { bad = true; continue; }
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    if (bad || !isFinite(mn) || mn <= 0) return null;
    return mx / mn;
  }

  // largest deviation from 90 degrees of a rectified quad
  function skewDeg(metricQuad) {
    var max = 0, n = metricQuad.length, i, a, b, c, v1, v2, l1, l2, cs;
    for (i = 0; i < n; i++) {
      a = metricQuad[(i - 1 + n) % n]; b = metricQuad[i]; c = metricQuad[(i + 1) % n];
      v1 = [a[0] - b[0], a[1] - b[1]]; v2 = [c[0] - b[0], c[1] - b[1]];
      l1 = Math.hypot(v1[0], v1[1]); l2 = Math.hypot(v2[0], v2[1]);
      if (l1 < 1e-9 || l2 < 1e-9) continue;
      cs = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2)));
      max = Math.max(max, Math.abs(Math.acos(cs) * 180 / Math.PI - 90));
    }
    return max;
  }

  // ---- Estimator B: the wall quad is a rectangle; find its true aspect ratio ----
  function wallCost(r, refImg, refReal, wallQuad) {
    var H = homography(wallQuad, [[0, 0], [r, 0], [r, 1], [0, 1]]);
    if (!H) return { cost: 1e9 };
    var m = applyHAll(H, refImg);
    if (!m) return { cost: 1e9 };
    var L01 = dist(m[0], m[1]), L12 = dist(m[1], m[2]), L23 = dist(m[2], m[3]), L30 = dist(m[3], m[0]);
    var mw = (L01 + L23) / 2, mh = (L12 + L30) / 2;
    if (!(mw > 0) || !(mh > 0)) return { cost: 1e9 };
    var aspect = mw / mh, trueAspect = refReal.w / refReal.h;
    var skew = skewDeg(m);
    var cost = Math.pow(skew / 12, 2) + Math.pow(Math.log(aspect / trueAspect) / 0.12, 2);
    return { cost: cost, skew: skew, aspect: aspect, mw: mw, mh: mh, H: H };
  }

  function fitWallAspect(refImg, refReal, wallQuad) {
    var lo = Math.log(0.12), hi = Math.log(30), g = (Math.sqrt(5) - 1) / 2, i;
    var c = hi - g * (hi - lo), d = lo + g * (hi - lo);
    var fc = wallCost(Math.exp(c), refImg, refReal, wallQuad).cost;
    var fd = wallCost(Math.exp(d), refImg, refReal, wallQuad).cost;
    for (i = 0; i < 100; i++) {
      if (fc < fd) { hi = d; d = c; fd = fc; c = hi - g * (hi - lo); fc = wallCost(Math.exp(c), refImg, refReal, wallQuad).cost; }
      else { lo = c; c = d; fc = fd; d = lo + g * (hi - lo); fd = wallCost(Math.exp(d), refImg, refReal, wallQuad).cost; }
    }
    var r = Math.exp((lo + hi) / 2);
    var res = wallCost(r, refImg, refReal, wallQuad);
    if (!res.H) return { ok: false };
    var perMetre = ((res.mw / refReal.w) + (res.mh / refReal.h)) / 2; // metric units per metre
    if (!(perMetre > 0)) return { ok: false };
    // rescale so the homography maps image pixels straight to metres
    var k = 1 / perMetre, h = res.H;
    var Hm = [h[0] * k, h[1] * k, h[2] * k, h[3] * k, h[4] * k, h[5] * k, h[6], h[7], h[8]];
    return {
      ok: true, r: r, perMetre: perMetre, H: Hm,
      skew: res.skew, aspectErr: Math.log(res.aspect / (refReal.w / refReal.h)), cost: res.cost,
      wallW: r / perMetre, wallH: 1 / perMetre
    };
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      var u1 = (s + 0.5) / 4294967296;
      s = (s * 1664525 + 1013904223) >>> 0;
      var u2 = (s + 0.5) / 4294967296;
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };
  }

  function percentile(sorted, f) {
    if (!sorted.length) return NaN;
    var i = Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))));
    return sorted[i];
  }

  /* measure(refImg, refReal, wallPoly, holes, opts)
     refImg: 4 image points of the reference rectangle, order TL,TR,BR,BL
     refReal: {w,h} metres
     wallPoly: wall polygon in image pixels (4 points => rectangle assumption)
     holes: array of image polygons to subtract
     opts: {sigma px, iters, seed} */
  function spreadOf(samples) {
    if (!samples || samples.length < 8) return NaN;
    var mid = percentile(samples, 0.5);
    if (!(mid > 0)) return NaN;
    var mean = 0, i, v = 0;
    for (i = 0; i < samples.length; i++) mean += samples[i];
    mean /= samples.length;
    for (i = 0; i < samples.length; i++) v += (samples[i] - mean) * (samples[i] - mean);
    return Math.sqrt(v / (samples.length - 1)) / mid;  // relative spread, tails included
  }

  function mcSamples(which, refImg, refReal, wallPoly, holes, sigma, iters, seed) {
    var rand = rng(seed), dst = rectCorners(refReal.w, refReal.h), out = [], k, j;
    for (k = 0; k < iters; k++) {
      var refP = [], wp = [];
      for (j = 0; j < 4; j++) refP.push([refImg[j][0] + rand() * sigma, refImg[j][1] + rand() * sigma]);
      for (j = 0; j < wallPoly.length; j++) wp.push([wallPoly[j][0] + rand() * sigma, wallPoly[j][1] + rand() * sigma]);
      var holesP = holes.map(function (hp) {
        return hp.map(function (p) { return [p[0] + rand() * sigma, p[1] + rand() * sigma]; });
      });
      var a = NaN;
      if (which === 'wall') {
        var fb = fitWallAspect(refP, refReal, wp);
        if (fb.ok) { a = metricArea(fb.H, wp); for (j = 0; j < holesP.length; j++) a -= metricArea(fb.H, holesP[j]); }
      } else {
        var hk = homography(refP, dst);
        if (hk) { a = metricArea(hk, wp); for (j = 0; j < holesP.length; j++) a -= metricArea(hk, holesP[j]); }
      }
      if (isFinite(a) && a > 0) out.push(a);
    }
    out.sort(function (x, y) { return x - y; });
    return out;
  }

  function summarize(samples) {
    if (!samples.length) return { sd: NaN, lo: NaN, hi: NaN };
    var mean = 0, i, v = 0;
    for (i = 0; i < samples.length; i++) mean += samples[i];
    mean /= samples.length;
    for (i = 0; i < samples.length; i++) v += (samples[i] - mean) * (samples[i] - mean);
    return {
      sd: samples.length > 2 ? Math.sqrt(v / (samples.length - 1)) : NaN,
      lo: percentile(samples, 0.05), hi: percentile(samples, 0.95)
    };
  }

  /* measure(refImg, refReal, wallPoly, holes, opts)
     refImg: 4 image points of the reference rectangle, order TL,TR,BR,BL
     refReal: {w,h} metres
     wallPoly: wall polygon in image pixels (4 points => rectangle assumption available)
     holes: array of image polygons to subtract
     opts: {sigma px, iters, seed, imgW} */
  function measure(refImg, refReal, wallPoly, holes, opts) {
    opts = opts || {};
    var sigma = opts.sigma == null ? 1.5 : opts.sigma;
    var iters = opts.iters == null ? 120 : opts.iters;
    holes = holes || [];
    var dst = rectCorners(refReal.w, refReal.h);
    var hA = homography(refImg, dst);
    if (!hA) return { ok: false, error: 'ref_degenerate' };

    var areaA = metricArea(hA, wallPoly), i;
    for (i = 0; i < holes.length; i++) areaA -= metricArea(hA, holes[i]);

    var B = null, areaB = null;
    if (wallPoly.length === 4) {
      B = fitWallAspect(refImg, refReal, wallPoly);
      if (B && B.ok) {
        areaB = metricArea(B.H, wallPoly);
        for (i = 0; i < holes.length; i++) areaB -= metricArea(B.H, holes[i]);
      }
    }

    var cons = (areaB != null && areaB > 0) ? Math.abs(areaA - areaB) / areaB : null;
    var method = 'ref', why = 'only_ref';
    var spreadA = NaN, spreadB = NaN;
    if (areaB != null) {
      if (cons <= 0.03) { method = 'wall'; why = 'agree'; }
      else {
        // They disagree: either the wall is not a rectangle, or the reference-only fit is
        // extrapolating too far. A big reference makes the reference-only fit trustworthy.
        var refDiag = Math.max(dist(refImg[0], refImg[2]), dist(refImg[1], refImg[3]));
        var wallDiag = 0;
        for (i = 0; i < wallPoly.length; i++) {
          for (var j2 = i + 1; j2 < wallPoly.length; j2++) wallDiag = Math.max(wallDiag, dist(wallPoly[i], wallPoly[j2]));
        }
        spreadA = wallDiag > 0 ? refDiag / wallDiag : 0;   // reference size relative to the wall
        if (spreadA >= 0.25) { method = 'ref'; why = 'irregular'; }
        else { method = 'wall'; why = 'unstable_ref'; }
      }
    }

    var samples = mcSamples(method, refImg, refReal, wallPoly, holes, sigma, iters, opts.seed || 20261226);
    var st = summarize(samples);
    var area = method === 'wall' ? areaB : areaA;
    var H = method === 'wall' ? B.H : hA;

    var warnings = [];
    if (minAngle(refImg) < 15) warnings.push('ref_angle');
    if (!isConvex(refImg)) warnings.push('ref_not_convex');
    if (polyArea(refImg) < 900) warnings.push('ref_small_px');
    var spread = scaleSpread(H, wallPoly);
    if (spread && spread > 4.0) warnings.push('strong_perspective');
    else if (spread && spread > 2.8) warnings.push('perspective');
    if (B && Math.abs(B.aspectErr) > 0.16) warnings.push('ref_aspect_mismatch');
    if (why === 'irregular') warnings.push('irregular_wall');
    if (why === 'unstable_ref') warnings.push('methods_disagree');
    if (opts.imgW > 0) {
      var refLong = Math.max(dist(refImg[0], refImg[1]), dist(refImg[1], refImg[2]));
      if (refLong / opts.imgW < 0.12) warnings.push('ref_small_frame');
    }
    if (area > 0 && isFinite(st.sd) && st.sd / area > 0.10) warnings.push('low_precision');

    var rectQuad = null, skew = null, size = null;
    if (wallPoly.length === 4) {
      var mq = applyHAll(H, wallPoly);
      if (mq) {
        rectQuad = mq; skew = skewDeg(mq);
        if (skew > 14) warnings.push('skew');
        var xs = mq.map(function (p) { return p[0]; }), ys = mq.map(function (p) { return p[1]; });
        size = {
          w: Math.max.apply(null, xs) - Math.min.apply(null, xs),
          h: Math.max.apply(null, ys) - Math.min.apply(null, ys)
        };
      }
    }

    return {
      ok: true, H: H, method: method, why: why,
      area: area, areaA: areaA, areaB: areaB, consistency: cons,
      sd: st.sd, lo: st.lo, hi: st.hi,
      rel: area > 0 && isFinite(st.sd) ? st.sd / area : NaN,
      holesArea: areaB != null ? (metricArea(B.H, wallPoly) - areaB) : (metricArea(hA, wallPoly) - areaA),
      warnings: warnings, scaleSpread: spread, skew: skew, rectQuad: rectQuad, size: size,
      refToWall: spreadA
    };
  }

  function paintLiters(area, coats, coverage) {
    if (!(coverage > 0)) return NaN;
    return area * coats / coverage;
  }

  function wallpaperRolls(area, rollW, rollL, repeat, waste, size) {
    if (!(rollW > 0) || !(rollL > 0)) return { rolls: NaN, method: 'area' };
    if (size && size.w > 0 && size.h > 0) {
      var strips = Math.ceil(size.w / rollW - 1e-9);
      var cut = size.h;
      if (repeat > 0) cut = Math.ceil(size.h / repeat - 1e-9) * repeat;
      var perRoll = Math.floor(rollL / cut + 1e-9);
      if (perRoll < 1) perRoll = 1;
      return { rolls: Math.ceil(strips / perRoll), method: 'strip', strips: strips, perRoll: perRoll, cut: cut };
    }
    return { rolls: Math.ceil(area * (1 + (waste || 0) / 100) / (rollW * rollL) - 1e-9), method: 'area' };
  }

  var api = {
    homography: homography, applyH: applyH, applyHAll: applyHAll, polyArea: polyArea,
    metricArea: metricArea, rectCorners: rectCorners, measure: measure, isConvex: isConvex,
    minAngle: minAngle, skewDeg: skewDeg, scaleSpread: scaleSpread, fitWallAspect: fitWallAspect,
    paintLiters: paintLiters, wallpaperRolls: wallpaperRolls, dist: dist
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WallMath = api;
})(typeof window !== 'undefined' ? window : this);
