/* مساحة الحيّط — واجهة القياس */
(function () {
  'use strict';
  var M = window.WallMath;
  var $ = function (id) { return document.getElementById(id); };
  var cv = $('cv'), ctx = cv.getContext('2d'), scroller = $('scroller');

  var S = {
    img: null, disp: 1, zoom: 1, base: 1,
    step: 'start',              // start | ref | wall | holes | result
    refType: 'door', refSize: { w: 0.9, h: 2.0 }, refPts: [],
    wallPts: [], holes: [], draft: [],
    drag: null, pointerId: null, res: null,
    paint: { coverage: 11, coats: 2 }, paper: { w: 0.53, l: 10, repeat: 0, waste: 10 }
  };
  window.__S = S;

  var REFS = {
    door:  { label: 'باب', sub: 'افتراضي ٢٠٠×٩٠', w: 0.9, h: 2.0 },
    a4:    { label: 'ورقة A4', sub: '٢٩.٧×٢١ سم', w: 0.297, h: 0.21 },
    tile:  { label: 'بلاطة', sub: 'مقاسها بإيدك', w: 0.6, h: 0.6 },
    custom:{ label: 'مقاس مخصص', sub: 'أي حاجة مستطيلة', w: 1, h: 1 }
  };
  var ORDER = ['door', 'a4', 'tile', 'custom'];
  var CORNER_AR = ['أعلى شمال', 'أعلى يمين', 'أسفل يمين', 'أسفل شمال'];

  function toast(t) {
    $('toastTxt').textContent = t; $('toastTxt').classList.add('on');
    clearTimeout(toast._t); toast._t = setTimeout(function () { $('toastTxt').classList.remove('on'); }, 1800);
  }

  /* ---------- image ---------- */
  function loadFile(f) {
    if (!f) return;
    var url = URL.createObjectURL(f);
    var img = new Image();
    img.onload = function () {
      var MAX = 1800, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, MAX / Math.max(w, h));
      if (k < 1) {
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var im2 = new Image(); im2.onload = function () { URL.revokeObjectURL(url); startWith(im2); }; im2.src = c.toDataURL('image/jpeg', 0.92);
        return;
      }
      URL.revokeObjectURL(url); startWith(img);
    };
    img.onerror = function () { toast('مش عارف أقرا الصورة دي'); };
    img.src = url;
  }

  function startWith(img) {
    S.img = img; S.refPts = []; S.wallPts = []; S.holes = []; S.draft = []; S.res = null; S.zoom = 1;
    $('empty').classList.add('hidden'); $('zoombar').classList.add('show');
    fitBase(); S.step = 'ref'; layout(); render();
  }

  function fitBase() {
    var w = scroller.clientWidth || 360;
    S.base = Math.min(1, w / S.img.naturalWidth);
  }

  function disp() { return S.base * S.zoom; }

  function render() {
    if (!S.img) { cv.width = 360; cv.height = 200; ctx.clearRect(0, 0, 360, 200); return; }
    var d = disp(), W = Math.round(S.img.naturalWidth * d), H = Math.round(S.img.naturalHeight * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(S.img, 0, 0, W, H);

    var px = function (p) { return [p[0] * d, p[1] * d]; };
    // holes (filled)
    S.holes.forEach(function (hp) { fillPoly(hp.map(px), 'rgba(255,107,107,.22)', 'rgba(255,107,107,.85)'); });
    if (S.draft.length) fillPoly(S.draft.map(px), 'rgba(255,107,107,.12)', 'rgba(255,107,107,.6)', true);
    // wall
    if (S.wallPts.length) {
      fillPoly(S.wallPts.map(px), 'rgba(41,211,165,.16)', 'rgba(41,211,165,.95)');
    }
    // reference
    if (S.refPts.length) fillPoly(S.refPts.map(px), 'rgba(255,209,102,.14)', 'rgba(255,209,102,.95)');
    drawHandles(S.refPts, px, '#ffd166', true);
    drawHandles(S.wallPts, px, '#29d3a5', false);
    S.holes.forEach(function (hp) { drawHandles(hp, px, '#ff6b6b', false); });
    drawHandles(S.draft, px, '#ff6b6b', false);
    if (S.drag) drawLoupe(px(S.drag.pt));
    updateChip();
  }

  function fillPoly(pts, fill, stroke, dashed) {
    if (pts.length < 2) return;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    ctx.setLineDash(dashed ? [6, 5] : []);
    ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
  }

  function drawHandles(pts, px, color, numbered) {
    for (var i = 0; i < pts.length; i++) {
      var p = px(pts[i]);
      ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, 6.2832);
      ctx.fillStyle = 'rgba(11,16,20,.75)'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke();
      ctx.beginPath(); ctx.arc(p[0], p[1], 2.6, 0, 6.2832); ctx.fillStyle = color; ctx.fill();
      if (numbered) {
        ctx.font = 'bold 11px -apple-system,Tahoma,sans-serif';
        ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(String(i + 1), p[0], p[1] - 12);
      }
    }
  }

  function drawLoupe(at) {
    var R = 62, Z = 3.2, cx = Math.min(Math.max(at[0], R), cv.width - R), cy = Math.max(at[1] - R - 26, R);
    if (cy < R) cy = Math.min(at[1] + R + 26, cv.height - R);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.clip();
    ctx.fillStyle = '#000'; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    var sx = at[0] - R / Z, sy = at[1] - R / Z;
    ctx.drawImage(cv, sx, sy, 2 * R / Z, 2 * R / Z, cx - R, cy - R, 2 * R, 2 * R);
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 10, cy); ctx.lineTo(cx + 10, cy); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy + 10);
    ctx.strokeStyle = 'rgba(41,211,165,.9)'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  /* ---------- pointer ---------- */
  function toImg(e) {
    var r = cv.getBoundingClientRect(), d = disp();
    return [(e.clientX - r.left) / d, (e.clientY - r.top) / d];
  }
  function activeList() {
    if (S.step === 'ref') return S.refPts;
    if (S.step === 'wall') return S.wallPts;
    if (S.step === 'holes') return S.draft;
    return null;
  }
  function hitTest(e) {
    var d = disp(), best = null, bd = 26;
    var lists = [];
    if (S.step === 'holes') { S.holes.forEach(function (hp) { lists.push({ arr: hp, tag: 'hole' }); }); }
    else { lists.push({ arr: S.refPts, tag: 'ref' }, { arr: S.wallPts, tag: 'wall' }); }
    lists.push({ arr: S.draft, tag: 'draft' });
    var r = cv.getBoundingClientRect();
    lists.forEach(function (L) {
      L.arr.forEach(function (p, i) {
        var sx = p[0] * d + r.left, sy = p[1] * d + r.top;
        var dd = Math.hypot(e.clientX - sx, e.clientY - sy);
        if (dd < bd) { bd = dd; best = { arr: L.arr, i: i, tag: L.tag }; }
      });
    });
    return best;
  }
  cv.addEventListener('pointerdown', function (e) {
    if (!S.img) return;
    var list = activeList();
    if (!list) return;
    cv.setPointerCapture(e.pointerId);
    var h = hitTest(e);
    if (h) { S.drag = { arr: h.arr, i: h.i, pt: h.arr[h.i] }; }
    else {
      var max = S.step === 'ref' ? 4 : (S.step === 'wall' ? (S.irregular ? 8 : 4) : 12);
      if (list.length < max) { var p = toImg(e); list.push(p); S.drag = { arr: list, i: list.length - 1, pt: p }; }
    }
    if (S.drag) render();
  });
  cv.addEventListener('pointermove', function (e) {
    if (!S.drag) return;
    e.preventDefault();
    var p = toImg(e);
    S.drag.arr[S.drag.i][0] = p[0]; S.drag.arr[S.drag.i][1] = p[1]; S.drag.pt = S.drag.arr[S.drag.i];
    render();
  });
  function endDrag() { if (S.drag) { S.drag = null; render(); layout(); } }
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  /* ---------- zoom ---------- */
  function setZoom(z) {
    var old = S.zoom;
    S.zoom = Math.max(0.8, Math.min(5, z));
    if (S.zoom === old) return;
    render();
  }
  $('zIn').onclick = function () { setZoom(S.zoom * 1.45); };
  $('zOut').onclick = function () { setZoom(S.zoom / 1.45); };

  /* ---------- chip ---------- */
  function updateChip() {
    var chip = $('chip'), t = $('chipTxt');
    if (S.step === 'wall' && S.wallPts.length >= 4) {
      var r = compute();
      if (r && r.ok) { t.textContent = '≈ ' + fmt(r.area) + ' م²'; chip.classList.add('show'); return; }
    }
    if (S.step === 'ref' && S.refPts.length) {
      t.textContent = 'المرجع: ' + (S.refPts.length) + '/4'; chip.classList.add('show'); return;
    }
    chip.classList.remove('show');
  }
  function fmt(v, d) { return (isFinite(v) ? v : 0).toFixed(d == null ? 1 : d); }

  /* ---------- measurement ---------- */
  function compute() {
    if (S.refPts.length !== 4 || S.wallPts.length < 4) return null;
    var holes = S.holes.filter(function (h) { return h.length >= 3; });
    return M.measure(S.refPts, S.refSize, S.wallPts, holes, { sigma: 1.5, iters: 110, imgW: S.img ? S.img.naturalWidth : 0 });
  }

  /* ---------- steps bar ---------- */
  function setSteps() {
    var idx = { start: 0, ref: 1, wall: 2, holes: 3, result: 4 }[S.step] || 0;
    var is = $('steps').children;
    for (var i = 0; i < is.length; i++) {
      is[i].className = i < idx - 1 ? 'done' : (i === idx - 1 ? 'on' : '');
    }
  }

  /* ---------- panels ---------- */
  function layout() {
    setSteps();
    var p = $('panel');
    if (S.step === 'start') { p.innerHTML = startPanel(); wireStart(); return; }
    if (S.step === 'ref') { p.innerHTML = refPanel(); wireRef(); return; }
    if (S.step === 'wall') { p.innerHTML = wallPanel(); wireWall(); return; }
    if (S.step === 'holes') { p.innerHTML = holesPanel(); wireHoles(); return; }
    if (S.step === 'result') { p.innerHTML = resultPanel(); wireResult(); return; }
  }

  function startPanel() {
    return '<h2>إزاي بتشتغل؟</h2><p>١. صوّر الحيّط ومعاه باب أو ورقة A4 ملزوقة عليه. ' +
      '٢. علّم على أركان المرجع وقول مقاسه. ٣. علّم على أركان الحيّط. ' +
      'الأداة بتصلّح ميل الصورة وتحسب المساحة، وبعدها البوية وورق الحيّط.</p>' +
      '<div class="row"><button class="btn" id="pStart">اختار صورة</button></div>';
  }
  function wireStart() { var b = $('pStart'); if (b) b.onclick = function () { $('file').click(); }; }

  function refPanel() {
    var next = S.refPts.length < 4 ? CORNER_AR[S.refPts.length] : 'تمام، المرجع اتحدد';
    var opts = ORDER.map(function (k) {
      var r = REFS[k];
      return '<button data-ref="' + k + '" class="' + (S.refType === k ? 'sel' : '') + '">' + r.label + '<span>' + r.sub + '</span></button>';
    }).join('');
    var flds = '';
    if (S.refType !== 'a4') {
      flds = '<div class="fields">' +
        '<label class="f">العرض (سم)<input id="rw" type="number" inputmode="decimal" step="0.5" value="' + Math.round(S.refSize.w * 100) + '"></label>' +
        '<label class="f">الطول (سم)<input id="rh" type="number" inputmode="decimal" step="0.5" value="' + Math.round(S.refSize.h * 100) + '"></label></div>';
    }
    return '<h2>١ · المرجع المعروف</h2>' +
      '<p>اختار الحاجة اللي هتقيس بيها، وبعدين دوس على أركانها الأربعة بالترتيب: <b style="color:#ffd166">' + next + '</b>. ' +
      'المرجع لازم يكون ملزوق على نفس الحيّط.</p>' +
      '<div class="choice">' + opts + '</div>' + flds +
      (S.refType === 'a4' ? '<p style="margin-top:8px;color:#f7dfa5">ورقة A4 بتشتغل بس لما تكون واضحة في الصورة (٦٠ سم من الكاميرا تقريبًا). لو بعيدة، الخطأ بيوصل ٢٠٪ — الأفضل الباب أو بلاطة.</p>' : '') +
      '<div class="row">' +
      '<button class="btn ghost sm" id="pUndo">تراجع</button>' +
      '<button class="btn sm" id="pRefNext" ' + (S.refPts.length === 4 ? '' : 'disabled') + '>خلصت المرجع</button>' +
      '</div>';
  }
  function wireRef() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ref]'), function (b) {
      b.onclick = function () {
        S.refType = b.getAttribute('data-ref');
        S.refSize = { w: REFS[S.refType].w, h: REFS[S.refType].h };
        S.refPts = []; layout(); render();
      };
    });
    var rw = $('rw'), rh = $('rh');
    function readSize() {
      var w = parseFloat(rw && rw.value), h = parseFloat(rh && rh.value);
      if (w > 1 && h > 1) S.refSize = { w: w / 100, h: h / 100 };
    }
    if (rw) { rw.oninput = readSize; rh.oninput = readSize; }
    $('pUndo').onclick = function () { S.refPts.pop(); layout(); render(); };
    $('pRefNext').onclick = function () { S.step = 'wall'; layout(); render(); };
  }

  function wallPanel() {
    var n = S.wallPts.length;
    var txt = n < 4 ? ('دوس على ركن الحيّط (' + n + '/4) — ابدأ من أي ركن وكمّل بالترتيب حوالين الحيّط.')
      : 'تمام. لو الحيّط مش مستطيل (سقف مايل أو جزء مش حيّط) زوّد نقط، أو استثني الباب/الشباك في الخطوة اللي بعدها.';
    return '<h2>٢ · أركان الحيّط</h2><p>' + txt + '</p>' +
      '<div class="legend"><span><i style="background:#ffd166"></i>المرجع</span><span><i style="background:#29d3a5"></i>الحيّط</span></div>' +
      '<div class="row">' +
      '<button class="btn ghost sm" id="pUndo">تراجع</button>' +
      '<button class="btn ghost sm" id="pIrreg">' + (S.irregular ? 'حيّط مستطيل' : 'الحيّط مش مستطيل') + '</button>' +
      '<button class="btn sm" id="pWallNext" ' + (n >= 4 ? '' : 'disabled') + '>التالي</button>' +
      '</div>';
  }
  function wireWall() {
    $('pUndo').onclick = function () { S.wallPts.pop(); layout(); render(); };
    $('pIrreg').onclick = function () { S.irregular = !S.irregular; layout(); };
    $('pWallNext').onclick = function () { S.step = 'holes'; S.draft = []; layout(); render(); };
  }

  function holesPanel() {
    return '<h2>٣ · استثني باب أو شباك</h2>' +
      '<p>لو فيه باب أو شباك أو أي حاجة مش هتتحسب، دوس على أركانه. تقدر تزوّد أكتر من واحد. لو مفيش، دوس «خلص».</p>' +
      '<div class="row">' +
      '<button class="btn ghost sm" id="pUndo">تراجع</button>' +
      '<button class="btn soft sm" id="pCloseHole" ' + (S.draft.length >= 3 ? '' : 'disabled') + '>اقفل الشكل</button>' +
      '<button class="btn sm" id="pFinish">خلص</button>' +
      '</div>';
  }
  function wireHoles() {
    $('pUndo').onclick = function () {
      if (S.draft.length) S.draft.pop(); else S.holes.pop();
      layout(); render();
    };
    $('pCloseHole').onclick = function () {
      if (S.draft.length >= 3) { S.holes.push(S.draft); S.draft = []; layout(); render(); }
    };
    $('pFinish').onclick = function () {
      if (S.draft.length >= 3) { S.holes.push(S.draft); S.draft = []; }
      S.res = compute();
      if (!S.res || !S.res.ok) { toast('فيه حاجة ناقصة في التحديد'); return; }
      S.step = 'result'; layout(); render();
    };
  }

  var WARN = {
    ref_angle: 'زاوية المرجع ضيقة — علّم أركانه بدقة أكتر.',
    ref_not_convex: 'نقط المرجع مش مربع — علّم الأربع أركان بالترتيب حوالين الشكل.',
    ref_small_px: 'المرجع صغير في الصورة — قرّب منه أو استخدم الباب عشان الدقة.',
    strong_perspective: 'الصورة مايلة بزيادة. النتيجة تقريبية — الأفضل تصوّر من نص الحيّط ومسافة أبعد.',
    perspective: 'الصورة مايلة شوية. النتيجة مقبولة، وصوّر موازي للحيّط لو عايز أدق.',
    ref_aspect_mismatch: 'شكل المرجع في الصورة مش مطابق لمقاسه — راجع المقاس أو التحديد.',
    skew: 'الحيّط مش طالع مستطيل بعد التصحيح — يمكن النقط مش على الأركان الحقيقية.',
    methods_disagree: 'المرجع صغير في الصورة والدقة مش مضمونة — استخدم الباب أو بلاطة كبيرة.',
    irregular_wall: 'الحيّط مش مستطيل (سقف مايل أو زاوية) — اتحسب على شكله الحقيقي مش على مستطيل، والدقة أقل شوية.',
    ref_small_frame: 'المرجع صغير في الصورة — لازم ياخد ١٥٪ من عرض الصورة على الأقل عشان الدقة.'
  };

  function canSplit(liters) {
    var sizes = [18, 9, 4, 1], left = liters, out = [];
    sizes.forEach(function (s) { while (left >= s - 1e-9) { out.push(s); left -= s; } });
    if (left > 1e-9) out.push(1);
    return out;
  }

  function resultPanel() {
    var r = S.res, area = r.area;
    var liters = M.paintLiters(area, S.paint.coats, S.paint.coverage);
    var cans = canSplit(Math.ceil(liters * 2) / 2);
    var rolls = M.wallpaperRolls(area, S.paper.w, S.paper.l, S.paper.repeat / 100, S.paper.waste, r.size);
    var pm = isFinite(r.sd) ? ('± ' + fmt(r.sd) + ' م² · ' + fmt(r.rel * 100, 0) + '%') : '—';
    var holesM2 = S.holes.reduce(function (acc, h) { return acc + M.metricArea(r.H, h); }, 0);
    var ws = r.warnings.filter(function (w) { return WARN[w] || w === 'low_precision'; }).map(function (w) {
      var bad = (w === 'strong_perspective' || w === 'skew' || w === 'methods_disagree' || w === 'ref_aspect_mismatch' || w === 'ref_small_px' || w === 'low_precision' || w === 'ref_small_frame');
      var txt = w === 'low_precision'
        ? ('الدقة ضعيفة: الهامش حوالي ±' + fmt(r.rel * 100, 0) + '٪. صوّر المرجع أقرب (أو استخدم الباب) وأعد القياس.')
        : WARN[w];
      return '<div class="warn ' + (bad ? 'bad' : '') + '"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v5M12 17.5v.5"/><circle cx="12" cy="12" r="9"/></svg><span>' + txt + '</span></div>';
    }).join('');
    var paperNote = rolls.method === 'strip'
      ? ('الحيّط ' + fmt(r.size.w, 2) + '×' + fmt(r.size.h, 2) + ' م · ' + rolls.strips + ' شريط، اللفة تكفي ' + rolls.perRoll + (S.paper.repeat ? (' (قص ' + fmt(rolls.cut, 2) + ' م مع الربطة)') : ''))
      : ('حساب بالمساحة + ' + S.paper.waste + '% هدر');

    return '<h2>النتيجة</h2>' +
      '<div class="result-hero"><div class="num">' + fmt(area) + '</div><div class="unit">متر مربع</div>' +
      '<div class="pm">' + pm + '</div></div>' +
      (S.holes.length ? '<p style="margin-top:6px">بعد استثناء ' + S.holes.length + ' جزء (باب/شباك): ' + fmt(holesM2, 2) + ' م²</p>' : '') +
      ws +
      '<div class="cards">' +
        '<div class="calc"><div class="top"><div class="name">بوية</div><div class="val">' + fmt(liters) + ' لتر</div></div>' +
          '<div class="note">' + fmt(area) + ' م² × ' + S.paint.coats + ' وش ÷ ' + S.paint.coverage + ' م²/لتر' +
          (cans.length ? ' · اشترِ ' + cans.map(function (c) { return c + ' لتر'; }).join(' + ') : '') + '</div>' +
          '<div class="fields">' +
            '<label class="f">تغطية اللتر (م²)<input id="pcov" type="number" inputmode="decimal" step="0.5" value="' + S.paint.coverage + '"></label>' +
            '<label class="f">عدد الأوش<input id="pcoat" type="number" inputmode="numeric" step="1" value="' + S.paint.coats + '"></label>' +
          '</div></div>' +
        '<div class="calc"><div class="top"><div class="name">ورق حائط</div><div class="val">' + (isFinite(rolls.rolls) ? rolls.rolls + ' لفة' : '—') + '</div></div>' +
          '<div class="note">' + paperNote + '</div>' +
          '<div class="fields">' +
            '<label class="f">عرض اللفة (سم)<input id="pww" type="number" inputmode="decimal" step="0.5" value="' + Math.round(S.paper.w * 100) + '"></label>' +
            '<label class="f">طول اللفة (م)<input id="pwl" type="number" inputmode="decimal" step="0.5" value="' + S.paper.l + '"></label>' +
            '<label class="f">الربطة (سم)<input id="pwr" type="number" inputmode="numeric" step="1" value="' + S.paper.repeat + '"></label>' +
            '<label class="f">هدر %<input id="pwv" type="number" inputmode="numeric" step="1" value="' + S.paper.waste + '"></label>' +
          '</div></div>' +
      '</div>' +
      '<div class="row">' +
        '<button class="btn ghost sm" id="pAgain">حيّط تاني</button>' +
        '<button class="btn ghost sm" id="pNew">صورة جديدة</button>' +
        '<button class="btn sm" id="pCopy">انسخ النتيجة</button>' +
      '</div>';
  }

  function wireResult() {
    function redo() { S.res = compute(); if (S.res && S.res.ok) layout(); }
    var pcov = $('pcov'), pcoat = $('pcoat'), pww = $('pww'), pwl = $('pwl'), pwr = $('pwr'), pwv = $('pwv');
    if (pcov) pcov.oninput = function () { var v = parseFloat(pcov.value); if (v > 0) { S.paint.coverage = v; redo(); } };
    if (pcoat) pcoat.oninput = function () { var v = parseInt(pcoat.value, 10); if (v > 0) { S.paint.coats = v; redo(); } };
    if (pww) pww.oninput = function () { var v = parseFloat(pww.value); if (v > 1) { S.paper.w = v / 100; redo(); } };
    if (pwl) pwl.oninput = function () { var v = parseFloat(pwl.value); if (v > 0.5) { S.paper.l = v; redo(); } };
    if (pwr) pwr.oninput = function () { var v = parseFloat(pwr.value); if (v >= 0) { S.paper.repeat = v; redo(); } };
    if (pwv) pwv.oninput = function () { var v = parseFloat(pwv.value); if (v >= 0) { S.paper.waste = v; redo(); } };
    $('pAgain').onclick = function () {
      S.refPts = []; S.wallPts = []; S.holes = []; S.draft = []; S.res = null; S.step = 'ref'; layout(); render();
    };
    $('pNew').onclick = function () { $('file2').click(); };
    $('pCopy').onclick = function () {
      var r = S.res;
      var liters = M.paintLiters(r.area, S.paint.coats, S.paint.coverage);
      var rolls = M.wallpaperRolls(r.area, S.paper.w, S.paper.l, S.paper.repeat / 100, S.paper.waste, r.size);
      var t = 'مساحة الحيّط: ' + fmt(r.area) + ' م² (±' + fmt(r.sd) + ')\n' +
        'بوية: ' + fmt(liters) + ' لتر (' + S.paint.coats + ' وش، تغطية ' + S.paint.coverage + ' م²/لتر)\n' +
        'ورق حائط: ' + rolls.rolls + ' لفة (' + Math.round(S.paper.w * 100) + ' سم × ' + S.paper.l + ' م)';
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('اتنسخت'); }, function () { toast('مش قادر أنسخ'); });
      else toast('النسخ مش مدعوم هنا');
    };
  }

  /* ---------- boot ---------- */
  $('btnCam').onclick = function () { $('file').click(); };
  $('btnPick').onclick = function () { $('file2').click(); };
  $('file').onchange = function (e) { loadFile(e.target.files && e.target.files[0]); e.target.value = ''; };
  $('file2').onchange = function (e) { loadFile(e.target.files && e.target.files[0]); e.target.value = ''; };
  window.addEventListener('resize', function () { if (S.img) { fitBase(); render(); } });
  layout(); render();
})();
