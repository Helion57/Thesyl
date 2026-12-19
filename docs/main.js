(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduce = document.documentElement.classList.contains('reduce');
  const fine = matchMedia('(pointer:fine)').matches;
  const html = document.documentElement;
  let vw = innerWidth, vh = innerHeight;
  const mouse = { x: -9999, y: -9999, sx: vw / 2, sy: vh * 0.6 };

  /* ---------- wordmark letters ---------- */
  const wm = $('#wordmark');
  'Thesyl'.split('').forEach((c, i) => {
    const o = document.createElement('span'); o.className = 'ch'; o.style.setProperty('--i', i);
    const s = document.createElement('span'); s.textContent = c; o.appendChild(s); wm.appendChild(o);
  });

  /* ---------- statement words ---------- */
  const st = $('#scrubText');
  const hot = new Set(['quieter', 'private', 'taste', 'computer,', 'before', 'way']);
  const words = st.textContent.trim().split(/\s+/);
  st.textContent = '';
  const wspans = words.map((w, i) => {
    const s = document.createElement('span'); s.className = 'w' + (hot.has(w) ? ' hot' : ''); s.textContent = w;
    st.appendChild(s); st.appendChild(document.createTextNode(' ')); return s;
  });

  /* ---------- layout of pinned sections ---------- */
  const pins = $$('.pin');
  const track = $('#track');
  function layout() {
    vw = innerWidth; vh = innerHeight;
    if (reduce) { sizeParticles(); return; }
    pins.forEach(p => {
      const d = p.dataset.len;
      if (d === 'h') {
        const dist = Math.max(0, track.scrollWidth - vw);
        p.style.height = (vh + dist * 1.05) + 'px';
        p._dist = dist;
      } else {
        p.style.height = vh * (1 + parseFloat(d)) + 'px';
      }
    });
    sizeParticles();
  }
  const prog = el => {
    const r = el.getBoundingClientRect();
    const h = r.height - vh;
    return h <= 0 ? 0 : clamp(-r.top / h);
  };

  /* ---------- particle play badge ---------- */
  const pc = $('#particles'), pctx = pc.getContext('2d');
  let introActive = false, introT0 = 0, introSkip = false, introDur = 2.0;
  let parts = [], buckets = [], dpr = 1, pW = 0, pH = 0, heroP = 0, badgeBox = { x: 0, y: 0, w: 0, h: 0 };
  function sizeParticles() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    pW = pc.clientWidth; pH = pc.clientHeight;
    pc.width = pW * dpr; pc.height = pH * dpr;
    // badge size: fit above the wordmark
    const bw = Math.min(pW * (pW < 760 ? 0.62 : 0.34), pH * 0.5 * 1.42);
    const bh = bw * 0.7;
    badgeBox = { w: bw, h: bh, x: (pW - bw) / 2, y: Math.max(pH * 0.2, (pH * 0.56 - bh) / 2 + pH * 0.1) };
    // sample an offscreen badge
    const sw = 300, sh = 210, off = document.createElement('canvas'); off.width = sw; off.height = sh;
    const o = off.getContext('2d');
    const g = o.createLinearGradient(0, 0, sw, sh);
    g.addColorStop(0, '#ff5a6a'); g.addColorStop(.5, '#ff3a3a'); g.addColorStop(1, '#ff6a35');
    o.fillStyle = g; o.beginPath(); o.roundRect(0, 0, sw, sh, 60); o.fill();
    o.fillStyle = '#fff'; o.beginPath();
    o.moveTo(120, 61); o.quadraticCurveTo(120, 49, 131, 55); o.lineTo(188, 89); o.quadraticCurveTo(198, 105, 188, 121);
    o.lineTo(131, 155); o.quadraticCurveTo(120, 161, 120, 149); o.closePath(); o.fill();
    const data = o.getImageData(0, 0, sw, sh).data;
    const step = pW < 760 ? 4 : 3;
    parts = [];
    const cx = pW / 2, cy = badgeBox.y + bh / 2;
    for (let y = 0; y < sh; y += step) for (let x = 0; x < sw; x += step) {
      const i = (y * sw + x) * 4; if (data[i + 3] < 128) continue;
      const white = data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240;
      const k = white ? 0 : 1 + Math.min(5, Math.floor((x / sw + y / sh) / 2 * 6));
      const hx = badgeBox.x + x / sw * bw, hy = badgeBox.y + y / sh * bh;
      const a = Math.random() * 6.283, r = (0.3 + Math.random()) * Math.max(pW, pH) * 0.5;
      const sx = cx + Math.cos(a) * r * 1.5, sy = cy + Math.sin(a) * r * 1.2;
      parts.push({ hx, hy, dl: Math.random() * 0.45, x: introActive ? sx : hx, y: introActive ? sy : hy, vx: 0, vy: 0, k, sa: a, sr: r, s: 1 });
    }
    buckets = [[], [], [], [], [], [], []]; parts.forEach(p => buckets[p.k].push(p));
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reduce) drawParticles(true);
  }
  const pcol = ['#ffffff', '#ff5d6a', '#ff4c52', '#ff3d3d', '#ff4a3d', '#ff5a38', '#ff6a35'];
  let tAnim = 0;
  function drawParticles(snap) {
    pctx.clearRect(0, 0, pW, pH);
    const cx = pW / 2, cy = badgeBox.y + badgeBox.h / 2;
    const sc = 1 + heroP * 1.6, R = Math.min(pW, pH) * 0.16, R2 = R * R;
    const mx = mouse.x - pc.getBoundingClientRect().left, my = mouse.y - pc.getBoundingClientRect().top;
    const sz = Math.max(2, badgeBox.w / 300 * (pW < 760 ? 4 : 3) * 0.72);
    tAnim += 0.016;
    const it = introActive ? (performance.now() - introT0) / 1000 : 99;
    if (introActive && introSkip && it > 0.35) { parts.forEach(p => { p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; }); introActive = false; }
    if (introActive && it > introDur + 0.6) introActive = false;
    // brief swell once the badge has formed: the dots fuse into a solid block, then relax
    const bump = introActive && !introSkip ? 1 + 0.55 * Math.max(0, Math.sin(clamp((it - 1.45) / 0.9) * Math.PI)) : 1;
    pctx.lineCap = 'square'; pctx.lineJoin = 'round';
    for (let b = 0; b < 7; b++) {
      pctx.strokeStyle = pcol[b]; pctx.globalAlpha = b === 0 ? 0.95 : 0.9; pctx.beginPath();
      const arr = buckets[b];
      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        const scat = heroP * heroP;
        const tx = lerp(cx + (p.hx - cx) * sc, cx + Math.cos(p.sa) * p.sr * 1.4, scat) + Math.sin(tAnim * 1.3 + p.hy * .05) * 0.8;
        const ty = lerp(cy + (p.hy - cy) * sc, cy + Math.sin(p.sa) * p.sr * 1.4, scat) + Math.cos(tAnim * 1.1 + p.hx * .05) * 0.8;
        if (snap) { p.x = p.hx; p.y = p.hy; } else {
          const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 0.01) { const d = Math.sqrt(d2), f = (1 - d / R) * 5.5; p.vx += dx / d * f; p.vy += dy / d * f; }
          let k = 0.055, damp = 0.84;
          if (introActive) {
            const e = introSkip ? 1 : clamp((it - p.dl) / (introDur - 0.5)), q = e * e * (3 - 2 * e);
            k = introSkip ? 0.22 : 0.006 + 0.085 * q; damp = introSkip ? 0.7 : 0.9 - 0.06 * q;
            if (!introSkip && e < 1) { // swirl: tangential pull around the badge centre, fading as dots arrive
              const rx = p.x - cx, ry = p.y - cy, rl = Math.hypot(rx, ry) + 1, sw = (1 - q) * 0.9;
              p.vx += -ry / rl * sw; p.vy += rx / rl * sw;
            }
          }
          p.vx += (tx - p.x) * k; p.vy += (ty - p.y) * k; p.vx *= damp; p.vy *= damp;
          p.x += p.vx; p.y += p.vy;
        }
        const w = sz * p.s * bump; pctx.lineWidth = w;
        const sf = introActive ? (introSkip ? 0.25 : 0.6) : 1.2, sl = Math.min(1, 26 / (Math.hypot(p.vx, p.vy) * sf + 0.01));
        const lx = p.x - p.vx * sf * sl, ly = p.y - p.vy * sf * sl;
        pctx.moveTo(p.x, p.y); pctx.lineTo(Math.abs(lx - p.x) < 0.01 && Math.abs(ly - p.y) < 0.01 ? p.x + 0.01 : lx, ly);
      }
      pctx.stroke();
    }
    pctx.globalAlpha = 1;
  }

  /* ---------- feature dots viz ---------- */
  const vd = $('#vizDots');
  if (vd) {
    const c = document.createElement('canvas'); vd.appendChild(c);
    const x = c.getContext('2d'); const pts = Array.from({ length: 90 }, () => ({ a: Math.random() * 6.28, r: Math.pow(Math.random(), .6), s: .2 + Math.random() }));
    let t = 0;
    const draw = () => {
      const w = c.width = vd.clientWidth * 2, h = c.height = vd.clientHeight * 2; t += 0.01;
      x.clearRect(0, 0, w, h); x.fillStyle = '#ff5a3c';
      pts.forEach(p => { const a = p.a + t * p.s * .6, r = p.r * Math.min(w, h) * .46;
        x.globalAlpha = .35 + .65 * p.r; x.beginPath(); x.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 3 + p.r * 2, 0, 6.28); x.fill(); });
      x.globalAlpha = 1; x.beginPath(); x.arc(w / 2, h / 2, 8, 0, 6.28); x.fillStyle = '#fff'; x.fill();
      if (!reduce) requestAnimationFrame(draw);
    };
    draw();
  }

  /* ---------- cursor, glow, magnets, card light ---------- */
  const cur = $('#cursor'); let cx = 0, cy = 0;
  addEventListener('pointermove', e => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    const c = e.target.closest && e.target.closest('.card,.cell'); if (c) { const r = c.getBoundingClientRect(); c.style.setProperty('--cx', ((e.clientX - r.left) / r.width * 100) + '%'); c.style.setProperty('--cy', ((e.clientY - r.top) / r.height * 100) + '%'); }
    const m = e.target.closest && e.target.closest('a,button,.tile,.card,.cell'); cur && cur.classList.toggle('big', !!m);
  }, { passive: true });
  addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
  const mags = $$('.mag');
  function magnets() {
    mags.forEach(m => {
      const r = m.getBoundingClientRect(), dx = mouse.x - (r.left + r.width / 2), dy = mouse.y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy), R = Math.max(r.width, r.height) * 0.9;
      const tx = d < R ? dx * 0.28 : 0, ty = d < R ? dy * 0.28 : 0;
      m._x = lerp(m._x || 0, tx, .15); m._y = lerp(m._y || 0, ty, .15);
      m.style.transform = `translate(${m._x.toFixed(1)}px,${m._y.toFixed(1)}px)`;
    });
  }

  /* ---------- progress state per frame ---------- */
  const hero = $('#hero'), heroStage = $('#hero .stage'), tagline = $('#tagline'), stmt = $('#statement'), feats = $('#features'), show = $('#showcase');
  const glow = $('#glow'), win = $('#win'), showTitle = $('#showTitle'), tiles = $$('#grid .tile'), caption = $('.caption');
  const m1 = $('#mrow1'), m2 = $('#mrow2'), mq = $('.marquee'), bar = $('#progressBar');
  const sm = { hero: 0, st: 0, ft: 0, sh: 0, vel: 0 }; let lastY = scrollY;
  function frame() {
    const y = scrollY, dy = y - lastY; lastY = y;
    sm.vel = lerp(sm.vel, dy, .12);
    const tgt = { hero: prog(hero), st: prog(stmt), ft: prog(feats), sh: prog(show) };
    for (const k in tgt) sm[k] = lerp(sm[k], tgt[k], reduce ? 1 : .14);
    heroP = sm.hero;

    // cursor + glow
    cx = lerp(cx, mouse.x, .22); cy = lerp(cy, mouse.y, .22);
    if (cur) cur.style.transform = `translate(${cx}px,${cy}px)`;
    mouse.sx = lerp(mouse.sx, mouse.x > -999 ? mouse.x : vw / 2, .08); mouse.sy = lerp(mouse.sy, mouse.y > -999 ? mouse.y : vh * .6, .08);
    glow.style.setProperty('--gx', mouse.sx + 'px'); glow.style.setProperty('--gy', mouse.sy + 'px');

    if (!reduce) {
      // hero: wordmark scales/lifts, tagline fades, canvas particles scatter
      const h = sm.hero;
      wm.style.transform = `translateY(${-h * vh * .18}px) scale(${1 + h * .35})`;
      // whole hero dissolves by 80% so nothing lingers when the pinned stage scrolls away
      const fade = 1 - clamp((h - .3) / .42), fe = fade * fade * (3 - 2 * fade);
      heroStage.style.opacity = fe.toFixed(3); heroStage.style.visibility = fe < .005 ? 'hidden' : 'visible';
      tagline.style.transform = `translateX(-50%) translateY(${-h * 40}px)`;
      if (fe >= .005) drawParticles(false);

      // statement: light up words
      const n = wspans.length, sp = clamp((sm.st - .08) / .78) * n;
      wspans.forEach((w, i) => w.classList.toggle('on', i < sp));

      // features: horizontal travel
      track.style.transform = `translate3d(${-(feats._dist || (feats._dist = 0)) * 0}px,0,0)`;
      const dist = feats._dist || 0; const t = clamp((sm.ft - .02) / .96);
      track.style.transform = `translate3d(${(-dist * t).toFixed(1)}px,0,0)`;

      // showcase: window tilts flat, tiles parallax, title slides
      const s = sm.sh, e = clamp(s / .55), e2 = 1 - Math.pow(1 - e, 3);
      win.style.transform = `rotateX(${(1 - e2) * 52}deg) scale(${.7 + e2 * .3}) translateY(${(1 - e2) * 14}%)`;
      win.style.opacity = .3 + e2 * .7;
      showTitle.style.transform = `translateY(${-s * 40}px) scale(${1 + s * .06})`;
      showTitle.style.opacity = 1 - clamp((s - .7) / .3) * .85;
      tiles.forEach((tl, i) => { tl.style.translate = `0 ${((1 - e2) * (i % 3 + 1) * 34).toFixed(1)}px`; });
      // auto-play a preview as the window settles
      tiles[0].classList.toggle('auto', s > .5 && s < .95 && !tiles.some(t => t.matches(':hover')));

      // marquee driven by scroll + velocity
      const r = mq.getBoundingClientRect(); const mp = (vh - r.top) / (vh + r.height);
      const skew = clamp(sm.vel * -.12, -8, 8);
      m1.style.transform = `translate3d(${(-mp * 38).toFixed(2)}%,0,0) skewX(${skew}deg)`;
      m2.style.transform = `translate3d(${(-62 + mp * 38).toFixed(2)}%,0,0) skewX(${skew}deg)`;
    }
    magnets();
    // top progress bar
    const max = document.documentElement.scrollHeight - vh;
    bar.style.transform = `scaleX(${max > 0 ? clamp(y / max) : 0})`;
    requestAnimationFrame(frame);
  }

  /* ---------- section index ---------- */
  const idxN = $('#idxNum'), idxL = $('#idxLabel');
  const secs = $$('[data-label]');
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { idxN.textContent = '/0' + e.target.dataset.n; idxL.textContent = e.target.dataset.label; }
  }), { rootMargin: '-45% 0px -50% 0px' });
  secs.forEach(s => io.observe(s));

  /* ---------- reveal ---------- */
  const rio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
  $$('.reveal').forEach(el => rio.observe(el));

  /* ---------- install tabs ---------- */
  const tabs = $$('.os-tab'), panels = $$('.os-panel');
  const pick = os => { tabs.forEach(t => t.classList.toggle('on', t.dataset.os === os)); panels.forEach(p => { p.classList.toggle('on', p.dataset.os === os); if (p.dataset.os === os) p.classList.add('in'); }); };
  tabs.forEach(t => t.addEventListener('click', () => pick(t.dataset.os)));
  { const ua = navigator.userAgent; if (/Windows/i.test(ua)) pick('win'); else if (/Linux|X11/i.test(ua) && !/Android/i.test(ua)) pick('linux'); }

  /* ---------- engine visuals ---------- */
  const eio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('go'); } }), { threshold: .35 });
  $$('.e-viz, .bt, .chips').forEach(el => eio.observe(el));

  /* ---------- mode toggle ---------- */
  const modeBtn = $('#mode');
  const saved = (() => { try { return localStorage.getItem('thesyl-theme'); } catch (e) { return null; } })();
  if (saved) html.dataset.theme = saved;
  modeBtn.addEventListener('click', () => {
    const next = html.dataset.theme === 'light' ? 'dark' : 'light'; html.dataset.theme = next;
    try { localStorage.setItem('thesyl-theme', next); } catch (e) {}
    $('meta[name=theme-color]').content = next === 'light' ? '#f2eee8' : '#070707';
  });

  /* ---------- smooth in-page links ---------- */
  $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
    const id = a.getAttribute('href'); if (id.length < 2) return;
    const t = $(id); if (!t) return; e.preventDefault();
    const center = id === '#tip';
    const y = center ? t.getBoundingClientRect().top + scrollY - (vh - t.offsetHeight) / 2 : (id === '#top' ? 0 : t.getBoundingClientRect().top + scrollY);
    scrollTo({ top: Math.max(0, y), behavior: reduce ? 'auto' : 'smooth' });
  }));

  /* ---------- copy Bitcoin address ---------- */
  $('#copyAddr').addEventListener('click', async () => {
    const t = $('#btcAddr').textContent.trim(), el = $('#copyAddrText');
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (_) {
      try { const r = document.createRange(); r.selectNodeContents($('#btcAddr')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); ok = document.execCommand('copy'); } catch (e) {}
    }
    el.textContent = ok ? 'Copied ✓' : 'Select & copy';
    setTimeout(() => (el.textContent = 'Copy address'), 1800);
  });

  /* ---------- copy ---------- */
  $('#copy').addEventListener('click', async e => {
    const b = e.currentTarget; try { await navigator.clipboard.writeText($('#cmd').textContent); b.textContent = 'Copied'; } catch (_) { b.textContent = 'Select & copy'; }
    setTimeout(() => b.textContent = 'Copy', 1600);
  });

  /* ---------- latest release ---------- */
  (async () => {
    const REPO = 'Helion57/thesyl', FALL = `https://github.com/${REPO}/releases/latest`;
    const btn = $('#dlBtn'), text = $('#dlText'), meta = $('#dlMeta');
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const assets = j.assets || [];
      const v = (j.tag_name || '').replace(/^v?/, 'v');
      const find = { mac: /\.dmg$/i, win: /-setup\.exe$/i, linux: /\.AppImage$/i };
      const label = { mac: 'Download for Mac', win: 'Download for Windows', linux: 'Download for Linux' };
      const ua = navigator.userAgent, touch = /iPhone|iPad|iPod|Android/i.test(ua);
      let os = /Windows/i.test(ua) ? 'win' : /Linux|X11/i.test(ua) && !touch ? 'linux' : 'mac';
      const note = $('#dlNote');
      $$('#dlOs a').forEach(l => { const a = assets.find(x => find[l.dataset.os].test(x.name)); l.href = a ? a.browser_download_url : (j.html_url || FALL); });
      const a = assets.find(x => find[os].test(x.name)) || assets.find(x => find.mac.test(x.name));
      if (touch) { btn.href = j.html_url || FALL; text.textContent = 'Get it on your computer'; meta.textContent = `Thesyl is a Mac, Windows and Linux app · ${v}`; if (note) note.textContent = 'Open this page on a computer to download. A phone app isn’t available.'; }
      else if (a) { btn.href = a.browser_download_url; text.textContent = label[assets.some(x => find[os].test(x.name)) ? os : 'mac']; meta.textContent = `${v} · ${(a.size / 1048576).toFixed(0)} MB${os !== 'mac' ? ' · experimental' : ''}`; }
      else { btn.href = j.html_url || FALL; meta.textContent = `${v} · see the release`; }
      $('#heroVersion').textContent = `${v} · MIT licensed`;
      $$('[data-dl-link]').forEach(l => l.href = '#download');
    } catch (_) { btn.href = FALL; meta.textContent = 'Latest release on GitHub'; }
  })();

  /* ---------- init ---------- */
  addEventListener('resize', () => { layout(); });
  layout();
  const seen = (() => { try { return sessionStorage.getItem('thesyl-intro'); } catch (e) { return null; } })();
  const start = () => requestAnimationFrame(frame);
  if (reduce || seen) { html.classList.add('ready'); sizeParticles(); start(); }
  else {
    // one-time intro: dots are drawn into the badge, then the wordmark rises out of it
    introActive = true; introT0 = performance.now(); sizeParticles(); start();
    try { sessionStorage.setItem('thesyl-intro', '1'); } catch (e) {}
    const done = () => { html.classList.add('ready'); };
    const t = setTimeout(done, 1350);
    const skip = () => { introSkip = true; introT0 = performance.now(); clearTimeout(t); done();
      removeEventListener('pointerdown', skip); removeEventListener('keydown', skip); };
    addEventListener('pointerdown', skip); addEventListener('keydown', skip);
    setTimeout(() => { removeEventListener('pointerdown', skip); removeEventListener('keydown', skip); }, 3200);
  }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.__ot = { sm };
})();
