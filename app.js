/* Interfaz de Trading Paso a Paso. Depende de engine.js (TPE) y content.js (TPC). */
(function () {
  'use strict';
  var E = window.TPE, C = window.TPC;

  /* ---------- utilidades ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rich(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); }
  function nf(n, d) {
    if (d == null) d = 2;
    if (!isFinite(n)) return n === Infinity ? '∞' : '–';
    try { return n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }); }
    catch (e) { return n.toFixed(d); }
  }
  function sgn(n, d) { return (n > 0 ? '+' : '') + nf(n, d); }
  function cls(n) { return n > 0 ? 'up' : (n < 0 ? 'down' : ''); }
  function css(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shuffled(arr, seedFn) {
    var a = arr.slice(), r = seedFn || Math.random;
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ---------- estado persistente ---------- */
  var KEY = 'tpp_v1';
  function defaults() { return { done: {}, quiz: {}, exam: {}, journal: [], plan: {}, check: {}, theme: 'auto', gold: { cfg: {}, mode: 'intraday' }, ind: {} }; }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === 'object') return Object.assign(defaults(), s);
    } catch (e) { /* sin almacenamiento */ }
    return defaults();
  }
  var S = load();
  if (!S.gold || typeof S.gold !== 'object') S.gold = { cfg: {}, mode: 'intraday' };
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* sin almacenamiento */ } }

  var themeSetByUs = false;
  function applyTheme() {
    var r = document.documentElement;
    if (S.theme === 'light' || S.theme === 'dark') { r.setAttribute('data-theme', S.theme); themeSetByUs = true; }
    else if (themeSetByUs) { r.removeAttribute('data-theme'); themeSetByUs = false; }
  }

  /* ---------- datos derivados ---------- */
  var L = C.lessons;
  function lessonById(id) { return L.filter(function (l) { return l.id === id; })[0]; }
  function levelById(id) { return C.levels.filter(function (l) { return l.id === id; })[0]; }
  function lessonsOf(level) { return L.filter(function (l) { return l.level === level; }); }
  function levelProgress(level) {
    var ls = lessonsOf(level);
    return { done: ls.filter(function (l) { return S.done[l.id]; }).length, total: ls.length };
  }
  function stableOptions(q) {
    var seed = hashStr(q.q), r = E.mulberry32(seed);
    return shuffled(q.o.map(function (t, i) { return { t: t, i: i }; }), r);
  }

  /* ---------- figuras SVG ---------- */
  var FIGS = {
    candle:
      '<svg viewBox="0 0 320 176" role="img" aria-label="Vela alcista y vela bajista con sus partes">' +
      '<line class="svg-line" x1="60" y1="150" x2="140" y2="150" stroke-dasharray="2 3"/>' +
      '<g class="svg-up"><line x1="90" y1="18" x2="90" y2="158" stroke-width="2"/><rect x="76" y="48" width="28" height="70" rx="2"/></g>' +
      '<g class="svg-dn"><line x1="230" y1="18" x2="230" y2="158" stroke-width="2"/><rect x="216" y="48" width="28" height="70" rx="2"/></g>' +
      '<text class="svg-t" x="110" y="22">Máximo</text><text class="svg-t" x="110" y="52">Cierre</text>' +
      '<text class="svg-t" x="110" y="122">Apertura</text><text class="svg-t" x="110" y="162">Mínimo</text>' +
      '<text class="svg-t" x="250" y="52">Apertura</text><text class="svg-t" x="250" y="122">Cierre</text>' +
      '<text class="svg-t" x="62" y="176" text-anchor="start">Alcista</text><text class="svg-t" x="204" y="176">Bajista</text></svg>',
    trend:
      '<svg viewBox="0 0 320 170" role="img" aria-label="Tendencia alcista con máximos y mínimos crecientes">' +
      '<line class="svg-dash" x1="70" y1="118" x2="262" y2="66"/>' +
      '<polyline class="svg-path" points="10,138 50,98 80,118 130,72 160,94 215,46 245,68 300,26"/>' +
      '<circle class="svg-dot" cx="80" cy="118" r="4"/><circle class="svg-dot" cx="160" cy="94" r="4"/><circle class="svg-dot" cx="245" cy="68" r="4"/>' +
      '<circle class="svg-dot" cx="50" cy="98" r="4"/><circle class="svg-dot" cx="130" cy="72" r="4"/><circle class="svg-dot" cx="215" cy="46" r="4"/>' +
      '<text class="svg-t" x="64" y="136">mínimo</text><text class="svg-t" x="144" y="112">mínimo más alto</text>' +
      '<text class="svg-t" x="196" y="36">máximo más alto</text><text class="svg-t" x="10" y="160">Soporte dinámico (línea verde)</text></svg>'
  };

  /* ---------- gráficos en canvas ---------- */
  function setupCanvas(cv, h) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 320;
    cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    var ctx = cv.getContext && cv.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }
  function fnum(v) { return v >= 1000 ? v.toFixed(0) : (v >= 100 ? v.toFixed(1) : v.toFixed(2)); }
  function drawCandles(cv, candles, o) {
    var g = setupCanvas(cv, o.h || 280); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h;
    var up = css('--up'), dn = css('--down'), ink = css('--ink'), mut = css('--muted'), ln = css('--line'), acc = css('--accent');
    var padR = 52, padT = 10, padB = 10, pw = w - padR, ph = h - padT - padB, lo = Infinity, hi = -Infinity;
    candles.forEach(function (c) { if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h; });
    (o.lines || []).forEach(function (l) { if (l.y < lo) lo = l.y; if (l.y > hi) hi = l.y; });
    var pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    function Y(v) { return padT + (hi - v) / (hi - lo) * ph; }
    var lastY = Y(candles[candles.length - 1].c);
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    for (var k = 0; k <= 4; k++) {
      var v = lo + (hi - lo) * k / 4, y = Y(v);
      ctx.strokeStyle = ln; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke();
      if (Math.abs(y - lastY) > 14) { ctx.fillStyle = mut; ctx.fillText(fnum(v), pw + 6, y); }
    }
    var step = pw / Math.max(candles.length, o.slots || candles.length), bw = Math.max(1, step * 0.62);
    candles.forEach(function (c, i) {
      var x = (i + 0.5) * step, col = c.c >= c.o ? up : dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, Y(c.h)); ctx.lineTo(x, Y(c.l)); ctx.stroke();
      var y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    });
    if (o.ema) {
      ctx.strokeStyle = acc; ctx.lineWidth = 1.8; ctx.beginPath();
      var st = false;
      o.ema.forEach(function (val, i) {
        if (!isFinite(val)) return;
        var x = (i + 0.5) * step, yy = Y(val);
        if (!st) { ctx.moveTo(x, yy); st = true; } else ctx.lineTo(x, yy);
      });
      ctx.stroke();
    }
    if (o.ema2) {
      ctx.strokeStyle = css('--warn'); ctx.lineWidth = 1.8; ctx.beginPath();
      var st2 = false;
      o.ema2.forEach(function (val, i) {
        if (!isFinite(val)) return;
        var x = (i + 0.5) * step, yy = Y(val);
        if (!st2) { ctx.moveTo(x, yy); st2 = true; } else ctx.lineTo(x, yy);
      });
      ctx.stroke();
    }
    (o.lines || []).forEach(function (l) {
      ctx.strokeStyle = l.color; ctx.fillStyle = l.color; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(0, Y(l.y)); ctx.lineTo(pw, Y(l.y)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillText(l.label, 6, Y(l.y) - 8);
    });
    var last = candles[candles.length - 1], yl = Y(last.c);
    ctx.fillStyle = ink; ctx.fillRect(pw + 1, yl - 8, padR - 1, 16);
    ctx.fillStyle = css('--bg'); ctx.fillText(fnum(last.c), pw + 4, yl);
  }
  function drawEquity(cv, series, o) {
    var g = setupCanvas(cv, o.h || 210); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h;
    var mut = css('--muted'), ln = css('--line');
    var padR = 48, padT = 10, padB = 18, pw = w - padR, ph = h - padT - padB, lo = 1, hi = 1, n = 0;
    series.forEach(function (s) { n = Math.max(n, s.data.length); s.data.forEach(function (v) { if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }); });
    var pad = (hi - lo) * 0.08 || 0.02; lo -= pad; hi += pad;
    function Y(v) { return padT + (hi - v) / (hi - lo) * ph; }
    function X(i) { return i / Math.max(1, n - 1) * pw; }
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    for (var k = 0; k <= 4; k++) {
      var v = lo + (hi - lo) * k / 4, y = Y(v);
      ctx.strokeStyle = ln; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke();
      ctx.fillStyle = mut; ctx.fillText(((v - 1) * 100).toFixed(0) + '%', pw + 6, y);
    }
    ctx.strokeStyle = mut; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(0, Y(1)); ctx.lineTo(pw, Y(1)); ctx.stroke(); ctx.setLineDash([]);
    if (o.split != null && o.split > 0 && o.split < n) {
      var sx = X(o.split);
      ctx.strokeStyle = css('--warn'); ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(sx, padT); ctx.lineTo(sx, padT + ph); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = css('--warn'); ctx.textBaseline = 'alphabetic'; ctx.fillText('out-of-sample', Math.min(sx + 4, pw - 84), h - 4);
    }
    series.forEach(function (s) {
      ctx.strokeStyle = s.color; ctx.lineWidth = s.w || 2; ctx.setLineDash(s.dash || []); ctx.beginPath();
      s.data.forEach(function (val, i) { var x = X(i), yy = Y(val); if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); });
      ctx.stroke(); ctx.setLineDash([]);
    });
  }

  /* ---------- router ---------- */
  var cur = { name: 'inicio', arg: '' }, drawFn = null, armed = null;
  var exam = null, sess = {};

  var ROUTES = {
    inicio: { t: 'Trading Paso a Paso', tab: 'inicio', v: vInicio },
    aprender: { t: 'Aprender', tab: 'aprender', v: vAprender },
    leccion: { t: lessonTitle, tab: 'aprender', up: 'aprender', v: vLeccion },
    examen: { t: 'Examen', tab: 'aprender', up: 'aprender', v: vExamen },
    practicar: { t: 'Practicar', tab: 'practicar', v: vPracticar },
    simulador: { t: 'Simulador', tab: 'practicar', up: 'practicar', v: vSim, m: mSim },
    backtest: { t: 'Backtester', tab: 'practicar', up: 'practicar', v: vBt, m: mBt },
    calculadora: { t: 'Calculadora de riesgo', tab: 'practicar', up: 'practicar', v: vCalc, m: mCalc },
    plan: { t: 'Mi plan y checklist', tab: 'practicar', up: 'practicar', v: vPlan, m: mPlan },
    estrategias: { t: 'Estrategias', tab: 'practicar', up: 'practicar', v: vEstrategias },
    oro: { t: 'Oro swing', tab: 'practicar', up: 'practicar', v: vOro, m: mOro },
    oroind: { t: 'Oro · EMA, RSI y MACD', tab: 'practicar', up: 'practicar', v: function () { return vInd('oro'); }, m: function () { mInd('oro'); } },
    nasdaq: { t: 'Nasdaq · EMA, RSI y MACD', tab: 'practicar', up: 'practicar', v: function () { return vInd('nasdaq'); }, m: function () { mInd('nasdaq'); } },
    diario: { t: 'Diario', tab: 'diario', v: vDiario },
    mas: { t: 'Más', tab: 'mas', v: vMas },
    glosario: { t: 'Glosario', tab: 'mas', up: 'mas', v: vGlosario, m: mGlosario }
  };
  function lessonTitle(arg) { var l = lessonById(arg); return l ? l.title : 'Lección'; }

  function route() {
    var raw = (location.hash || '#inicio').slice(1), i = raw.indexOf('-');
    var name = i < 0 ? raw : raw.slice(0, i), arg = i < 0 ? '' : raw.slice(i + 1);
    if (!ROUTES[name]) { name = 'inicio'; arg = ''; }
    cur = { name: name, arg: arg };
    exam = null; armed = null;
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    var R = ROUTES[cur.name], view = $('#view');
    drawFn = null;
    view.innerHTML = R.v(cur.arg);
    var title = typeof R.t === 'function' ? R.t(cur.arg) : R.t;
    $('#hdr').innerHTML = (R.up ? '<a class="back" href="#' + R.up + '" aria-label="Volver"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></a>' : '') +
      '<span class="ttl">' + esc(title) + '</span>';
    $$('#tabs a').forEach(function (a) {
      if (a.dataset.tab === R.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = cur.name === 'inicio' ? 'Trading Paso a Paso' : title + ' · Trading Paso a Paso';
    if (R.m) R.m(cur.arg);
  }
  function go(to) { if (location.hash === '#' + to) route(); else location.hash = '#' + to; }

  /* ---------- Inicio ---------- */
  function levelCard(lv) {
    var p = levelProgress(lv.id), pct = Math.round(p.done / p.total * 100);
    return '<a class="lvl" href="#aprender" style="--c:var(--lv' + lv.n + ')"><span class="tag">Nivel ' + lv.n + '</span><b>' + esc(lv.name) + '</b>' +
      '<span class="muted">' + esc(lv.desc) + '</span><div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="meta"><span>' + p.done + ' de ' + p.total + ' lecciones</span>' +
      (S.exam[lv.id] != null ? '<span>Examen ' + S.exam[lv.id] + '%</span>' : '') + '</div></a>';
  }
  function vInicio() {
    var done = L.filter(function (l) { return S.done[l.id]; }).length, total = L.length;
    var next = L.filter(function (l) { return !S.done[l.id]; })[0], pct = Math.round(done / total * 100);
    var tip = C.tips[Math.floor(Date.now() / 864e5) % C.tips.length];
    return '<section class="intro"><span class="eyebrow">Tu progreso</span>' +
      '<h1>' + (done === 0 ? 'Empecemos desde cero' : (next ? 'Seguí donde dejaste' : 'Completaste el recorrido')) + '</h1>' +
      '<div class="bar big"><i style="width:' + pct + '%"></i></div>' +
      '<p class="muted mono" style="font-size:.82rem">' + done + ' de ' + total + ' lecciones · ' + pct + '%</p>' +
      (next ? '<a class="btn" href="#leccion-' + next.id + '">' + (done ? 'Continuar: ' : 'Empezar: ') + esc(next.title) + '</a>' :
        '<p class="ok-note">Ya pasaste por todas las lecciones. Seguí practicando en demo.</p>') + '</section>' +
      '<a class="btn gamebtn" href="#juego"><span>Jugá y aprendé</span><small>Quiz, gráficos y fractales con puntos y rachas</small></a>' +
      '<a class="btn ghost gamebtn" href="#curso"><span>Curso interactivo: Trading en práctica</span><small>9 módulos con ejercicios, quiz y certificado</small></a>' +
      '<h2>Tres niveles</h2><div class="levels">' + C.levels.map(levelCard).join('') + '</div>' +
      '<h2>Para practicar</h2><div class="tools">' +
      '<a class="tool" href="#oromtf"><b>Oro multi-temporalidad</b><span>1D, 7H, 4H, 1H y 15m en una pantalla.</span></a>' +
      '<a class="tool" href="#orodiario"><b>Oro diario</b><span>Solo compra contra comprar y mantener.</span></a>' +
      '<a class="tool" href="#oro"><b>Oro swing</b><span>Gráfico con EMAs, señales, stop y objetivo.</span></a>' +
      '<a class="tool" href="#simulador"><b>Simulador</b><span>Operá velas simuladas con stop y objetivo.</span></a>' +
      '<a class="tool" href="#backtest"><b>Backtester</b><span>Probá reglas sobre datos simulados o tu CSV.</span></a>' +
      '<a class="tool" href="#calculadora"><b>Calculadora</b><span>Tamaño de posición según tu riesgo.</span></a>' +
      '<a class="tool" href="#diario"><b>Diario</b><span>Registrá operaciones y mirá tus métricas.</span></a></div>' +
      '<div class="note"><span class="lbl">Dato del día</span><p style="margin:0">' + esc(tip) + '</p></div>' +
      '<p class="disc">Material educativo. No es recomendación de inversión. Operar implica riesgo de perder capital.</p>';
  }

  /* ---------- Aprender ---------- */
  function vAprender() {
    return '<a class="btn ghost gamebtn" href="#curso" style="margin-top:0"><span>Curso interactivo: Trading en práctica</span><small>9 módulos con ejercicios, quiz y certificado</small></a>' + C.levels.map(function (lv) {
      var p = levelProgress(lv.id), ls = lessonsOf(lv.id);
      return '<div class="lvl-head" style="--c:var(--lv' + lv.n + ')"><h2>' + esc(lv.name) + '</h2><span class="tag">Nivel ' + lv.n + ' · ' + p.done + '/' + p.total + '</span></div>' +
        '<p class="muted" style="margin:-4px 0 12px">' + esc(lv.desc) + '</p>' +
        ls.map(function (l, i) {
          var q = S.quiz[l.id];
          return '<a class="les' + (S.done[l.id] ? ' done' : '') + '" href="#leccion-' + l.id + '" style="--c:var(--lv' + lv.n + ')">' +
            '<span class="n">' + (S.done[l.id] ? '✓' : (i + 1)) + '</span>' +
            '<span class="t">' + esc(l.title) + '<small>' + l.mins + ' min</small></span>' +
            '<span class="s">' + (q != null ? q + '/' + l.quiz.length : '') + '</span></a>';
        }).join('') +
        '<a class="btn ghost" href="#examen-' + lv.id + '" style="margin-top:6px">Examen del nivel ' + esc(lv.name) + (S.exam[lv.id] != null ? ' · mejor: ' + S.exam[lv.id] + '%' : '') + '</a>';
    }).join('') + '<p class="disc">Podés saltear niveles. Si ya sabés algo, probá el examen para ver cómo te va.</p>';
  }

  function blockHtml(b) {
    switch (b[0]) {
      case 'h': return '<h3>' + esc(b[1]) + '</h3>';
      case 'p': return '<p>' + rich(b[1]) + '</p>';
      case 'ul': return '<ul>' + b[1].map(function (i) { return '<li>' + rich(i) + '</li>'; }).join('') + '</ul>';
      case 'ex': return '<div class="ex"><span class="lbl">Ejemplo</span><p>' + rich(b[1]) + '</p></div>';
      case 'tip': return '<div class="tipb"><span class="lbl">Clave</span><p>' + rich(b[1]) + '</p></div>';
      case 'table':
        return '<div class="scroll"><table><thead><tr>' + b[1][0].map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          b[1].slice(1).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      case 'svg': return '<div class="fig">' + (FIGS[b[1]] || '') + '</div>';
      case 'go': return '<p><a class="btn ghost" href="#' + esc(b[1]) + '">' + esc(b[2]) + '</a></p>';
    }
    return '';
  }
  function vLeccion(id) {
    var l = lessonById(id);
    if (!l) return '<p>No encontré esa lección.</p><a class="btn" href="#aprender">Volver</a>';
    var lv = levelById(l.level), idx = L.indexOf(l), prev = L[idx - 1], next = L[idx + 1];
    var best = S.quiz[l.id];
    return '<article class="lesson" style="--c:var(--lv' + lv.n + ')"><div class="meta"><span class="pill">Nivel ' + lv.n + ' · ' + esc(lv.name) + '</span><span class="pill">' + l.mins + ' min</span></div>' +
      '<h1>' + esc(l.title) + '</h1>' + l.blocks.map(blockHtml).join('') +
      '<section class="quiz"><h2>Comprobá lo aprendido</h2>' +
      (best != null ? '<p class="muted" style="margin-top:-6px">Mejor resultado: ' + best + ' de ' + l.quiz.length + '</p>' : '') +
      l.quiz.map(function (q, qi) {
        return '<div class="q" data-l="' + l.id + '" data-q="' + qi + '"><div class="qt">' + esc(q.q) + '</div>' +
          stableOptions(q).map(function (o) { return '<button class="opt" data-a="ans" data-o="' + o.i + '">' + esc(o.t) + '</button>'; }).join('') +
          '<p class="why" hidden>' + esc(q.why) + '</p></div>';
      }).join('') + '<p class="mono muted" id="qscore" style="font-size:.82rem"></p></section>' +
      '<button class="btn' + (S.done[l.id] ? ' ghost' : '') + '" data-a="done" data-l="' + l.id + '">' + (S.done[l.id] ? 'Completada ✓ (tocá para desmarcar)' : 'Marcar como completada') + '</button>' +
      '<div class="lnav">' + (prev ? '<a class="btn ghost" href="#leccion-' + prev.id + '">← Anterior</a>' : '') +
      (next ? '<a class="btn ghost" href="#leccion-' + next.id + '">Siguiente →</a>' : '<a class="btn ghost" href="#examen-' + l.level + '">Ir al examen</a>') + '</div></article>';
  }

  /* ---------- Examen ---------- */
  function vExamen(level) {
    var lv = levelById(level);
    if (!lv) return '<p>Nivel no encontrado.</p>';
    if (!exam) {
      var qs = [];
      lessonsOf(level).forEach(function (l) { l.quiz.forEach(function (q) { qs.push({ q: q, lid: l.id }); }); });
      exam = { level: level, qs: shuffled(qs), i: 0, ok: 0, answered: false, wrong: [] };
    }
    var e = exam, total = e.qs.length;
    if (e.i >= total) {
      var pct = Math.round(e.ok / total * 100), pass = pct >= 70;
      if (S.exam[level] == null || pct > S.exam[level]) { S.exam[level] = pct; save(); }
      var wr = e.wrong.filter(function (v, i, a) { return a.indexOf(v) === i; });
      return '<div class="card"><span class="eyebrow">Resultado · ' + esc(lv.name) + '</span><h1>' + pct + '%</h1>' +
        '<p class="' + (pass ? 'ok-note' : 'down') + '" style="margin-top:8px">' + (pass ? 'Aprobado. Podés pasar de nivel con confianza.' : 'Todavía no llegás al 70%. Repasá las lecciones de abajo y probá de nuevo.') + '</p>' +
        '<p class="muted">' + e.ok + ' de ' + total + ' correctas.</p></div>' +
        (wr.length ? '<h2>Para repasar</h2>' + wr.map(function (id) { return '<a class="les" href="#leccion-' + id + '"><span class="t">' + esc(lessonById(id).title) + '</span></a>'; }).join('') : '') +
        '<div class="stack" style="margin-top:16px"><button class="btn" data-a="exretry">Repetir examen</button><a class="btn ghost" href="#aprender">Volver a Aprender</a></div>';
    }
    var it = e.qs[e.i];
    return '<span class="eyebrow">Examen ' + esc(lv.name) + ' · pregunta ' + (e.i + 1) + ' de ' + total + '</span>' +
      '<div class="bar prog" style="--c:var(--lv' + lv.n + ');margin-bottom:16px"><i style="width:' + (e.i / total * 100) + '%"></i></div>' +
      '<div class="q"><div class="qt">' + esc(it.q.q) + '</div>' +
      stableOptions(it.q).map(function (o) { return '<button class="opt" data-a="exans" data-o="' + o.i + '">' + esc(o.t) + '</button>'; }).join('') +
      '<p class="why" hidden>' + esc(it.q.why) + '</p></div>' +
      '<button class="btn" id="exnext" data-a="exnext" hidden>' + (e.i === total - 1 ? 'Ver resultado' : 'Siguiente') + '</button>';
  }

  /* ---------- Practicar ---------- */
  function vPracticar() {
    return '<div class="stack">' +
      [['curso', 'Curso interactivo', 'Trading en práctica: 9 módulos con ejercicios interactivos, quiz y certificado de finalización.'],
       ['juego', 'Jugá y aprendé', 'Juegos cortos con puntos, niveles y racha: quiz, compra/venta/esperar sobre gráficos y cazador de fractales.'],
       ['oromtf', 'Oro multi-temporalidad', 'El mismo oro en 1D, 7H, 4H, 1H y 15m: tendencia por marco, sesión de cada vela y cuánto pesa el spread.'],
       ['orodiario', 'Oro diario: solo compra vs mantener', 'GLD (el CEDEAR de IOL lo replica): probá 4 reglas de solo compra y compará con comprar y mantener, por período.'],
       ['oro', 'Oro swing con gráfico', 'Tu estrategia con EMA 20/50: velas 1D y 4H, cuándo comprar o vender, stop, objetivo y resultado.'],
       ['oroind', 'Oro con EMA, RSI y MACD', 'La estrategia del video de los 3 indicadores, con compra y venta, gráfico, stop y objetivo.'],
       ['nasdaq', 'Nasdaq con EMA, RSI y MACD', 'La misma estrategia aplicada al Nasdaq 100, con gráfico diario o de 4 horas.'],
       ['simulador', 'Simulador de trading', 'Velas simuladas: abrí compras y ventas con stop y objetivo, y mirá cómo se resuelven.'],
       ['backtest', 'Backtester', 'Probá cuatro estrategias con datos simulados o con tu propio CSV. Incluye tramo out-of-sample.'],
       ['calculadora', 'Calculadora de riesgo', 'Cuántas unidades comprar según tu capital, tu riesgo y tu stop.'],
       ['estrategias', 'Estrategias de oro y Nasdaq', 'Cuatro esquemas simples, de day trading y de swing, para probar en demo.'],
       ['plan', 'Mi plan y checklist', 'Escribí tus reglas y repasá una lista antes de cada operación.']
      ].map(function (t) { return '<a class="tool" href="#' + t[0] + '"><b>' + t[1] + '</b><span>' + t[2] + '</span></a>'; }).join('') + '</div>' +
      '<p class="disc">Los datos del simulador y del backtester son ficticios. Sirven para practicar la mecánica, no para predecir mercados reales.</p>';
  }

  /* ---------- Estrategias ---------- */
  function vEstrategias() {
    return '<p class="muted">Esquemas básicos para practicar en demo. No son promesas de rentabilidad: son reglas claras para medir.</p>' +
      C.strategies.map(function (s) {
        return '<div class="card strat" style="margin-bottom:12px"><span class="eyebrow">' + esc(s.style) + '</span><h3>' + esc(s.asset) + '</h3>' +
          '<p class="mono muted" style="font-size:.8rem;margin:4px 0 0">' + esc(s.tf) + '</p><dl>' +
          s.rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl></div>';
      }).join('') +
      '<div class="callout"><b>Regla común:</b> arriesgá 1% o menos por operación, definí el stop antes de entrar y no lo muevas en contra.</div>' +
      '<a class="btn ghost" href="#backtest">Probar una regla parecida en el backtester</a>';
  }

  /* ---------- Calculadora ---------- */
  var calc = { capital: 10000, riskPct: 1, entry: 2000, stop: 1980, tp: 2040, kind: 'gen' };
  function vCalc() {
    function f(id, label, val, step) { return '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="number" inputmode="decimal" step="' + (step || 'any') + '" value="' + val + '"></div>'; }
    return '<p class="muted">Valores de ejemplo cargados. Cambialos por los tuyos.</p>' +
      '<form class="form" id="calcform" onsubmit="return false">' +
      '<div class="grid2">' + f('c_cap', 'Capital', calc.capital) + f('c_risk', 'Riesgo por operación (%)', calc.riskPct, '0.1') + '</div>' +
      '<div class="grid2">' + f('c_entry', 'Precio de entrada', calc.entry) + f('c_stop', 'Precio del stop', calc.stop) + '</div>' +
      '<div class="grid2">' + f('c_tp', 'Objetivo (opcional)', calc.tp) +
      '<div class="fld"><label for="c_kind">Instrumento</label><select id="c_kind"><option value="gen"' + (calc.kind === 'gen' ? ' selected' : '') + '>Genérico (unidades)</option><option value="xau"' + (calc.kind === 'xau' ? ' selected' : '') + '>Oro XAUUSD (lotes)</option></select></div></div></form>' +
      '<div id="calcout" style="margin-top:16px"></div>';
  }
  function mCalc() {
    var form = $('#calcform');
    function run() {
      calc = { capital: $('#c_cap').value, riskPct: $('#c_risk').value, entry: $('#c_entry').value, stop: $('#c_stop').value, tp: $('#c_tp').value, kind: $('#c_kind').value };
      var r = E.calcRisk(calc), out = $('#calcout');
      if (r.error) { out.innerHTML = '<div class="callout warn">' + esc(r.error) + '</div>'; return; }
      var xau = calc.kind === 'xau';
      var st = [
        ['Dinero en riesgo', '$' + nf(r.riskAmt)],
        ['Distancia al stop', nf(r.dist) + ' (' + nf(r.distPct) + '%)'],
        [xau ? 'Tamaño en onzas' : 'Tamaño (unidades)', nf(r.units, 2)]
      ];
      if (xau) st.push(['Lotes (100 oz)', nf(r.units / 100, 3)]);
      st.push(['Valor de la posición', '$' + nf(r.notional)]);
      st.push(['Apalancamiento implícito', nf(r.lev, 2) + ' a 1']);
      if (r.rr != null) { st.push(['R:R', '1 : ' + nf(r.rr, 2)]); st.push(['Ganancia si llega al objetivo', '$' + nf(r.reward)]); }
      var lev = r.lev > 1 ? '<div class="callout warn">La posición vale ' + nf(r.lev, 1) + ' veces tu capital. Vas a necesitar apalancamiento y margen. Revisá que tu stop sea realista.</div>' : '';
      var warn = r.warn ? '<div class="callout bad">' + esc(r.warn) + '</div>' : '';
      var lots = xau ? '<p class="muted" style="font-size:.82rem">En muchos brókers 1 lote de XAUUSD equivale a 100 onzas. Confirmá el tamaño de contrato en el tuyo.</p>' : '';
      var cap = +calc.capital, rp = +calc.riskPct;
      out.innerHTML = warn + '<div class="stats">' + st.map(function (s) { return '<div class="stat"><div class="k">' + s[0] + '</div><div class="v">' + s[1] + '</div></div>'; }).join('') + '</div>' + lots + lev +
        '<h3>Si tenés una mala racha</h3><div class="scroll"><table><thead><tr><th>Pérdidas seguidas</th><th class="num">Capital</th><th class="num">Caída</th></tr></thead><tbody>' +
        [3, 5, 10, 15].map(function (n) { var v = E.capitalAfterLosses(cap, rp, n); return '<tr><td>' + n + '</td><td class="num">$' + nf(v, 0) + '</td><td class="num down">' + nf((v / cap - 1) * 100, 1) + '%</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    form.addEventListener('input', run); form.addEventListener('change', run);
    run();
  }

  /* ---------- Plan y checklist ---------- */
  function vPlan() {
    return '<h2 style="margin-top:0">Mi plan</h2><p class="muted">Se guarda en este dispositivo.</p><div class="form">' +
      C.planFields.map(function (f) {
        return '<div class="fld"><label for="p_' + f[0] + '">' + esc(f[1]) + '</label><textarea id="p_' + f[0] + '" data-plan="' + f[0] + '" rows="2" placeholder="' + esc(f[2]) + '">' + esc(S.plan[f[0]] || '') + '</textarea></div>';
      }).join('') + '</div>' +
      '<h2>Checklist antes de operar</h2>' +
      C.checklist.map(function (c, i) { return '<label class="chk"><input type="checkbox" data-chk="' + i + '"' + (S.check[i] ? ' checked' : '') + '><span>' + esc(c) + '</span></label>'; }).join('') +
      '<p class="mono muted" id="chkres" style="font-size:.85rem"></p>' +
      '<button class="btn ghost" data-a="chkreset">Reiniciar checklist</button>';
  }
  function chkUpdate() {
    var el = $('#chkres'); if (!el) return;
    var n = C.checklist.filter(function (c, i) { return S.check[i]; }).length;
    el.textContent = n + ' de ' + C.checklist.length + ' puntos confirmados' + (n === C.checklist.length ? ' · listo para evaluar la entrada' : '');
  }
  function mPlan() { chkUpdate(); }

  /* ---------- Simulador ---------- */
  var sim = { mode: 'mixed', stopAtr: 1.5, rr: 2, risk: 1, ema: true, start: 10000, candles: null };
  function simNew() {
    sim.seed = Math.floor(Math.random() * 1e6) + 1;
    sim.candles = E.genSeries({ n: 700, seed: sim.seed, start: 2000, mode: sim.mode });
    var cl = sim.candles.map(function (c) { return c.c; });
    sim.atr = E.atr(sim.candles, 14); sim.e20 = E.ema(cl, 20);
    sim.idx = 80; sim.pos = null; sim.trades = []; sim.bal = sim.start; sim.msg = '';
  }
  function simOpen(dir) {
    if (sim.pos) return;
    if (sim.idx >= sim.candles.length - 2) { sim.msg = 'Se acabó la serie. Empezá una nueva.'; return; }
    var c = sim.candles[sim.idx], dist = sim.atr[sim.idx] * sim.stopAtr;
    sim.pos = { dir: dir, entry: c.c, dist: dist, stop: c.c - dir * dist, tp: c.c + dir * dist * sim.rr, riskAmt: sim.bal * sim.risk / 100 };
    sim.msg = (dir === 1 ? 'Compra' : 'Venta') + ' abierta en ' + nf(c.c) + '. Stop ' + nf(sim.pos.stop) + ' · objetivo ' + nf(sim.pos.tp) + '.';
  }
  function simClose(price, why) {
    var p = sim.pos, R = p.dir * (price - p.entry) / p.dist;
    sim.bal += p.riskAmt * R;
    sim.trades.push({ dir: p.dir, R: R, why: why });
    sim.msg = 'Operación cerrada por ' + why + ': ' + sgn(R, 2) + ' R (' + (R >= 0 ? '+' : '−') + '$' + nf(Math.abs(p.riskAmt * R)) + ').';
    sim.pos = null;
  }
  function simNext(k) {
    for (var j = 0; j < k; j++) {
      if (sim.idx >= sim.candles.length - 1) { sim.msg = 'Se acabó la serie. Empezá una nueva.'; break; }
      sim.idx++;
      if (sim.pos) {
        var hit = E.checkExit(sim.pos, sim.candles[sim.idx]);
        if (hit) { simClose(hit.price, hit.reason); break; }
      }
    }
  }
  function vSim() {
    if (!sim.candles) simNew();
    var tr = sim.trades, wins = tr.filter(function (t) { return t.R > 0; }).length, tot = tr.reduce(function (a, t) { return a + t.R; }, 0);
    var c = sim.candles[sim.idx], un = sim.pos ? sim.pos.dir * (c.c - sim.pos.entry) / sim.pos.dist : 0;
    function sel(k, opts) { return '<select data-c="sim" data-k="' + k + '" id="s_' + k + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(sim[k]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'; }
    return '<p class="muted">Datos ficticios. Decidí al cierre de la vela actual; el stop va a ' + nf(sim.stopAtr, 1) + ' × ATR y arriesgás ' + nf(sim.risk, 1) + '% del saldo.</p>' +
      '<canvas class="cv" id="simcv" role="img" aria-label="Gráfico de velas simulado"></canvas>' +
      '<div class="stats" style="margin-top:10px">' +
      '<div class="stat"><div class="k">Saldo</div><div class="v">$' + nf(sim.bal, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Resultado acumulado</div><div class="v ' + cls(tot) + '">' + sgn(tot, 2) + ' R</div></div>' +
      '<div class="stat"><div class="k">Operaciones</div><div class="v">' + tr.length + (tr.length ? ' · ' + nf(wins / tr.length * 100, 0) + '% ganadas' : '') + '</div></div>' +
      '<div class="stat"><div class="k">Posición abierta</div><div class="v ' + cls(un) + '">' + (sim.pos ? (sim.pos.dir === 1 ? 'Compra ' : 'Venta ') + sgn(un, 2) + ' R' : 'Ninguna') + '</div></div></div>' +
      (sim.msg ? '<div class="callout" role="status">' + esc(sim.msg) + '</div>' : '') +
      '<div class="row" style="margin-top:12px"><button class="btn buy" data-a="sbuy"' + (sim.pos ? ' disabled' : '') + '>Comprar</button><button class="btn sell" data-a="ssell"' + (sim.pos ? ' disabled' : '') + '>Vender</button></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn ghost" data-a="snext" data-k="1">Siguiente vela</button><button class="btn ghost" data-a="snext" data-k="5">+5 velas</button>' +
      '<button class="btn danger" data-a="sclose"' + (sim.pos ? '' : ' disabled') + '>Cerrar ahora</button></div>' +
      '<h2>Ajustes</h2><div class="grid2">' +
      '<div class="fld"><label for="s_mode">Tipo de mercado</label>' + sel('mode', [['mixed', 'Mixto'], ['trend', 'Tendencia'], ['range', 'Lateral']]) + '</div>' +
      '<div class="fld"><label for="s_stopAtr">Stop (× ATR)</label>' + sel('stopAtr', [[1, '1'], [1.5, '1,5'], [2, '2']]) + '</div>' +
      '<div class="fld"><label for="s_rr">Objetivo (R:R)</label>' + sel('rr', [[1, '1:1'], [1.5, '1:1,5'], [2, '1:2'], [3, '1:3']]) + '</div>' +
      '<div class="fld"><label for="s_risk">Riesgo por operación</label>' + sel('risk', [[0.5, '0,5%'], [1, '1%'], [2, '2%'], [5, '5%']]) + '</div></div>' +
      '<label class="chk" style="margin-top:10px"><input type="checkbox" data-c="simema"' + (sim.ema ? ' checked' : '') + '><span>Mostrar EMA 20</span></label>' +
      '<button class="btn ghost" data-a="snew">Nueva serie</button>';
  }
  function mSim() {
    drawFn = function () {
      var cv = $('#simcv'); if (!cv) return;
      var from = Math.max(0, sim.idx - 59), sl = sim.candles.slice(from, sim.idx + 1), lines = [];
      if (sim.pos) {
        lines.push({ y: sim.pos.entry, label: 'entrada', color: css('--ink') });
        lines.push({ y: sim.pos.stop, label: 'stop', color: css('--down') });
        lines.push({ y: sim.pos.tp, label: 'objetivo', color: css('--up') });
      }
      drawCandles(cv, sl, { h: 280, slots: 60, lines: lines, ema: sim.ema ? sim.e20.slice(from, sim.idx + 1) : null });
    };
    drawFn();
  }

  /* ---------- Backtester ---------- */
  var bt = { src: 'mixed', seed: 11, csv: null, csvInfo: '', err: '', strategy: 'pullback', p1: 50, p2: 20, dir: 'both', stopAtr: 1.5, rr: 2, risk: 1, cost: 0.02, maxBars: 30, oos: 30, res: null, csvText: '' };
  var BT_STRATS = {
    pullback: { name: 'Retroceso a EMA con vela de rechazo', l1: 'EMA de tendencia', l2: 'EMA del retroceso', d1: 50, d2: 20 },
    ema: { name: 'Cruce de dos EMAs', l1: 'EMA rápida', l2: 'EMA lenta', d1: 20, d2: 50 },
    rsi: { name: 'RSI vuelve de la sobreventa', l1: 'Nivel de sobreventa', l2: 'Filtro EMA (0 = sin filtro)', d1: 30, d2: 0 },
    breakout: { name: 'Ruptura de máximos y mínimos', l1: 'Ventana en velas', l2: null, d1: 20, d2: 0 }
  };
  function readBt() {
    function v(id, def) { var el = $('#' + id); return el ? el.value : def; }
    bt.src = v('b_src', bt.src); bt.seed = Math.max(1, parseInt(v('b_seed', bt.seed), 10) || 1);
    bt.strategy = v('b_strat', bt.strategy);
    bt.p1 = parseFloat(v('b_p1', bt.p1)); bt.p2 = parseFloat(v('b_p2', bt.p2));
    bt.dir = v('b_dir', bt.dir); bt.stopAtr = parseFloat(v('b_stop', bt.stopAtr)); bt.rr = parseFloat(v('b_rr', bt.rr));
    bt.risk = parseFloat(v('b_risk', bt.risk)); bt.cost = parseFloat(v('b_cost', bt.cost));
    bt.maxBars = parseInt(v('b_max', bt.maxBars), 10); bt.oos = parseInt(v('b_oos', bt.oos), 10);
    var ta = $('#b_csv'); if (ta) bt.csvText = ta.value;
  }
  function vBt() {
    var s = BT_STRATS[bt.strategy];
    function opt(val, label, curv) { return '<option value="' + val + '"' + (String(curv) === String(val) ? ' selected' : '') + '>' + label + '</option>'; }
    function num(id, label, val, step) { return '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="number" inputmode="decimal" step="' + (step || 'any') + '" value="' + val + '"></div>'; }
    return '<p class="muted">Probá una regla sobre datos pasados. La señal sale al cierre de una vela y se entra en la apertura de la siguiente. Si una vela toca stop y objetivo, gana el stop.</p>' +
      '<form class="form" id="btform" onsubmit="return false">' +
      '<div class="fld"><label for="b_src">Datos</label><select id="b_src">' + opt('mixed', 'Simulados · mixtos', bt.src) + opt('trend', 'Simulados · tendencia', bt.src) + opt('range', 'Simulados · lateral', bt.src) + opt('csv', 'Mi archivo CSV', bt.src) + '</select></div>' +
      (bt.src === 'csv' ?
        '<div class="fld"><label for="b_file">Archivo CSV (open, high, low, close)</label><input id="b_file" type="file" accept=".csv,.txt,text/csv,text/plain"></div>' +
        '<div class="fld"><label for="b_csv">O pegá el contenido acá</label><textarea id="b_csv" rows="4" placeholder="date,open,high,low,close&#10;2024-01-02,2060.5,2075.1,2051.2,2070.3">' + esc(bt.csvText) + '</textarea></div>' +
        '<button type="button" class="btn ghost sm" data-a="btcsv">Usar estos datos</button>' +
        (bt.err ? '<div class="callout bad">' + esc(bt.err) + '</div>' : '') + (bt.csvInfo ? '<div class="callout good">' + esc(bt.csvInfo) + '</div>' : '')
        : num('b_seed', 'Semilla de la serie (mismo número = misma serie)', bt.seed, '1')) +
      '<div class="fld"><label for="b_strat">Estrategia</label><select id="b_strat">' + Object.keys(BT_STRATS).map(function (k) { return opt(k, BT_STRATS[k].name, bt.strategy); }).join('') + '</select></div>' +
      '<div class="grid2">' + num('b_p1', s.l1, bt.p1, '1') + (s.l2 ? num('b_p2', s.l2, bt.p2, '1') : '') + '</div>' +
      '<div class="grid2"><div class="fld"><label for="b_dir">Dirección</label><select id="b_dir">' + opt('both', 'Compras y ventas', bt.dir) + opt('long', 'Solo compras', bt.dir) + opt('short', 'Solo ventas', bt.dir) + '</select></div>' +
      num('b_stop', 'Stop (× ATR)', bt.stopAtr, '0.1') + num('b_rr', 'Objetivo (R:R)', bt.rr, '0.1') + num('b_risk', 'Riesgo por operación (%)', bt.risk, '0.1') +
      num('b_cost', 'Costo por operación (%)', bt.cost, '0.01') + num('b_max', 'Máx. velas abierta', bt.maxBars, '1') + '</div>' +
      num('b_oos', 'Reservar el último tramo para validar (%)', bt.oos, '5') +
      '<button type="button" class="btn" data-a="btrun">Correr backtest</button></form>' +
      '<div id="btres" style="margin-top:18px"></div>';
  }
  function btCandles() {
    if (bt.src === 'csv') {
      if (!bt.csv) throw new Error('Cargá un archivo o pegá datos y tocá “Usar estos datos”.');
      return bt.csv;
    }
    return E.genSeries({ n: 1500, seed: bt.seed, start: 2000, mode: bt.src });
  }
  function btRun() {
    var box = $('#btres'); if (!box) return;
    var candles;
    try { candles = btCandles(); } catch (e) { box.innerHTML = '<div class="callout warn">' + esc(e.message) + '</div>'; return; }
    var s = BT_STRATS[bt.strategy];
    if (![bt.p1, bt.stopAtr, bt.rr, bt.risk, bt.maxBars].every(function (x) { return isFinite(x) && x > 0; }) || (s.l2 && !isFinite(bt.p2)) || bt.p2 < 0 || bt.oos < 0 || bt.oos > 60) {
      box.innerHTML = '<div class="callout warn">Revisá los parámetros: deben ser números mayores a 0 y el tramo reservado, entre 0 y 60.</div>'; return;
    }
    var res = E.backtest(candles, { strategy: bt.strategy, params: { p1: bt.p1, p2: s.l2 ? bt.p2 : 0 }, dir: bt.dir, atrLen: 14, stopAtr: bt.stopAtr, rr: bt.rr, riskPct: bt.risk, costPct: bt.cost, maxBars: bt.maxBars, oosPct: bt.oos });
    bt.res = res; bt.candlesN = candles.length;
    var m = res.all;
    if (m.n === 0) { box.innerHTML = '<div class="callout warn">Con estos parámetros no hubo ninguna operación. Probá otros valores o más datos.</div>'; return; }
    var hint = '';
    var synth = bt.src !== 'csv';
    if (m.n < 30) hint = '<div class="callout warn">Solo ' + m.n + ' operaciones: con tan pocas, el resultado puede ser puro azar.</div>';
    else if (res.oos.n >= 5 && res.inS.exp > 0 && res.oos.exp <= 0) hint = '<div class="callout bad">El tramo reservado no confirma el resultado del tramo de diseño. Es la señal clásica de sobreajuste.</div>';
    else if (res.oos.n >= 5 && res.inS.exp > 0 && res.oos.exp > 0) hint = '<div class="callout good">El tramo reservado también da positivo. Buena señal, pero faltan datos reales, costos reales y más pruebas.</div>';
    else if (m.exp <= 0) hint = '<div class="callout warn">La regla no muestra ventaja en estos datos.</div>';
    if (synth) hint += '<p class="muted" style="font-size:.84rem">Los datos son simulados: sirven para entender la mecánica. Cambiá el tipo de mercado y mirá cómo la misma regla rinde distinto.</p>';
    function st(k, v, c) { return '<div class="stat"><div class="k">' + k + '</div><div class="v ' + (c || '') + '">' + v + '</div></div>'; }
    function seg(name, x) { return '<tr><td>' + name + '</td><td class="num">' + x.n + '</td><td class="num">' + (x.n ? nf(x.winRate, 0) + '%' : '–') + '</td><td class="num ' + cls(x.exp) + '">' + (x.n ? sgn(x.exp, 2) : '–') + '</td><td class="num ' + cls(x.totalR) + '">' + sgn(x.totalR, 1) + '</td></tr>'; }
    box.innerHTML = '<h2 style="margin-top:0">Resultado</h2>' + hint + '<div class="stats">' +
      st('Operaciones', m.n) + st('Aciertos', nf(m.winRate, 0) + '%') +
      st('Expectativa', sgn(m.exp, 2) + ' R', cls(m.exp)) + st('Profit factor', nf(m.pf, 2)) +
      st('Retorno de la estrategia', sgn(res.ret, 1) + '%', cls(res.ret)) + st('Caída máxima', '−' + nf(res.dd, 1) + '%', 'down') +
      st('Comprar y mantener', sgn(res.hold, 1) + '%', cls(res.hold)) + st('Ganadora / perdedora media', sgn(m.avgWin, 2) + ' / ' + nf(m.avgLoss, 2) + ' R') + '</div>' +
      '<h3>Capital a lo largo del tiempo</h3><canvas class="cv" id="btcv" role="img" aria-label="Curva de capital del backtest"></canvas>' +
      '<p class="muted" style="font-size:.82rem;margin-top:6px"><span style="color:var(--accent)">━</span> estrategia · <span style="color:var(--muted)">┅</span> comprar y mantener' + (bt.oos > 0 ? ' · línea amarilla: inicio del tramo reservado' : '') + '</p>' +
      '<h3>Diseño contra validación</h3><div class="scroll"><table><thead><tr><th>Tramo</th><th class="num">Op.</th><th class="num">Acierto</th><th class="num">Exp. (R)</th><th class="num">Total R</th></tr></thead><tbody>' +
      seg('Diseño (' + (100 - bt.oos) + '%)', res.inS) + (bt.oos > 0 ? seg('Reservado (' + bt.oos + '%)', res.oos) : '') + seg('Todo', res.all) + '</tbody></table></div>' +
      '<h3>Últimas operaciones</h3><div class="scroll"><table><thead><tr><th>#</th><th>Tipo</th><th class="num">Entrada</th><th class="num">Salida</th><th class="num">R</th><th>Motivo</th></tr></thead><tbody>' +
      res.trades.slice(-15).reverse().map(function (t, i) { return '<tr><td>' + (res.trades.length - i) + '</td><td>' + (t.dir === 1 ? 'Compra' : 'Venta') + '</td><td class="num">' + nf(t.entry) + '</td><td class="num">' + nf(t.exit) + '</td><td class="num ' + cls(t.R) + '">' + sgn(t.R, 2) + '</td><td>' + t.reason + '</td></tr>'; }).join('') + '</tbody></table></div>';
    drawFn = function () {
      var cv = $('#btcv'); if (!cv || !bt.res) return;
      var base = candles[0].c;
      drawEquity(cv, [
        { data: candles.map(function (c) { return c.c / base; }), color: css('--muted'), dash: [4, 4], w: 1.4 },
        { data: bt.res.curve, color: css('--accent'), w: 2 }
      ], { split: bt.oos > 0 ? bt.res.split : null });
    };
    drawFn();
  }
  function mBt() { btRun(); }


  /* ---------- Oro swing: gráfico, señales y resultados ---------- */
  var GCACHE = 'tpp_gold_v1';
  var gold = {
    src: /^https?:$/.test(location.protocol) ? 'live' : 'demo', symbol: 'GC=F', tf: '4h', mode: null,
    raw: null, nowRef: null, prep: null, run: null, runMode: 'intraday', loading: false, err: '', info: '',
    csvText: '', csvErr: '', csvInfo: '', view: null, cross: null, focus: null, optOpen: false, seed: 7, ema: null, drawQ: 0
  };
  function gcfg() { return Object.assign({}, E.GOLD_DEF, (S.gold && S.gold.cfg) || {}); }
  function fdt(t, withTime) {
    if (!isFinite(t)) return '–';
    try { return new Date(t).toLocaleString('es-AR', withTime === false ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { return new Date(t).toISOString().slice(5, 16); }
  }
  function fax(t, withTime) {
    if (!isFinite(t)) return '';
    var d = new Date(t), pad = function (x) { return (x < 10 ? '0' : '') + x; };
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + (withTime ? ' ' + pad(d.getHours()) + 'h' : '');
  }
  function usd(n) { return (n < 0 ? '−' : (n > 0 ? '+' : '')) + '$' + nf(Math.abs(n), 0); }

  function gCompute() {
    var raw = gold.raw;
    if (!raw || !raw.length) { gold.run = null; gold.prep = null; return; }
    var mode = gold.mode || (S.gold && S.gold.mode) || 'intraday';
    var p = E.goldPrepare(raw, gold.nowRef);
    gold.prep = p;
    var daily = p.mode === 'daily' || mode === 'daily';
    var d1c = p.openD1 ? p.d1.slice(0, -1) : p.d1, cfg = gcfg();
    cfg.maxBars = daily ? 15 : 40;
    if (daily) { gold.run = E.goldRun(d1c, d1c, 'daily', cfg); gold.runMode = 'daily'; gold.tf = '1d'; }
    else {
      var h4c = p.openH4 ? p.h4.slice(0, -1) : p.h4;
      gold.run = E.goldRun(h4c, d1c, 'intraday', cfg); gold.runMode = 'intraday';
      if (gold.tf !== '1d' && gold.tf !== '4h') gold.tf = '4h';
    }
    gold.ema = null;
  }
  function gLoad() {
    gold.err = ''; gold.cross = null; gold.view = null; gold.focus = null;
    if (gold.src === 'demo') {
      gold.raw = E.genIntraday({ days: 220, seed: gold.seed }); gold.nowRef = null;
      gold.info = 'Datos simulados (ficticios), 220 días. Sirven para entender cómo se ve la estrategia.';
      gCompute(); return;
    }
    if (gold.src === 'csv') {
      gold.nowRef = null; gold.info = gold.csvInfo;
      if (gold.raw && gold.rawFrom === 'csv') gCompute(); else { gold.raw = null; gold.run = null; }
      return;
    }
    gFetch();
  }
  function gCache() { try { var c = JSON.parse(localStorage.getItem(GCACHE)); return c && c.candles && c.candles.length ? c : null; } catch (e) { return null; } }
  function gFetch() {
    gold.loading = true; gold.err = '';
    var done = function () { gold.loading = false; gCompute(); if (cur.name === 'oro') render(); };
    var req;
    try { req = fetch('api/gold?symbol=' + encodeURIComponent(gold.symbol)); } catch (e) { req = Promise.reject(e); }
    Promise.resolve(req).then(function (r) {
      return r.json().catch(function () { throw new Error('La respuesta no es válida (' + r.status + ')'); }).then(function (j) {
        if (!r.ok || !j.candles || !j.candles.length) throw new Error(j && j.error ? j.error : 'Error ' + r.status);
        return j;
      });
    }).then(function (j) {
      gold.raw = j.candles; gold.rawFrom = 'live'; gold.nowRef = Date.now();
      gold.info = gold.symbol + ' · velas de 1 hora · actualizado ' + fdt(Date.now()) + ' · último dato ' + fdt(j.candles[j.candles.length - 1].t);
      try { localStorage.setItem(GCACHE, JSON.stringify({ symbol: gold.symbol, ts: Date.now(), candles: j.candles })); } catch (e) { /* sin espacio */ }
      done();
    }).catch(function (e) {
      var c = gCache();
      if (c) {
        gold.raw = c.candles; gold.rawFrom = 'live'; gold.nowRef = c.ts;
        gold.err = 'No pude actualizar (' + (e && e.message ? e.message : 'sin conexión') + '). Muestro los últimos datos guardados, del ' + fdt(c.ts) + '.';
        gold.info = c.symbol + ' · datos guardados';
      } else {
        gold.err = 'No pude traer datos en vivo (' + (e && e.message ? e.message : 'sin conexión') + '). Muestro datos simulados. Si la app está en Vercel, revisá que exista la carpeta api.';
        gold.src = 'demo'; gold.raw = E.genIntraday({ days: 220, seed: gold.seed }); gold.nowRef = null;
        gold.info = 'Datos simulados (ficticios).';
      }
      done();
    });
  }

  function gCandles() {
    var p = gold.prep; if (!p) return [];
    if (gold.tf === '4h' && p.h4) return p.h4;
    return p.d1;
  }
  function gEma(candles) {
    var cfg = gcfg(), key = gold.tf + '|' + candles.length + '|' + cfg.fast + '|' + cfg.slow + '|' + candles[candles.length - 1].c;
    if (gold.ema && gold.ema.key === key) return gold.ema;
    var cl = candles.map(function (c) { return c.c; });
    gold.ema = { key: key, f: E.ema(cl, cfg.fast), s: E.ema(cl, cfg.slow) };
    return gold.ema;
  }
  function gDirect() { return (gold.runMode === 'daily' && gold.tf === '1d') || (gold.runMode === 'intraday' && gold.tf === '4h'); }
  function gIdx(candles, tr, which) {
    if (gDirect()) return tr[which];
    var t = which === 'i0' ? tr.t0 : tr.t1;
    if (!isFinite(t)) return tr[which];
    var lo = 0, hi = candles.length - 1, ans = 0;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (candles[m].t <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }
  function gViewReset(focusIdx) {
    var cs = gCandles(), n = cs.length; if (!n) return;
    var count = Math.min(n, gold.tf === '4h' ? 60 : 50);
    var start = focusIdx != null ? focusIdx - count * 0.4 : n - count + Math.round(count * 0.08);
    gold.view = { start: start, count: count };
    gClamp();
  }
  function gClamp() {
    var n = gCandles().length, v = gold.view; if (!v) return;
    v.start = Math.max(-v.count * 0.1, Math.min(n - v.count * 0.8, v.start));
  }
  function gSched() { if (gold.drawQ) return; gold.drawQ = requestAnimationFrame(function () { gold.drawQ = 0; drawGold(); }); }

  function drawGold() {
    var cv = $('#gcv'); if (!cv || !gold.run) return;
    var candles = gCandles(), n = candles.length; if (!n) return;
    if (!gold.view) gViewReset();
    var g = setupCanvas(cv, 360); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h, v = gold.view;
    var up = css('--up'), dn = css('--down'), ink = css('--ink'), mut = css('--muted'), ln = css('--line'), bg = css('--bg');
    var C20 = '#2FB36D', C50 = '#F29A1F';
    var padR = 62, padT = 8, padB = 22, pw = w - padR, ph = h - padT - padB, step = pw / v.count;
    var i0 = Math.max(0, Math.floor(v.start)), i1 = Math.min(n - 1, Math.ceil(v.start + v.count));
    var em = gEma(candles), run = gold.run, i, lo = Infinity, hi = -Infinity;
    for (i = i0; i <= i1; i++) {
      var c = candles[i]; if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h;
      if (isFinite(em.f[i])) { lo = Math.min(lo, em.f[i]); hi = Math.max(hi, em.f[i]); }
      if (isFinite(em.s[i])) { lo = Math.min(lo, em.s[i]); hi = Math.max(hi, em.s[i]); }
    }
    var trs = run.trades.slice(); if (run.open) trs.push(run.open);
    var pend = run.status.pend;
    function ext(t) { [t.stop, t.tp].forEach(function (y) { if (y < lo) lo = y; if (y > hi) hi = y; }); }
    if (run.open) ext(run.open);
    if (pend) ext(pend);
    if (gold.focus != null && trs[gold.focus]) ext(trs[gold.focus]);
    var padv = (hi - lo) * 0.07 || 1; lo -= padv; hi += padv;
    function Y(val) { return padT + (hi - val) / (hi - lo) * ph; }
    function X(k) { return (k - v.start + 0.5) * step; }
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    for (i = 0; i <= 5; i++) {
      var yy = padT + ph * i / 5; ctx.strokeStyle = ln; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(pw, yy); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = mut;
    for (i = 0; i <= 5; i++) { var val = hi - (hi - lo) * i / 5; ctx.fillText(nf(val, 0), pw + 6, padT + ph * i / 5); }
    ctx.textBaseline = 'alphabetic';
    for (i = 0; i <= 2; i++) {
      var ti = Math.round(i0 + (i1 - i0) * i / 2), tx = Math.min(Math.max(X(ti), 28), pw - 28), tc = candles[ti];
      var lab = tc && isFinite(tc.t) ? fax(tc.t, gold.tf === '4h') : '#' + ti;
      ctx.textAlign = 'center'; ctx.fillText(lab, tx, h - 6);
      ctx.strokeStyle = ln; ctx.beginPath(); ctx.moveTo(X(ti), padT + ph); ctx.lineTo(X(ti), padT + ph + 4); ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.save(); ctx.beginPath(); ctx.rect(0, padT, pw, ph); ctx.clip();
    /* operaciones: cajas de stop y objetivo */
    function box(t, k, isPend) {
      var a, b;
      if (isPend) { a = gIdx(candles, { i0: run.status.n - 1, t0: run.status.t }, 'i0'); b = a + 4; }
      else { a = gIdx(candles, t, 'i0'); b = t.open ? Math.max(gIdx(candles, t, 'i1'), a) + 3 : Math.max(gIdx(candles, t, 'i1'), a); }
      var xa = X(a) - step / 2, xb = X(b) + step / 2; if (xb - xa < step) xb = xa + step;
      if (xb < 0 || xa > pw) return;
      var yE = Y(isPend ? t.ref : t.entry), yS = Y(t.stop), yT = Y(t.tp), isF = !isPend && gold.focus === k;
      ctx.globalAlpha = isPend ? 0.1 : 0.15;
      ctx.fillStyle = dn; ctx.fillRect(xa, Math.min(yE, yS), xb - xa, Math.abs(yS - yE));
      ctx.fillStyle = up; ctx.fillRect(xa, Math.min(yE, yT), xb - xa, Math.abs(yT - yE));
      ctx.globalAlpha = 1; ctx.lineWidth = isF ? 2 : 1; ctx.setLineDash(isPend ? [4, 3] : []);
      ctx.strokeStyle = dn; ctx.beginPath(); ctx.moveTo(xa, yS); ctx.lineTo(xb, yS); ctx.stroke();
      ctx.strokeStyle = up; ctx.beginPath(); ctx.moveTo(xa, yT); ctx.lineTo(xb, yT); ctx.stroke();
      ctx.strokeStyle = mut; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(xa, yE); ctx.lineTo(xb, yE); ctx.stroke(); ctx.setLineDash([]);
      if (isF) { ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(xa, Math.min(yT, yS), xb - xa, Math.abs(yT - yS)); }
      var buy = t.dir === 1;
      if (!isPend) {
        var cx = X(a), cc = candles[a] || candles[candles.length - 1], my = buy ? Y(cc.l) + 9 : Y(cc.h) - 9;
        ctx.fillStyle = buy ? up : dn; ctx.beginPath();
        if (buy) { ctx.moveTo(cx, my - 6); ctx.lineTo(cx - 5, my + 4); ctx.lineTo(cx + 5, my + 4); }
        else { ctx.moveTo(cx, my + 6); ctx.lineTo(cx - 5, my - 4); ctx.lineTo(cx + 5, my - 4); }
        ctx.closePath(); ctx.fill();
      }
      var txt = isPend ? (buy ? 'SEÑAL: COMPRA' : 'SEÑAL: VENTA') : (t.open ? 'abierta ' : '') + (t.R > 0 ? '+' : '−') + nf(Math.abs(t.R), 1) + 'R';
      var tw = ctx.measureText(txt).width + 10, tx2 = Math.min(Math.max(xb - tw, isPend ? 0 : xa), pw - tw), ty = isPend ? Y(t.tp) + (buy ? -11 : 11) : Y(t.exit);
      ty = Math.max(padT + 9, Math.min(padT + ph - 9, ty));
      ctx.fillStyle = isPend ? ink : (t.R > 0 ? up : dn); ctx.fillRect(tx2, ty - 8, tw, 16);
      ctx.fillStyle = isPend ? bg : '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, tx2 + 5, ty);
    }
    if (gold.showTrades !== false) {
      trs.forEach(function (t, k) { box(t, k, false); });
      if (pend) box(pend, -1, true);
    }
    /* velas */
    var bw = Math.max(1, step * 0.7);
    for (i = i0; i <= i1; i++) {
      var cd = candles[i], x = X(i), col = cd.c >= cd.o ? up : dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, Y(cd.h)); ctx.lineTo(x, Y(cd.l)); ctx.stroke();
      var ya = Y(Math.max(cd.o, cd.c)), yb = Y(Math.min(cd.o, cd.c));
      ctx.fillRect(x - bw / 2, ya, bw, Math.max(1, yb - ya));
    }
    function line(arr, color) {
      ctx.strokeStyle = color; ctx.lineWidth = 1.7; ctx.beginPath(); var st = false;
      for (var k = Math.max(0, i0 - 1); k <= Math.min(n - 1, i1 + 1); k++) {
        if (!isFinite(arr[k])) continue;
        if (!st) { ctx.moveTo(X(k), Y(arr[k])); st = true; } else ctx.lineTo(X(k), Y(arr[k]));
      }
      ctx.stroke();
    }
    line(em.s, C50); line(em.f, C20);
    if (gold.cross != null && gold.cross >= i0 && gold.cross <= i1) {
      ctx.strokeStyle = mut; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(gold.cross), padT); ctx.lineTo(X(gold.cross), padT + ph); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    /* etiquetas de precio a la derecha */
    var last = candles[n - 1], tags = [
      { y: Y(last.c), txt: nf(last.c, 2), bg: ink, fg: bg },
      isFinite(em.f[n - 1]) ? { y: Y(em.f[n - 1]), txt: nf(em.f[n - 1], 2), bg: C20, fg: '#fff' } : null,
      isFinite(em.s[n - 1]) ? { y: Y(em.s[n - 1]), txt: nf(em.s[n - 1], 2), bg: C50, fg: '#fff' } : null
    ].filter(function (t) { return t && t.y > padT - 4 && t.y < padT + ph + 4; }).sort(function (a, b) { return a.y - b.y; });
    for (i = 1; i < tags.length; i++) if (tags[i].y - tags[i - 1].y < 16) tags[i].y = tags[i - 1].y + 16;
    ctx.textBaseline = 'middle';
    tags.forEach(function (t) { ctx.fillStyle = t.bg; ctx.fillRect(pw + 1, t.y - 8, padR - 1, 16); ctx.fillStyle = t.fg; ctx.fillText(t.txt, pw + 4, t.y); });
    /* leyenda */
    var li = gold.cross != null ? gold.cross : n - 1, lc = candles[li], lg = $('#gleg');
    if (lg && lc) {
      var chg = lc.c - lc.o, nm = (gold.symbol === 'XAUUSD=X' ? 'XAUUSD' : 'Oro') + ' · ' + (gold.tf === '4h' ? '4H' : '1D');
      lg.innerHTML = '<b>' + nm + '</b> ' + (isFinite(lc.t) ? fdt(lc.t, gold.tf === '4h') : '#' + li) +
        ' <span>A ' + nf(lc.o, 2) + '</span> <span>M ' + nf(lc.h, 2) + '</span> <span>m ' + nf(lc.l, 2) + '</span> <span class="' + cls(chg) + '">C ' + nf(lc.c, 2) + '</span>' +
        ' <span style="color:' + C20 + '">EMA' + gcfg().fast + ' ' + nf(em.f[li], 2) + '</span> <span style="color:' + C50 + '">EMA' + gcfg().slow + ' ' + nf(em.s[li], 2) + '</span>';
    }
  }
  function drawGoldEq() {
    var cv = $('#gecv'); if (!cv || !gold.run) return;
    drawEquity(cv, [{ data: gold.run.curve, color: css('--accent'), w: 2 }], { h: 170 });
  }

  function gCheck(ok, label, detail) {
    return '<li class="chk ' + (ok ? 'yes' : 'no') + '"><span class="ic" aria-hidden="true">' + (ok ? '✓' : '✗') + '</span><span><b>' + esc(label) + '</b>' + (detail ? '<small>' + esc(detail) + '</small>' : '') + '</span></li>';
  }
  function gSignalHtml() {
    var run = gold.run; if (!run) return '';
    var st = run.status, ev = st.ev, cfg = run.cfg, tf = gold.runMode === 'daily' ? 'diaria' : '4H';
    if (!ev) return '';
    var out = '<div class="card gsig">';
    var bias = ev.bias, bn = bias === 1 ? 'alcista' : (bias === -1 ? 'bajista' : 'sin dirección clara');
    if (run.open) {
      var o = run.open, buy = o.dir === 1;
      out += '<span class="eyebrow">Ahora</span><h3 style="margin-top:0">Hay una operación abierta: ' + (buy ? 'COMPRA' : 'VENTA') + '</h3>' +
        '<div class="stats">' + gst('Entrada', nf(o.entry, 2)) + gst('Resultado hoy', sgn(o.R, 2) + ' R · ' + usd(o.pnl), cls(o.R)) + gst('Stop', nf(o.stop, 2), 'down') + gst('Objetivo', nf(o.tp, 2), 'up') + '</div>' +
        '<p class="muted" style="font-size:.86rem;margin:10px 0 0">Según las reglas, esta operación sigue viva hasta tocar stop u objetivo. No muevas el stop en contra.</p>';
    } else if (st.pend) {
      var p = st.pend, bu = p.dir === 1;
      out += '<span class="eyebrow">Ahora</span><div class="sigbadge ' + (bu ? 'buy' : 'sell') + '">' + (bu ? 'SEÑAL DE COMPRA' : 'SEÑAL DE VENTA') + '</div>' +
        '<p class="muted" style="margin:8px 0 12px;font-size:.9rem">La vela ' + tf + ' acaba de cerrar con todas las condiciones. Se entra en la apertura de la vela siguiente.</p>' +
        '<div class="stats">' + gst('Entrada (aprox.)', nf(p.ref, 2)) + gst('Stop', nf(p.stop, 2), 'down') + gst('Objetivo', nf(p.tp, 2), 'up') + gst('R:R', '1 : ' + nf(cfg.rr, 1)) +
        gst('Arriesgás', usd(-p.riskAmt).replace('−', '−'), 'down') + gst('Ganás si llega', usd(p.rewardAmt), 'up') + '</div>' +
        '<p class="mono" style="margin:12px 0 0;font-size:.88rem">Tamaño: <b>' + nf(p.oz, 2) + ' oz</b> (' + nf(p.lots, 3) + ' lotes de 100 oz)</p>';
    } else {
      out += '<span class="eyebrow">Ahora</span><div class="sigbadge wait">SIN SEÑAL · ESPERAR</div>' +
        '<p class="muted" style="margin:8px 0 0;font-size:.9rem">' + (bias === 0 ? 'Sin dirección clara en el gráfico diario: la regla es no operar.' : 'Hay sesgo ' + bn + ', pero falta que se cumplan las condiciones de entrada.') + '</p>';
    }
    /* lista de condiciones */
    var dn = bias === -1;
    out += '<ul class="chks">' + gCheck(bias !== 0, 'Sesgo diario: ' + bn,
      'Cierre ' + nf(st.dClose, 2) + ' · EMA ' + cfg.fast + ' ' + nf(st.fd, 2) + ' · EMA ' + cfg.slow + ' ' + nf(st.sd, 2));
    if (bias !== 0) {
      out += gCheck(!!ev.touched, 'El precio retrocedió a la zona de las EMAs ' + tf, 'Zona ' + nf(Math.min(ev.f, ev.s), 2) + ' – ' + nf(Math.max(ev.f, ev.s), 2)) +
        gCheck(!!ev.confirm, 'Vela de rechazo ' + (dn ? 'roja que cierra debajo de las dos EMAs' : 'verde que cierra arriba de las dos EMAs'), '') +
        gCheck(!!ev.stopOk, 'Stop razonable (hasta ' + cfg.maxStopAtr + ' ATR)', 'Stop a ' + nf(ev.dist, 1) + ' puntos = ' + nf(ev.stopAtr, 1) + ' ATR');
    }
    out += '</ul>';
    if (bias !== 0) {
      var zl = Math.min(ev.f, ev.s), zh = Math.max(ev.f, ev.s);
      out += '<div class="lvls"><span class="eyebrow">Niveles para tus alertas</span>' +
        '<div><span>' + (dn ? 'Zona de venta' : 'Zona de compra') + '</span><b class="mono">' + nf(zl, 2) + ' – ' + nf(zh, 2) + '</b></div>' +
        '<div><span>Se anula el sesgo si el diario cierra ' + (dn ? 'sobre' : 'bajo') + '</span><b class="mono">' + nf(st.sd, 2) + '</b></div></div>';
    }
    return out + '</div>';
  }
  function gst(k, v, c) { return '<div class="stat"><div class="k">' + k + '</div><div class="v ' + (c || '') + '">' + v + '</div></div>'; }

  function vOro() {
    var p = gold.prep, run = gold.run, cfg = gcfg(), mode = gold.mode || (S.gold && S.gold.mode) || 'intraday';
    function seg(key, items, curv) { return '<div class="seg" style="grid-template-columns:repeat(' + items.length + ',1fr)">' + items.map(function (i) { return '<button data-a="' + key + '" data-v="' + i[0] + '" aria-pressed="' + (curv === i[0]) + '">' + i[1] + '</button>'; }).join('') + '</div>'; }
    function num(id, label, val, step) { return '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="number" inputmode="decimal" step="' + (step || 'any') + '" value="' + val + '"></div>'; }
    var o = '<p class="muted">Tu estrategia de swing para el oro: el gráfico <b>diario</b> marca la dirección y el gráfico de <b>4 horas</b> marca la entrada. Todo se calcula con reglas fijas, sin opinión.</p>';
    o += '<div class="card" style="margin-bottom:12px"><span class="eyebrow">Datos</span>' +
      seg('gsrc', [['live', 'En vivo'], ['demo', 'Simulados'], ['csv', 'Mi CSV']], gold.src) +
      '<p class="mono muted" style="font-size:.76rem;margin:10px 0 0">' + (gold.loading ? 'Cargando datos…' : esc(gold.info || '')) + '</p>' +
      (gold.src === 'live' ? '<div class="grid2" style="margin-top:10px"><div class="fld"><label for="g_sym">Instrumento</label><select id="g_sym"><option value="GC=F"' + (gold.symbol === 'GC=F' ? ' selected' : '') + '>Futuros GC=F</option><option value="XAUUSD=X"' + (gold.symbol === 'XAUUSD=X' ? ' selected' : '') + '>Spot XAUUSD</option></select></div><button class="btn ghost sm" data-a="grefresh">Actualizar</button></div>' +
        '<p class="muted" style="font-size:.78rem;margin:8px 0 0">Fuente: Yahoo Finance, con unos minutos de demora. Los futuros (GC=F) tienen un precio algo distinto al de OANDA que ves en TradingView: la forma del gráfico es igual, los niveles pueden diferir.</p>' : '') +
      (gold.src === 'csv' ? '<div class="fld" style="margin-top:10px"><label for="g_file">Archivo CSV con fecha, open, high, low y close</label><input id="g_file" type="file" accept=".csv,.txt,text/csv,text/plain"></div>' +
        '<div class="fld"><label for="g_csv">O pegá el contenido</label><textarea id="g_csv" rows="3">' + esc(gold.csvText) + '</textarea></div><button class="btn ghost sm" data-a="gcsv">Usar estos datos</button>' +
        (gold.csvErr ? '<div class="callout bad">' + esc(gold.csvErr) + '</div>' : '') : '') +
      '</div>';
    if (gold.err) o += '<div class="callout warn">' + esc(gold.err) + '</div>';
    if (gold.loading && !run) return o + '<div class="callout">Trayendo las velas de 1 hora…</div>';
    if (!run) return o + '<div class="callout">Cargá datos para ver el gráfico.</div>';
    if (p.note) o += '<div class="callout">' + esc(p.note) + '</div>';
    if (p.mode === 'intraday') {
      o += '<div class="fld" style="margin:0 0 12px"><label>Versión de la estrategia</label>' + seg('gmode', [['intraday', 'Diario + 4H'], ['daily', 'Solo diario']], mode) + '</div>';
    }
    o += gSignalHtml();
    /* gráfico */
    var canTf = p.h4 && gold.runMode === 'intraday';
    o += '<h2>Gráfico</h2><div class="gtools">' + (canTf ? seg('gtf', [['1d', '1D'], ['4h', '4H']], gold.tf) : '<div></div>') +
      '<div class="zoom"><button class="btn ghost sm" data-a="gzoom" data-f="1.3" aria-label="Alejar">−</button><button class="btn ghost sm" data-a="gzoom" data-f="0.77" aria-label="Acercar">+</button><button class="btn ghost sm" data-a="gend">Hoy</button></div></div>' +
      '<div class="gleg mono" id="gleg"></div><canvas class="cv gcv" id="gcv" role="img" aria-label="Gráfico de velas del oro con EMAs y operaciones"></canvas>' +
      '<p class="muted" style="font-size:.8rem;margin:6px 0 0"><span style="color:#2FB36D">━</span> EMA ' + cfg.fast + ' · <span style="color:#F29A1F">━</span> EMA ' + cfg.slow + ' · cajas: <span style="color:var(--down)">■</span> stop · <span style="color:var(--up)">■</span> objetivo. Arrastrá para moverte, tocá una vela para ver sus datos.</p>' +
      '<label class="chkrow"><input type="checkbox" data-c="gtr"' + (gold.showTrades === false ? '' : ' checked') + '> Mostrar operaciones en el gráfico</label>';
    /* resultados */
    var m = run.m, all = run.trades.slice().reverse();
    o += '<h2>Qué hubiera pasado con estas reglas</h2>';
    if (!m.n) o += '<div class="callout warn">En estos datos no hubo ninguna operación cerrada.</div>';
    else {
      var net = run.capital - cfg.capital;
      o += (m.n < 30 ? '<div class="callout warn">Solo ' + m.n + ' operaciones: con tan pocas, el resultado puede ser puro azar. Usá más historia o probá en demo.</div>' : '') +
        (gold.src === 'demo' ? '<div class="callout">Datos ficticios: sirven para ver cómo funcionan las reglas, no para saber si ganan plata en el oro real.</div>' : '') +
        '<div class="stats">' + gst('Operaciones', m.n) + gst('Aciertos', nf(m.winRate, 0) + '%') +
        gst('Expectativa', sgn(m.exp, 2) + ' R', cls(m.exp)) + gst('Total', sgn(m.totalR, 1) + ' R', cls(m.totalR)) +
        gst('Capital', '$' + nf(run.capital, 0), cls(net)) + gst('Resultado', usd(net) + ' (' + sgn(run.ret, 1) + '%)', cls(net)) +
        gst('Profit factor', nf(m.pf, 2)) + gst('Caída máxima', '−' + nf(run.dd, 1) + '%', 'down') + '</div>' +
        '<h3>Capital operación a operación</h3><canvas class="cv" id="gecv" role="img" aria-label="Curva de capital"></canvas>' +
        '<p class="muted" style="font-size:.8rem;margin:6px 0 0">Capital inicial $' + nf(cfg.capital, 0) + ' · riesgo ' + nf(cfg.riskPct, 1) + '% por operación · costo ' + nf(cfg.costPts, 2) + ' USD por onza (spread).</p>';
    }
    var rows = [];
    if (run.open) rows.push({ t: run.open, k: run.trades.length });
    all.forEach(function (t, i) { rows.push({ t: t, k: run.trades.length - 1 - i }); });
    if (rows.length) {
      o += '<h3>Operaciones</h3><div class="scroll"><table><thead><tr><th>Fecha</th><th>Tipo</th><th class="num">Entrada</th><th class="num">Stop</th><th class="num">Objetivo</th><th class="num">R</th><th class="num">USD</th><th></th></tr></thead><tbody>' +
        rows.slice(0, 20).map(function (r) {
          var t = r.t;
          return '<tr><td>' + fdt(t.t0, gold.runMode !== 'daily') + '</td><td>' + (t.dir === 1 ? 'Compra' : 'Venta') + (t.open ? ' · abierta' : '') + '</td><td class="num">' + nf(t.entry, 2) + '</td><td class="num">' + nf(t.stop, 2) + '</td><td class="num">' + nf(t.tp, 2) + '</td><td class="num ' + cls(t.R) + '">' + sgn(t.R, 2) + '</td><td class="num ' + cls(t.pnl) + '">' + usd(t.pnl) + '</td><td><button class="btn ghost sm" data-a="gfocus" data-k="' + r.k + '">Ver</button></td></tr>';
        }).join('') + '</tbody></table></div>' + (rows.length > 20 ? '<p class="muted" style="font-size:.8rem">Se muestran las últimas 20.</p>' : '');
    }
    /* parámetros y reglas */
    o += '<h2>Ajustes</h2><details class="card"' + (gold.optOpen ? ' open' : '') + ' data-d="opt"><summary>Cambiar parámetros</summary><form class="form" onsubmit="return false" style="margin-top:12px">' +
      '<div class="grid2">' + num('g_fast', 'EMA rápida', cfg.fast, '1') + num('g_slow', 'EMA lenta', cfg.slow, '1') + '</div>' +
      '<div class="grid2">' + num('g_rr', 'Objetivo (R:R)', cfg.rr, '0.1') + num('g_swing', 'Velas para el stop', cfg.swing, '1') + '</div>' +
      '<div class="grid2">' + num('g_buf', 'Margen del stop (× ATR)', cfg.buf, '0.05') + num('g_max', 'Stop máximo (× ATR)', cfg.maxStopAtr, '0.5') + '</div>' +
      '<div class="grid2">' + num('g_risk', 'Riesgo por operación (%)', cfg.riskPct, '0.1') + num('g_cap', 'Capital (USD)', cfg.capital, '100') + '</div>' +
      num('g_cost', 'Costo por onza (USD, spread)', cfg.costPts, '0.1') +
      '<button class="btn" data-a="gapply">Aplicar</button><button class="btn ghost" data-a="greset" style="margin-top:8px">Volver a los valores originales</button></form></details>' +
      '<details class="card" style="margin-top:10px"><summary>Cómo funciona, paso a paso</summary><ol class="steps">' +
      '<li><b>Sesgo (gráfico diario).</b> Si el cierre está debajo de la EMA ' + cfg.slow + ', la EMA ' + cfg.fast + ' está debajo de la ' + cfg.slow + ' y la ' + cfg.slow + ' baja, solo se busca vender. Al revés, solo comprar. Si no, no se opera.</li>' +
      '<li><b>Retroceso (4H).</b> El precio rebota hasta la zona entre las dos EMAs de 4 horas.</li>' +
      '<li><b>Rechazo.</b> Una vela de 4H cierra del lado de la tendencia, fuera de la zona (roja para vender, verde para comprar).</li>' +
      '<li><b>Entrada.</b> En la apertura de la vela siguiente.</li>' +
      '<li><b>Stop.</b> Más allá del último máximo (venta) o mínimo (compra) de las últimas ' + cfg.swing + ' velas, con un pequeño margen. Si queda demasiado lejos, se descarta la operación.</li>' +
      '<li><b>Objetivo.</b> ' + nf(cfg.rr, 1) + ' veces lo que arriesgás.</li>' +
      '<li><b>Salida.</b> Stop, objetivo o, si pasan ' + (gold.runMode === 'daily' ? 15 + ' días' : 40 + ' velas de 4H (unos 7 días)') + ', cierre por tiempo. Si una vela toca stop y objetivo a la vez, se cuenta el stop.</li></ol>' +
      '<p class="muted" style="font-size:.85rem;margin:0">Antes de datos de EE.UU. (inflación, empleo, Fed) conviene no abrir operaciones: el oro se mueve de golpe. Esta pantalla no conoce el calendario.</p></details>' +
      '<p class="disc">Material educativo. Una señal no es una recomendación ni una promesa de ganancia. Probá en demo antes de usar dinero real.</p>';
    return o;
  }
  function mOro() {
    if (!gold.raw && !gold.loading) gLoad();
    drawFn = function () { drawGold(); drawGoldEq(); };
    var cv = $('#gcv'); if (!cv) return;
    var drag = null;
    function setCross(e) {
      var n = gCandles().length, r = cv.getBoundingClientRect(), step = (r.width - 62) / gold.view.count;
      var idx = Math.round(gold.view.start + (e.clientX - r.left) / step - 0.5);
      gold.cross = Math.max(0, Math.min(n - 1, idx)); gSched();
    }
    cv.addEventListener('pointerdown', function (e) { try { cv.setPointerCapture(e.pointerId); } catch (er) { /* sin soporte */ } drag = { x: e.clientX, s: gold.view.start, moved: false }; });
    cv.addEventListener('pointermove', function (e) {
      if (drag) {
        var dx = e.clientX - drag.x; if (Math.abs(dx) > 3) drag.moved = true;
        gold.view.start = drag.s - dx / ((cv.clientWidth - 62) / gold.view.count); gClamp(); gSched();
      } else if (e.pointerType === 'mouse') setCross(e);
    });
    cv.addEventListener('pointerup', function (e) { if (drag && !drag.moved) setCross(e); drag = null; });
    cv.addEventListener('pointercancel', function () { drag = null; });
    cv.addEventListener('wheel', function (e) { e.preventDefault(); gZoom(e.deltaY > 0 ? 1.15 : 0.87); }, { passive: false });
    drawFn();
  }
  function gZoom(f) {
    var n = gCandles().length, v = gold.view; if (!v) return;
    var end = v.start + v.count, c = Math.max(20, Math.min(Math.min(n, 400), Math.round(v.count * f)));
    v.count = c; v.start = end - c; gClamp(); gSched();
  }
  function alert_(msg) { var el = $('#view'); var d = document.createElement('div'); d.className = 'callout warn'; d.setAttribute('role', 'alert'); d.textContent = msg; var f = $('details[data-d="opt"] form'); if (f) { var old = $('.callout', f); if (old) old.remove(); f.insertBefore(d, f.firstChild); } }
  function gReadCfg() {
    function val(id, d) { var el = $('#' + id); var x = el ? parseFloat(el.value) : NaN; return isFinite(x) ? x : d; }
    var c = gcfg(), n = {
      fast: Math.round(val('g_fast', c.fast)), slow: Math.round(val('g_slow', c.slow)), rr: val('g_rr', c.rr), swing: Math.round(val('g_swing', c.swing)),
      buf: val('g_buf', c.buf), maxStopAtr: val('g_max', c.maxStopAtr), riskPct: val('g_risk', c.riskPct), capital: val('g_cap', c.capital), costPts: val('g_cost', c.costPts)
    };
    if (n.fast < 2 || n.slow <= n.fast || n.slow > 200 || n.rr <= 0 || n.swing < 2 || n.buf < 0 || n.maxStopAtr <= 0 || n.riskPct <= 0 || n.riskPct > 10 || n.capital <= 0 || n.costPts < 0) return null;
    return n;
  }


  /* ---------- Oro y Nasdaq con EMA + RSI + MACD (estrategia del video) ---------- */
  var IND_ASSETS = {
    oro: { key: 'oro', route: 'oroind', title: 'Oro con EMA, RSI y MACD', name: 'Oro', unit: 'oz', unitTxt: 'Cada onza gana o pierde 1 dólar por cada dólar que se mueve el precio.', costPct: 0.015, start: 3800,
      syms: [['GC=F', 'Futuros GC=F'], ['XAUUSD=X', 'Spot XAUUSD']] },
    nasdaq: { key: 'nasdaq', route: 'nasdaq', title: 'Nasdaq con EMA, RSI y MACD', name: 'Nasdaq', unit: 'unidades', unitTxt: 'Cada unidad gana o pierde 1 dólar por cada punto que se mueve el índice (como un CFD).', costPct: 0.02, start: 18000,
      syms: [['^NDX', 'Nasdaq 100 (^NDX)'], ['NQ=F', 'Futuros NQ=F']] }
  };
  var ICACHE = 'tpp_ind_v1', ind = {};
  var IEC = { e20: '#E5484D', e50: '#F5A524', e100: '#2BC4D6', e200: '#6A7BF2' };
  function iA() { return cur.name === 'nasdaq' ? 'nasdaq' : 'oro'; }
  function iS(a) {
    if (!S.ind || typeof S.ind !== 'object') S.ind = {};
    if (!S.ind[a]) S.ind[a] = { cfg: {}, tf: '1d', dir: 'both', sym: IND_ASSETS[a].syms[0][0] };
    return S.ind[a];
  }
  function iSt(a) {
    if (!ind[a]) ind[a] = { src: /^https?:$/.test(location.protocol) ? 'live' : 'demo', raw: null, partial: false, loading: false, err: '', info: '', csvText: '', csvErr: '', csvInfo: '',
      csvRaw: null, view: null, cross: null, focus: null, showTrades: true, optOpen: false, run: null, candles: [], ser: null, seed: a === 'oro' ? 3 : 5, drawQ: 0, note: '' };
    return ind[a];
  }
  function iCfg(a) { var p = iS(a); return Object.assign({}, E.IND_DEF, { costPct: IND_ASSETS[a].costPct }, p.cfg || {}, { dir: p.dir }); }
  function fdu(t) { if (!isFinite(t)) return '–'; var d = new Date(t), pd = function (x) { return (x < 10 ? '0' : '') + x; }; return pd(d.getUTCDate()) + '/' + pd(d.getUTCMonth() + 1) + '/' + String(d.getUTCFullYear()).slice(2); }
  function ftx(t, tf) { return tf === '4h' ? fdt(t) : fdu(t); }

  function iCompute(a) {
    var st = iSt(a), cfg = iCfg(a); st.note = '';
    if (!st.raw || !st.raw.length) { st.run = null; st.candles = []; st.ser = null; return; }
    var all = st.raw, closed = st.partial ? all.slice(0, -1) : all;
    st.candles = all;
    if (closed.length < cfg.warmup + 30) { st.run = null; st.ser = null; st.note = 'Hacen falta al menos ' + (cfg.warmup + 30) + ' velas (hay ' + closed.length + '). La EMA 200 necesita historia.'; return; }
    st.run = E.indRun(closed, cfg); st.ser = E.indSeries(all, cfg);
  }
  function iRows(c) { return c.map(function (x) { return [x.t, +x.o.toFixed(2), +x.h.toFixed(2), +x.l.toFixed(2), +x.c.toFixed(2)]; }); }
  function iUnrows(r) { return r.map(function (x) { return { t: x[0], o: x[1], h: x[2], l: x[3], c: x[4] }; }); }
  function iCacheGet(key) { try { var o = JSON.parse(localStorage.getItem(ICACHE)) || {}; return o[key] || null; } catch (e) { return null; } }
  function iCacheSet(key, val) {
    try { var o = JSON.parse(localStorage.getItem(ICACHE)) || {}; o[key] = val; localStorage.setItem(ICACHE, JSON.stringify(o)); } catch (e) { /* sin espacio */ }
  }
  function iLoad(a) {
    var st = iSt(a), p = iS(a), A = IND_ASSETS[a];
    st.err = ''; st.cross = null; st.view = null; st.focus = null; st.partial = false;
    if (st.src === 'demo') {
      st.raw = p.tf === '4h' ? E.aggregate(E.genIntraday({ days: 330, seed: st.seed, start: A.start }), 4 * 3600000) : E.genSeries({ n: 2500, seed: st.seed, start: A.start, mode: 'mixed' });
      st.info = 'Datos simulados (ficticios). Sirven para ver cómo se ve la estrategia, no para saber si gana en el mercado real.';
      iCompute(a); return;
    }
    if (st.src === 'csv') {
      if (st.csvRaw) {
        var pp = E.goldPrepare(st.csvRaw, null);
        if (p.tf === '4h' && pp.h4) st.raw = pp.h4;
        else { st.raw = pp.d1; if (p.tf === '4h') { st.err = 'Tu archivo no tiene velas de menos de un día: muestro el gráfico diario.'; p.tf = '1d'; save(); } }
        st.info = st.csvInfo; iCompute(a);
      } else { st.raw = null; st.run = null; st.candles = []; }
      return;
    }
    iFetch(a);
  }
  function iFetch(a) {
    var st = iSt(a), p = iS(a), A = IND_ASSETS[a], tf = p.tf, key = a + '|' + p.sym + '|' + tf;
    st.loading = true; st.err = '';
    var done = function () { st.loading = false; st.view = null; iCompute(a); if (cur.name === A.route) render(); };
    var url = 'api/gold?symbol=' + encodeURIComponent(p.sym) + (tf === '1d' ? '&interval=1d&range=10y' : '&interval=1h&range=2y'), req;
    try { req = fetch(url); } catch (e) { req = Promise.reject(e); }
    Promise.resolve(req).then(function (r) {
      return r.json().catch(function () { throw new Error('La respuesta no es válida (' + r.status + ')'); }).then(function (j) {
        if (!r.ok || !j.candles || !j.candles.length) throw new Error(j && j.error ? j.error : 'Error ' + r.status);
        return j;
      });
    }).then(function (j) {
      var c = j.candles.slice().sort(function (x, y) { return x.t - y.t; }), partial = false;
      if (tf === '4h') { var pr = E.goldPrepare(c, Date.now()); c = pr.h4 || []; partial = !!pr.openH4; }
      else partial = !!j.partial;
      if (c.length < 60) throw new Error('Llegaron muy pocas velas');
      st.raw = c; st.partial = partial;
      st.info = A.name + ' · ' + p.sym + ' · velas de ' + (tf === '1d' ? '1 día' : '4 horas') + ' · actualizado ' + fdt(Date.now()) + ' · último dato ' + ftx(c[c.length - 1].t, tf);
      iCacheSet(key, { ts: Date.now(), partial: partial, rows: iRows(c) });
      done();
    }).catch(function (e) {
      var c = iCacheGet(key), msg = e && e.message ? e.message : 'sin conexión';
      if (c && c.rows) {
        st.raw = iUnrows(c.rows); st.partial = !!c.partial; st.err = 'No pude actualizar (' + msg + '). Muestro los últimos datos guardados, del ' + fdt(c.ts) + '.'; st.info = p.sym + ' · datos guardados';
      } else {
        st.err = 'No pude traer datos en vivo (' + msg + '). Muestro datos simulados. Si la app está en Vercel, revisá que exista la carpeta api con la versión nueva.';
        st.src = 'demo'; st.raw = tf === '4h' ? E.aggregate(E.genIntraday({ days: 330, seed: st.seed, start: A.start }), 4 * 3600000) : E.genSeries({ n: 2500, seed: st.seed, start: A.start, mode: 'mixed' });
        st.info = 'Datos simulados (ficticios).'; st.partial = false;
      }
      done();
    });
  }

  function iViewReset(a, focusIdx) {
    var st = iSt(a), n = st.candles.length; if (!n) return;
    var count = Math.min(n, iS(a).tf === '4h' ? 70 : 90);
    st.view = { start: focusIdx != null ? focusIdx - count * 0.4 : n - count + Math.round(count * 0.08), count: count };
    iClamp(a);
  }
  function iClamp(a) { var st = iSt(a), v = st.view, n = st.candles.length; if (v) v.start = Math.max(-v.count * 0.1, Math.min(n - v.count * 0.8, v.start)); }
  function iZoom(a, f) {
    var st = iSt(a), v = st.view, n = st.candles.length; if (!v) return;
    var end = v.start + v.count, c = Math.max(25, Math.min(Math.min(n, 600), Math.round(v.count * f)));
    v.count = c; v.start = end - c; iClamp(a); iSched(a);
  }
  function iSched(a) { var st = iSt(a); if (st.drawQ) return; st.drawQ = requestAnimationFrame(function () { st.drawQ = 0; drawInd(a); }); }

  function drawInd(a) {
    var st = iSt(a), cv = $('#icv'); if (!cv || !st.run || !st.ser) return;
    var cs = st.candles, n = cs.length, run = st.run, SR = st.ser, tf = iS(a).tf, cfg = run.cfg; if (!n) return;
    if (!st.view) iViewReset(a);
    var H = 530, g = setupCanvas(cv, H); if (!g) return;
    var ctx = g.ctx, w = g.w, v = st.view;
    var up = css('--up'), dn = css('--down'), ink = css('--ink'), mut = css('--muted'), ln = css('--line'), bg = css('--bg'), acc = css('--accent');
    var padR = 62, pw = w - padR, step = pw / v.count, i0 = Math.max(0, Math.floor(v.start)), i1 = Math.min(n - 1, Math.ceil(v.start + v.count)), i;
    var pT = 6, pH = 300, rT = pT + pH + 8, rH = 82, mT = rT + rH + 8, mH = 96;
    function X(k) { return (k - v.start + 0.5) * step; }
    /* escala de precio: velas, y las EMAs que no se alejan demasiado */
    var lo = Infinity, hi = -Infinity;
    for (i = i0; i <= i1; i++) { if (cs[i].l < lo) lo = cs[i].l; if (cs[i].h > hi) hi = cs[i].h; }
    var r0 = hi - lo || 1;
    ['e20', 'e50', 'e100', 'e200'].forEach(function (k) {
      for (var q = i0; q <= i1; q++) { var x = SR[k][q]; if (isFinite(x) && x >= lo - 0.3 * r0 && x <= hi + 0.3 * r0) { if (x < lo) lo = x; if (x > hi) hi = x; } }
    });
    var trs = run.trades.slice(); if (run.open) trs.push(run.open);
    var pend = run.status.pend;
    function ext(t) { [t.stop, t.tp].forEach(function (y) { if (y < lo) lo = y; if (y > hi) hi = y; }); }
    if (run.open) ext(run.open);
    if (pend) ext(pend);
    if (st.focus != null && trs[st.focus]) ext(trs[st.focus]);
    var pv = (hi - lo) * 0.06 || 1; lo -= pv; hi += pv;
    function Y(val) { return pT + (hi - val) / (hi - lo) * pH; }
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    /* cuadrículas y paneles */
    [[pT, pH], [rT, rH], [mT, mH]].forEach(function (pn) { ctx.strokeStyle = ln; ctx.lineWidth = 1; ctx.strokeRect(0.5, pn[0] + 0.5, pw - 1, pn[1] - 1); });
    ctx.fillStyle = mut;
    for (i = 1; i < 5; i++) {
      var yy = pT + pH * i / 5; ctx.strokeStyle = ln; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(pw, yy); ctx.stroke();
      ctx.fillText(nf(hi - (hi - lo) * i / 5, 0), pw + 6, yy);
    }
    /* --- panel de precio --- */
    ctx.save(); ctx.beginPath(); ctx.rect(0, pT, pw, pH); ctx.clip();
    function box(t, k, isPend) {
      var aI = isPend ? run.status.last : t.i0, bI = isPend ? aI + 4 : (t.open ? t.i1 + 3 : t.i1);
      var xa = X(aI) - step / 2, xb = X(bI) + step / 2; if (xb - xa < step) xb = xa + step;
      if (xb < 0 || xa > pw) return;
      var yE = Y(isPend ? t.ref : t.entry), yS = Y(t.stop), yT = Y(t.tp), isF = !isPend && st.focus === k;
      ctx.globalAlpha = isPend ? 0.1 : 0.15; ctx.fillStyle = dn; ctx.fillRect(xa, Math.min(yE, yS), xb - xa, Math.abs(yS - yE));
      ctx.fillStyle = up; ctx.fillRect(xa, Math.min(yE, yT), xb - xa, Math.abs(yT - yE)); ctx.globalAlpha = 1;
      ctx.lineWidth = isF ? 2 : 1; ctx.setLineDash(isPend ? [4, 3] : []);
      ctx.strokeStyle = dn; ctx.beginPath(); ctx.moveTo(xa, yS); ctx.lineTo(xb, yS); ctx.stroke();
      ctx.strokeStyle = up; ctx.beginPath(); ctx.moveTo(xa, yT); ctx.lineTo(xb, yT); ctx.stroke();
      ctx.strokeStyle = mut; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(xa, yE); ctx.lineTo(xb, yE); ctx.stroke(); ctx.setLineDash([]);
      if (isF) { ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(xa, Math.min(yT, yS), xb - xa, Math.abs(yT - yS)); }
      var buy = t.dir === 1;
      if (!isPend) {
        var cx = X(aI), cc = cs[aI] || cs[n - 1], my = buy ? Y(cc.l) + 9 : Y(cc.h) - 9;
        ctx.fillStyle = buy ? up : dn; ctx.beginPath();
        if (buy) { ctx.moveTo(cx, my - 6); ctx.lineTo(cx - 5, my + 4); ctx.lineTo(cx + 5, my + 4); } else { ctx.moveTo(cx, my + 6); ctx.lineTo(cx - 5, my - 4); ctx.lineTo(cx + 5, my - 4); }
        ctx.closePath(); ctx.fill();
      }
      var txt = isPend ? (buy ? 'SEÑAL: COMPRA' : 'SEÑAL: VENTA') : (t.open ? 'abierta ' : '') + (t.R > 0 ? '+' : '−') + nf(Math.abs(t.R), 1) + 'R';
      var tw = ctx.measureText(txt).width + 10, tx2 = Math.min(Math.max(xb - tw, isPend ? 0 : xa), pw - tw), ty = isPend ? Y(t.tp) + (buy ? -11 : 11) : Y(t.exit);
      ty = Math.max(pT + 9, Math.min(pT + pH - 9, ty));
      ctx.fillStyle = isPend ? ink : (t.R > 0 ? up : dn); ctx.fillRect(tx2, ty - 8, tw, 16);
      ctx.fillStyle = isPend ? bg : '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(txt, tx2 + 5, ty);
    }
    if (st.showTrades) { trs.forEach(function (t, k) { box(t, k, false); }); if (pend) box(pend, -1, true); }
    var bw = Math.max(1, step * 0.7);
    for (i = i0; i <= i1; i++) {
      var cd = cs[i], x = X(i), col = cd.c >= cd.o ? up : dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, Y(cd.h)); ctx.lineTo(x, Y(cd.l)); ctx.stroke();
      var ya = Y(Math.max(cd.o, cd.c)), yb = Y(Math.min(cd.o, cd.c)); ctx.fillRect(x - bw / 2, ya, bw, Math.max(1, yb - ya));
    }
    function line(arr, color, wd, mapY, a0, a1) {
      ctx.strokeStyle = color; ctx.lineWidth = wd; ctx.beginPath(); var on = false;
      for (var k = Math.max(0, a0 - 1); k <= Math.min(n - 1, a1 + 1); k++) {
        if (!isFinite(arr[k])) { on = false; continue; }
        if (!on) { ctx.moveTo(X(k), mapY(arr[k])); on = true; } else ctx.lineTo(X(k), mapY(arr[k]));
      }
      ctx.stroke();
    }
    line(SR.e200, IEC.e200, 1.6, Y, i0, i1); line(SR.e100, IEC.e100, 1.4, Y, i0, i1); line(SR.e50, IEC.e50, 1.4, Y, i0, i1); line(SR.e20, IEC.e20, 1.4, Y, i0, i1);
    ctx.restore();
    /* --- RSI --- */
    function RY(val) { return rT + (100 - val) / 100 * rH; }
    ctx.save(); ctx.beginPath(); ctx.rect(0, rT, pw, rH); ctx.clip();
    ctx.globalAlpha = 0.07; ctx.fillStyle = up; ctx.fillRect(0, RY(cfg.rsiBuy), pw, RY(0) - RY(cfg.rsiBuy));
    if (cfg.dir !== 'long') { ctx.fillStyle = dn; ctx.fillRect(0, RY(100), pw, RY(cfg.rsiSell) - RY(100)); }
    ctx.globalAlpha = 1; ctx.strokeStyle = ln;
    [30, 70].forEach(function (lv) { ctx.beginPath(); ctx.moveTo(0, RY(lv)); ctx.lineTo(pw, RY(lv)); ctx.stroke(); });
    ctx.setLineDash([4, 3]); ctx.strokeStyle = up; ctx.beginPath(); ctx.moveTo(0, RY(cfg.rsiBuy)); ctx.lineTo(pw, RY(cfg.rsiBuy)); ctx.stroke();
    if (cfg.dir !== 'long') { ctx.strokeStyle = dn; ctx.beginPath(); ctx.moveTo(0, RY(cfg.rsiSell)); ctx.lineTo(pw, RY(cfg.rsiSell)); ctx.stroke(); }
    ctx.setLineDash([]); line(SR.rsi, '#8B5CF6', 1.5, RY, i0, i1); ctx.restore();
    ctx.fillStyle = mut; ctx.textBaseline = 'middle';
    ctx.fillStyle = up; ctx.fillText(String(cfg.rsiBuy), pw + 6, RY(cfg.rsiBuy));
    if (cfg.dir !== 'long') { ctx.fillStyle = dn; ctx.fillText(String(cfg.rsiSell), pw + 6, RY(cfg.rsiSell)); }
    ctx.fillStyle = mut; ctx.fillText('RSI ' + cfg.rsiLen, 6, rT + 9);
    /* --- MACD --- */
    var mx = 0;
    for (i = i0; i <= i1; i++) [SR.macd[i], SR.sig[i], SR.hist[i]].forEach(function (z) { if (isFinite(z) && Math.abs(z) > mx) mx = Math.abs(z); });
    mx = mx * 1.15 || 1;
    function MY(val) { return mT + (mx - val) / (2 * mx) * mH; }
    ctx.save(); ctx.beginPath(); ctx.rect(0, mT, pw, mH); ctx.clip();
    ctx.strokeStyle = ln; ctx.beginPath(); ctx.moveTo(0, MY(0)); ctx.lineTo(pw, MY(0)); ctx.stroke();
    ctx.globalAlpha = 0.75;
    for (i = i0; i <= i1; i++) {
      var hv = SR.hist[i]; if (!isFinite(hv)) continue;
      ctx.fillStyle = hv >= 0 ? up : dn; ctx.fillRect(X(i) - bw / 2, Math.min(MY(hv), MY(0)), bw, Math.max(1, Math.abs(MY(hv) - MY(0))));
    }
    ctx.globalAlpha = 1; line(SR.macd, '#3B82F6', 1.5, MY, i0, i1); line(SR.sig, '#FB923C', 1.5, MY, i0, i1); ctx.restore();
    ctx.fillStyle = mut; ctx.fillText('MACD ' + cfg.macdF + ' ' + cfg.macdS + ' ' + cfg.macdG, 6, mT + 9);
    /* marca de entradas en RSI y MACD */
    if (st.showTrades) trs.forEach(function (t) {
      if (t.i0 < i0 || t.i0 > i1) return; ctx.strokeStyle = t.dir === 1 ? up : dn; ctx.globalAlpha = 0.5; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(X(t.i0), rT); ctx.lineTo(X(t.i0), mT + mH); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    });
    if (st.cross != null && st.cross >= i0 && st.cross <= i1) {
      ctx.strokeStyle = mut; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(st.cross), pT); ctx.lineTo(X(st.cross), mT + mH); ctx.stroke(); ctx.setLineDash([]);
    }
    /* etiquetas del eje derecho (precio) */
    var last = cs[n - 1], tags = [{ y: Y(last.c), txt: nf(last.c, 2), bg: ink, fg: bg }];
    [['e20', 20], ['e50', 50], ['e100', 100], ['e200', 200]].forEach(function (e) { var val = SR[e[0]][n - 1]; if (isFinite(val)) tags.push({ y: Y(val), txt: nf(val, 2), bg: IEC[e[0]], fg: '#fff' }); });
    tags = tags.filter(function (t) { return t.y > pT - 6 && t.y < pT + pH + 6; }).sort(function (x, y) { return x.y - y.y; });
    for (i = 1; i < tags.length; i++) if (tags[i].y - tags[i - 1].y < 15) tags[i].y = tags[i - 1].y + 15;
    tags.forEach(function (t) { ctx.fillStyle = t.bg; ctx.fillRect(pw + 1, t.y - 7, padR - 1, 14); ctx.fillStyle = t.fg; ctx.fillText(t.txt, pw + 4, t.y); });
    var lr = SR.rsi[n - 1]; if (isFinite(lr)) { ctx.fillStyle = '#8B5CF6'; ctx.fillRect(pw + 1, RY(lr) - 7, padR - 1, 14); ctx.fillStyle = '#fff'; ctx.fillText(nf(lr, 1), pw + 4, RY(lr)); }
    /* fechas */
    ctx.fillStyle = mut; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
    for (i = 0; i <= 2; i++) { var ti = Math.round(i0 + (i1 - i0) * i / 2), tc = cs[ti]; ctx.fillText(tc && isFinite(tc.t) ? (tf === '4h' ? fax(tc.t, true) : fdu(tc.t)) : '#' + ti, Math.min(Math.max(X(ti), 34), pw - 34), H - 5); }
    ctx.textAlign = 'left';
    /* leyenda */
    var li = st.cross != null ? st.cross : n - 1, lc = cs[li], lg = $('#ileg');
    if (lg && lc) {
      var chg = lc.c - lc.o;
      lg.innerHTML = '<b>' + IND_ASSETS[a].name + ' · ' + (tf === '4h' ? '4H' : '1D') + '</b> ' + ftx(lc.t, tf) + ' <span>A ' + nf(lc.o, 2) + '</span> <span>M ' + nf(lc.h, 2) + '</span> <span>m ' + nf(lc.l, 2) + '</span> <span class="' + cls(chg) + '">C ' + nf(lc.c, 2) + '</span>' +
        '<span class="brk"></span>' + [['e20', 20], ['e50', 50], ['e100', 100], ['e200', 200]].map(function (e) { return '<span style="color:' + IEC[e[0]] + '">EMA' + e[1] + ' ' + nf(SR[e[0]][li], 2) + '</span>'; }).join(' ') +
        '<span class="brk"></span><span style="color:#8B5CF6">RSI ' + nf(SR.rsi[li], 1) + '</span> <span style="color:#3B82F6">MACD ' + nf(SR.macd[li], 2) + '</span> <span style="color:#FB923C">Señal ' + nf(SR.sig[li], 2) + '</span>';
    }
  }
  function drawIndEq(a) {
    var st = iSt(a), cv = $('#iecv'); if (!cv || !st.run) return;
    drawEquity(cv, [{ data: st.run.bh, color: css('--muted'), dash: [4, 4], w: 1.4 }, { data: st.run.curve, color: css('--accent'), w: 2 }], { h: 180, split: st.run.cfg.oosPct > 0 ? st.run.split : null });
  }

  function iBind(a) {
    var cv = $('#icv'); if (!cv) return;
    var st = iSt(a), drag = null;
    function setCross(e) {
      var r = cv.getBoundingClientRect(), step = (r.width - 62) / st.view.count, idx = Math.round(st.view.start + (e.clientX - r.left) / step - 0.5);
      st.cross = Math.max(0, Math.min(st.candles.length - 1, idx)); iSched(a);
    }
    cv.addEventListener('pointerdown', function (e) { try { cv.setPointerCapture(e.pointerId); } catch (er) { /* sin soporte */ } drag = { x: e.clientX, s: st.view.start, moved: false }; });
    cv.addEventListener('pointermove', function (e) {
      if (drag) { var dx = e.clientX - drag.x; if (Math.abs(dx) > 3) drag.moved = true; st.view.start = drag.s - dx / ((cv.clientWidth - 62) / st.view.count); iClamp(a); iSched(a); }
      else if (e.pointerType === 'mouse') setCross(e);
    });
    cv.addEventListener('pointerup', function (e) { if (drag && !drag.moved) setCross(e); drag = null; });
    cv.addEventListener('pointercancel', function () { drag = null; });
    cv.addEventListener('wheel', function (e) { e.preventDefault(); iZoom(a, e.deltaY > 0 ? 1.15 : 0.87); }, { passive: false });
  }

  function iChk(ok, label, detail) { return gCheck(ok, label, detail); }
  function iSignalHtml(a) {
    var st = iSt(a), run = st.run, A = IND_ASSETS[a]; if (!run) return '';
    var s = run.status, cfg = run.cfg, tf = iS(a).tf === '4h' ? '4H' : 'diaria', o = '<div class="card gsig"><span class="eyebrow">Ahora · última vela ' + tf + ' cerrada</span>';
    if (run.open) {
      var t = run.open, buy = t.dir === 1;
      o += '<h3 style="margin-top:0">Hay una operación abierta: ' + (buy ? 'COMPRA' : 'VENTA') + '</h3><div class="stats">' + gst('Entrada', nf(t.entry, 2)) + gst('Resultado hoy', sgn(t.R, 2) + ' R · ' + usd(t.pnl), cls(t.R)) + gst('Stop', nf(t.stop, 2), 'down') + gst('Objetivo', nf(t.tp, 2), 'up') + '</div>' +
        '<p class="muted" style="font-size:.86rem;margin:10px 0 0">Según las reglas sigue viva hasta tocar stop u objetivo' + (cfg.exitMacd ? ', o hasta que el MACD se dé vuelta' : '') + '. No muevas el stop en contra.</p>';
    } else if (s.pend) {
      var p = s.pend, bu = p.dir === 1;
      o += '<div class="sigbadge ' + (bu ? 'buy' : 'sell') + '">' + (bu ? 'SEÑAL DE COMPRA' : 'SEÑAL DE VENTA') + '</div>' +
        '<p class="muted" style="margin:8px 0 12px;font-size:.9rem">Se cumplieron las tres condiciones al cierre de la última vela. Se entra en la apertura de la siguiente.</p>' +
        '<div class="stats">' + gst('Entrada (aprox.)', nf(p.ref, 2)) + gst('Stop', nf(p.stop, 2), 'down') + gst('Objetivo', nf(p.tp, 2), 'up') + gst('R:R', '1 : ' + nf(cfg.rr, 1)) +
        gst('Arriesgás', usd(-p.riskAmt), 'down') + gst('Ganás si llega', usd(p.rewardAmt), 'up') + '</div>' +
        '<p class="mono" style="margin:12px 0 0;font-size:.88rem">Tamaño: <b>' + nf(p.units, p.units < 10 ? 2 : 0) + ' ' + A.unit + '</b></p><p class="muted" style="font-size:.78rem;margin:2px 0 0">' + esc(A.unitTxt) + '</p>';
    } else {
      o += '<div class="sigbadge wait">SIN SEÑAL · ESPERAR</div>';
    }
    /* lista de condiciones, del lado que corresponde a la tendencia */
    var side = (s.up && s.up.trend) ? 1 : ((s.dn && s.dn.trend) ? -1 : (cfg.dir === 'short' ? -1 : 1));
    var cd = side === 1 ? s.up : s.dn, buyS = side === 1;
    if (cd) {
      var allowed = !(cfg.dir === 'short' && buyS) && !(cfg.dir === 'long' && !buyS);
      var mn = Infinity, mxv = -Infinity, S = st.ser, c0 = run.status.last;
      for (var j = Math.max(0, c0 - cfg.rsiWin + 1); j <= c0; j++) { if (isFinite(S.rsi[j])) { mn = Math.min(mn, S.rsi[j]); mxv = Math.max(mxv, S.rsi[j]); } }
      var trTxt = cfg.trend === 'all' ? 'las cuatro EMAs (20, 50, 100 y 200)' : (cfg.trend === 'long' ? 'las EMAs 100 y 200' : 'la EMA 200');
      o += '<p class="eyebrow" style="margin:14px 0 4px">Checklist ' + (buyS ? 'de compra' : 'de venta') + (allowed ? '' : ' (desactivada en tu selección)') + '</p><ul class="chks" style="margin-top:6px">' +
        iChk(cd.trend, '1 · Tendencia: precio ' + (buyS ? 'por encima' : 'por debajo') + ' de ' + trTxt, 'Cierre ' + nf(s.close, 2) + ' · EMA200 ' + nf(s.e200, 2) + (cfg.trend !== 'ema200' ? ' · EMA100 ' + nf(s.e100, 2) : '')) +
        iChk(cd.rsi, '2 · RSI ' + (buyS ? 'por debajo de ' + cfg.rsiBuy : 'por encima de ' + cfg.rsiSell) + (cfg.rsiWin > 1 ? ' en las últimas ' + cfg.rsiWin + ' velas' : ''), 'RSI ahora ' + nf(s.rsi, 1) + (cfg.rsiWin > 1 ? ' · ' + (buyS ? 'mínimo ' + nf(mn, 1) : 'máximo ' + nf(mxv, 1)) : '')) +
        iChk(cd.macd, '3 · MACD ' + (buyS ? 'por arriba' : 'por debajo') + ' de su señal', 'MACD ' + nf(s.macd, 2) + ' · señal ' + nf(s.sig, 2)) + '</ul>';
    }
    o += '<div class="lvls"><span class="eyebrow">Medias ahora (para tus alertas)</span>' +
      [['EMA 20', s.e20, IEC.e20], ['EMA 50', s.e50, IEC.e50], ['EMA 100', s.e100, IEC.e100], ['EMA 200', s.e200, IEC.e200]].map(function (e) { return '<div><span style="color:' + e[2] + '">' + e[0] + '</span><b class="mono">' + nf(e[1], 2) + '</b></div>'; }).join('') + '</div>';
    return o + '</div>';
  }

  function iVerdict(a) {
    var st = iSt(a), run = st.run, m = run.m, out = [], good = false;
    if (m.n < 30) out.push('Hay solo ' + m.n + ' operaciones. Con tan poca muestra el resultado puede ser puro azar: no alcanza para decidir.');
    else {
      out.push('Rindió ' + sgn(run.ret, 1) + '% contra ' + sgn(run.hold, 1) + '% de comprar y mantener, y estuvo en el mercado el ' + nf(run.exposure, 0) + '% del tiempo.');
      if (m.exp <= 0) out.push('La expectativa por operación es ' + sgn(m.exp, 2) + ' R: en estos datos no muestra ventaja.');
      else out.push('La expectativa por operación es ' + sgn(m.exp, 2) + ' R.');
      if (run.mOOS.n >= 8) { out.push('En el último tramo reservado (' + run.cfg.oosPct + '%) dio ' + sgn(run.mOOS.exp, 2) + ' R en ' + run.mOOS.n + ' operaciones' + (run.mOOS.exp > 0 && run.mIS.exp > 0 ? ': confirma lo anterior.' : (run.mIS.exp > 0 ? ': no lo confirma, señal de sobreajuste.' : '.'))); }
      good = m.exp > 0.1 && (run.mOOS.n < 8 || run.mOOS.exp > 0);
    }
    if (run.cfg.dir === 'both' && run.mS.n >= 8 && run.mL.n >= 8 && run.mS.exp < run.mL.exp - 0.15) out.push('Las ventas rindieron peor que las compras (' + sgn(run.mS.exp, 2) + ' R contra ' + sgn(run.mL.exp, 2) + ' R). Probá "Solo compras".');
    if (run.hold > run.ret + 5 && m.n >= 30) out.push('Ojo: comprar y mantener ganó más. La estrategia sirve si te deja operar con menos riesgo, no solo si gana.');
    if (st.src === 'demo') out.push('Estos datos son ficticios: no dicen nada sobre el mercado real. Cambiá a "En vivo" para ver el resultado con historia real.');
    return '<div class="callout ' + (m.n < 30 ? 'warn' : (good ? 'good' : 'bad')) + '"><b>Lectura honesta</b><ul style="margin:8px 0 0;padding-left:18px">' + out.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
  }

  function vInd(a) {
    var st = iSt(a), p = iS(a), A = IND_ASSETS[a], run = st.run, cfg = iCfg(a), ps = st.run ? st.run : null;
    function seg(key, items, curv) { return '<div class="seg" style="grid-template-columns:repeat(' + items.length + ',1fr)">' + items.map(function (i) { return '<button data-a="' + key + '" data-v="' + i[0] + '" aria-pressed="' + (curv === i[0]) + '">' + i[1] + '</button>'; }).join('') + '</div>'; }
    function num(id, label, val, step) { return '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="number" inputmode="decimal" step="' + (step || 'any') + '" value="' + val + '"></div>'; }
    function opt(val, label, curv) { return '<option value="' + val + '"' + (String(curv) === String(val) ? ' selected' : '') + '>' + label + '</option>'; }
    var o = '<div class="card" style="margin-bottom:12px"><span class="eyebrow">La estrategia del video</span><ol class="steps" style="margin:6px 0 8px">' +
      '<li><b>EMA · tendencia.</b> Precio por encima de las medias (20/50/100/200): tendencia alcista. Por debajo: bajista.</li>' +
      '<li><b>RSI · fuerza.</b> Abajo de 40 es un retroceso “barato” dentro de la tendencia (arriba de 70 es “caro”).</li>' +
      '<li><b>MACD · impulso.</b> La línea MACD por arriba de la línea de señal: el impulso acompaña.</li></ol>' +
      '<p class="muted" style="font-size:.84rem;margin:0">El video lo muestra para comprar, en el gráfico diario (1D). Esta pantalla agrega lo que el video no dice: la versión para vender (en espejo: tendencia bajista, RSI sobre 60, MACD debajo de su señal), el stop, el objetivo y el tamaño según tu riesgo.</p></div>';
    o += '<div class="card" style="margin-bottom:12px"><span class="eyebrow">Datos</span>' + seg('isrc', [['live', 'En vivo'], ['demo', 'Simulados'], ['csv', 'Mi CSV']], st.src) +
      '<p class="mono muted" style="font-size:.76rem;margin:10px 0 0">' + (st.loading ? 'Cargando datos…' : esc(st.info || '')) + '</p>' +
      '<div class="fld" style="margin-top:10px"><label>Gráfico</label>' + seg('itf', [['1d', '1D (como el video)'], ['4h', '4H']], p.tf) + '</div>' +
      '<div class="fld" style="margin-top:10px"><label>Operar</label>' + seg('idir', [['both', 'Compra y venta'], ['long', 'Solo compra'], ['short', 'Solo venta']], p.dir) + '</div>' +
      (st.src === 'live' ? '<div class="grid2" style="margin-top:10px"><div class="fld"><label for="i_sym">Instrumento</label><select id="i_sym">' + A.syms.map(function (s) { return opt(s[0], s[1], p.sym); }).join('') + '</select></div><button class="btn ghost sm" data-a="irefresh">Actualizar</button></div>' +
        '<p class="muted" style="font-size:.78rem;margin:8px 0 0">Fuente: Yahoo Finance, con algunos minutos de demora. ' + (a === 'oro' ? 'Los futuros (GC=F) tienen un precio algo distinto al de OANDA que ves en TradingView.' : 'El índice ^NDX no se opera directo: en tu broker sería un CFD o un ETF (por ejemplo, QQQ).') + '</p>' : '') +
      (st.src === 'csv' ? '<div class="fld" style="margin-top:10px"><label for="i_file">Archivo CSV con fecha, open, high, low y close</label><input id="i_file" type="file" accept=".csv,.txt,text/csv,text/plain"></div>' +
        '<div class="fld"><label for="i_csv">O pegá el contenido</label><textarea id="i_csv" rows="3">' + esc(st.csvText) + '</textarea></div><button class="btn ghost sm" data-a="icsv">Usar estos datos</button>' + (st.csvErr ? '<div class="callout bad">' + esc(st.csvErr) + '</div>' : '') : '') + '</div>';
    if (st.err) o += '<div class="callout warn">' + esc(st.err) + '</div>';
    if (st.loading && !run) return o + '<div class="callout">Trayendo las velas…</div>';
    if (!run) return o + '<div class="callout' + (st.note ? ' warn' : '') + '">' + esc(st.note || 'Cargá datos para ver el gráfico.') + '</div>';
    if (st.partial) o += '<div class="callout">La vela actual todavía se está formando: las señales se calculan con la última vela cerrada.</div>';
    o += iSignalHtml(a);
    o += '<h2>Gráfico</h2><div class="gtools"><div></div><div class="zoom"><button class="btn ghost sm" data-a="izoom" data-f="1.3" aria-label="Alejar">−</button><button class="btn ghost sm" data-a="izoom" data-f="0.77" aria-label="Acercar">+</button><button class="btn ghost sm" data-a="iend">Hoy</button></div></div>' +
      '<div class="gleg mono" id="ileg"></div><canvas class="cv gcv" id="icv" role="img" aria-label="Gráfico de velas con EMAs, RSI y MACD"></canvas>' +
      '<p class="muted" style="font-size:.8rem;margin:6px 0 0"><span style="color:' + IEC.e20 + '">━</span> EMA 20 · <span style="color:' + IEC.e50 + '">━</span> 50 · <span style="color:' + IEC.e100 + '">━</span> 100 · <span style="color:' + IEC.e200 + '">━</span> 200. Abajo: RSI y MACD. Cajas: <span style="color:var(--down)">■</span> stop · <span style="color:var(--up)">■</span> objetivo. Arrastrá para moverte, tocá una vela para ver sus datos.</p>' +
      '<label class="chkrow"><input type="checkbox" data-c="itr"' + (st.showTrades ? ' checked' : '') + '> Mostrar operaciones en el gráfico</label>';
    var m = run.m, net = run.capital - cfg.capital;
    o += '<h2>Qué hubiera pasado con estas reglas</h2>' + iVerdict(a);
    if (m.n) {
      function seg2(name, x) { return '<tr><td>' + name + '</td><td class="num">' + x.n + '</td><td class="num">' + (x.n ? nf(x.winRate, 0) + '%' : '–') + '</td><td class="num ' + cls(x.exp) + '">' + (x.n ? sgn(x.exp, 2) : '–') + '</td><td class="num ' + cls(x.totalR) + '">' + sgn(x.totalR, 1) + '</td></tr>'; }
      o += '<div class="stats">' + gst('Operaciones', m.n) + gst('Aciertos', nf(m.winRate, 0) + '%') + gst('Expectativa', sgn(m.exp, 2) + ' R', cls(m.exp)) + gst('Total', sgn(m.totalR, 1) + ' R', cls(m.totalR)) +
        gst('Capital', '$' + nf(run.capital, 0), cls(net)) + gst('Resultado', usd(net) + ' (' + sgn(run.ret, 1) + '%)', cls(net)) +
        gst('Comprar y mantener', sgn(run.hold, 1) + '%', cls(run.hold)) + gst('Caída máxima', '−' + nf(run.dd, 1) + '%', 'down') + '</div>' +
        '<h3>Capital operación a operación</h3><canvas class="cv" id="iecv" role="img" aria-label="Curva de capital"></canvas>' +
        '<p class="muted" style="font-size:.8rem;margin:6px 0 0"><span style="color:var(--accent)">━</span> estrategia · <span style="color:var(--muted)">┅</span> comprar y mantener · línea amarilla: inicio del tramo reservado. Capital $' + nf(cfg.capital, 0) + ', riesgo ' + nf(cfg.riskPct, 1) + '% por operación, costo ' + nf(cfg.costPct, 3) + '%.</p>' +
        '<h3>Compras, ventas y tramos</h3><div class="scroll"><table><thead><tr><th>Grupo</th><th class="num">Op.</th><th class="num">Acierto</th><th class="num">Exp. (R)</th><th class="num">Total R</th></tr></thead><tbody>' +
        seg2('Compras', run.mL) + seg2('Ventas', run.mS) + seg2('Diseño (' + (100 - cfg.oosPct) + '%)', run.mIS) + (cfg.oosPct > 0 ? seg2('Reservado (' + cfg.oosPct + '%)', run.mOOS) : '') + seg2('Todo', m) + '</tbody></table></div>';
    }
    var rows = [], all = run.trades.slice().reverse();
    if (run.open) rows.push({ t: run.open, k: run.trades.length });
    all.forEach(function (t, i) { rows.push({ t: t, k: run.trades.length - 1 - i }); });
    if (rows.length) {
      o += '<h3>Operaciones</h3><div class="scroll"><table><thead><tr><th>Fecha</th><th>Tipo</th><th class="num">Entrada</th><th class="num">Stop</th><th class="num">Objetivo</th><th class="num">R</th><th class="num">USD</th><th></th></tr></thead><tbody>' +
        rows.slice(0, 20).map(function (r) {
          var t = r.t; return '<tr><td>' + ftx(t.t0, p.tf) + '</td><td>' + (t.dir === 1 ? 'Compra' : 'Venta') + (t.open ? ' · abierta' : '') + '</td><td class="num">' + nf(t.entry, 2) + '</td><td class="num">' + nf(t.stop, 2) + '</td><td class="num">' + nf(t.tp, 2) + '</td><td class="num ' + cls(t.R) + '">' + sgn(t.R, 2) + '</td><td class="num ' + cls(t.pnl) + '">' + usd(t.pnl) + '</td><td><button class="btn ghost sm" data-a="ifocus" data-k="' + r.k + '">Ver</button></td></tr>';
        }).join('') + '</tbody></table></div>' + (rows.length > 20 ? '<p class="muted" style="font-size:.8rem">Se muestran las últimas 20.</p>' : '');
    }
    o += '<h2>Ajustes</h2><details class="card"' + (st.optOpen ? ' open' : '') + ' data-d="iopt"><summary>Cambiar parámetros</summary><form class="form" onsubmit="return false" style="margin-top:12px">' +
      '<div class="fld"><label>Versión de la regla del RSI</label>' + seg('ipreset', [['practica', 'Práctica (5 velas)'], ['video', 'Tal cual el video']], cfg.rsiWin === 1 ? 'video' : (cfg.rsiWin === 5 ? 'practica' : 'x')) + '</div>' +
      '<p class="muted" style="font-size:.8rem;margin:-4px 0 4px">En el video el RSI debe estar bajo 40 en la misma vela en que el MACD ya está arriba. Eso pasa muy pocas veces; la versión práctica acepta que el RSI haya bajado de 40 en las últimas 5 velas.</p>' +
      '<div class="fld"><label for="i_trend">Qué medias cuentan para la tendencia</label><select id="i_trend">' + opt('ema200', 'Precio sobre la EMA 200', cfg.trend) + opt('long', 'Sobre las EMAs 100 y 200', cfg.trend) + opt('all', 'Sobre las cuatro (20/50/100/200)', cfg.trend) + '</select></div>' +
      '<div class="grid2">' + num('i_rwin', 'RSI bajo el umbral en las últimas N velas', cfg.rsiWin, '1') + num('i_rlen', 'Período del RSI', cfg.rsiLen, '1') + '</div>' +
      '<div class="grid2">' + num('i_rbuy', 'Umbral de compra (RSI menor a)', cfg.rsiBuy, '1') + num('i_rsell', 'Umbral de venta (RSI mayor a)', cfg.rsiSell, '1') + '</div>' +
      '<div class="grid2">' + num('i_mf', 'MACD rápida', cfg.macdF, '1') + num('i_ms', 'MACD lenta', cfg.macdS, '1') + '</div>' + num('i_mg', 'MACD señal', cfg.macdG, '1') +
      '<div class="grid2">' + num('i_swing', 'Velas para el stop', cfg.swing, '1') + num('i_buf', 'Margen del stop (× ATR)', cfg.buf, '0.05') + '</div>' +
      '<div class="grid2">' + num('i_max', 'Stop máximo (× ATR)', cfg.maxStopAtr, '0.5') + num('i_rr', 'Objetivo (R:R)', cfg.rr, '0.1') + '</div>' +
      '<div class="grid2">' + num('i_bars', 'Máx. velas abierta', cfg.maxBars, '1') + '<div class="fld"><label for="i_xm">Salir si el MACD se da vuelta</label><select id="i_xm">' + opt('0', 'No', cfg.exitMacd ? '1' : '0') + opt('1', 'Sí', cfg.exitMacd ? '1' : '0') + '</select></div></div>' +
      '<div class="grid2">' + num('i_risk', 'Riesgo por operación (%)', cfg.riskPct, '0.1') + num('i_cap', 'Capital (USD)', cfg.capital, '100') + '</div>' +
      '<div class="grid2">' + num('i_cost', 'Costo por operación (%)', cfg.costPct, '0.005') + num('i_oos', 'Reservar el último tramo (%)', cfg.oosPct, '5') + '</div>' +
      '<button class="btn" data-a="iapply">Aplicar</button><button class="btn ghost" data-a="ireset" style="margin-top:8px">Volver a los valores originales</button></form></details>' +
      '<p class="disc">Material educativo. Una señal no es una recomendación ni una promesa de ganancia. El video no muestra resultados: antes de usar dinero real probá esta regla en demo. Evitá operar antes de datos importantes de EE.UU. (inflación, empleo, Fed).</p>';
    return o;
  }
  function mInd(a) {
    var st = iSt(a);
    if (!st.raw && !st.loading) iLoad(a);
    drawFn = function () { drawInd(a); drawIndEq(a); };
    iBind(a); drawFn();
  }
  function iReadCfg() {
    function val(id, d) { var el = $('#' + id); var x = el ? parseFloat(el.value) : NaN; return isFinite(x) ? x : d; }
    var a = iA(), c = iCfg(a), xm = $('#i_xm'), tr = $('#i_trend');
    var n = { trend: tr ? tr.value : c.trend, rsiWin: Math.round(val('i_rwin', c.rsiWin)), rsiLen: Math.round(val('i_rlen', c.rsiLen)), rsiBuy: val('i_rbuy', c.rsiBuy), rsiSell: val('i_rsell', c.rsiSell),
      macdF: Math.round(val('i_mf', c.macdF)), macdS: Math.round(val('i_ms', c.macdS)), macdG: Math.round(val('i_mg', c.macdG)), swing: Math.round(val('i_swing', c.swing)), buf: val('i_buf', c.buf),
      maxStopAtr: val('i_max', c.maxStopAtr), rr: val('i_rr', c.rr), maxBars: Math.round(val('i_bars', c.maxBars)), exitMacd: xm ? xm.value === '1' : c.exitMacd,
      riskPct: val('i_risk', c.riskPct), capital: val('i_cap', c.capital), costPct: val('i_cost', c.costPct), oosPct: val('i_oos', c.oosPct) };
    if (n.rsiWin < 1 || n.rsiWin > 30 || n.rsiLen < 2 || n.rsiBuy <= 0 || n.rsiBuy >= 50 || n.rsiSell <= 50 || n.rsiSell >= 100 || n.macdF < 2 || n.macdS <= n.macdF || n.macdG < 2 || n.swing < 2 || n.buf < 0 ||
      n.maxStopAtr <= 0 || n.rr <= 0 || n.maxBars < 2 || n.riskPct <= 0 || n.riskPct > 10 || n.capital <= 0 || n.costPct < 0 || n.oosPct < 0 || n.oosPct > 60) return null;
    return n;
  }

  /* ---------- Diario ---------- */
  function journalStats() {
    var tr = S.journal.map(function (j) { return { R: j.R }; });
    return E.metrics(tr);
  }
  function vDiario() {
    var j = S.journal, m = journalStats();
    function f(id, label, type, extra) { return '<div class="fld"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + type + '" ' + (extra || '') + '></div>'; }
    return (j.length ? '<div class="stats">' +
      '<div class="stat"><div class="k">Operaciones</div><div class="v">' + m.n + '</div></div>' +
      '<div class="stat"><div class="k">Aciertos</div><div class="v">' + nf(m.winRate, 0) + '%</div></div>' +
      '<div class="stat"><div class="k">Expectativa</div><div class="v ' + cls(m.exp) + '">' + sgn(m.exp, 2) + ' R</div></div>' +
      '<div class="stat"><div class="k">Total</div><div class="v ' + cls(m.totalR) + '">' + sgn(m.totalR, 2) + ' R</div></div></div>' +
      (m.n < 30 ? '<p class="muted" style="font-size:.84rem;margin-top:8px">Con menos de 30 operaciones las métricas son muy inestables.</p>' : '') : '<div class="callout">Todavía no cargaste operaciones. Registrá cada una apenas la cierres.</div>') +
      '<h2>Nueva operación</h2><form class="form" id="jform" onsubmit="return false">' +
      '<div class="grid2">' + f('j_asset', 'Activo', 'text', 'placeholder="XAUUSD" autocomplete="off"') +
      '<div class="fld"><label for="j_dir">Dirección</label><select id="j_dir"><option value="1">Compra</option><option value="-1">Venta</option></select></div></div>' +
      '<div class="grid2">' + f('j_entry', 'Entrada', 'number', 'inputmode="decimal" step="any"') + f('j_stop', 'Stop', 'number', 'inputmode="decimal" step="any"') + '</div>' +
      f('j_exit', 'Salida', 'number', 'inputmode="decimal" step="any"') +
      '<div class="fld"><label for="j_note">Por qué entraste y cómo te sentiste</label><textarea id="j_note" rows="3"></textarea></div>' +
      '<div id="jerr" role="alert"></div><button class="btn" data-a="jadd">Guardar operación</button></form>' +
      (j.length ? '<h2>Historial</h2>' + j.slice().reverse().map(function (x) {
        return '<div class="jitem"><div class="top"><b>' + esc(x.asset || 'Sin nombre') + ' · ' + (x.dir === 1 ? 'Compra' : 'Venta') + '</b><span class="r ' + cls(x.R) + '">' + sgn(x.R, 2) + ' R</span></div>' +
          '<span class="mono muted" style="font-size:.78rem">' + esc(x.date) + ' · ' + nf(x.entry) + ' → ' + nf(x.exit) + ' · stop ' + nf(x.stop) + '</span>' +
          (x.note ? '<p>' + esc(x.note) + '</p>' : '') +
          '<div><button class="btn ' + (armed === x.id ? 'danger' : 'ghost') + ' sm" data-a="jdel" data-id="' + x.id + '">' + (armed === x.id ? 'Confirmar borrado' : 'Borrar') + '</button></div></div>';
      }).join('') + '<div class="stack" style="margin-top:12px"><button class="btn ghost" data-a="jcsv">Copiar como CSV</button><textarea id="csvout" hidden readonly rows="6" aria-label="CSV del diario"></textarea></div>' : '');
  }

  /* ---------- Glosario ---------- */
  function vGlosario() {
    return '<div class="fld search"><label for="gsearch">Buscar término</label><input id="gsearch" type="text" placeholder="Ej: spread, ATR, drawdown" autocomplete="off"></div><div id="glist"></div>';
  }
  function glRender(q) {
    q = (q || '').toLowerCase().trim();
    var items = C.glossary.filter(function (g) { return !q || g[0].toLowerCase().indexOf(q) >= 0 || g[1].toLowerCase().indexOf(q) >= 0; });
    $('#glist').innerHTML = items.length ? items.map(function (g) { return '<div class="gl"><b>' + esc(g[0]) + '</b><p>' + esc(g[1]) + '</p></div>'; }).join('') : '<p class="muted">No encontré ese término.</p>';
  }
  function mGlosario() { glRender(''); $('#gsearch').addEventListener('input', function (e) { glRender(e.target.value); }); }

  /* ---------- Más ---------- */
  var deferredPrompt = null;
  function vMas() {
    var done = L.filter(function (l) { return S.done[l.id]; }).length;
    return '<h2 style="margin-top:0">Tu progreso</h2><div class="card">' +
      C.levels.map(function (lv) {
        var p = levelProgress(lv.id), qs = lessonsOf(lv.id).filter(function (l) { return S.quiz[l.id] != null; });
        return '<div style="margin-bottom:14px;--c:var(--lv' + lv.n + ')"><div style="display:flex;justify-content:space-between;gap:10px"><b>' + esc(lv.name) + '</b><span class="mono muted" style="font-size:.8rem">' + p.done + '/' + p.total + ' lecciones' + (S.exam[lv.id] != null ? ' · examen ' + S.exam[lv.id] + '%' : '') + '</span></div><div class="bar" style="margin-top:6px"><i style="width:' + Math.round(p.done / p.total * 100) + '%"></i></div></div>';
      }).join('') + '<p class="muted" style="margin:0;font-size:.85rem">' + done + ' de ' + L.length + ' lecciones completadas.</p></div>' +
      '<h2>Herramientas</h2><div class="stack"><a class="tool" href="#glosario"><b>Glosario</b><span>' + C.glossary.length + ' términos explicados en simple.</span></a></div>' +
      '<h2>Apariencia</h2><div class="seg" role="group" aria-label="Tema">' +
      [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(function (t) { return '<button data-a="theme" data-t="' + t[0] + '" aria-pressed="' + (S.theme === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<h2>Instalar en el celular</h2><div class="card">' +
      (deferredPrompt ? '<button class="btn" data-a="install" style="margin-bottom:12px">Instalar app</button>' : '') +
      '<p><b>Android (Chrome):</b> menú ⋮ → “Instalar app” o “Agregar a la pantalla principal”.</p>' +
      '<p style="margin:0"><b>iPhone (Safari):</b> botón Compartir → “Agregar a inicio”.</p></div>' +
      '<h2>Datos</h2><p class="muted" style="font-size:.9rem">Tu progreso, diario y plan se guardan solo en este dispositivo.</p>' +
      '<button class="btn ' + (armed === 'reset' ? 'danger' : 'ghost') + '" data-a="reset">' + (armed === 'reset' ? 'Tocá de nuevo para borrar todo' : 'Borrar progreso y datos') + '</button>' +
      '<p class="disc">Material educativo. No es recomendación de inversión. Operar implica riesgo de perder capital. Los datos simulados no representan mercados reales.</p>';
  }

  /* ---------- eventos ---------- */
  var actions = {
    done: function (t) { var id = t.dataset.l; if (S.done[id]) delete S.done[id]; else S.done[id] = true; save(); render(); },
    ans: function (t) {
      var card = t.closest('.q'), l = lessonById(card.dataset.l), qi = +card.dataset.q, key = l.id + ':' + qi;
      if (sess[key] != null) return;
      var oi = +t.dataset.o, q = l.quiz[qi]; sess[key] = oi;
      $$('.opt', card).forEach(function (b) { b.disabled = true; var o = +b.dataset.o; if (o === q.a) b.classList.add('ok'); else if (o === oi) b.classList.add('bad'); });
      $('.why', card).hidden = false;
      var answered = 0, correct = 0;
      l.quiz.forEach(function (qq, i) { var a = sess[l.id + ':' + i]; if (a != null) { answered++; if (a === qq.a) correct++; } });
      var sc = $('#qscore'); if (sc) sc.textContent = answered === l.quiz.length ? 'Resultado: ' + correct + ' de ' + l.quiz.length : '';
      if (answered === l.quiz.length && (S.quiz[l.id] == null || correct > S.quiz[l.id])) { S.quiz[l.id] = correct; save(); }
    },
    exans: function (t) {
      if (exam.answered) return;
      exam.answered = true;
      var it = exam.qs[exam.i], oi = +t.dataset.o;
      $$('.opt', $('#view')).forEach(function (b) { b.disabled = true; var o = +b.dataset.o; if (o === it.q.a) b.classList.add('ok'); else if (o === oi) b.classList.add('bad'); });
      if (oi === it.q.a) exam.ok++; else exam.wrong.push(it.lid);
      $('.why', $('#view')).hidden = false; $('#exnext').hidden = false;
    },
    exnext: function () { exam.i++; exam.answered = false; render(); window.scrollTo(0, 0); },
    exretry: function () { exam = null; render(); window.scrollTo(0, 0); },
    chkreset: function () { S.check = {}; save(); $$('input[data-chk]').forEach(function (c) { c.checked = false; }); chkUpdate(); },
    sbuy: function () { simOpen(1); render(); },
    ssell: function () { simOpen(-1); render(); },
    snext: function (t) { simNext(+t.dataset.k); render(); },
    sclose: function () { if (sim.pos) { simClose(sim.candles[sim.idx].c, 'cierre manual'); render(); } },
    snew: function () { simNew(); render(); },
    gsrc: function (t) { gold.src = t.dataset.v; gold.raw = gold.src === 'csv' ? gold.raw : null; gLoad(); render(); },
    gmode: function (t) { gold.mode = t.dataset.v; S.gold.mode = gold.mode; save(); gold.view = null; gold.focus = null; gCompute(); render(); },
    gtf: function (t) { gold.tf = t.dataset.v; gold.view = null; gold.cross = null; gold.focus = null; gold.ema = null; render(); },
    gzoom: function (t) { gZoom(parseFloat(t.dataset.f)); },
    gend: function () { gold.cross = null; gold.focus = null; gViewReset(); gSched(); },
    grefresh: function () { gold.raw = null; gFetch(); render(); },
    gfocus: function (t) {
      var run = gold.run; if (!run) return;
      var trs = run.trades.slice(); if (run.open) trs.push(run.open);
      var k = +t.dataset.k, tr = trs[k]; if (!tr) return;
      gold.focus = k; gViewReset(gIdx(gCandles(), tr, 'i0')); gold.cross = null;
      gSched(); var cv = $('#gcv'); if (cv && cv.scrollIntoView) cv.scrollIntoView({ block: 'center', behavior: 'smooth' });
    },
    gapply: function () {
      var n = gReadCfg();
      if (!n) { alert_('Revisá los valores: la EMA lenta debe ser mayor que la rápida y el riesgo estar entre 0 y 10%.'); return; }
      S.gold.cfg = n; save(); gold.optOpen = true; gold.view = null; gold.focus = null; gCompute(); render();
    },
    greset: function () { S.gold.cfg = {}; save(); gold.optOpen = true; gold.view = null; gCompute(); render(); },
    gcsv: function () {
      var ta = $('#g_csv'); if (ta) gold.csvText = ta.value;
      gold.csvErr = ''; gold.csvInfo = '';
      try { gold.raw = E.parseCSV(gold.csvText); gold.rawFrom = 'csv'; gold.csvInfo = 'Archivo propio: ' + gold.raw.length + ' velas.'; gold.info = gold.csvInfo; gold.nowRef = null; gold.view = null; gCompute(); }
      catch (e) { gold.csvErr = e.message; gold.raw = null; gold.run = null; }
      render();
    },
    isrc: function (t) { var a = iA(), st = iSt(a); st.src = t.dataset.v; if (st.src !== 'csv') st.raw = null; iLoad(a); render(); },
    itf: function (t) { var a = iA(), st = iSt(a); iS(a).tf = t.dataset.v; save(); if (st.src !== 'csv') st.raw = null; iLoad(a); render(); },
    idir: function (t) { var a = iA(), st = iSt(a); iS(a).dir = t.dataset.v; save(); st.view = null; st.focus = null; iCompute(a); render(); },
    izoom: function (t) { iZoom(iA(), parseFloat(t.dataset.f)); },
    iend: function () { var a = iA(), st = iSt(a); st.cross = null; st.focus = null; iViewReset(a); iSched(a); },
    irefresh: function () { var a = iA(); iSt(a).raw = null; iFetch(a); render(); },
    ifocus: function (t) {
      var a = iA(), st = iSt(a), run = st.run; if (!run) return;
      var trs = run.trades.slice(); if (run.open) trs.push(run.open);
      var k = +t.dataset.k, tr = trs[k]; if (!tr) return;
      st.focus = k; iViewReset(a, tr.i0); st.cross = null; iSched(a); var cv = $('#icv'); if (cv && cv.scrollIntoView) cv.scrollIntoView({ block: 'center', behavior: 'smooth' });
    },
    ipreset: function (t) { var a = iA(), st = iSt(a), c = iS(a); c.cfg = Object.assign({}, c.cfg, { rsiWin: t.dataset.v === 'video' ? 1 : 5 }); save(); st.optOpen = true; st.view = null; iCompute(a); render(); },
    iapply: function () {
      var a = iA(), st = iSt(a), n = iReadCfg();
      if (!n) { var f = $('details[data-d="iopt"] form'); if (f) { var old = $('.callout', f); if (old) old.remove(); var d = document.createElement('div'); d.className = 'callout warn'; d.setAttribute('role', 'alert'); d.textContent = 'Revisá los valores: el RSI de compra debe ser menor a 50 y el de venta mayor a 50, la MACD lenta mayor que la rápida y el riesgo estar entre 0 y 10%.'; f.insertBefore(d, f.firstChild); } return; }
      iS(a).cfg = n; save(); st.optOpen = true; st.view = null; st.focus = null; iCompute(a); render();
    },
    ireset: function () { var a = iA(), st = iSt(a); iS(a).cfg = {}; save(); st.optOpen = true; st.view = null; iCompute(a); render(); },
    icsv: function () {
      var a = iA(), st = iSt(a), ta = $('#i_csv'); if (ta) st.csvText = ta.value; st.csvErr = ''; st.csvInfo = '';
      try { st.csvRaw = E.parseCSV(st.csvText); st.csvInfo = 'Archivo propio: ' + st.csvRaw.length + ' velas.'; iLoad(a); }
      catch (e) { st.csvErr = e.message; st.csvRaw = null; st.raw = null; st.run = null; st.candles = []; }
      render();
    },
    btrun: function () { readBt(); btRun(); },
    btcsv: function () {
      readBt(); bt.err = ''; bt.csvInfo = '';
      try {
        bt.csv = E.parseCSV(bt.csvText);
        bt.csvInfo = 'Cargué ' + bt.csv.length + ' velas.';
      } catch (e) { bt.csv = null; bt.err = e.message; }
      render();
    },
    jadd: function () {
      var asset = $('#j_asset').value.trim(), dir = +$('#j_dir').value, en = parseFloat($('#j_entry').value), sp = parseFloat($('#j_stop').value), ex = parseFloat($('#j_exit').value);
      var err = $('#jerr');
      if (![en, sp, ex].every(isFinite) || en <= 0 || sp <= 0 || ex <= 0) { err.innerHTML = '<div class="callout warn">Completá entrada, stop y salida con números mayores a 0.</div>'; return; }
      if (en === sp) { err.innerHTML = '<div class="callout warn">La entrada y el stop no pueden ser iguales.</div>'; return; }
      if ((dir === 1 && sp >= en) || (dir === -1 && sp <= en)) { err.innerHTML = '<div class="callout warn">El stop está del lado equivocado: en una compra va por debajo de la entrada, en una venta por encima.</div>'; return; }
      S.journal.push({ id: Date.now().toString(36), date: new Date().toLocaleDateString('es-AR'), asset: asset, dir: dir, entry: en, stop: sp, exit: ex, R: E.journalR(dir, en, sp, ex), note: $('#j_note').value.trim() });
      save(); render();
    },
    jdel: function (t) {
      var id = t.dataset.id;
      if (armed === id) { S.journal = S.journal.filter(function (j) { return j.id !== id; }); armed = null; save(); } else armed = id;
      render();
    },
    jcsv: function () {
      var rows = [['fecha', 'activo', 'direccion', 'entrada', 'stop', 'salida', 'R', 'nota']].concat(S.journal.map(function (j) { return [j.date, j.asset, j.dir === 1 ? 'compra' : 'venta', j.entry, j.stop, j.exit, j.R.toFixed(2), j.note]; }));
      var txt = rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"'; }).join(','); }).join('\n');
      var ta = $('#csvout');
      function fallback() { ta.hidden = false; ta.value = txt; ta.focus(); ta.select(); }
      try { navigator.clipboard.writeText(txt).then(function () { ta.hidden = false; ta.value = 'Copiado al portapapeles.'; }, fallback); } catch (e) { fallback(); }
    },
    theme: function (t) { S.theme = t.dataset.t; save(); applyTheme(); render(); },
    install: function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      Promise.resolve(deferredPrompt.userChoice).catch(function () { }).then(function () { deferredPrompt = null; render(); });
    },
    reset: function () {
      if (armed === 'reset') { S = defaults(); gold.mode = null; save(); applyTheme(); armed = null; sess = {}; } else armed = 'reset';
      render();
    }
  };
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-a]');
    if (t && actions[t.dataset.a]) actions[t.dataset.a](t, e);
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.c === 'sim') {
      var k = t.dataset.k;
      sim[k] = k === 'mode' ? t.value : parseFloat(t.value);
      if (k === 'mode') simNew();
      render();
    } else if (t.dataset && t.dataset.c === 'simema') { sim.ema = t.checked; render(); }
    else if (t.dataset && t.dataset.chk != null) { S.check[t.dataset.chk] = t.checked; save(); chkUpdate(); }
    else if (t.id === 'g_sym') { gold.symbol = t.value; gold.raw = null; gFetch(); render(); }
    else if (t.dataset && t.dataset.c === 'gtr') { gold.showTrades = t.checked; gSched(); }
    else if (t.id === 'g_file' && t.files && t.files[0]) {
      var fg = new FileReader();
      fg.onload = function () { gold.csvText = String(fg.result || ''); actions.gcsv(); };
      fg.onerror = function () { gold.csvErr = 'No pude leer el archivo.'; render(); };
      fg.readAsText(t.files[0]);
    }
    else if (t.id === 'i_sym') { var ia = iA(); iS(ia).sym = t.value; save(); iSt(ia).raw = null; iFetch(ia); render(); }
    else if (t.dataset && t.dataset.c === 'itr') { iSt(iA()).showTrades = t.checked; iSched(iA()); }
    else if (t.id === 'i_file' && t.files && t.files[0]) {
      var fi = new FileReader();
      fi.onload = function () { iSt(iA()).csvText = String(fi.result || ''); actions.icsv(); };
      fi.onerror = function () { iSt(iA()).csvErr = 'No pude leer el archivo.'; render(); };
      fi.readAsText(t.files[0]);
    }
    else if (t.id === 'b_strat') { readBt(); var s = BT_STRATS[bt.strategy]; bt.p1 = s.d1; bt.p2 = s.d2; render(); }
    else if (t.id === 'b_src') { readBt(); bt.err = ''; render(); }
    else if (t.id === 'b_file' && t.files && t.files[0]) {
      var fr = new FileReader();
      fr.onload = function () { bt.csvText = String(fr.result || ''); bt.err = ''; bt.csvInfo = ''; try { bt.csv = E.parseCSV(bt.csvText); bt.csvInfo = 'Cargué ' + bt.csv.length + ' velas.'; } catch (er) { bt.csv = null; bt.err = er.message; } render(); };
      fr.onerror = function () { bt.err = 'No pude leer el archivo.'; render(); };
      fr.readAsText(t.files[0]);
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.plan) { S.plan[t.dataset.plan] = t.value; save(); }
  });
  document.addEventListener('toggle', function (e) { if (e.target && e.target.dataset && e.target.dataset.d === 'opt') gold.optOpen = e.target.open; if (e.target && e.target.dataset && e.target.dataset.d === 'iopt') iSt(iA()).optOpen = e.target.open; }, true);
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; if (cur.name === 'mas') render(); });
  function redraw() { if (drawFn) drawFn(); }
  window.addEventListener('resize', redraw);
  try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw); } catch (e) { /* sin soporte */ }
  try { new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch (e) { /* sin soporte */ }

  /* ---------- Jugá y aprendé ---------- */
  var G = { cur: '', fresh: [] };
  var LV_NAMES = ['Aprendiz', 'Observador', 'Analista', 'Estratega', 'Trader paciente', 'Maestro del gráfico'];
  var BADGES = [
    { id: 'first', t: 'Primera partida', d: 'Terminá tu primer juego.' },
    { id: 'streak3', t: 'Racha de 3 días', d: 'Jugá 3 días seguidos.' },
    { id: 'lvl2', t: 'Nivel 2', d: 'Juntá 100 XP.' },
    { id: 'lvl4', t: 'Nivel 4', d: 'Juntá 300 XP.' },
    { id: 'quizperf', t: 'Quiz perfecto', d: '10 de 10 en el quiz.' },
    { id: 'hawk', t: 'Ojo de halcón', d: 'Encontrá todos los fractales sin errores.' },
    { id: 'patient', t: 'Paciente', d: 'Esperá a tiempo 3 veces en el duelo.' },
    { id: 'method', t: 'Con la tendencia', d: 'Seguí el método 10 veces en el duelo.' },
    { id: 'course', t: 'Curso completo', d: 'Terminá el curso Trading en práctica.' }
  ];
  function gs() {
    var g = S.game;
    if (!g || typeof g !== 'object') g = S.game = {};
    g.xp = g.xp || 0; g.streak = g.streak || 0; g.last = g.last || ''; g.best = g.best || {}; g.badges = g.badges || {};
    g.played = g.played || 0; g.waits = g.waits || 0; g.method = g.method || 0;
    return g;
  }
  function dayStr(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function streakNow() {
    var g = gs(), y = new Date(); y.setDate(y.getDate() - 1);
    return (g.last === dayStr() || g.last === dayStr(y)) ? g.streak : 0;
  }
  function touchDay() {
    var g = gs(), t = dayStr(), y = new Date();
    if (g.last === t) return;
    y.setDate(y.getDate() - 1);
    g.streak = g.last === dayStr(y) ? g.streak + 1 : 1; g.last = t;
  }
  function checkBadges() {
    var g = gs();
    function got(id, cond) { if (cond && !g.badges[id]) { g.badges[id] = dayStr(); G.fresh.push(id); } }
    got('first', g.played >= 1); got('streak3', g.streak >= 3); got('lvl2', g.xp >= 100); got('lvl4', g.xp >= 300);
    got('quizperf', !!g.perfectQuiz); got('hawk', !!g.hawk); got('patient', g.waits >= 3); got('method', g.method >= 10); got('course', courseDone());
  }
  function award(n) { var g = gs(); touchDay(); g.xp += n; checkBadges(); save(); return n; }
  function finished(game, score) {
    var g = gs(); g.played++;
    if (g.best[game] == null || score > g.best[game]) g.best[game] = score;
    touchDay(); checkBadges(); save();
  }
  function freshHtml() {
    if (!G.fresh.length) return '';
    var h = G.fresh.map(function (id) { return BADGES.filter(function (b) { return b.id === id; })[0]; }).filter(Boolean)
      .map(function (b) { return '<div class="callout" role="status"><b>★ Insignia nueva: ' + esc(b.t) + '.</b> ' + esc(b.d) + '</div>'; }).join('');
    return h;
  }

  /* --- preguntas extra (indicadores, fractales, sesiones y riesgo) --- */
  var EXTRA_Q = [
    { q: '¿Qué es un fractal de Bill Williams?', o: ['Una vela cuyo máximo (o mínimo) supera al de las 2 velas anteriores y las 2 siguientes', 'Un cruce de dos medias móviles', 'Una zona donde el RSI pasa de 70', 'Un tipo de vela con mecha larga'], a: 0, why: 'Son 5 velas: la del medio marca un techo o un piso local. Con flecha arriba el techo, con flecha abajo el piso.' },
    { q: '¿Cuándo queda confirmado un fractal?', o: ['En la misma vela', 'Cuando pasan 2 velas más', 'Al cierre del día siguiente', 'Nunca, siempre se repinta'], a: 1, why: 'Hay que esperar las 2 velas de la derecha. Por eso el fractal llega tarde: avisa un techo o piso que ya pasó.' },
    { q: 'Los fractales, ¿predicen hacia dónde va el precio?', o: ['Sí, si la flecha es verde', 'Sí, en el oro siempre', 'No: marcan techos y pisos ya formados, sirven para ubicar soportes y resistencias', 'Solo en gráficos de 1 minuto'], a: 2, why: 'Como dice el video: marcan los máximos y mínimos, no predicen. Son una herramienta para ubicar niveles.' },
    { q: 'En una compra, ¿dónde se podría poner el stop usando fractales?', o: ['Justo arriba del último fractal de techo', 'Un poco debajo del último fractal de piso', 'Bien lejos, a 10 veces el ATR', 'No hace falta stop'], a: 1, why: 'Si el precio pierde el último piso, la idea de la compra falló. El stop va un poco más abajo, con margen.' },
    { q: '¿En qué se diferencia una EMA de una media simple (SMA)?', o: ['La EMA le da más peso a los precios recientes', 'La EMA usa solo máximos', 'La EMA no tiene período', 'Son idénticas'], a: 0, why: 'La EMA reacciona más rápido porque pondera más lo último. Por eso se usa para seguir tendencias.' },
    { q: 'El RSI está en 28. ¿Qué significa?', o: ['Que va a subir seguro', 'Que cayó mucho y rápido (sobreventa), pero puede seguir cayendo', 'Que hay que vender ya', 'Que el volumen es bajo'], a: 1, why: 'Sobreventa no es señal de compra por sí sola. En tendencias bajistas fuertes el RSI puede quedarse bajo mucho tiempo.' },
    { q: 'La línea MACD cruza hacia arriba a su línea de señal. ¿Qué indica?', o: ['Que el impulso (momentum) se vuelve alcista', 'Que el precio llegó al máximo', 'Que hay que cerrar todo', 'Nada, es ruido siempre'], a: 0, why: 'Es un cambio de impulso. Funciona mejor como confirmación junto con la tendencia.' },
    { q: 'La estrategia de los 3 indicadores compra cuando: precio sobre las EMAs, RSI bajo (menos de 40) y MACD sobre su señal. ¿Qué busca?', o: ['Comprar un retroceso dentro de una tendencia alcista', 'Comprar un máximo histórico', 'Vender en tendencia bajista', 'Operar solo en lateral'], a: 0, why: 'La EMA marca la tendencia, el RSI bajo indica que hubo un retroceso y el MACD confirma que el impulso vuelve a favor.' },
    { q: 'El oro (futuros) abre su día a las 18:00 de Nueva York. ¿Qué sesión empieza ahí?', o: ['Londres', 'Nueva York', 'Asia', 'Ninguna'], a: 2, why: 'Asia abre a las 18:00 NY, Londres a la 01:00 y Nueva York a las 08:00 (hora de Nueva York).' },
    { q: 'Si dividís el día de 18:00 NY en velas de 7 horas, ¿qué sesiones quedan?', o: ['18-01 Asia, 01-08 Londres, 08-15 Nueva York', 'Todas iguales sin relación con sesiones', '18-24, 00-06, 06-12', 'Solo Nueva York'], a: 0, why: 'Tres velas de 7 h cubren 21 horas y coinciden con las tres sesiones. Después queda un tramo corto hasta el cierre.' },
    { q: '¿La temporalidad de 7H es mágica, como dice el video?', o: ['Sí, es la única que funciona', 'No: su ventaja, si existe, es alinear las velas con las sesiones, y hay que probarlo con datos', 'Sí, porque 7 es un número de Fibonacci', 'No existe en ninguna plataforma'], a: 1, why: 'El mismo efecto se logra con velas de 1H marcando las sesiones. Cualquier regla se prueba con backtest antes de creerla.' },
    { q: 'Capital 10.000, riesgo 1% y stop a 20 dólares de distancia. ¿Cuántas unidades comprás?', o: ['5', '50', '500', '0,5'], a: 0, why: 'Riesgo = 1% de 10.000 = 100. Unidades = 100 / 20 = 5. Si el stop se toca, perdés 100.' },
    { q: 'Con objetivo 2R y stop 1R, y acertando solo el 40%, ¿la expectativa es positiva?', o: ['No, hay que acertar más del 50%', 'Sí: 0,4 × 2 − 0,6 × 1 = +0,2 R por operación', 'Es exactamente cero', 'Depende del color de la vela'], a: 1, why: 'Lo que importa es la expectativa: cuánto ganás en promedio por cada R arriesgado, no el porcentaje de aciertos solo.' },
    { q: 'Hiciste un backtest con 12 operaciones y dio muy bien. ¿Qué conclusión es honesta?', o: ['La estrategia funciona', 'Son muy pocas operaciones: no alcanza para concluir', 'Hay que subir el riesgo', 'Hay que operar con dinero real ya'], a: 1, why: 'Con pocas operaciones la suerte pesa demasiado. Se necesitan decenas o cientos, y un tramo out-of-sample.' },
    { q: '¿Qué es el tramo out-of-sample?', o: ['Datos que no usaste para ajustar la estrategia, reservados para probarla', 'Operaciones perdedoras', 'El período de calentamiento de los indicadores', 'Una comisión del bróker'], a: 0, why: 'Si ajustás y probás sobre los mismos datos, te engañás. El tramo reservado muestra si la regla aguanta algo nuevo.' },
    { q: '¿Qué mide el ATR?', o: ['La dirección de la tendencia', 'El rango promedio de las velas (la volatilidad)', 'El volumen', 'La diferencia entre dos EMAs'], a: 1, why: 'Sirve para poner el stop según cuánto se mueve el activo: más volatilidad, stop más amplio y menos unidades.' },
    { q: 'La operación va en contra tuya y el stop está cerca. ¿Qué hacés?', o: ['Lo alejo para que no me saque', 'Lo dejo donde lo definí antes de entrar', 'Lo saco y opero sin stop', 'Duplico la posición'], a: 1, why: 'El stop se define antes de entrar y no se mueve en contra. Moverlo convierte una pérdida chica en una grande.' }
  ];

  /* --- Quiz relámpago --- */
  function qStart() {
    var pool = [];
    C.lessons.forEach(function (l) { l.quiz.forEach(function (q) { pool.push(q); }); });
    var a = shuffled(EXTRA_Q).slice(0, 5), b = shuffled(pool).slice(0, 5);
    G.q = {
      qs: shuffled(a.concat(b)).map(function (q) { return { q: q.q, why: q.why, a: q.a, opts: shuffled(q.o.map(function (t, i) { return { t: t, i: i }; })) }; }),
      i: 0, lives: 3, ok: 0, streak: 0, xp: 0, picked: null, over: false
    };
    G.fresh = [];
  }
  function vQuiz() {
    var Q = G.q, n = Q.qs.length;
    if (Q.over) {
      var perfect = Q.ok === n;
      return '<div class="card"><span class="eyebrow">Quiz terminado</span><h1>' + Q.ok + ' de ' + n + '</h1>' +
        '<p class="muted">' + (Q.lives <= 0 ? 'Te quedaste sin vidas, pero repasar es parte del juego.' : (perfect ? 'Perfecto. Sin errores.' : 'Buen trabajo.')) + '</p>' +
        '<p class="mono" style="font-size:.9rem">+' + Q.xp + ' XP en esta partida</p></div>' + freshHtml() +
        '<div class="stack" style="margin-top:14px"><button class="btn" data-a="jrestart">Jugar otro quiz</button><a class="btn ghost" href="#juego">Volver a Jugá y aprendé</a></div>';
    }
    var it = Q.qs[Q.i], hearts = '';
    for (var h = 0; h < 3; h++) hearts += '<span class="' + (h < Q.lives ? 'hrt' : 'hrt off') + '">♥</span>';
    return '<div class="gbar"><span class="mono">Pregunta ' + (Q.i + 1) + ' de ' + n + '</span><span class="hearts" aria-label="Vidas: ' + Q.lives + '">' + hearts + '</span></div>' +
      '<div class="bar prog" style="margin-bottom:14px"><i style="width:' + (Q.i / n * 100) + '%"></i></div>' +
      (Q.streak >= 2 ? '<p class="streak">Racha de ' + Q.streak + ' aciertos</p>' : '') +
      '<div class="q"><div class="qt">' + esc(it.q) + '</div>' +
      it.opts.map(function (o) {
        var c = '';
        if (Q.picked != null) { if (o.i === it.a) c = ' ok'; else if (o.i === Q.picked) c = ' bad'; }
        return '<button class="opt' + c + '" data-a="jqans" data-o="' + o.i + '"' + (Q.picked != null ? ' disabled' : '') + '>' + esc(o.t) + '</button>';
      }).join('') +
      (Q.picked != null ? '<p class="why">' + (Q.picked === it.a ? '<b>Correcto.</b> ' : '<b>No era esa.</b> ') + esc(it.why) + '</p>' : '') + '</div>' +
      (Q.picked != null ? '<button class="btn" data-a="jqnext">' + (Q.i === n - 1 || Q.lives <= 0 ? 'Ver resultado' : 'Siguiente') + '</button>' : '');
  }

  /* --- Duelo del gráfico: ¿compra, venta o esperás? --- */
  var DUEL_N = 8, TREND_TXT = { up: 'alcista', down: 'bajista', flat: 'sin tendencia clara' };
  function dStart() {
    var seed = Math.floor(Math.random() * 1e6) + 1;
    G.d = { n: DUEL_N, i: 0, seed: seed, round: E.duelRound(seed), pick: null, out: null, total: 0, okN: 0, xp: 0, over: false };
    G.fresh = [];
  }
  function dReveal(d) {
    var r = d.round, o = d.out, ok = E.duelProcessOk(r, d.pick), t = TREND_TXT[r.trend];
    var res;
    if (d.pick === 'wait') res = 'Esperaste: resultado 0 R. ';
    else {
      var lado = d.pick === 'buy' ? 'compra' : 'venta';
      res = o.result === 'tp' ? 'Tu ' + lado + ' llegó al objetivo: <b class="up">+2 R</b>. '
        : (o.result === 'stop' ? 'Tu ' + lado + ' tocó el stop: <b class="down">−1 R</b>. ' : 'Tu ' + lado + ' no tocó ni stop ni objetivo en 15 velas: <b class="' + cls(o.r) + '">' + sgn(o.r, 2) + ' R</b>. ');
    }
    var why;
    if (ok) why = d.pick === 'wait'
      ? 'Las EMAs estaban pegadas o sin rumbo (' + t + '). Esperar también es una decisión, y a veces la mejor. <b>+10 XP</b>.'
      : 'Operaste a favor de la tendencia ' + t + ' (EMA 20 y EMA 50 en la misma dirección que tu operación). Seguiste el método. <b>+10 XP</b>.';
    else if (d.pick === 'wait') why = 'Había tendencia ' + t + ' clara: el método habría buscado una ' + (r.trend === 'up' ? 'compra' : 'venta') + '. +2 XP por participar.';
    else if (r.trend === 'flat') why = 'No había tendencia clara (EMAs pegadas o sin rumbo): el método era esperar. +2 XP por participar.';
    else why = 'La tendencia era ' + t + ' y operaste en contra. +2 XP por participar.';
    return '<div class="callout" role="status"><p style="margin:0 0 6px">' + res + '</p><p style="margin:0">' + why + '</p></div>' +
      '<p class="muted" style="font-size:.85rem">Premiamos el proceso, no el resultado: una buena decisión puede perder y una mala puede ganar. Eso es lo normal con pocas operaciones.</p>';
  }
  function vDuelo() {
    var d = G.d;
    if (d.over) {
      return '<div class="card"><span class="eyebrow">Duelo terminado</span><h1>' + sgn(d.total, 2) + ' R</h1>' +
        '<p class="muted">Seguiste el método en <b>' + d.okN + ' de ' + d.n + '</b> rondas. +' + d.xp + ' XP.</p>' +
        '<p class="muted" style="font-size:.9rem">Con ' + d.n + ' operaciones el resultado en R es casi puro azar: en estas series el stop se toca más seguido que el objetivo. Un método se mide con cientos de operaciones, en el Backtester.</p></div>' + freshHtml() +
        '<div class="stack" style="margin-top:14px"><button class="btn" data-a="jrestart">Jugar otro duelo</button><a class="btn ghost" href="#backtest">Probar un método en el Backtester</a><a class="btn ghost" href="#juego">Volver a Jugá y aprendé</a></div>';
    }
    var legend = '<p class="muted" style="font-size:.85rem;margin:0 0 8px"><span class="lg a">▬</span> EMA 20 &nbsp; <span class="lg w">▬</span> EMA 50. Regla: operá a favor de la tendencia (las dos EMAs apuntando igual). Si están pegadas o cruzadas, esperá.</p>';
    return '<div class="gbar"><span class="mono">Ronda ' + (d.i + 1) + ' de ' + d.n + '</span><span class="mono">Acumulado ' + sgn(d.total, 2) + ' R</span></div>' +
      '<div class="bar prog" style="margin-bottom:12px"><i style="width:' + (d.i / d.n * 100) + '%"></i></div>' + legend +
      '<canvas class="cv" id="jcv" role="img" aria-label="Gráfico de velas de la ronda"></canvas>' +
      (d.pick == null
        ? '<p class="qt" style="margin:12px 0 8px">¿Qué hacés en la próxima vela? Stop 1 ATR, objetivo 2 ATR, hasta 15 velas.</p>' +
          '<div class="row"><button class="btn buy" data-a="jdpick" data-s="buy">Comprar</button><button class="btn sell" data-a="jdpick" data-s="sell">Vender</button></div>' +
          '<button class="btn ghost" data-a="jdpick" data-s="wait" style="margin-top:10px">Esperar</button>'
        : '<div style="margin-top:12px">' + dReveal(d) + '</div><button class="btn" data-a="jdnext">' + (d.i === d.n - 1 ? 'Ver resultado' : 'Siguiente ronda') + '</button>');
  }
  function drawDuelo() {
    var cv = $('#jcv'), d = G.d; if (!cv || !d || d.over) return;
    var r = d.round, from = 25, cs = r.shown.slice(from), e20 = r.e20.slice(from), e50 = r.e50.slice(from), lines = [];
    if (d.pick != null) {
      var upto = d.out.exit >= 0 ? d.out.exit + 1 : r.future.length;
      cs = cs.concat(r.future.slice(0, upto));
      while (e20.length < cs.length) { e20.push(NaN); e50.push(NaN); }
      if (d.pick !== 'wait') {
        lines.push({ y: d.out.entry, label: 'entrada', color: css('--ink') });
        lines.push({ y: d.out.stop, label: 'stop', color: css('--down') });
        lines.push({ y: d.out.tp, label: 'objetivo', color: css('--up') });
      }
    }
    drawCandles(cv, cs, { h: 280, slots: 60, ema: e20, ema2: e50, lines: lines });
  }

  /* --- Cazador de fractales --- */
  function fStart() {
    var seed = Math.floor(Math.random() * 1e6) + 1;
    G.f = { seed: seed, round: E.fractalRound(seed), mode: 'up', marks: {}, checked: false, res: null };
    G.fresh = [];
  }
  function fKey(i, t) { return i + ':' + t; }
  function fCheck() {
    var f = G.f, truth = {}, hits = 0, wrong = 0, missed = 0, k;
    f.round.truth.forEach(function (t) { truth[fKey(t.i, t.type)] = true; });
    for (k in f.marks) if (f.marks[k]) { if (truth[k]) hits++; else wrong++; }
    for (k in truth) if (!f.marks[k]) missed++;
    var perfect = wrong === 0 && missed === 0, xp = Math.max(0, hits * 8 - wrong * 4) + (perfect ? 10 : 0);
    var g = gs(); if (perfect) g.hawk = true;
    f.res = { hits: hits, wrong: wrong, missed: missed, perfect: perfect, xp: xp, truth: truth };
    f.checked = true;
    if (xp) award(xp);
    finished('fractal', hits);
  }
  function vFractal() {
    var f = G.f, nMarks = Object.keys(f.marks).filter(function (k) { return f.marks[k]; }).length;
    var head = '<p class="muted" style="margin-top:0">Tocá las velas que son <b>fractales</b>. Elegí primero qué querés marcar: techo (▲) o piso (▼).</p>' +
      '<div class="seg" style="grid-template-columns:1fr 1fr;margin-bottom:10px">' +
      '<button data-a="jfmode" data-m="up" aria-pressed="' + (f.mode === 'up') + '"' + (f.checked ? ' disabled' : '') + '>▲ Techo</button>' +
      '<button data-a="jfmode" data-m="dn" aria-pressed="' + (f.mode === 'dn') + '"' + (f.checked ? ' disabled' : '') + '>▼ Piso</button></div>' +
      '<canvas class="cv" id="frcv" style="touch-action:manipulation;cursor:pointer" role="img" aria-label="Gráfico de 24 velas para marcar fractales"></canvas>' +
      '<p class="muted" style="font-size:.82rem;margin:8px 0">Las 2 primeras y las 2 últimas velas (sombreadas) no pueden ser fractales: les faltan velas a un lado.</p>';
    if (!f.checked) {
      return head + '<p class="mono" id="frcount" style="font-size:.85rem">Marcas: ' + nMarks + '</p>' +
        '<div class="stack"><button class="btn" data-a="jfcheck">Comprobar</button>' +
        '<details class="card"><summary>¿Qué es un fractal?</summary><p>Es una vela cuyo <b>máximo</b> es más alto que el de las 2 velas anteriores y las 2 siguientes (fractal de techo ▲). O cuyo <b>mínimo</b> es más bajo que el de las 2 velas de cada lado (fractal de piso ▼).</p></details></div>';
    }
    var r = f.res;
    return head + '<div class="card"><span class="eyebrow">Resultado</span><h2 style="margin:4px 0">' + r.hits + (r.hits === 1 ? ' acierto' : ' aciertos') + ' · ' + r.wrong + ' de más · ' + r.missed + ' sin marcar</h2>' +
      '<p class="muted" style="margin:0 0 6px;font-size:.9rem">Verde: acertaste. Rojo: lo marcaste y no era. Naranja punteado: te lo salteaste.</p>' +
      '<p class="mono" style="margin:0;font-size:.9rem">+' + r.xp + ' XP' + (r.perfect ? ' · ¡ronda perfecta!' : '') + '</p></div>' + freshHtml() +
      '<div class="callout">Un fractal se confirma 2 velas después de formarse. Sirve para ubicar techos y pisos (soportes y resistencias), no para adivinar el próximo movimiento.</div>' +
      '<div class="stack" style="margin-top:12px"><button class="btn" data-a="jrestart">Otra ronda</button><a class="btn ghost" href="#juego">Volver a Jugá y aprendé</a></div>';
  }
  function drawFractal() {
    var cv = $('#frcv'), f = G.f; if (!cv || !f) return;
    var g = setupCanvas(cv, 300); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h, cs = f.round.candles, n = cs.length;
    var up = css('--up'), dn = css('--down'), ln = css('--line'), acc = css('--accent'), warn = css('--warn'), s2 = css('--surface-2');
    var padT = 22, padB = 22, ph = h - padT - padB, lo = Infinity, hi = -Infinity, step = w / n, bw = Math.max(2, step * 0.6);
    cs.forEach(function (c) { if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h; });
    function Y(v) { return padT + (hi - v) / (hi - lo) * ph; }
    ctx.fillStyle = s2; ctx.fillRect(0, 0, step * 2, h); ctx.fillRect(w - step * 2, 0, step * 2, h);
    ctx.strokeStyle = ln; ctx.lineWidth = 1;
    for (var k = 0; k <= 4; k++) { var y = padT + ph * k / 4; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    cs.forEach(function (c, i) {
      var x = (i + 0.5) * step, col = c.c >= c.o ? up : dn;
      ctx.strokeStyle = col; ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(x, Y(c.h)); ctx.lineTo(x, Y(c.l)); ctx.stroke();
      var y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    });
    function tri(i, type, color) {
      var x = (i + 0.5) * step, c = cs[i];
      ctx.fillStyle = color; ctx.beginPath();
      if (type === 'up') { var yy = Y(c.h) - 5; ctx.moveTo(x, yy); ctx.lineTo(x - 5, yy - 9); ctx.lineTo(x + 5, yy - 9); }
      else { var y3 = Y(c.l) + 5; ctx.moveTo(x, y3); ctx.lineTo(x - 5, y3 + 9); ctx.lineTo(x + 5, y3 + 9); }
      ctx.closePath(); ctx.fill();
    }
    Object.keys(f.marks).forEach(function (key) {
      if (!f.marks[key]) return;
      var p = key.split(':'), i = +p[0], type = p[1];
      var color = acc;
      if (f.checked) color = f.res.truth[key] ? up : dn;
      tri(i, type, color);
    });
    if (f.checked) {
      Object.keys(f.res.truth).forEach(function (key) {
        if (f.marks[key]) return;
        var p = key.split(':'), i = +p[0], type = p[1], x = (i + 0.5) * step, c = cs[i];
        ctx.strokeStyle = warn; ctx.lineWidth = 1.6; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(x, type === 'up' ? Y(c.h) - 10 : Y(c.l) + 10, 9, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      });
    }
  }

  /* --- Pantallas --- */
  function lvInfo() {
    var g = gs(), lv = Math.floor(g.xp / 100) + 1, into = g.xp % 100;
    return { lv: lv, into: into, name: LV_NAMES[Math.min(lv - 1, LV_NAMES.length - 1)], xp: g.xp };
  }
  function vJuego() {
    G.cur = ''; G.fresh = [];
    var g = gs(), li = lvInfo(), st = streakNow(), today = g.last === dayStr();
    var cards = [
      ['quiz', 'Quiz relámpago', '10 preguntas con 3 vidas: velas, indicadores, fractales, sesiones y riesgo.', g.best.quiz != null ? 'Tu mejor: ' + g.best.quiz + ' de 10' : 'Todavía no jugaste'],
      ['duelo', '¿Compra, venta o esperás?', 'Mirás un gráfico, decidís y se revela qué pasó. Se premia seguir el método, no tener suerte.', g.best.duelo != null ? 'Tu mejor: ' + sgn(g.best.duelo, 2) + ' R' : 'Todavía no jugaste'],
      ['fractal', 'Cazador de fractales', 'Tocá en el gráfico los techos y pisos que marca el indicador del video.', g.best.fractal != null ? 'Tu mejor: ' + g.best.fractal + ' aciertos' : 'Todavía no jugaste']
    ];
    return '<section class="xpcard"><div class="xptop"><div><span class="eyebrow">Nivel ' + li.lv + '</span><h1 style="margin:2px 0 0">' + esc(li.name) + '</h1></div>' +
      '<div class="xpn mono">' + li.xp + ' XP</div></div><div class="bar big"><i style="width:' + li.into + '%"></i></div>' +
      '<p class="muted mono" style="font-size:.8rem;margin:0">' + li.into + ' de 100 XP para el nivel ' + (li.lv + 1) + '</p></section>' +
      '<div class="mission ' + (today ? 'done' : '') + '"><span class="chip">' + (today ? '✓' : '○') + '</span><span><b>Misión de hoy:</b> ' + (today ? 'ya jugaste hoy. ¡Bien!' : 'jugá una partida para mantener tu racha.') + '</span><span class="mono rach">Racha: ' + st + (st === 1 ? ' día' : ' días') + '</span></div>' +
      '<h2>Elegí un juego</h2><div class="stack">' +
      cards.map(function (c) { return '<a class="tool gcard" href="#jugar-' + c[0] + '"><b>' + c[1] + '</b><span>' + c[2] + '</span><small class="mono">' + c[3] + '</small></a>'; }).join('') + '</div>' +
      '<h2>Insignias</h2><div class="badges">' + BADGES.map(function (b) {
        var has = !!g.badges[b.id];
        return '<div class="bd' + (has ? ' on' : '') + '"><span class="st">' + (has ? '★' : '☆') + '</span><b>' + esc(b.t) + '</b><small>' + esc(b.d) + '</small></div>';
      }).join('') + '</div>' +
      '<p class="disc">Los gráficos de los juegos son simulados. Sirven para entrenar el ojo y la disciplina, no para predecir mercados reales.</p>';
  }
  function gameTitle(arg) { return { quiz: 'Quiz relámpago', duelo: 'Compra, venta o esperar', fractal: 'Cazador de fractales' }[arg] || 'Jugar'; }
  function vJugar(arg) {
    if (G.cur !== arg) {
      G.cur = arg;
      if (arg === 'quiz') qStart(); else if (arg === 'duelo') dStart(); else if (arg === 'fractal') fStart();
    }
    if (arg === 'quiz') return vQuiz();
    if (arg === 'duelo') return vDuelo();
    if (arg === 'fractal') return vFractal();
    return '<p>Juego no encontrado.</p><a class="btn ghost" href="#juego">Volver</a>';
  }
  function mJugar(arg) {
    if (arg === 'duelo') { drawFn = drawDuelo; drawFn(); }
    else if (arg === 'fractal') { drawFn = drawFractal; drawFn(); }
  }
  ROUTES.juego = { t: 'Jugá y aprendé', tab: 'practicar', up: 'inicio', v: vJuego };
  ROUTES.jugar = { t: gameTitle, tab: 'practicar', up: 'juego', v: vJugar, m: mJugar };

  actions.jrestart = function () { G.cur = ''; render(); window.scrollTo(0, 0); };
  actions.jqans = function (t) {
    var Q = G.q; if (!Q || Q.picked != null) return;
    var it = Q.qs[Q.i], o = +t.dataset.o; Q.picked = o;
    if (o === it.a) { Q.ok++; Q.streak++; var gain = 10 + Math.min(5, Q.streak - 1) * 2; Q.xp += gain; award(gain); }
    else { Q.lives--; Q.streak = 0; }
    render();
  };
  actions.jqnext = function () {
    var Q = G.q; if (!Q) return;
    Q.i++; Q.picked = null;
    if (Q.lives <= 0 || Q.i >= Q.qs.length) {
      Q.over = true;
      if (Q.ok === Q.qs.length) gs().perfectQuiz = true;
      finished('quiz', Q.ok);
    }
    render(); window.scrollTo(0, 0);
  };
  actions.jdpick = function (t) {
    var d = G.d; if (!d || d.pick != null) return;
    var side = t.dataset.s, ok;
    d.pick = side; d.out = E.duelResolve(d.round, side); ok = E.duelProcessOk(d.round, side);
    var xp = ok ? 10 : 2, g = gs();
    if (ok) { d.okN++; g.method++; if (side === 'wait') g.waits++; }
    d.total += d.out.r; d.xp += xp; award(xp);
    render();
  };
  actions.jdnext = function () {
    var d = G.d; if (!d) return;
    d.i++;
    if (d.i >= d.n) { d.over = true; finished('duelo', Math.round(d.total * 100) / 100); }
    else { d.round = E.duelRound(d.seed + d.i * 17); d.pick = null; d.out = null; }
    render(); window.scrollTo(0, 0);
  };
  actions.jfmode = function (t) { if (G.f && !G.f.checked) { G.f.mode = t.dataset.m; render(); } };
  actions.jfcheck = function () { if (G.f && !G.f.checked) { fCheck(); render(); } };
  document.addEventListener('click', function (e) {
    var cv = e.target;
    if (!cv || cv.id !== 'frcv' || !G.f || G.f.checked) return;
    var rect = cv.getBoundingClientRect(), n = G.f.round.candles.length, i = Math.floor((e.clientX - rect.left) / (rect.width / n));
    if (i < 2 || i >= n - 2) return;
    var key = fKey(i, G.f.mode);
    if (G.f.marks[key]) delete G.f.marks[key]; else G.f.marks[key] = true;
    drawFractal();
    var el = $('#frcount'); if (el) el.textContent = 'Marcas: ' + Object.keys(G.f.marks).length;
  });

  /* ---------- Curso interactivo: Trading en práctica ---------- */
  var CURSO = [
    { id: 'm1', t: 'Leer una vela', mins: 8, ex: 'candle',
      intro: ['Cada vela resume un período con **cuatro precios**: apertura, máximo, mínimo y cierre.',
        'El **cuerpo** va de la apertura al cierre. Las **mechas** muestran hasta dónde llegó el precio y volvió.',
        'Si cierra por encima de donde abrió, es **alcista**. Si cierra por debajo, es **bajista**. Una mecha larga indica rechazo: el precio fue hasta ahí y no se quedó.'],
      exTitle: 'Armá velas con los controles', exIntro: 'Mové los controles hasta cumplir los tres desafíos. Fijate cómo cambian el cuerpo y las mechas.',
      quiz: [
        { q: 'Una vela con mecha inferior larga y cuerpo chico arriba indica…', o: ['Que los compradores rechazaron los precios bajos', 'Que el precio no se movió', 'Que va a bajar seguro', 'Que hay un error de datos'], a: 0, why: 'El precio cayó, pero fue empujado de vuelta hacia arriba. Es rechazo de precios bajos, no una garantía de suba.' },
        { q: '¿Cuándo una vela es alcista?', o: ['Cuando el cierre está por encima de la apertura', 'Cuando tiene mecha arriba', 'Cuando el máximo es el más alto del día', 'Cuando es verde y chica'], a: 0, why: 'Solo cuenta cómo cerró respecto de dónde abrió.' },
        { q: 'Una doji (apertura y cierre casi iguales) suele mostrar…', o: ['Indecisión entre compradores y vendedores', 'Una suba fuerte', 'Una baja fuerte', 'Que el mercado cerró'], a: 0, why: 'Ni unos ni otros ganaron el período. Importa más el contexto donde aparece.' }
      ] },
    { id: 'm2', t: 'Cuánto arriesgar', mins: 8, ex: 'size',
      intro: ['Lo primero en trading no es cuánto ganar, es **cuánto estás dispuesto a perder** en cada operación.',
        'Regla simple: arriesgá **1% del capital o menos**. El tamaño sale de una fórmula: **unidades = (capital × riesgo%) ÷ distancia al stop**.',
        'Ejemplo: capital 10.000, riesgo 1% = 100. Stop a 20 de distancia → 100 ÷ 20 = **5 unidades**. Si te saca el stop, perdés 100, ni más ni menos.'],
      exTitle: 'Calculá el tamaño de la posición', exIntro: 'Acertá 3 cálculos. Podés usar la calculadora del teléfono.',
      quiz: [
        { q: 'Si el stop está al doble de distancia y querés arriesgar lo mismo, ¿qué hacés?', o: ['Compro la mitad de unidades', 'Compro el doble', 'Compro lo mismo', 'Muevo el stop más cerca sin pensar'], a: 0, why: 'La pérdida es unidades × distancia. Si la distancia se duplica, las unidades bajan a la mitad.' },
        { q: '¿Cuándo se define el stop?', o: ['Antes de entrar', 'Cuando la operación va mal', 'Al día siguiente', 'No hace falta'], a: 0, why: 'Si lo definís después, decide la emoción y no el plan.' },
        { q: 'Con 10 pérdidas seguidas arriesgando 1% cada una, perdés aproximadamente…', o: ['10% del capital', '50% del capital', '1% del capital', 'Todo el capital'], a: 0, why: 'Cerca de 10% (algo menos, porque cada pérdida es sobre un capital que ya bajó). Con 10% por operación, estarías casi sin capital.' }
      ] },
    { id: 'm3', t: 'Tendencia y medias móviles', mins: 10, ex: 'trend',
      intro: ['Una **EMA** es un promedio del precio que le da más peso a lo reciente. La EMA 20 sigue más de cerca; la EMA 50 es más lenta.',
        '**Tendencia alcista:** la EMA 20 está sobre la EMA 50 y las dos suben. **Bajista:** la 20 está bajo la 50 y las dos bajan.',
        'Si están pegadas, planas o se cruzan seguido, **no hay tendencia clara** y lo más inteligente suele ser esperar.'],
      exTitle: 'Clasificá 5 gráficos', exIntro: 'Línea azul: EMA 20. Línea naranja: EMA 50. Elegí la opción correcta en cada gráfico. Necesitás 4 de 5.',
      quiz: [
        { q: 'EMA 20 y EMA 50 pegadas y casi planas. ¿Qué lectura es mejor?', o: ['Sin tendencia clara: esperar', 'Comprar fuerte', 'Vender fuerte', 'Cambiar de activo en el acto'], a: 0, why: 'Sin dirección, las señales de tendencia fallan con frecuencia.' },
        { q: 'EMA 20 bajo la EMA 50 y las dos bajando indica…', o: ['Tendencia bajista', 'Tendencia alcista', 'Rango lateral', 'Que hay que comprar'], a: 0, why: 'Es la lectura bajista de este método.' },
        { q: 'La EMA, comparada con una media simple, reacciona…', o: ['Más rápido a los cambios recientes', 'Más lento', 'Igual', 'Solo cuando hay volumen'], a: 0, why: 'Pondera más los últimos precios, por eso es más sensible.' }
      ] },
    { id: 'm4', t: 'Ganar acertando poco', mins: 8, ex: 'expect',
      intro: ['**R** es lo que arriesgás en una operación. Si el stop está a 1 R y el objetivo a 2 R, ganás 2 R o perdés 1 R.',
        'La **expectativa** es lo que esperás ganar en promedio por operación: **% de aciertos × ganancia en R − % de errores × 1**.',
        'Acertar mucho no alcanza: importa también cuánto ganás cuando acertás y cuánto perdés cuando errás.'],
      exTitle: 'Mové los controles y mirá la expectativa', exIntro: 'Resolvé los dos desafíos para ver que el porcentaje de aciertos, solo, no dice nada.',
      quiz: [
        { q: '40% de aciertos, ganás 2 R y perdés 1 R. ¿Cuál es la expectativa?', o: ['+0,2 R por operación', '−0,2 R por operación', '0 R', '+1 R'], a: 0, why: '0,4 × 2 − 0,6 × 1 = 0,8 − 0,6 = +0,2 R.' },
        { q: '70% de aciertos pero ganás 0,3 R y perdés 1 R. ¿Conviene?', o: ['No: la expectativa es negativa', 'Sí, 70% es mucho', 'Es exactamente cero', 'Depende del activo'], a: 0, why: '0,7 × 0,3 − 0,3 × 1 = 0,21 − 0,3 = −0,09 R por operación.' },
        { q: '¿Por qué 20 operaciones no alcanzan para juzgar un método?', o: ['La suerte pesa demasiado con pocos datos', 'Porque el mercado cierra', 'Porque los indicadores fallan', 'Sí alcanzan'], a: 0, why: 'Con pocas operaciones una buena o mala racha es puro azar. Se miden cientos.' }
      ] },
    { id: 'm5', t: 'Armá tu plan', mins: 10, ex: 'plan',
      intro: ['Un plan es un conjunto de **reglas escritas antes** de operar: qué, cuándo, cuánto y dónde salir.',
        'Un buen plan es simple y medible. Sin plan, cada decisión la toma la emoción del momento.',
        'Antes de cambiar una regla, esperá a tener muchas operaciones medidas. No la cambies en medio de una mala racha.'],
      exTitle: 'Armá tu plan con opciones', exIntro: 'Elegí cada opción. El plan te avisa si hay algo riesgoso.',
      quiz: [
        { q: 'El CEDEAR GLD solo opera en horario de bolsa. ¿Qué estrategia encaja mejor?', o: ['Gráfico diario (swing)', 'Velas de 4 horas todo el día', 'Scalping de madrugada', 'Cualquiera'], a: 0, why: 'Fuera del horario no hay operaciones, y entre un día y otro hay saltos. El diario es lo más compatible.' },
        { q: '¿Para qué sirve el diario de operaciones?', o: ['Para medir resultados y detectar errores repetidos', 'Para recordar el precio', 'Para impresionar', 'No sirve'], a: 0, why: 'Sin registro no se puede medir ni corregir nada.' },
        { q: 'Tu método pierde 3 veces seguidas. ¿Qué hacés?', o: ['Sigo el plan hasta tener suficientes datos', 'Cambio todo de inmediato', 'Duplico el riesgo para recuperar', 'Lo abandono'], a: 0, why: 'Tres pérdidas seguidas son normales. Decidir con tan pocos datos es seguir al ruido.' }
      ] }
  ];
  var CM = { candle: { o: 40, h: 75, l: 20, c: 65, flags: {} }, size: null, trend: null, exp: { w: 50, rr: 1, flags: {} }, plan: {}, quiz: {} };
  function cs() {
    var c = S.course;
    if (!c || typeof c !== 'object') c = S.course = {};
    c.ex = c.ex || {}; c.quiz = c.quiz || {}; c.done = c.done || {}; c.name = c.name || ''; c.plan = c.plan || {};
    return c;
  }
  function modById(id) { return CURSO.filter(function (m) { return m.id === id; })[0]; }
  function courseDone() { var c = cs(); return CURSO.every(function (m) { return c.done[m.id]; }); }
  function checkModule(id) {
    var c = cs();
    if (c.done[id]) return;
    if (c.ex[id] && (c.quiz[id] || 0) >= 2) {
      c.done[id] = dayStr();
      award(30); save();
    }
  }

  /* --- ejercicio 1: constructor de velas --- */
  function cdesc(k) {
    var hi = Math.max(k.h, k.o, k.c), lo = Math.min(k.l, k.o, k.c), rng = Math.max(1, hi - lo), body = Math.abs(k.c - k.o);
    var up = hi - Math.max(k.o, k.c), dn = Math.min(k.o, k.c) - lo;
    var dir = body / rng < 0.1 ? 'doji (indecisión)' : (k.c > k.o ? 'alcista' : 'bajista');
    var cuerpo = body / rng > 0.6 ? 'cuerpo grande' : (body / rng > 0.25 ? 'cuerpo mediano' : 'cuerpo chico');
    return { hi: hi, lo: lo, rng: rng, body: body, up: up, dn: dn, dir: dir,
      txt: 'Vela ' + dir + ', ' + cuerpo + '. Mecha superior ' + (up / rng >= 0.4 ? 'larga' : (up / rng >= 0.1 ? 'corta' : 'casi nula')) + ', inferior ' + (dn / rng >= 0.4 ? 'larga' : (dn / rng >= 0.1 ? 'corta' : 'casi nula')) + '.' };
  }
  var CANDLE_CH = [
    ['Una vela alcista con mecha inferior larga y cuerpo chico (martillo).', function (k, d) { return k.c > k.o && d.dn / d.rng >= 0.4 && d.body / d.rng <= 0.4 && d.rng >= 20; }],
    ['Una vela bajista con cuerpo grande y mechas casi nulas.', function (k, d) { return k.c < k.o && d.body / d.rng >= 0.8 && d.rng >= 20; }],
    ['Una doji: apertura y cierre casi iguales, con mechas visibles.', function (k, d) { return d.body / d.rng <= 0.1 && d.rng >= 20; }]
  ];
  function candleUpdate() {
    var k = CM.candle, d = cdesc(k), fl = CM.candle.flags, c = cs();
    CANDLE_CH.forEach(function (ch, i) { if (ch[1](k, d)) fl[i] = true; });
    if (CANDLE_CH.every(function (ch, i) { return fl[i]; }) && !c.ex.m1) { c.ex.m1 = true; save(); checkModule('m1'); render(); return; }
    var t = $('#cdesc'); if (t) t.textContent = d.txt;
    $$('#cchal li').forEach(function (li, i) { li.classList.toggle('ok', !!fl[i]); li.querySelector('.ck').textContent = fl[i] ? '✓' : '○'; });
    var st = $('#cstat'); if (st) st.hidden = !c.ex.m1;
    drawBuilder();
  }
  function drawBuilder() {
    var cv = $('#ccv'); if (!cv) return;
    var g = setupCanvas(cv, 240); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h, k = CM.candle, d = cdesc(k), up = css('--up'), dn = css('--down'), ln = css('--line'), mut = css('--muted'), ink = css('--ink');
    function Y(v) { return 14 + (100 - v) / 100 * (h - 28); }
    ctx.strokeStyle = ln; ctx.lineWidth = 1;
    for (var i = 0; i <= 4; i++) { var y = 14 + (h - 28) * i / 4; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    var x = w * 0.36, col = k.c >= k.o ? up : dn;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, Y(d.hi)); ctx.lineTo(x, Y(d.lo)); ctx.stroke();
    ctx.fillRect(x - 24, Y(Math.max(k.o, k.c)), 48, Math.max(2, Y(Math.min(k.o, k.c)) - Y(Math.max(k.o, k.c))));
    ctx.font = '12px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    var items = [['máximo', d.hi], ['cierre', k.c], ['apertura', k.o], ['mínimo', d.lo]], lastY = -99;
    items.sort(function (a, b) { return Y(a[1]) - Y(b[1]); }).forEach(function (it) {
      var yy = Y(it[1]); if (yy - lastY < 15) yy = lastY + 15; lastY = yy;
      ctx.strokeStyle = mut; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 28, Y(it[1])); ctx.lineTo(w * 0.62, yy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = ink; ctx.fillText(it[0] + ' ' + Math.round(it[1]), w * 0.63, yy);
    });
  }
  function vCandle() {
    var k = CM.candle, c = cs();
    function sl(key, label) { return '<div class="fld"><label for="cs_' + key + '">' + label + ': <b id="cv_' + key + '">' + k[key] + '</b></label><input id="cs_' + key + '" type="range" min="0" max="100" step="1" value="' + k[key] + '" data-cs="candle" data-k="' + key + '"></div>'; }
    return '<canvas class="cv" id="ccv" role="img" aria-label="Vela que se arma con los controles"></canvas>' +
      '<p class="muted" id="cdesc" style="margin:8px 0">' + esc(cdesc(k).txt) + '</p>' +
      '<div class="grid2">' + sl('o', 'Apertura') + sl('c', 'Cierre') + sl('h', 'Máximo') + sl('l', 'Mínimo') + '</div>' +
      '<p class="muted" style="font-size:.82rem;margin:2px 0 8px">El máximo y el mínimo se ajustan solos si quedan dentro del cuerpo.</p>' +
      '<ul class="chal" id="cchal">' + CANDLE_CH.map(function (ch, i) { return '<li class="' + (CM.candle.flags[i] || c.ex.m1 ? 'ok' : '') + '"><span class="ck">' + (CM.candle.flags[i] || c.ex.m1 ? '✓' : '○') + '</span> ' + esc(ch[0]) + '</li>'; }).join('') + '</ul>';
  }

  /* --- ejercicio 2: tamaño de la posición --- */
  function sizeNew() {
    var caps = [4000, 5000, 8000, 10000, 20000], risks = [0.5, 1, 2], dists = [5, 8, 10, 20, 25, 40];
    var cap = caps[Math.floor(Math.random() * caps.length)], risk = risks[Math.floor(Math.random() * risks.length)], dist = dists[Math.floor(Math.random() * dists.length)];
    CM.size = { cap: cap, risk: risk, dist: dist, ans: cap * risk / 100 / dist, ok: CM.size ? CM.size.ok : 0, msg: '', done: false };
  }
  function vSize() {
    if (!CM.size) sizeNew();
    var s = CM.size, c = cs();
    return '<div class="card"><p style="margin:0 0 6px">Capital <b>$' + nf(s.cap, 0) + '</b>. Arriesgás <b>' + nf(s.risk, 1) + '%</b>. El stop está a <b>' + nf(s.dist, 0) + '</b> de distancia del precio de entrada.</p>' +
      '<p class="muted" style="margin:0">¿Cuántas unidades comprás? (aciertos: ' + Math.min(3, s.ok) + ' de 3)</p></div>' +
      (s.msg ? '<div class="callout" role="status">' + s.msg + '</div>' : '') +
      (s.done ? '<button class="btn" data-a="csnew">Otro cálculo</button>' :
        '<div class="fld" style="margin-top:10px"><label for="cs_ans">Tu respuesta (unidades)</label><input id="cs_ans" type="number" inputmode="decimal" step="any"></div><button class="btn" data-a="cssend">Comprobar</button>') +
      (c.ex.m2 ? '<p class="ok-note" style="margin-top:10px">Ejercicio completo.</p>' : '');
  }

  /* --- ejercicio 3: clasificar tendencias --- */
  function trendSeeds() {
    var out = [], want = ['up', 'down', 'flat', 'up', 'down'], s = Math.floor(Math.random() * 5e5) + 1, tries = 0;
    for (var i = 0; i < want.length; i++) {
      for (; tries < 4000; s++, tries++) {
        var r = E.duelRound(s), a = Math.abs(r.gapAtr);
        if (r.trend === want[i] && ((want[i] !== 'flat' && a > 0.8) || (want[i] === 'flat' && a < 0.15))) { out.push(s++); break; }
      }
    }
    return shuffled(out);
  }
  function trendNew() { CM.trend = { seeds: trendSeeds(), i: 0, ok: 0, pick: null, over: false }; }
  var TR_TXT = { up: 'alcista', down: 'bajista', flat: 'sin tendencia clara' };
  function vTrend() {
    if (!CM.trend) trendNew();
    var t = CM.trend, c = cs(), n = t.seeds.length;
    if (t.over) {
      var ok = t.ok >= 4;
      return '<div class="card"><h2 style="margin:0">' + t.ok + ' de ' + n + '</h2><p class="muted" style="margin:6px 0 0">' + (ok ? 'Aprobado. Ya leés tendencias con EMAs.' : 'Necesitás 4. Repasá la regla y probá de nuevo.') + '</p></div>' +
        '<button class="btn' + (ok ? ' ghost' : '') + '" data-a="ctretry" style="margin-top:10px">' + (ok ? 'Practicar otra vez' : 'Reintentar') + '</button>';
    }
    var r = E.duelRound(t.seeds[t.i]);
    return '<div class="gbar"><span class="mono">Gráfico ' + (t.i + 1) + ' de ' + n + '</span><span class="mono">Aciertos ' + t.ok + '</span></div>' +
      '<p class="muted" style="font-size:.85rem;margin:0 0 8px"><span class="lg a">▬</span> EMA 20 &nbsp; <span class="lg w">▬</span> EMA 50</p>' +
      '<canvas class="cv" id="ctcv" role="img" aria-label="Gráfico con EMA 20 y EMA 50"></canvas>' +
      (t.pick == null
        ? '<div class="stack" style="margin-top:10px"><button class="btn buy" data-a="ctpick" data-s="up">Tendencia alcista</button><button class="btn sell" data-a="ctpick" data-s="down">Tendencia bajista</button><button class="btn ghost" data-a="ctpick" data-s="flat">Sin tendencia clara</button></div>'
        : '<div class="callout" role="status" style="margin-top:10px">' + (t.pick === r.trend ? '<b>Correcto.</b> ' : '<b>No era esa.</b> ') + 'Era <b>' + TR_TXT[r.trend] + '</b>. ' +
          (r.trend === 'flat' ? 'Las dos EMAs están pegadas o sin rumbo.' : 'La EMA 20 está ' + (r.trend === 'up' ? 'sobre' : 'bajo') + ' la EMA 50 y las dos ' + (r.trend === 'up' ? 'suben' : 'bajan') + '.') + '</div>' +
          '<button class="btn" data-a="ctnext">' + (t.i === n - 1 ? 'Ver resultado' : 'Siguiente') + '</button>');
  }
  function drawTrend() {
    var cv = $('#ctcv'), t = CM.trend; if (!cv || !t || t.over) return;
    var r = E.duelRound(t.seeds[t.i]);
    drawCandles(cv, r.shown.slice(25), { h: 240, slots: 45, ema: r.e20.slice(25), ema2: r.e50.slice(25) });
  }

  /* --- ejercicio 4: expectativa --- */
  function expVal() { var e = CM.exp, w = e.w / 100; return w * e.rr - (1 - w); }
  var EXP_CH = [
    ['Encontrá una combinación con 40% de aciertos o menos y expectativa positiva (más de +0,1 R).', function (e, x) { return e.w <= 40 && x > 0.1; }],
    ['Encontrá una con 60% de aciertos o más y expectativa negativa.', function (e, x) { return e.w >= 60 && x < 0; }]
  ];
  function expUpdate() {
    var e = CM.exp, x = expVal(), c = cs();
    EXP_CH.forEach(function (ch, i) { if (ch[1](e, x)) e.flags[i] = true; });
    if (EXP_CH.every(function (ch, i) { return e.flags[i]; }) && !c.ex.m4) { c.ex.m4 = true; save(); checkModule('m4'); render(); return; }
    var el = $('#cexp');
    if (el) {
      el.className = 'bigexp ' + (x > 0.005 ? 'up' : (x < -0.005 ? 'down' : ''));
      el.textContent = sgn(x, 2) + ' R por operación';
    }
    var sw = $('#cexpsum'); if (sw) sw.textContent = 'En 100 operaciones esperás ' + sgn(x * 100, 0) + ' R en total (si el método se mantiene).';
    $$('#cexpch li').forEach(function (li, i) { li.classList.toggle('ok', !!e.flags[i]); li.querySelector('.ck').textContent = e.flags[i] ? '✓' : '○'; });
  }
  function vExpect() {
    var e = CM.exp, x = expVal(), c = cs();
    return '<div class="card" style="text-align:center"><div class="bigexp ' + (x > 0.005 ? 'up' : (x < -0.005 ? 'down' : '')) + '" id="cexp">' + sgn(x, 2) + ' R por operación</div>' +
      '<p class="muted mono" id="cexpsum" style="font-size:.85rem;margin:6px 0 0">En 100 operaciones esperás ' + sgn(x * 100, 0) + ' R en total (si el método se mantiene).</p></div>' +
      '<div class="fld" style="margin-top:10px"><label for="cs_w">Porcentaje de aciertos: <b id="cv_w">' + e.w + '%</b></label><input id="cs_w" type="range" min="5" max="95" step="5" value="' + e.w + '" data-cs="exp" data-k="w"></div>' +
      '<div class="fld"><label for="cs_rr">Ganancia cuando acertás (en R; perdés 1 R cuando errás): <b id="cv_rr">' + nf(e.rr, 1) + '</b></label><input id="cs_rr" type="range" min="0.2" max="4" step="0.1" value="' + e.rr + '" data-cs="exp" data-k="rr"></div>' +
      '<ul class="chal" id="cexpch">' + EXP_CH.map(function (ch, i) { return '<li class="' + (e.flags[i] || c.ex.m4 ? 'ok' : '') + '"><span class="ck">' + (e.flags[i] || c.ex.m4 ? '✓' : '○') + '</span> ' + esc(ch[0]) + '</li>'; }).join('') + '</ul>';
  }

  /* --- ejercicio 5: plan --- */
  var PLAN_OPTS = {
    inst: ['Instrumento', [['oro', 'Oro (futuros o spot)'], ['gld', 'CEDEAR GLD (IOL)'], ['nasdaq', 'Nasdaq 100']]],
    tf: ['Temporalidad', [['1d', 'Diario (1D)'], ['4h', '4 horas (4H)'], ['1h', '1 hora (1H)']]],
    entry: ['Entrada', [['pull', 'Retroceso a la EMA, a favor de la tendencia'], ['break', 'Ruptura de máximos'], ['cross', 'Cruce de EMAs']]],
    risk: ['Riesgo por operación', [['0.5', '0,5%'], ['1', '1%'], ['2', '2%'], ['5', '5%']]],
    stop: ['Stop', [['atr', '1,5 × ATR'], ['swing', 'Bajo el último mínimo'], ['none', 'Sin stop']]]
  };
  function planCheck(p) {
    var msgs = [], bad = false, full = Object.keys(PLAN_OPTS).every(function (k) { return p[k]; });
    if (p.stop === 'none') { msgs.push(['down', 'Sin stop no hay plan: una sola mala operación puede arruinarte. Elegí uno.']); bad = true; }
    if (p.risk === '5') { msgs.push(['down', 'Arriesgar 5% por operación es demasiado: pocas pérdidas seguidas te dejan sin capital.']); bad = true; }
    if (p.risk === '2') msgs.push(['warn', '2% es el máximo razonable para empezar. Con 1% o menos dormís mejor.']);
    if (p.inst === 'gld' && (p.tf === '4h' || p.tf === '1h')) msgs.push(['warn', 'El CEDEAR GLD solo opera en horario de bolsa. El gráfico diario encaja mejor.']);
    if (p.entry === 'cross') msgs.push(['warn', 'El cruce de EMAs llega tarde y falla seguido en lateral. Probalo en el Backtester antes.']);
    if (full && !bad) msgs.push(['up', 'Plan consistente. Ahora hay que medirlo: pasalo por el Backtester o el Simulador.']);
    return { msgs: msgs, bad: bad, full: full, ok: full && !bad };
  }
  function planSummary() {
    var p = cs().plan, r = planCheck(p);
    function lab(k) { var o = PLAN_OPTS[k][1].filter(function (x) { return x[0] === p[k]; })[0]; return o ? o[1] : '—'; }
    return '<div class="card"><span class="eyebrow">Mi plan</span><dl class="plan">' + Object.keys(PLAN_OPTS).map(function (k) { return '<div><dt>' + PLAN_OPTS[k][0] + '</dt><dd>' + esc(lab(k)) + '</dd></div>'; }).join('') + '</dl></div>' +
      r.msgs.map(function (m) { return '<div class="callout ' + (m[0] === 'down' ? 'warn' : '') + '" role="status">' + esc(m[1]) + '</div>'; }).join('');
  }
  function vPlan2() {
    var p = cs().plan;
    return Object.keys(PLAN_OPTS).map(function (k) {
      return '<div class="fld"><label for="cp_' + k + '">' + PLAN_OPTS[k][0] + '</label><select id="cp_' + k + '" data-cs="plan" data-k="' + k + '"><option value="">Elegí…</option>' +
        PLAN_OPTS[k][1].map(function (o) { return '<option value="' + o[0] + '"' + (p[k] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></div>';
    }).join('') + '<div id="cplansum">' + planSummary() + '</div>';
  }
  function planUpdate() {
    var c = cs(), r = planCheck(c.plan);
    var el = $('#cplansum'); if (el) el.innerHTML = planSummary();
    if (r.ok && !c.ex.m5) { c.ex.m5 = true; save(); checkModule('m5'); render(); }
    else save();
  }

  /* --- vistas del curso --- */
  function vCurso() {
    var c = cs(), nDone = CURSO.filter(function (m) { return c.done[m.id]; }).length, pct = Math.round(nDone / CURSO.length * 100);
    var next = CURSO.filter(function (m) { return !c.done[m.id]; })[0];
    return '<section class="intro"><span class="eyebrow">Curso interactivo</span><h1>Trading en práctica</h1>' +
      '<p class="muted">' + CURSO.length + ' módulos cortos. En cada uno aprendés una idea, la probás con un ejercicio interactivo y la comprobás con 3 preguntas.</p>' +
      '<div class="bar big"><i style="width:' + pct + '%"></i></div><p class="muted mono" style="font-size:.82rem">' + nDone + ' de ' + CURSO.length + ' módulos · ' + pct + '%</p>' +
      (next ? '<a class="btn" href="#modulo-' + next.id + '">' + (nDone ? 'Continuar: ' : 'Empezar: ') + esc(next.t) + '</a>' : '') + '</section>' +
      '<h2>Módulos</h2>' + CURSO.map(function (m, i) {
        var d = !!c.done[m.id], st = c.ex[m.id] ? (d ? '' : 'falta el quiz') : '';
        return '<a class="les' + (d ? ' done' : '') + '" href="#modulo-' + m.id + '" style="--c:var(--lv' + (i < 2 ? 1 : (i < 4 ? 2 : 3)) + ')"><span class="n">' + (d ? '✓' : (i + 1)) + '</span><span class="t">' + esc(m.t) + '<small>' + m.mins + ' min · ejercicio interactivo</small></span><span class="s">' + st + '</span></a>';
      }).join('') + vCert() +
      '<p class="disc">Curso educativo. No es recomendación de inversión ni te habilita para operar con dinero real. Operar implica riesgo de perder capital.</p>';
  }
  function vCert() {
    var c = cs();
    if (!courseDone()) return '<div class="note"><span class="lbl">Certificado</span><p style="margin:0">Completá los ' + CURSO.length + ' módulos para obtener tu certificado de finalización.</p></div>';
    var last = CURSO.map(function (m) { return c.done[m.id]; }).sort().pop();
    return '<h2>Tu certificado</h2><div class="fld noprint"><label for="cert_name">Tu nombre</label><input id="cert_name" type="text" maxlength="60" value="' + esc(c.name) + '" data-cs="name" autocomplete="name"></div>' +
      '<div class="cert"><span class="eyebrow">Certificado de finalización</span><h2 id="cert_who">' + esc(c.name || 'Tu nombre') + '</h2>' +
      '<p>completó el curso interactivo <b>Trading en práctica</b> (' + CURSO.length + ' módulos con ejercicios y evaluación) de la app Trading Paso a Paso.</p><p class="mono" style="font-size:.82rem">Fecha: ' + esc(last) + '</p>' +
      '<p class="muted" style="font-size:.78rem;margin:0">Constancia educativa de autoevaluación.</p></div>' +
      '<button class="btn ghost noprint" data-a="cprint" style="margin-top:10px">Imprimir o guardar como PDF</button>';
  }
  function cquizHtml(m) {
    var c = cs(), ans = 0, okn = 0;
    var qs = m.quiz.map(function (q, i) {
      var key = m.id + ':' + i, pick = CM.quiz[key];
      if (pick != null) { ans++; if (pick === q.a) okn++; }
      return '<div class="q"><div class="qt">' + esc(q.q) + '</div>' + stableOptions(q).map(function (o) {
        var cl = '';
        if (pick != null) { if (o.i === q.a) cl = ' ok'; else if (o.i === pick) cl = ' bad'; }
        return '<button class="opt' + cl + '" data-a="cqans" data-m="' + m.id + '" data-q="' + i + '" data-o="' + o.i + '"' + (pick != null ? ' disabled' : '') + '>' + esc(o.t) + '</button>';
      }).join('') + (pick != null ? '<p class="why">' + esc(q.why) + '</p>' : '') + '</div>';
    }).join('');
    var res = ans === m.quiz.length ? '<p class="' + (okn >= 2 ? 'ok-note' : 'down') + '">' + (okn >= 2 ? 'Aprobaste con ' + okn + ' de ' + m.quiz.length + '.' : 'Sacaste ' + okn + ' de ' + m.quiz.length + '. Necesitás 2. Repasá y reintentá.') + '</p>' +
      (okn < 2 ? '<button class="btn ghost" data-a="cqretry" data-m="' + m.id + '">Reintentar el quiz</button>' : '') : '';
    return qs + res;
  }
  function vModulo(id) {
    var m = modById(id); if (!m) return '<p>Módulo no encontrado.</p><a class="btn ghost" href="#curso">Volver al curso</a>';
    var c = cs(), exHtml = { candle: vCandle, size: vSize, trend: vTrend, expect: vExpect, plan: vPlan2, rsi: vRsi, fractal: vFx, clock: vClock, mtf: vMtf }[m.ex](), idx = CURSO.indexOf(m), nxt = CURSO[idx + 1];
    return '<span class="eyebrow">Módulo ' + (idx + 1) + ' de ' + CURSO.length + ' · ' + m.mins + ' min</span>' +
      '<h2 style="margin-top:4px">1 · Aprendé</h2><div class="card">' + m.intro.map(function (p) { return '<p style="margin:0 0 8px">' + rich(p) + '</p>'; }).join('') + '</div>' +
      '<h2>2 · Probá: ' + esc(m.exTitle) + '</h2><p class="muted" style="margin-top:0">' + esc(m.exIntro) + '</p>' + exHtml +
      '<h2>3 · Comprobá</h2>' + (c.ex[m.id] ? cquizHtml(m) : '<p class="muted">Primero completá el ejercicio de arriba para desbloquear las preguntas.</p>') +
      (c.done[m.id] ? '<div class="callout" role="status"><b>Módulo completo.</b> ' + (nxt ? '' : '¡Terminaste el curso!') + '</div>' + (nxt ? '<a class="btn" href="#modulo-' + nxt.id + '">Siguiente módulo: ' + esc(nxt.t) + '</a>' : '<a class="btn" href="#curso">Ver mi certificado</a>') : '') +
      '<a class="btn ghost" href="#curso" style="margin-top:10px">Volver al curso</a>';
  }
  function mModulo(id) {
    var m = modById(id); if (!m) return;
    if (m.ex === 'candle') { drawFn = drawBuilder; candleUpdate(); }
    else if (m.ex === 'trend') { drawFn = drawTrend; drawFn(); }
    else if (m.ex === 'expect') expUpdate();
    else if (m.ex === 'rsi') { drawFn = drawRsi; drawFn(); }
    else if (m.ex === 'fractal') { drawFn = drawFractal; drawFn(); }
    else if (m.ex === 'clock') clkUpdate();
  }
  ROUTES.curso = { t: 'Curso: Trading en práctica', tab: 'aprender', up: 'inicio', v: vCurso };
  ROUTES.modulo = { t: function (a) { var m = modById(a); return m ? m.t : 'Módulo'; }, tab: 'aprender', up: 'curso', v: vModulo, m: mModulo };

  actions.cprint = function () { try { window.print(); } catch (e) { /* sin impresión */ } };
  actions.csnew = function () { sizeNew(); render(); };
  actions.cssend = function () {
    var s = CM.size, v = parseFloat(String($('#cs_ans').value).replace(',', '.'));
    if (!isFinite(v)) { s.msg = 'Escribí un número.'; render(); return; }
    var good = Math.abs(v - s.ans) <= Math.max(0.01, s.ans * 0.02);
    if (good) { s.ok++; s.msg = '<b>Correcto.</b> ' + nf(s.cap, 0) + ' × ' + nf(s.risk, 1) + '% = $' + nf(s.cap * s.risk / 100, 2) + ' de riesgo; ÷ ' + nf(s.dist, 0) + ' = ' + nf(s.ans, 2) + ' unidades.'; s.done = true; }
    else s.msg = 'No es ' + nf(v, 2) + '. Probá: riesgo en dinero = capital × riesgo% ÷ 100; unidades = riesgo en dinero ÷ distancia al stop.';
    var c = cs();
    if (s.ok >= 3 && !c.ex.m2) { c.ex.m2 = true; save(); checkModule('m2'); }
    render();
  };
  actions.ctpick = function (t) {
    var tr = CM.trend; if (!tr || tr.pick != null) return;
    tr.pick = t.dataset.s;
    if (tr.pick === E.duelRound(tr.seeds[tr.i]).trend) tr.ok++;
    render();
  };
  actions.ctnext = function () {
    var tr = CM.trend; if (!tr) return;
    tr.i++; tr.pick = null;
    if (tr.i >= tr.seeds.length) {
      tr.over = true;
      var c = cs();
      if (tr.ok >= 4 && !c.ex.m3) { c.ex.m3 = true; save(); checkModule('m3'); }
    }
    render();
  };
  actions.ctretry = function () { trendNew(); render(); };
  actions.cqans = function (t) {
    var m = modById(t.dataset.m), qi = +t.dataset.q, key = m.id + ':' + qi;
    if (CM.quiz[key] != null) return;
    CM.quiz[key] = +t.dataset.o;
    var okn = 0, ans = 0, c = cs();
    m.quiz.forEach(function (q, i) { var p = CM.quiz[m.id + ':' + i]; if (p != null) { ans++; if (p === q.a) okn++; } });
    if (ans === m.quiz.length && okn > (c.quiz[m.id] || 0)) { c.quiz[m.id] = okn; save(); checkModule(m.id); }
    render();
  };
  actions.cqretry = function (t) { var m = modById(t.dataset.m); m.quiz.forEach(function (q, i) { delete CM.quiz[m.id + ':' + i]; }); render(); };
  document.addEventListener('input', function (e) {
    var t = e.target, k = t.dataset && t.dataset.cs;
    if (!k) return;
    if (k === 'candle') { CM.candle[t.dataset.k] = +t.value; var o = $('#cv_' + t.dataset.k); if (o) o.textContent = t.value; candleUpdate(); }
    else if (k === 'exp') { CM.exp[t.dataset.k] = +t.value; var o2 = $('#cv_' + t.dataset.k); if (o2) o2.textContent = t.dataset.k === 'w' ? t.value + '%' : nf(+t.value, 1); expUpdate(); }
    else if (k === 'name') { cs().name = t.value.slice(0, 60); save(); var w = $('#cert_who'); if (w) w.textContent = t.value || 'Tu nombre'; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.cs === 'plan') { cs().plan[t.dataset.k] = t.value; planUpdate(); }
  });

  /* ---------- Curso: módulos 6 a 8 ---------- */
  CURSO.push(
    { id: 'm6', t: 'RSI y MACD', mins: 10, ex: 'rsi',
      intro: ['El **RSI** mide la fuerza de las últimas subas y bajas en una escala de 0 a 100. El estándar usa 14 velas.',
        'Se lee así: **menos de 30 = sobrevendido** (cayó mucho y rápido), **más de 70 = sobrecomprado**, y en el medio, zona neutral. No es una señal de compra o venta por sí solo: en una tendencia fuerte puede quedarse en zona extrema por mucho tiempo.',
        'El **MACD** es la diferencia entre dos EMAs (12 y 26), con una línea de señal (EMA 9). Si la línea MACD cruza hacia arriba la señal, el impulso se vuelve alcista; hacia abajo, bajista. Sirve para confirmar, no para adivinar.'],
      exTitle: 'Leé la zona del RSI', exIntro: 'Arriba está el precio y abajo el RSI, con las líneas de 30 y 70. Decí en qué zona está el RSI al final del gráfico. Necesitás 4 de 5.',
      quiz: [
        { q: 'El RSI marca 75. ¿Qué significa?', o: ['Zona de sobrecompra: subió mucho y rápido, pero no es una venta automática', 'Que va a bajar seguro', 'Que hay que comprar más', 'Que el volumen es alto'], a: 0, why: 'Sobrecompra describe lo que ya pasó. En tendencias fuertes el RSI puede seguir alto mucho tiempo.' },
        { q: 'La línea MACD cruza hacia abajo su línea de señal. Indica que…', o: ['El impulso se vuelve bajista', 'El impulso se vuelve alcista', 'El precio llegó a su piso', 'No pasa nada'], a: 0, why: 'Es un cambio de impulso. Funciona mejor como confirmación junto con la tendencia.' },
        { q: '¿Cuál es el mejor uso de RSI y MACD?', o: ['Como confirmación, junto con la tendencia y un stop', 'Como señal única de entrada', 'Para adivinar el máximo', 'Para evitar usar stop'], a: 0, why: 'Solos dan muchas señales falsas. Combinados con tendencia y gestión del riesgo, se usan para elegir el momento.' }
      ] },
    { id: 'm7', t: 'Fractales', mins: 8, ex: 'fractal',
      intro: ['Un **fractal** (de Bill Williams) marca un techo o un piso local usando 5 velas.',
        '**Techo (▲):** la vela del medio tiene el máximo más alto que las 2 velas anteriores y las 2 siguientes. **Piso (▼):** su mínimo es más bajo que el de las 2 velas de cada lado.',
        'Se confirma **2 velas después**, así que llega tarde. **No predice** nada: sirve para ubicar soportes, resistencias y dónde poner el stop.'],
      exTitle: 'Encontrá los fractales', exIntro: 'Elegí techo o piso y tocá las velas. Comprobá: necesitás al menos 3 aciertos y no más de 1 error.',
      quiz: [
        { q: '¿Cuándo se confirma un fractal?', o: ['2 velas después de formarse', 'En la misma vela', 'Nunca', '10 velas después'], a: 0, why: 'Hay que esperar las 2 velas de la derecha: por eso llega tarde.' },
        { q: 'Estás comprando. ¿Dónde podrías poner el stop usando fractales?', o: ['Un poco debajo del último fractal de piso', 'Sobre el último fractal de techo', 'Pegado al precio de entrada', 'Sin stop'], a: 0, why: 'Si el precio pierde el último piso, la idea de la compra falló.' },
        { q: 'Los fractales sirven principalmente para…', o: ['Ubicar techos y pisos ya formados (soportes y resistencias)', 'Predecir el próximo movimiento', 'Garantizar ganancias', 'Medir el volumen'], a: 0, why: 'Marcan lo que ya pasó. No predicen.' }
      ] },
    { id: 'm8', t: 'Sesiones y la vela de 7H', mins: 8, ex: 'clock',
      intro: ['El oro cotiza casi 24 horas. El día de los futuros arranca a las **18:00 de Nueva York** con la sesión de **Asia**. **Londres** abre a la **01:00** y **Nueva York** a las **08:00** (hora de Nueva York).',
        'Una idea que circula en redes: dividir el día en **velas de 7 horas** y tener 3 velas, una por sesión: 18 a 01, 01 a 08 y 08 a 15. Después queda un tramo corto hasta el cierre.',
        'Ojo: que la 7H sea "la mejor temporalidad" **no está demostrado**. La ventaja, si existe, es alinear las velas con las sesiones, y eso se prueba con datos. Pasaje a hora argentina: en el horario de invierno de EE.UU. (como ahora) son **+2 horas**; en verano, +1.'],
      exTitle: 'Reloj de sesiones', exIntro: 'Mové la hora de Nueva York y mirá la sesión y la hora argentina. Cumplí los 3 desafíos.',
      quiz: [
        { q: 'Si en Nueva York son las 08:00 (horario de invierno de EE.UU.), ¿qué hora es en Argentina?', o: ['10:00', '06:00', '08:00', '13:00'], a: 0, why: 'En invierno de EE.UU. la diferencia es de 2 horas: 08:00 + 2 = 10:00.' },
        { q: '¿Qué dos sesiones ocupan las velas de 7H 18-01 y 01-08?', o: ['Asia y Londres', 'Londres y Nueva York', 'Nueva York y Asia', 'Solo Asia'], a: 0, why: '18 a 01 es Asia, 01 a 08 es Londres y 08 a 15 es Nueva York.' },
        { q: '¿Está demostrado que la temporalidad de 7H es la mejor?', o: ['No: hay que probarlo con datos antes de creerlo', 'Sí, siempre', 'Solo en el oro', 'Sí, porque tiene 3 velas'], a: 0, why: 'El video lo afirma sin pruebas. Cualquier regla se mide con backtest.' }
      ] }
  );

  /* --- ejercicio RSI --- */
  function rsiSeeds() {
    var want = ['os', 'ob', 'ne', 'os', 'ne'], out = [], s = Math.floor(Math.random() * 5e5) + 1, tries = 0, i;
    function zone(seed) {
      var r = E.duelRound(seed), v = E.rsi(r.shown.map(function (x) { return x.c; }), 14), x = v[v.length - 1];
      return x < 28 ? 'os' : (x > 72 ? 'ob' : ((x >= 42 && x <= 58) ? 'ne' : ''));
    }
    for (i = 0; i < want.length; i++) { for (; tries < 6000; s++, tries++) { if (zone(s) === want[i]) { out.push(s++); break; } } }
    return shuffled(out);
  }
  function rsiNew() { CM.rsi = { seeds: rsiSeeds(), i: 0, ok: 0, pick: null, over: false }; }
  function rsiData(seed) {
    var r = E.duelRound(seed), cl = r.shown.map(function (x) { return x.c; }), v = E.rsi(cl, 14), x = v[v.length - 1];
    return { cl: cl, rsi: v, val: x, zone: x < 30 ? 'os' : (x > 70 ? 'ob' : 'ne') };
  }
  var RSI_TXT = { os: 'sobrevendido (menos de 30)', ob: 'sobrecomprado (más de 70)', ne: 'neutral (entre 30 y 70)' };
  function vRsi() {
    if (!CM.rsi) rsiNew();
    var t = CM.rsi, c = cs(), n = t.seeds.length;
    if (t.over) {
      var ok = t.ok >= 4;
      return '<div class="card"><h2 style="margin:0">' + t.ok + ' de ' + n + '</h2><p class="muted" style="margin:6px 0 0">' + (ok ? 'Aprobado. Ya leés el RSI.' : 'Necesitás 4. Repasá las zonas y probá de nuevo.') + '</p></div>' +
        '<button class="btn' + (ok ? ' ghost' : '') + '" data-a="crretry" style="margin-top:10px">' + (ok ? 'Practicar otra vez' : 'Reintentar') + '</button>';
    }
    var d = rsiData(t.seeds[t.i]);
    return '<div class="gbar"><span class="mono">Gráfico ' + (t.i + 1) + ' de ' + n + '</span><span class="mono">Aciertos ' + t.ok + '</span></div>' +
      '<canvas class="cv" id="rsicv" role="img" aria-label="Precio y RSI"></canvas>' +
      (t.pick == null
        ? '<p class="qt" style="margin:12px 0 8px">¿En qué zona está el RSI al final del gráfico?</p><div class="stack"><button class="btn ghost" data-a="crpick" data-s="os">Sobrevendido (menos de 30)</button><button class="btn ghost" data-a="crpick" data-s="ne">Neutral (entre 30 y 70)</button><button class="btn ghost" data-a="crpick" data-s="ob">Sobrecomprado (más de 70)</button></div>'
        : '<div class="callout" role="status" style="margin-top:10px">' + (t.pick === d.zone ? '<b>Correcto.</b> ' : '<b>No era esa.</b> ') + 'El RSI marcaba <b>' + nf(d.val, 0) + '</b>: ' + RSI_TXT[d.zone] + '.' +
          (d.zone === 'ne' ? '' : ' Ojo: eso no garantiza un giro del precio.') + '</div><button class="btn" data-a="crnext">' + (t.i === n - 1 ? 'Ver resultado' : 'Siguiente') + '</button>');
  }
  function drawRsi() {
    var cv = $('#rsicv'), t = CM.rsi; if (!cv || !t || t.over) return;
    var d = rsiData(t.seeds[t.i]), from = 25, cl = d.cl.slice(from), rs = d.rsi.slice(from);
    var g = setupCanvas(cv, 320); if (!g) return;
    var ctx = g.ctx, w = g.w, h = g.h, acc = css('--accent'), ln = css('--line'), mut = css('--muted'), ink = css('--ink'), s2 = css('--surface-2'), warn = css('--warn');
    var topH = 170, gap = 18, padR = 34, pw = w - padR, lo = Math.min.apply(null, cl), hi = Math.max.apply(null, cl), step = pw / (cl.length - 1);
    function Yp(v) { return 8 + (hi - v) / (hi - lo || 1) * (topH - 16); }
    function Yr(v) { return topH + gap + (100 - v) / 100 * (h - topH - gap - 8); }
    ctx.strokeStyle = ln; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, w - 1, topH);
    ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.beginPath();
    cl.forEach(function (v, i) { var x = i * step, y = Yp(v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
    ctx.fillStyle = s2; ctx.fillRect(0, Yr(70), pw, Yr(30) - Yr(70));
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = mut;
    [30, 70].forEach(function (v) { ctx.strokeStyle = warn; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(0, Yr(v)); ctx.lineTo(pw, Yr(v)); ctx.stroke(); ctx.setLineDash([]); ctx.fillText(String(v), pw + 6, Yr(v)); });
    ctx.fillText('RSI', 4, topH + gap - 6);
    ctx.strokeStyle = acc; ctx.lineWidth = 2; ctx.beginPath();
    rs.forEach(function (v, i) { if (!isFinite(v)) return; var x = i * step, y = Yr(v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
  }

  /* --- ejercicio fractales dentro del módulo --- */
  function vFx() {
    if (!CM.fxInit || !G.f) { fStart(); CM.fxInit = true; }
    var f = G.f, nMarks = Object.keys(f.marks).filter(function (k) { return f.marks[k]; }).length, c = cs();
    var head = '<div class="seg" style="grid-template-columns:1fr 1fr;margin-bottom:10px">' +
      '<button data-a="jfmode" data-m="up" aria-pressed="' + (f.mode === 'up') + '"' + (f.checked ? ' disabled' : '') + '>▲ Techo</button>' +
      '<button data-a="jfmode" data-m="dn" aria-pressed="' + (f.mode === 'dn') + '"' + (f.checked ? ' disabled' : '') + '>▼ Piso</button></div>' +
      '<canvas class="cv" id="frcv" style="touch-action:manipulation;cursor:pointer" role="img" aria-label="Gráfico de 24 velas para marcar fractales"></canvas>' +
      '<p class="muted" style="font-size:.82rem;margin:8px 0">Las 2 primeras y las 2 últimas velas (sombreadas) no pueden ser fractales.</p>';
    if (!f.checked) return head + '<p class="mono" id="frcount" style="font-size:.85rem">Marcas: ' + nMarks + '</p><button class="btn" data-a="cfcheck">Comprobar</button>';
    var r = f.res, pass = r.hits >= 3 && r.wrong <= 1;
    return head + '<div class="card"><h2 style="margin:4px 0">' + r.hits + (r.hits === 1 ? ' acierto' : ' aciertos') + ' · ' + r.wrong + ' de más · ' + r.missed + ' sin marcar</h2>' +
      '<p class="muted" style="margin:0 0 6px;font-size:.9rem">Verde: acertaste. Rojo: lo marcaste y no era. Naranja punteado: te lo salteaste.</p>' +
      '<p class="' + (pass || c.ex.m7 ? 'ok-note' : 'down') + '" style="margin:0">' + (pass || c.ex.m7 ? 'Ejercicio aprobado.' : 'Todavía no alcanza. Necesitás 3 aciertos y no más de 1 error.') + '</p></div>' +
      '<button class="btn' + (pass ? ' ghost' : '') + '" data-a="cfnew" style="margin-top:10px">Otra ronda</button>';
  }

  /* --- ejercicio reloj de sesiones --- */
  var CLK_CH = [['Poné la hora en que abre la sesión de Asia (arranca el día de futuros).', 18], ['Poné la hora en que abre Londres.', 1], ['Poné la hora en que abre Nueva York.', 8]];
  CM.clk = { h: 12, flags: {} };
  function sessOf(h) { return (h >= 18 || h < 1) ? 'Asia' : (h < 8 ? 'Londres' : (h < 15 ? 'Nueva York' : 'Tramo final hasta el cierre')); }
  function pad2(n) { return ('0' + n).slice(-2); }
  function clkHtml() {
    var h = CM.clk.h, order = [], i, cells = '';
    for (i = 0; i < 24; i++) order.push((18 + i) % 24);
    order.forEach(function (x) {
      var s = sessOf(x), cl = s === 'Asia' ? 'as' : (s === 'Londres' ? 'lo' : (s === 'Nueva York' ? 'ny' : 'fi'));
      cells += '<i class="' + cl + (x === h ? ' on' : '') + '" title="' + pad2(x) + ':00"></i>';
    });
    return '<div class="clkbar">' + cells + '</div><div class="clkleg"><span><i class="as"></i>Asia</span><span><i class="lo"></i>Londres</span><span><i class="ny"></i>Nueva York</span><span><i class="fi"></i>Tramo final</span></div>' +
      '<div class="card" style="margin-top:10px"><p style="margin:0">Nueva York: <b>' + pad2(h) + ':00</b> · Argentina (invierno de EE.UU.): <b>' + pad2((h + 2) % 24) + ':00</b></p>' +
      '<p class="muted" style="margin:6px 0 0">Sesión: <b>' + sessOf(h) + '</b>. Vela de 7H: <b>' + (h >= 18 || h < 1 ? '18 a 01' : (h < 8 ? '01 a 08' : (h < 15 ? '08 a 15' : 'ninguna (tramo corto)'))) + '</b>.</p></div>';
  }
  function vClock() {
    var c = cs(), f = CM.clk.flags;
    return '<div class="fld"><label for="cs_clk">Hora en Nueva York: <b id="cv_clk">' + pad2(CM.clk.h) + ':00</b></label><input id="cs_clk" type="range" min="0" max="23" step="1" value="' + CM.clk.h + '" data-cs="clk"></div>' +
      '<div id="clkout">' + clkHtml() + '</div>' +
      '<ul class="chal" id="clkch">' + CLK_CH.map(function (ch, i) { return '<li class="' + (f[i] || c.ex.m8 ? 'ok' : '') + '"><span class="ck">' + (f[i] || c.ex.m8 ? '✓' : '○') + '</span> ' + esc(ch[0]) + '</li>'; }).join('') + '</ul>';
  }
  function clkUpdate() {
    var h = CM.clk.h, f = CM.clk.flags, c = cs();
    CLK_CH.forEach(function (ch, i) { if (ch[1] === h) f[i] = true; });
    var v = $('#cv_clk'); if (v) v.textContent = pad2(h) + ':00';
    var o = $('#clkout'); if (o) o.innerHTML = clkHtml();
    $$('#clkch li').forEach(function (li, i) { li.classList.toggle('ok', !!f[i]); li.querySelector('.ck').textContent = f[i] ? '✓' : '○'; });
    if (CLK_CH.every(function (ch, i) { return f[i]; }) && !c.ex.m8) { c.ex.m8 = true; save(); checkModule('m8'); render(); }
  }

  actions.crpick = function (t) {
    var tr = CM.rsi; if (!tr || tr.pick != null) return;
    tr.pick = t.dataset.s;
    if (tr.pick === rsiData(tr.seeds[tr.i]).zone) tr.ok++;
    render();
  };
  actions.crnext = function () {
    var tr = CM.rsi; if (!tr) return;
    tr.i++; tr.pick = null;
    if (tr.i >= tr.seeds.length) {
      tr.over = true;
      var c = cs();
      if (tr.ok >= 4 && !c.ex.m6) { c.ex.m6 = true; save(); checkModule('m6'); }
    }
    render();
  };
  actions.crretry = function () { rsiNew(); render(); };
  actions.cfcheck = function () {
    if (!G.f || G.f.checked) return;
    fCheck();
    var r = G.f.res, c = cs();
    if (!c.ex.m7 && r.hits >= 3 && r.wrong <= 1) { c.ex.m7 = true; save(); checkModule('m7'); }
    render();
  };
  actions.cfnew = function () { fStart(); render(); };
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.cs === 'clk') { CM.clk.h = +t.value; clkUpdate(); }
  });

  /* ---------- Oro diario: solo compra contra comprar y mantener ---------- */
  var OD = { live: null, info: '', loading: false, err: '', base: null, res: null };
  var OD_STRATS = {
    trend: ['Tendencia EMA 50/200', 'Comprás cuando el precio cierra sobre la EMA 200 y la EMA 50 está sobre la 200. Salís cuando se rompe alguna de las dos. Todo el capital adentro o afuera.'],
    ema200: ['Solo sobre la EMA 200', 'Comprás mientras el precio cierra sobre la EMA 200 y salís cuando cierra abajo. Es más rápida y hace más operaciones.'],
    pullR: ['Retroceso: EMA 200 + RSI + MACD', 'La estrategia del video, solo compra: tendencia sobre la EMA 200, RSI bajo 40 en las últimas 5 velas y MACD sobre su señal. Stop bajo el último mínimo, objetivo 2 R, arriesgando 1% por operación.'],
    pull20: ['Retroceso a la EMA 20 (oro swing)', 'Comprás un retroceso a la EMA 20 con vela de rechazo y tendencia sobre la EMA 50. Stop 1,5 × ATR, objetivo 2 R, arriesgando 1% por operación.']
  };
  function odS() {
    if (!S.od || typeof S.od !== 'object') S.od = {};
    if (!OD_STRATS[S.od.strat]) S.od.strat = 'trend';
    if ([0.1, 0.3, 0.6].indexOf(S.od.cost) < 0) S.od.cost = 0.3;
    return S.od;
  }
  function odBase() {
    if (OD.base) return OD.base;
    var g = window.TPD && window.TPD.gld, out = [];
    if (!g) return out;
    var d0 = Date.UTC(+g.d0.slice(0, 4), +g.d0.slice(5, 7) - 1, +g.d0.slice(8, 10));
    g.rows.forEach(function (r) { var t = d0 + r[0] * 864e5; out.push({ t: t, d: new Date(t).toISOString().slice(0, 10), o: r[1], h: r[2], l: r[3], c: r[4] }); });
    OD.base = out; return out;
  }
  function odCandles() { return OD.live && OD.live.length ? OD.live : odBase(); }
  function odFetch() {
    OD.loading = true; OD.err = '';
    var req; try { req = fetch('api/gold?symbol=GLD&interval=1d&range=20y'); } catch (e) { req = Promise.reject(e); }
    Promise.resolve(req).then(function (r) {
      return r.json().catch(function () { throw new Error('La respuesta no es válida (' + r.status + ')'); }).then(function (j) {
        if (!r.ok || !j.candles || !j.candles.length) throw new Error(j && j.error ? j.error : 'Error ' + r.status);
        return j;
      });
    }).then(function (j) {
      var c = j.candles.slice().sort(function (x, y) { return x.t - y.t; });
      if (j.partial) c.pop();
      c = c.map(function (x) { return { t: x.t, d: new Date(x.t).toISOString().slice(0, 10), o: x.o, h: x.h, l: x.l, c: x.c }; });
      if (c.length < 800) throw new Error('Llegaron muy pocas velas');
      OD.live = c; OD.info = 'En vivo · GLD · actualizado ' + fdt(Date.now()) + ' · último dato ' + fdu(c[c.length - 1].t);
    }).catch(function (e) {
      OD.err = 'No pude traer datos en vivo (' + (e && e.message ? e.message : 'sin conexión') + '). Sigo con los datos incluidos.';
    }).then(function () { OD.loading = false; if (cur.name === 'orodiario') render(); });
  }
  function odPct(v) { return isFinite(v) ? (v > 0 ? '+' : '') + nf(v, 0) + '%' : '–'; }
  function vOroDia() {
    var st = odS(), c = odCandles();
    if (c.length < 400) return '<p>No hay datos suficientes.</p>';
    var r = OD.res = E.goldCompare(c, { strat: st.strat, costSide: st.cost }), A = r.all, isR = !!r.rstats;
    function sel(id, label, opts, val) { return '<div class="fld"><label for="' + id + '">' + label + '</label><select id="' + id + '" data-od="' + id + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></div>'; }
    var beats = A.s.ret > A.bh.ret, safer = A.s.dd < A.bh.dd - 8, verdict;
    if (isR) verdict = '<div class="callout warn"><b>Cómo leerlo:</b> esta estrategia arriesga solo 1% por operación y está invertida poco tiempo, por eso su curva rinde poco frente a mantener. Lo que importa es la <b>expectativa por operación</b>: ' + nf(r.rstats.exp, 2) + ' R con ' + r.trades + ' operaciones' + (r.rstats.exp > 0.1 ? ' (positiva, pero con pocas operaciones no alcanza para concluir).' : (r.rstats.exp > -0.05 ? ' (cerca de cero: sin ventaja visible).' : ' (negativa: perdió dinero).')) + '</div>';
    else verdict = '<div class="callout ' + (beats ? 'good' : 'warn') + '"><b>Resultado:</b> ' + (beats ? 'le ganó a comprar y mantener en retorno' : 'NO le ganó a comprar y mantener en retorno') + ' (' + odPct(A.s.ret) + ' contra ' + odPct(A.bh.ret) + ') y ' + (safer ? 'redujo bastante la caída máxima (' + nf(A.s.dd, 0) + '% contra ' + nf(A.bh.dd, 0) + '%).' : 'casi no cambió la caída máxima (' + nf(A.s.dd, 0) + '% contra ' + nf(A.bh.dd, 0) + '%).') + '</div>';
    var sig = '';
    if (!isR) {
      var s = r.status, since = c[s.since] ? fdu(c[s.since].t) : '–';
      sig = '<div class="gsig"><span class="sigbadge ' + (s.inPos ? 'buy' : 'wait') + '">' + (s.inPos ? 'EN COMPRA' : 'AFUERA') + '</span><div><b>' + (s.inPos ? 'La regla estaría comprada' : 'La regla estaría afuera (en efectivo)') + '</b><div class="muted" style="font-size:.85rem">Desde ' + since + '. Cierre ' + nf(s.price, 2) + ' · EMA 50 ' + nf(s.ef, 2) + ' · EMA 200 ' + nf(s.es, 2) + '. Informativo: no es una recomendación.</div></div></div>';
    }
    var rows = r.periods.map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td class="' + cls(p.s.ret) + '">' + odPct(p.s.ret) + ' <small class="muted">(−' + nf(p.s.dd, 0) + '%)</small></td><td class="' + cls(p.bh.ret) + '">' + odPct(p.bh.ret) + ' <small class="muted">(−' + nf(p.bh.dd, 0) + '%)</small></td></tr>';
    }).join('');
    return '<p class="muted" style="margin-top:0">Probá reglas de <b>solo compra</b> sobre el ETF de oro GLD (el CEDEAR GLD de IOL lo replica) y compará siempre contra <b>comprar y mantener</b>.</p>' +
      '<div class="grid2">' + sel('od_strat', 'Estrategia', Object.keys(OD_STRATS).map(function (k) { return [k, OD_STRATS[k][0]]; }), st.strat) +
      sel('od_cost', 'Costo por operación', [[0.1, '0,1% (bajo)'], [0.3, '0,3% (medio)'], [0.6, '0,6% (alto)']], st.cost) + '</div>' +
      '<p class="muted" style="font-size:.88rem;margin:4px 0 10px">' + esc(OD_STRATS[st.strat][1]) + '</p>' + sig +
      '<h2>Precio y medias</h2><canvas class="cv gcv" id="odcv1" role="img" aria-label="Precio del GLD con EMA 50 y EMA 200"></canvas>' +
      '<p class="gleg"><span><i style="background:' + css('--accent') + '"></i>EMA 50</span> <span><i style="background:' + css('--warn') + '"></i>EMA 200</span></p>' +
      '<h2>Capital: estrategia contra mantener</h2><canvas class="cv" id="odcv2" role="img" aria-label="Curva de capital de la estrategia y de comprar y mantener"></canvas>' +
      '<p class="gleg"><span><i style="background:' + css('--accent') + '"></i>Estrategia</span> <span><i style="background:' + css('--muted') + '"></i>Comprar y mantener</span></p>' + verdict +
      '<div class="stats">' +
      '<div class="stat"><div class="k">Retorno estrategia</div><div class="v ' + cls(A.s.ret) + '">' + odPct(A.s.ret) + '</div></div>' +
      '<div class="stat"><div class="k">Retorno mantener</div><div class="v ' + cls(A.bh.ret) + '">' + odPct(A.bh.ret) + '</div></div>' +
      '<div class="stat"><div class="k">Caída máxima estrategia</div><div class="v down">−' + nf(A.s.dd, 0) + '%</div></div>' +
      '<div class="stat"><div class="k">Caída máxima mantener</div><div class="v down">−' + nf(A.bh.dd, 0) + '%</div></div>' +
      '<div class="stat"><div class="k">Operaciones</div><div class="v">' + r.trades + (isFinite(r.winRate) ? ' · ' + nf(r.winRate, 0) + '% gan.' : '') + '</div></div>' +
      '<div class="stat"><div class="k">' + (isR ? 'Expectativa' : 'Tiempo invertido') + '</div><div class="v">' + (isR ? sgn(r.rstats.exp, 2) + ' R' : nf(r.exposure, 0) + '%') + '</div></div></div>' +
      '<h2>Por período</h2><table><thead><tr><th>Período</th><th>Estrategia</th><th>Mantener</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="muted" style="font-size:.8rem">Entre paréntesis, la caída máxima del período.</p>' +
      '<h2>Datos</h2><p class="muted" style="font-size:.88rem;margin-top:0">' + esc(OD.live ? OD.info : 'Incluidos en la app: GLD de IOL desde ' + fdu(odBase()[0].t) + ' hasta ' + fdu(odBase()[odBase().length - 1].t) + ' (' + odBase().length + ' ruedas).') + '</p>' +
      (OD.err ? '<div class="callout warn" role="status">' + esc(OD.err) + '</div>' : '') +
      '<button class="btn ghost" data-a="odlive"' + (OD.loading ? ' disabled' : '') + '>' + (OD.loading ? 'Trayendo datos…' : 'Actualizar con datos en vivo') + '</button>' +
      '<div class="callout warn" style="margin-top:14px"><b>Leelo con cuidado.</b> Se compra al abrir la rueda siguiente a la señal y el costo se descuenta en cada compra y venta (valor supuesto, no el de IOL). El oro vino en una suba larga y eso favorece a cualquier regla de compra; por eso se mide por períodos. El CEDEAR en pesos mezcla el oro con el dólar y puede diferir del GLD de EE.UU. Esto es educativo, no una recomendación de inversión.</div>';
  }
  function mOroDia() {
    drawFn = function () {
      var r = OD.res, c = odCandles(); if (!r) return;
      var cv1 = $('#odcv1'), cv2 = $('#odcv2');
      if (cv1) {
        var cl = c.map(function (x) { return x.c; }), e50 = E.ema(cl, 50), e200 = E.ema(cl, 200), n = c.length, from = Math.max(0, n - 160);
        drawCandles(cv1, c.slice(from), { h: 250, slots: 160, ema: e50.slice(from), ema2: e200.slice(from) });
      }
      if (cv2) drawEquity(cv2, [{ data: r.bh.slice(r.start), color: css('--muted'), w: 1.6 }, { data: r.curve.slice(r.start), color: css('--accent'), w: 2.2 }], { h: 220 });
    };
    drawFn();
  }
  ROUTES.orodiario = { t: 'Oro diario · solo compra', tab: 'practicar', up: 'practicar', v: vOroDia, m: mOroDia };
  actions.odlive = function () { if (!OD.loading) { odFetch(); render(); } };
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.od === 'od_strat') { odS().strat = t.value; save(); render(); }
    else if (t.dataset && t.dataset.od === 'od_cost') { odS().cost = parseFloat(t.value); save(); render(); }
  });

  /* ---------- Oro multi-temporalidad: 1D, 7H, 4H, 1H y 15m ---------- */
  var MT = { src: 'live', tf: '4h', raw1: null, raw15: null, sets: null, info: '', loading: false, err: '', seed: 3, started: false };
  var MT_TF = [['1d', '1D'], ['7h', '7H'], ['4h', '4H'], ['1h', '1H'], ['15m', '15m']];
  var MT_ROW = [['1d', 'Diario (1D)'], ['4h', '4 horas (4H)'], ['1h', '1 hora (1H)'], ['15m', '15 minutos'], ['7h', '7 horas (7H)']];
  function mtfBuild() {
    var raw = MT.raw1; MT.sets = null;
    if (!raw || raw.length < 400) return;
    var live = MT.src === 'live', cut = function (a) { return live ? a.slice(0, -1) : a; }, o = {};
    o['1h'] = cut(raw); o['4h'] = cut(E.sessAgg(raw, 4)); o['7h'] = cut(E.sessAgg(raw, 7)); o['1d'] = cut(E.sessAgg(raw, 24));
    if (MT.raw15 && MT.raw15.length >= 400) o['15m'] = cut(MT.raw15);
    MT.sets = o;
    if (!o[MT.tf]) MT.tf = '4h';
  }
  function mtfDemo(msg) {
    MT.src = 'demo'; MT.raw1 = E.genIntraday({ days: 220, seed: MT.seed }); MT.raw15 = E.genIntra15(MT.raw1.slice(-500), MT.seed);
    MT.info = 'Datos simulados (ficticios). Sirven para entender cómo se ve cada temporalidad.'; if (msg) MT.err = msg; mtfBuild();
  }
  function mtfFetch() {
    MT.loading = true; MT.err = '';
    var get = function (iv, rg) {
      return Promise.resolve().then(function () { return fetch('api/gold?symbol=GC%3DF&interval=' + iv + '&range=' + rg); }).then(function (r) {
        return r.json().catch(function () { throw new Error('La respuesta no es válida (' + r.status + ')'); }).then(function (j) {
          if (!r.ok || !j.candles || !j.candles.length) throw new Error(j && j.error ? j.error : 'Error ' + r.status);
          return j.candles;
        });
      });
    };
    Promise.all([get('1h', '6mo'), get('15m', '1mo').catch(function () { return null; })]).then(function (res) {
      MT.src = 'live'; MT.raw1 = res[0]; MT.raw15 = res[1]; MT.err = res[1] ? '' : 'No llegaron las velas de 15 minutos; el resto funciona.';
      MT.info = 'GC=F (futuros del oro) · actualizado ' + fdt(Date.now()) + ' · último dato ' + fdt(res[0][res[0].length - 1].t) + '. 15m: solo el último mes.';
      mtfBuild();
    }).catch(function (e) {
      mtfDemo('No pude traer datos en vivo (' + (e && e.message ? e.message : 'sin conexión') + '). Muestro datos simulados.');
    }).then(function () { MT.loading = false; if (cur.name === 'oromtf') render(); });
  }
  function mtfNyHour(t) { return new Date(E.nyShift(t) - 7 * 3600000).getUTCHours(); }
  function mtfSess(t) { var h = mtfNyHour(t); return (h >= 18 || h < 1) ? 'Asia' : (h < 8 ? 'Londres' : (h < 15 ? 'Nueva York' : 'Tramo final')); }
  var MT_DIR = { 1: ['▲ Alcista', 'up'], '-1': ['▼ Bajista', 'down'], 0: ['▬ Lateral', ''] };
  function vOroMtf() {
    var o = '<p class="muted" style="margin-top:0">El mismo oro en 5 tamaños de vela. Las grandes (<b>1D y 4H</b>) dicen hacia dónde; la <b>1H</b> dice cuándo; la <b>15m</b> solo afina la entrada.</p>';
    o += '<div class="card" style="margin-bottom:12px"><span class="eyebrow">Datos</span><div class="seg" style="grid-template-columns:1fr 1fr">' +
      [['live', 'En vivo'], ['demo', 'Simulados']].map(function (i) { return '<button data-a="mtfsrc" data-v="' + i[0] + '" aria-pressed="' + (MT.src === i[0]) + '">' + i[1] + '</button>'; }).join('') + '</div>' +
      '<p class="mono muted" style="font-size:.76rem;margin:10px 0 0">' + (MT.loading ? 'Cargando datos…' : esc(MT.info || '')) + '</p>' +
      (MT.src === 'live' ? '<button class="btn ghost sm" data-a="mtfsrc" data-v="live" style="margin-top:8px"' + (MT.loading ? ' disabled' : '') + '>Actualizar</button>' : '') + '</div>';
    if (MT.err) o += '<div class="callout warn" role="status">' + esc(MT.err) + '</div>';
    var S_ = MT.sets;
    if (!S_) return o + '<div class="callout">' + (MT.loading ? 'Trayendo las velas…' : 'Todavía no hay datos.') + '</div>';
    var tr = {}, cost = gcfg().costPts;
    MT_ROW.forEach(function (r) { tr[r[0]] = S_[r[0]] ? E.mtfTrend(S_[r[0]]) : null; });
    var rule = (tr['1d'] && tr['4h'] && tr['1h']) ? E.mtfRule(tr['1d'].dir, tr['4h'].dir, tr['1h'].dir) : null;
    if (rule) {
      var lab = { buy: 'Buscar COMPRA', sell: 'Buscar VENTA', wait: 'ESPERAR' }[rule.act];
      o += '<div class="gsig"><span class="sigbadge ' + (rule.act === 'wait' ? 'wait' : (rule.act === 'buy' ? 'buy' : 'sell')) + '">' + lab + '</span><div><b>Según la regla de los 3 marcos</b><div class="muted" style="font-size:.85rem">' + esc(rule.why) + (tr['15m'] && rule.act !== 'wait' ? ' El 15m está ' + MT_DIR[tr['15m'].dir][0].slice(2).toLowerCase() + (tr['15m'].dir === tr['1d'].dir ? ': coincide, sirve para afinar.' : ': todavía no acompaña, esperá para afinar.') : '') + ' Informativo: no es una recomendación.</div></div></div>';
    }
    o += '<h2>Semáforo por marco</h2><div class="scroll"><table><thead><tr><th>Marco</th><th>Tendencia</th><th class="num">ATR (USD)</th><th class="num">Spread / ATR</th></tr></thead><tbody>' +
      MT_ROW.map(function (r) {
        var t = tr[r[0]]; if (!t) return '<tr><td>' + r[1] + '</td><td colspan="3" class="muted">Sin datos</td></tr>';
        var pc = cost / t.atr * 100;
        return '<tr><td>' + r[1] + '</td><td class="' + MT_DIR[t.dir][1] + '">' + MT_DIR[t.dir][0] + '</td><td class="num">' + nf(t.atr, 2) + '</td><td class="num ' + (pc > 25 ? 'down' : '') + '">' + nf(pc, 0) + '%</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="muted" style="font-size:.8rem;margin:6px 0 0">Alcista = cierre sobre la EMA 20 y la EMA 20 sobre la EMA 50 (bajista, al revés). ATR = cuánto se mueve una vela típica. "Spread / ATR" = qué parte de ese movimiento se va en el costo de $' + nf(cost, 2) + ' por onza: cuanto más alto, más difícil ganar con esa vela.</p>';
    var cs_ = S_[MT.tf] || [], last = cs_[cs_.length - 1];
    o += '<h2>Gráfico</h2><div class="seg" style="grid-template-columns:repeat(5,1fr)">' + MT_TF.map(function (i) { return '<button data-a="mtftf" data-v="' + i[0] + '" aria-pressed="' + (MT.tf === i[0]) + '"' + (S_[i[0]] ? '' : ' disabled') + '>' + i[1] + '</button>'; }).join('') + '</div>' +
      '<canvas class="cv gcv" id="mtcv" role="img" aria-label="Gráfico de velas del oro en la temporalidad elegida" style="margin-top:10px"></canvas>' +
      '<p class="gleg"><span><i style="background:' + css('--accent') + '"></i>EMA 20</span> <span><i style="background:' + css('--warn') + '"></i>EMA 50</span></p>';
    if (last) o += '<p class="muted" style="font-size:.85rem;margin:4px 0 0">Última vela cerrada: ' + fdt(last.t) + ' (hora de tu teléfono)' + (MT.tf === '1d' ? '' : ' · sesión: <b>' + mtfSess(last.t) + '</b>') + '.</p>';
    o += '<div class="callout warn" style="margin-top:14px"><b>Ojo.</b> Esto muestra el contexto, no prueba que operar en una temporalidad gane más que en otra. ' + (MT.src === 'live' ? 'Los datos de 15m en vivo cubren solo el último mes, alcanza para practicar pero no para validar una estrategia.' : 'Con datos simulados la tendencia es inventada.') + ' Es educativo, no una recomendación de inversión.</div>';
    return o;
  }
  function mOroMtf() {
    if (!MT.started) { MT.started = true; mtfFetch(); }
    drawFn = function () {
      var cv = $('#mtcv'), cs_ = MT.sets && MT.sets[MT.tf]; if (!cv || !cs_ || cs_.length < 55) return;
      var cl = cs_.map(function (x) { return x.c; }), e20 = E.ema(cl, 20), e50 = E.ema(cl, 50), from = Math.max(0, cs_.length - 70);
      drawCandles(cv, cs_.slice(from), { h: 260, slots: 70, ema: e20.slice(from), ema2: e50.slice(from) });
    };
    drawFn();
  }
  ROUTES.oromtf = { t: 'Oro · multi-temporalidad', tab: 'practicar', up: 'practicar', v: vOroMtf, m: mOroMtf };
  actions.mtfsrc = function (t) {
    if (MT.loading) return;
    if (t.dataset.v === 'demo') { MT.err = ''; mtfDemo(); render(); } else { MT.err = ''; mtfFetch(); render(); }
  };
  actions.mtftf = function (t) { MT.tf = t.dataset.v; render(); };

  /* --- módulo 9: multi-temporalidad --- */
  CURSO.push({ id: 'm9', t: 'Multi-temporalidad: 1D, 4H, 1H y 15m', mins: 8, ex: 'mtf',
    intro: ['Cada temporalidad es la misma historia contada con velas de distinto tamaño: **1D**, **7H**, **4H**, **1H**, **15m**. Ninguna es "la correcta": sirven para cosas distintas.',
      'Regla simple de 3 marcos: el **1D y el 4H** dicen hacia dónde (deben coincidir); el **1H** dice cuándo (tiene que ir a favor); el **15m** solo afina la entrada. Si las grandes no coinciden, no hay dirección: **esperás**.',
      'Cuanto más chica la vela, más ruido y más operaciones, y el **spread pesa más** sobre cada una. Que una temporalidad sea mejor que otra **no está demostrado**: se prueba con datos. Tendencia alcista = cierre sobre la EMA 20 y la EMA 20 sobre la EMA 50.'],
    exTitle: 'Leé los 3 marcos', exIntro: 'Mirá la tendencia en cada marco y decidí: ¿comprar, vender o esperar? Necesitás 4 de 5.',
    quiz: [
      { q: 'Según la regla del módulo, ¿qué marcos definen la dirección?', o: ['El 1D y el 4H, y deben coincidir', 'Solo el 15m', 'Cualquiera que dé la señal más rápido', 'Solo el 1H'], a: 0, why: 'Las grandes dan la dirección. El 1H da el momento y el 15m afina.' },
      { q: 'El 1D y el 4H son alcistas pero el 1H está bajando. ¿Qué hacés?', o: ['Espero a que el 1H vuelva a subir: es un retroceso', 'Vendo porque el 1H baja', 'Compro igual, sin esperar', 'Cambio al 15m y vendo'], a: 0, why: 'La dirección es alcista; el 1H en contra es un retroceso. Se espera a que vuelva a favor.' },
      { q: '¿Por qué suele ser más difícil ganar operando en 15m?', o: ['Las velas se mueven poco y el spread se come una parte mayor de cada operación', 'Porque el 15m no tiene tendencia', 'Porque no se puede usar la EMA', 'Porque solo funciona de noche'], a: 0, why: 'Con un ATR chico, el mismo costo fijo pesa mucho más (se ve en la columna "Spread / ATR").' }
    ] });
  var MT_BTN = { buy: 'Comprar', sell: 'Vender', wait: 'Esperar' };
  function mtfSeeds() {
    var want = ['buy', 'wait', 'sell', 'wait', 'wait'], out = [], s = Math.floor(Math.random() * 5e5) + 1, tries = 0, i, used = {};
    for (i = 0; i < want.length; i++) { for (; tries < 6000; s++, tries++) { var r = E.mtfRound(s); if (r.rule.act === want[i] && (want[i] !== 'wait' || !used[r.rule.why])) { used[r.rule.why] = 1; out.push(s++); break; } } }
    return shuffled(out);
  }
  function mtfNew() { CM.mtf = { seeds: mtfSeeds(), i: 0, ok: 0, pick: null, over: false }; }
  function vMtf() {
    if (!CM.mtf) mtfNew();
    var t = CM.mtf, n = t.seeds.length;
    if (t.over) {
      var ok = t.ok >= 4;
      return '<div class="card"><h2 style="margin:0">' + t.ok + ' de ' + n + '</h2><p class="muted" style="margin:6px 0 0">' + (ok ? 'Aprobado. Ya leés los 3 marcos.' : 'Necesitás 4. Repasá la regla y probá de nuevo.') + '</p></div>' +
        '<button class="btn' + (ok ? ' ghost' : '') + '" data-a="cmretry" style="margin-top:10px">' + (ok ? 'Practicar otra vez' : 'Reintentar') + '</button>';
    }
    var r = E.mtfRound(t.seeds[t.i]);
    var row = function (name, d) { return '<tr><td>' + name + '</td><td class="' + MT_DIR[d][1] + '"><b>' + MT_DIR[d][0] + '</b></td></tr>'; };
    return '<div class="gbar"><span class="mono">Situación ' + (t.i + 1) + ' de ' + n + '</span><span class="mono">Aciertos ' + t.ok + '</span></div>' +
      '<table><thead><tr><th>Marco</th><th>Tendencia</th></tr></thead><tbody>' + row('Diario (1D)', r.d1) + row('4 horas (4H)', r.h4) + row('1 hora (1H)', r.h1) + '</tbody></table>' +
      (t.pick == null
        ? '<p class="qt" style="margin:12px 0 8px">¿Qué hacés?</p><div class="stack">' + ['buy', 'sell', 'wait'].map(function (k) { return '<button class="btn ghost" data-a="cmpick" data-s="' + k + '">' + MT_BTN[k] + '</button>'; }).join('') + '</div>'
        : '<div class="callout" role="status" style="margin-top:10px">' + (t.pick === r.rule.act ? '<b>Correcto.</b> ' : '<b>No era esa.</b> Lo correcto: ' + MT_BTN[r.rule.act].toLowerCase() + '. ') + esc(r.rule.why) + '</div><button class="btn" data-a="cmnext">' + (t.i === n - 1 ? 'Ver resultado' : 'Siguiente') + '</button>');
  }
  actions.cmpick = function (t) {
    var tr = CM.mtf; if (!tr || tr.pick != null) return;
    tr.pick = t.dataset.s;
    if (tr.pick === E.mtfRound(tr.seeds[tr.i]).rule.act) tr.ok++;
    render();
  };
  actions.cmnext = function () {
    var tr = CM.mtf; if (!tr) return;
    tr.i++; tr.pick = null;
    if (tr.i >= tr.seeds.length) {
      tr.over = true;
      var c = cs();
      if (tr.ok >= 4 && !c.ex.m9) { c.ex.m9 = true; save(); checkModule('m9'); }
    }
    render();
  };
  actions.cmretry = function () { mtfNew(); render(); };

  /* ---------- arranque ---------- */
  applyTheme();
  route();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* entorno sin service worker */ }); });
  }
})();
