/*
  Scroll engine, project text, project pages and interactions.

  Motion model (based on the reference clip, 19–21s, then softened):
  - Scroll position glides towards its target with exponential damping.
  - Scroll velocity drives the bend: scrolling down bulges the frames, scrolling up
    pinches them, and they flatten as the motion settles.
  - Tiles are a wider crop than the media inside them. As a tile travels from the
    bottom of the screen to the top, the image slides through that crop (parallax).

  Views live in the URL hash:
    #work            the stack
    #contact         description and contact details, portrait on the right (#about works too)
    #work/<project>  a project page (only while CONFIG.projectPages is on). The clicked
                     tile grows to fill the screen and the page scrolls on its own.
                     Scrolling past the end grows the next project's tile to full
                     screen and carries straight on into it.

  With project pages off (the default for now), clicking the centred project grows
  its tile into a 16:9 frame and plays its Vimeo film there instead (see "film player").
*/
(function () {
  'use strict';

  const CONFIG = {
    // ---- stack
    aspect: 2.15,           // tile shape (width / height). Wider than 16:9 media, so each
                            // tile is a crop with room for the image to move vertically
    aspectMobile: 1.9,
    frameWidth: 0.84,       // tile width as a share of the stage (the right two-thirds)
    frameWidthMobile: 0.9,
    maxFrameHeight: 0.5,    // cap tile height as a share of the viewport
    gap: 12,                // px between tiles
    radius: 0,              // corner radius, px (0 = sharp)
    damping: 3,             // scroll easing: lower = longer, softer glide
    dragDamping: 12,        // tighter while dragging so the stack stays under the finger
    wheelSpeed: 1,
    snap: false,            // true = settle on the nearest project once scrolling stops
    snapDelay: 320,         // ms of no input before settling (when snap is on)
    advanceThreshold: 0.25, // how far (in projects) a nudge must go to move on (when snap is on)
    bendGain: 0.022,        // velocity → bend
    bendMax: 0.06,
    bendDamping: 5,         // lower = the bend lags and relaxes more slowly
    parallax: 1,            // 1 = image travels the full spare height of its crop
    zoom: 1.06,             // slight extra over-scale on top of the crop
    mute: 0,                // how much tiles away from centre are desaturated (0 = full colour)
    grain: 0.035,           // film grain on the films themselves
    backdrop: 1,            // how much of the contour map shows (0 = off, plain grey)
    map: {                  // the contour map behind the stack (tuned in topo-lab)
      speed: 0.005,         // how fast it moves through the noise's z axis, per second
      scrollZ: 0.05,        // extra z per project scrolled: down speeds it on, up reverses it
      scale: 1.98,          // size of the hills (bigger = smaller hills)
      octaves: 1,           // layers of noise detail
      gain: 0.43,           // how strong each finer layer is
      levels: 20,           // contour lines per unit of height (fewer than the backdrop: calmer cuts)
      weight: 0.5,          // line width, CSS px
      indexEvery: 5,        // every Nth line heavier (0 = off)
      alpha: 0.04,          // ordinary line brightness
      indexAlpha: 0.1,      // heavier line brightness
      bands: 0.75           // grey terrace shading between lines
    },
    introLines: {           // the landing clip's own contour map: its lines are cut out of
                            // the name (and can also be drawn faintly on the clip)
      on: false,            // switched off for now
      seed: [41.3, -17.9],  // where in the noise this map comes from (not the backdrop's)
      z: 3.2,               // where in the noise's third axis it starts
      speed: 0.015,         // how fast the cuts move (through z, per second)
      levels: 40,           // contour lines per unit of height
      alpha: 0,             // lines drawn on the clip: off, so only the cuts in the name show
      indexAlpha: 0,        // heavier lines (e.g. 0.08 and 0.18 to draw them faintly)
      weight: 0.6,          // line width, CSS px
      from: 0.4,            // lines begin this far down the clip (0 = top, 1 = bottom)
      to: 0.8,              // and are at full strength from here down
      cut: 0.008            // width of the cuts through the name, × its font size (0 = none)
    },
    filmFps: 30,

    // ---- landing screen + stack entrances
    introDuration: 2100,    // ms: the landing clip slides up, the stack follows it, runs
                            // through every project once and lands on the first
    introGap: 0.4,          // space between the landing clip and the first tile following it
                            // up (share of the screen height)
    returnDuration: 1350,   // ms: the stack sliding back up after a project page closes
    returnTiles: 3,         // how many tiles pass before it lands (at least)
    reelCut: 2600,          // ms per clip in the placeholder reel (when no intro video is set)

    // ---- Contact (wider screens): everything pans right by the stack's width, so
    // the text column ends on the right third and the portrait comes in on the left
    panDuration: 1400,      // ms

    // ---- film player (used while project pages are off)
    projectPages: false,    // false = clicking a project plays its Vimeo film in place;
                            // true = it opens the full project page (below) instead
    playerWidth: 0.92,      // film frame width as a share of the stage (the right two-thirds)
    playerMaxHeight: 0.8,   // ...but never taller than this share of the screen
    playerOpen: 1000,       // ms for the tile to grow into the film frame
    playerClose: 850,       // ms to shrink back into the stack, once the film has faded out

    // ---- project pages
    openDuration: 1150,     // ms for a tile to grow to full screen
    closeDuration: 900,     // ms for a project page to animate out
    pageDamping: 4,         // project page scroll easing
    pageBend: 0.6,          // bend on project pages, relative to the stack
    nextGrow: 0.5,          // the next project's tile starts growing once it's centred on screen,
                            // and fills it over this much scrolling (share of the screen height)
    nextSettle: 0.12,       // how gently the page eases to a stop around it, and off again
    nextMinTime: 1200       // ms: the fastest the next project can grow, however hard you scroll
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TOUCH = window.matchMedia('(hover: none)').matches; // phones and tablets: no mouse to hover with
  if (reduceMotion) { CONFIG.bendGain = 0; CONFIG.parallax = 0; }

  const P = window.PROJECTS || [];
  const N = P.length;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------------------------------------------------------------- helpers
  const pad = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpRect = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
  const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
  const mod = (x, n) => ((x % n) + n) % n;
  const wrap = x => x - N * Math.floor((x + N / 2) / N); // → [-N/2, N/2)
  const COPIES = [0, -1, 1]; // laps of the stack to draw (see tileGeom)
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const smooth = x => x * x * (3 - 2 * x);
  const slugOf = p => p.slug || String(p.title).toLowerCase().normalize('NFKD')
    .replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-');

  // CSS-style cubic-bezier easing (solved by bisection; plenty fast for one value a frame).
  function bezier(x1, y1, x2, y2) {
    const f = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
    return x => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0, hi = 1, t = x;
      for (let i = 0; i < 22; i++) { t = (lo + hi) / 2; if (f(t, x1, x2) < x) lo = t; else hi = t; }
      return f(t, y1, y2);
    };
  }
  const EASE_PAGE = bezier(0.65, 0, 0.15, 1); // slow start, long soft landing
  const EASE_SPIN = bezier(0.6, 0, 0.1, 1);   // landing clip: eases off, races, long landing
  const EASE_RISE = bezier(0.3, 0, 0.1, 1);   // stack coming back: quicker start, same landing

  // Only touch the DOM when a value actually changes.
  function setStyle(el, prop, v) {
    const c = el._css || (el._css = {});
    if (c[prop] !== v) { c[prop] = v; el.style[prop] = v; }
  }

  // ---------------------------------------------------------------- DOM
  const root = document.documentElement;
  const appEl = $('.app');
  const canvas = $('#gl');
  const stageEl = $('.stage');
  const slots = {};
  $$('[data-slot]').forEach(el => (slots[el.dataset.slot] = el));
  const ticksEl = $('.ticks');
  const listEl = $('[data-list]');
  const liveEl = $('[data-live]');
  const cursorEl = $('.cursor');
  const cursorLabel = $('.cursor-pill span');
  const projectEl = $('.project');
  const markerEl = $('.marker');
  const portraitEl = $('.portrait');
  const navLinks = $$('[data-view-link]');
  const baseTitle = document.title;
  const siteName = $('.wordmark').textContent.trim();
  const about = {
    el: $('.about'), title: $('[data-about-title]'), desc: $('[data-about-desc]'), rows: $$('[data-detail]'),
    email: $('[data-email]'), copy: $('[data-copy]'), links: $('[data-links]'), linksRow: $('[data-links-row]')
  };
  const cd = { // project page DOM
    el: $('.case'), scroll: $('[data-case-scroll]'),
    aside: $('.case-aside'), asideTitle: $('[data-case-aside-title]'), asideCount: $('[data-case-aside-count]'),
    chrome: $('.case-chrome'), back: $('[data-case-back]'), index: $('[data-case-index]'),
    progress: $('.case-progress'), progressBar: $('.case-progress i'),
    meter: $('.case-meter'), meterBar: $('.case-meter-bar i'), meterCount: $('[data-case-meter]')
  };
  $('.total').textContent = '/ ' + N;

  // ---------------------------------------------------------------- renderer + media
  let R = null;
  try { R = new StackRenderer(canvas); } catch (e) {
    console.warn(e);
    root.classList.add('no-webgl');
  }

  let frameNo = 0;        // bumps every frame, so shared media update once per frame
  let redraw = true;      // the canvas must be drawn this frame even if nothing moves (e.g. resized)
  let aspectDirty = false; // a real image/video reported its size → re-lay the project page

  function filmMedia(scene) {
    const f = Films.create(scene);
    f.draw(0);
    return { kind: 'film', film: f, el: f.canvas, w: f.width, h: f.height, last: -1, dirty: true,
      texture: R ? R.createTexture() : null };
  }

  // Real files start downloading as soon as they're created. Images are decoded and
  // handed to the GPU while the browser is idle, so the first frame they appear in
  // doesn't stall; videos buffer straight away but only play while they're on screen.
  const videos = [];
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 60));
  function warm(m) {
    if (!R) return;
    idle(() => { if (m.dirty) { R.upload(m.texture, m.el, m.w, m.h); m.dirty = false; } }, { timeout: 800 });
  }

  function fileMedia(src) {
    const m = { w: 16, h: 9, last: -1, dirty: false, texture: R ? R.createTexture() : null };
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(src)) {
      const v = document.createElement('video');
      Object.assign(v, { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, preload: 'auto' });
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.addEventListener('loadedmetadata', () => { m.w = v.videoWidth; m.h = v.videoHeight; aspectDirty = true; });
      v.addEventListener('loadeddata', () => { m.dirty = true; warm(m); }, { once: true });
      v.src = src;
      v.load();
      m.kind = 'video'; m.el = v;
      videos.push(m);
    } else {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const ready = () => { m.w = img.naturalWidth; m.h = img.naturalHeight; m.dirty = true; aspectDirty = true; warm(m); };
        (img.decode ? img.decode() : Promise.resolve()).then(ready, ready);
      };
      img.src = src;
      m.kind = 'image'; m.el = img;
    }
    return m;
  }

  const media = P.map(p => (p.video ? fileMedia(p.video) : p.image ? fileMedia(p.image) : filmMedia(p.scene)));

  function updateMedia(m, now) {
    if (m.tick === frameNo) return;
    m.tick = frameNo;
    if (m.kind === 'film') {
      if (now - m.last > 1000 / CONFIG.filmFps) { m.film.draw(now / 1000); m.last = now; m.dirty = true; }
    } else if (m.kind === 'video') {
      const v = m.el;
      if (v.paused) v.play().catch(() => {});
      if (v.readyState >= 2 && v.videoWidth) { m.w = v.videoWidth; m.h = v.videoHeight; m.dirty = true; }
    }
    if (m.dirty && R) { R.upload(m.texture, m.el, m.w, m.h); m.dirty = false; }
  }

  // Pause videos that haven't been on screen for half a second (they stay buffered).
  function pauseOffscreenVideos() {
    for (const m of videos) if (!m.el.paused && frameNo - (m.tick || 0) > 30) m.el.pause();
  }

  // Start loading a project's page (its stills and clips) ahead of time.
  const prefetched = new Set();
  function prefetch(i) {
    if (!CONFIG.projectPages || i < 0 || prefetched.has(i)) return;
    prefetched.add(i);
    galleryFor(i); // creating the media objects starts the downloads
  }

  // ---------------------------------------------------------------- layout
  // Two layouts: side by side (text left, stack right) and stacked (stack on top,
  // text below), chosen by the screen's shape: phones held upright, portrait tablets
  // and narrow windows stack; anything wide enough for two columns, including phones
  // held sideways, sits side by side. css/style.css uses the same query.
  const STACK_Q = window.matchMedia('(max-width: 640px), (max-width: 820px) and (min-height: 500px), (max-width: 1100px) and (max-aspect-ratio: 10/11)');
  let vw = 0, vh = 0, dpr = 1, mobile = false;
  let stage = { x: 0, w: 0 }, frameW = 0, frameH = 0, step = 1, focusY = 0, colX = 0;

  function layout() {
    redraw = true;
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    mobile = STACK_Q.matches;
    root.classList.toggle('stacked', mobile);
    const r = stageEl.getBoundingClientRect();
    const aspect = mobile ? CONFIG.aspectMobile : CONFIG.aspect;
    stage = { x: r.left, w: r.width };
    frameW = stage.w * (mobile ? CONFIG.frameWidthMobile : CONFIG.frameWidth);
    frameH = frameW / aspect;
    const maxH = vh * CONFIG.maxFrameHeight;
    if (frameH > maxH) { frameH = maxH; frameW = frameH * aspect; }
    frameW = Math.round(frameW);
    frameH = Math.round(frameH);
    step = frameH + CONFIG.gap;
    focusY = mobile ? vh * 0.4 : vh / 2;
    colX = Math.round(stage.x + (stage.w - frameW) / 2);
    // The project page lines its stills up with the stack's column.
    root.style.setProperty('--col-x', colX + 'px');
    root.style.setProperty('--col-w', frameW + 'px');
    root.style.setProperty('--frame-h', frameH + 'px');
    root.style.setProperty('--stage-w', stage.w + 'px');
    if (!mobile) contactLayout(); else contactLayoutStacked();
    root.style.setProperty('--vh', vh + 'px');
    if (R) R.resize(vw, vh, dpr);
    if (cs.idx >= 0) measurePage();
  }

  // Contact, side by side: the photo and the text are a matched pair, the same width
  // and the same distance either side of the middle of the screen. The pair is sized
  // from the screen (wider and taller screens get a bigger photo), the text never
  // gets narrower than it can comfortably be read at, and on short screens the photo
  // is cropped shorter rather than shrunk. On most screens the photo sits centred in
  // the left two-thirds, where the stack was; on ultra-wide ones they stay closer.
  let textLeft = 0, textWide = 0, textWideC = 0;
  function contactLayout() {
    const pad = $('.views').offsetLeft;
    textLeft = pad;
    textWide = Math.max(0, stage.x - 2 * pad);
    const top = $('.brand').getBoundingClientRect().bottom + 20; // clear of the header
    let w = clamp(Math.min(vw * 0.26, vh * 0.43), 270, 500);
    w = Math.floor(Math.min(w, (vw - 2 * pad - 56) / 2));
    const gap = clamp(vw / 3 - w, 56, Math.max(56, w * 0.4)); // close together, even on ultra-wide screens
    const h = Math.round(Math.max(w * 0.6, Math.min(w * 1.25, vh - 2 * top)));
    root.style.setProperty('--cw', w + 'px');
    textWideC = w;
    root.style.setProperty('--ch', h + 'px');
    root.style.setProperty('--photo-x', Math.round(vw / 2 - gap / 2 - w) + 'px');
    textShift = Math.round(vw / 2 + gap / 2) - pad;
  }

  // Contact, stacked: the text sits at the bottom; the photo fills a good share of
  // the space between it and the header (never more than 42% of the screen's
  // height), centred in that space.
  function contactLayoutStacked() {
    const top = $('.brand').getBoundingClientRect().bottom + 24;
    const bottom = $('.about').getBoundingClientRect().top - 32;
    const h = Math.max(0, Math.min(bottom - top, vh * 0.42, (vw - 40) * 1.25));
    root.style.setProperty('--sw', Math.round(h * 0.8) + 'px');
    root.style.setProperty('--sy', Math.round(top + (bottom - top - h) / 2) + 'px');
  }

  // ---------------------------------------------------------------- stack scroll state
  // Positions are in "project units": 0 = first project centred, 1 = second, …
  let target = 0, current = 0, prevCurrent = 0, bend = 0;
  const lensC = [0, 0], lensE = [1, 1]; // the renderer's lens centre and half-size, set each frame
  let introPx = 0, prevIntroPx = 0;
  let view = 'work', stackAlpha = 1, liftPx = 0, prevLiftPx = 0;
  // Contact pan: 0 = Work, 1 = Contact. `panPx` is how far everything has moved right.
  let pan = 0, panTween = null, panPx = 0;
  // The text column pans a little less far than the rest, so that on Contact it lands
  // as a mirror image of the portrait: the same width, the same distance from the
  // middle of the screen (set in layout()).
  let textShift = 0;
  let active = 0;
  let lastInput = 0, snapPending = false, inputDir = 0;
  let dragging = null, interacted = false;
  // Entrances: the stack slides up from below the screen, running past a few tiles
  // (all of them on the landing screen) before it lands. While `stackHold` is set the
  // stack stays hidden, waiting for one to start.
  let ent = null, entTimer = 0, stackHold = false;
  const intro = { on: false, leaving: false, t0: 0, top: 0 }; // landing screen (see "intro" below)
  let wheelGate = false, lastWheel = 0, lastWheelAbs = 0; // swallow leftover trackpad momentum after an entrance
  // Film player: `idx` is the project playing (or growing / shrinking), -1 for none.
  const pl = { idx: -1, open: 0, tween: null, token: 0, frame: null, player: null,
    grown: false, ready: false, shown: false, closing: false, openedAt: 0 };

  function markInteracted() {
    if (interacted) return;
    interacted = true;
  }
  function snapTo(t, dir) {
    const th = 1 - CONFIG.advanceThreshold;
    if (dir > 0) return Math.floor(t + th);
    if (dir < 0) return Math.ceil(t - th);
    return Math.round(t);
  }
  function nudge(d) {
    target += d;
    inputDir = Math.sign(d) || inputDir;
    lastInput = performance.now();
    snapPending = CONFIG.snap;
    markInteracted();
  }
  function go(delta) {
    target = Math.round(target) + delta;
    snapPending = false;
    markInteracted();
  }
  function goTo(i) {
    const base = Math.round(target);
    let off = Math.round(wrap(i - mod(base, N)));
    if (off === -N / 2) off = N / 2; // equidistant either way → go forwards
    target = base + off;
    snapPending = false;
    markInteracted();
  }

  // The stack can be used when it's on screen and no project page is in the way.
  const stackLive = () => view === 'work' && cs.open < 0.01 && pl.idx < 0 && !ent && !stackHold && !intro.on;

  // Geometry of tile i in the stack right now.
  // `copy` shifts a tile a whole lap (+-N places): with only a few projects, the
  // column can be taller than one lap, so a project may show twice at once.
  function tileGeom(i, copy = 0) {
    const cy = focusY + (wrap(i - current) + copy * N) * step + introPx + liftPx;
    return {
      cy,
      rect: [colX + panPx, cy - frameH / 2, frameW, frameH],
      parallax: clamp((cy - focusY) / (vh / 2 + frameH / 2), -1, 1) * CONFIG.parallax,
      focus: smooth(clamp(1 - Math.abs((cy - focusY) / step), 0, 1))
    };
  }

  // ---------------------------------------------------------------- input
  window.addEventListener('wheel', e => {
    e.preventDefault();
    let d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (e.deltaMode === 1) d *= 16;
    else if (e.deltaMode === 2) d *= vh;
    const now = performance.now(), quiet = now - lastWheel > 200;
    // A new gesture: a pause in the wheel, or a trackpad swipe starting up again
    // (its deltas jump back up, where a glide only ever tails off).
    const fresh = quiet || (Math.abs(d) > 6 && Math.abs(d) > lastWheelAbs * 1.8 && lastWheelAbs < 40);
    lastWheel = now;
    lastWheelAbs = Math.abs(d);
    if (intro.on) { if (d > 2) leaveIntro(); return; }
    // After an entrance, wait for a pause in the wheel before it moves the stack,
    // so the tail of the flick that started it doesn't knock the stack off its landing.
    if (ent || (wheelGate && !quiet)) return;
    wheelGate = false;
    if (stackLive()) nudge((d * CONFIG.wheelSpeed) / step);
    else if (view === 'case') pageInput(d, fresh);
  }, { passive: false });

  // Where the mouse is: `over` = above the stack, `inWin` = inside the window,
  // `onFilm` = over a playing Vimeo film. `over` is worked out from what's actually
  // under the pointer, and checked again every few frames (see the tick), so it stays
  // right when things move under a still mouse: the landing screen sliding away, a
  // film closing, a page swapping. A Vimeo film takes the mouse over completely (the
  // page hears nothing while the pointer is on it), so the tick also judges that
  // from where the pointer was last seen and when (`t`).
  const pointer = { x: -999, y: -999, t: 0, over: false, inWin: false, onFilm: false, type: 'mouse' };
  const notePointer = e => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.t = performance.now();
    pointer.type = e.pointerType || 'mouse';
    pointer.inWin = true;
    pointer.onFilm = false;
    pointer.over = !!(e.target && e.target.nodeType === 1 && stageEl.contains(e.target));
  };
  window.addEventListener('pointerover', notePointer);
  document.documentElement.addEventListener('pointerleave', () => { pointer.inWin = false; pointer.over = false; });

  window.addEventListener('pointermove', e => {
    notePointer(e);
    if (!dragging || e.pointerId !== dragging.id) return;
    const now = performance.now();
    const dy = e.clientY - dragging.y;
    const dt = Math.max(8, now - dragging.t) / 1000;
    dragging.v = 0.75 * (-dy / step / dt) + 0.25 * dragging.v;
    dragging.y = e.clientY;
    dragging.t = now;
    if (!dragging.moved && Math.hypot(e.clientX - dragging.sx, e.clientY - dragging.sy) > 6) {
      dragging.moved = true;
      root.classList.add('is-dragging');
    }
    if (dragging.moved) {
      target -= dy / step;
      lastInput = now;
      snapPending = false;
      markInteracted();
    }
  });

  stageEl.addEventListener('pointerdown', e => {
    if (!stackLive() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    dragging = { id: e.pointerId, sx: e.clientX, sy: e.clientY, y: e.clientY, t: performance.now(), v: 0, moved: false };
    stageEl.setPointerCapture(e.pointerId);
  });

  function endDrag(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    const d = dragging;
    dragging = null;
    root.classList.remove('is-dragging');
    if (!d.moved) {
      if (e.type === 'pointerup') handleTap(e.clientX, e.clientY);
      return;
    }
    const v = performance.now() - d.t > 90 ? 0 : clamp(d.v, -12, 12);
    const thrown = target + v * 0.3;
    target = CONFIG.snap ? snapTo(thrown, Math.abs(v) < 0.3 ? 0 : Math.sign(v)) : thrown;
  }
  stageEl.addEventListener('pointerup', endDrag);
  stageEl.addEventListener('pointercancel', endDrag);

  let hitCopy = 0; // which lap the tile under the pointer is on (see tileGeom)
  function frameAt(x, y) {
    if (!stackLive() || x < colX + panPx || x > colX + panPx + frameW) return -1;
    for (const c of COPIES) for (let i = 0; i < N; i++) {
      const cy = tileGeom(i, c).cy;
      if (y >= cy - frameH / 2 && y <= cy + frameH / 2) { hitCopy = c; return i; }
    }
    return -1;
  }

  function handleTap(x, y) {
    const i = frameAt(x, y);
    if (i < 0) return;
    if (hitCopy) go(Math.round(wrap(i - current) + hitCopy * N)); // a repeat: bring that one to the middle
    else if (i === active && Math.abs(target - current) < 0.3) openProject(i);
    else goTo(i);
  }

  window.addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    const typing = /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag);
    if (intro.on) {
      if (/^(ArrowDown|PageDown|Enter| )$/.test(e.key) && !typing) { e.preventDefault(); leaveIntro(); }
      return;
    }
    if (pl.idx >= 0) {
      if (e.key === 'Escape') { e.preventDefault(); closePlayer(); }
      return;
    }
    if (view === 'case') {
      const page = vh * 0.8;
      switch (e.key) {
        case 'Escape': e.preventDefault(); location.hash = '#work'; break;
        case 'ArrowDown': case 'PageDown': e.preventDefault(); pageInput(page, !e.repeat); break;
        case 'ArrowUp': case 'PageUp': e.preventDefault(); pageInput(-page, !e.repeat); break;
        case ' ': if (!typing) { e.preventDefault(); pageInput(e.shiftKey ? -page : page, !e.repeat); } break;
        case 'Home': e.preventDefault(); pageScrollTo(0); break;
        case 'End': e.preventDefault(); pageScrollTo(cs.nextTop - vh); break;
      }
      return;
    }
    if (!stackLive()) return;
    const onBody = document.activeElement === document.body || document.activeElement === null;
    switch (e.key) {
      case 'ArrowDown': case 'PageDown': case 'j':
        e.preventDefault(); go(1); break;
      case 'ArrowUp': case 'PageUp': case 'k':
        e.preventDefault(); go(-1); break;
      case ' ':
        if (onBody) { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
        break;
      case 'Home': e.preventDefault(); goTo(0); break;
      case 'End': e.preventDefault(); goTo(N - 1); break;
      case 'Enter':
        if (onBody) { e.preventDefault(); openProject(active); }
        break;
    }
  });

  // ---------------------------------------------------------------- timeline ticks + accessible list
  const tickFills = P.map((p, i) => {
    const b = document.createElement('button');
    b.className = 'tick';
    b.type = 'button';
    b.setAttribute('aria-label', `Go to ${p.title}`);
    b.innerHTML = '<i></i>';
    b.addEventListener('click', () => goTo(i));
    ticksEl.appendChild(b);
    return b.firstChild;
  });

  P.forEach((p, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${p.label ? p.label + ': ' : ''}${p.title} — ${p.subtitle}`;
    b.addEventListener('focus', () => goTo(i));
    b.addEventListener('click', () => openProject(i));
    li.appendChild(b);
    listEl.appendChild(li);
  });

  // ---------------------------------------------------------------- text transitions
  // Every block of text moves the same way: each word rises into view through its
  // own mask. Paragraphs are staggered by line rather than by word so they read as a
  // block. Outgoing text always finishes leaving before new text starts.
  const EASE_OUT = 'cubic-bezier(.16,1,.3,1)';
  const EASE_IN = 'cubic-bezier(.5,0,.75,0)';
  const T = {
    in: 950,           // ms for each word / line to rise in
    out: 280,          // ms to leave: quick, so the next text isn't kept waiting
    word: 32,          // stagger between words (titles, subtitles) on the way in
    line: 55,          // stagger between paragraph lines on the way in
    wordOut: 10,
    lineOut: 20,
    resumeSpeed: 1.6   // new project text waits until the stack slows below this (projects / s)
  };
  const words = text => String(text).split(/\s+/).filter(Boolean)
    .map(w => `<span class="m"><span class="mi">${esc(w)}</span></span>`).join(' ');

  // Each word's place in the stagger: by word for headings, by line for paragraphs.
  function order(layer, byLine) {
    const items = $$('.mi', layer);
    if (!byLine) return items.map((el, k) => [el, k]);
    let top = -Infinity, line = -1;
    return items.map(el => {
      const t = el.parentNode.offsetTop;
      if (t > top + 2) { line++; top = t; }
      return [el, line];
    });
  }

  function enter(layer, dir, delay, mode) {
    if (reduceMotion) {
      layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay, fill: 'backwards' });
      return;
    }
    if (mode === 'fade') {
      layer.animate(
        [{ opacity: 0, transform: `translate3d(0,${dir * 12}px,0)` }, { opacity: 1, transform: 'translate3d(0,0,0)' }],
        { duration: T.in, delay, easing: EASE_OUT, fill: 'backwards' }
      );
      return;
    }
    const byLine = mode === 'lines';
    order(layer, byLine).forEach(([el, k]) => el.animate(
      [{ transform: `translate3d(0,${dir * 125}%,0)` }, { transform: 'translate3d(0,0,0)' }],
      { duration: T.in, delay: delay + k * (byLine ? T.line : T.word), easing: EASE_OUT, fill: 'backwards' }
    ));
  }

  // Exit animations use a single (end) keyframe so they start from wherever the
  // entrance currently is — a word that hasn't revealed yet never flashes in.
  function leave(layer, dir, mode, delay = 0) {
    let anims;
    if (reduceMotion) {
      anims = [layer.animate([{ opacity: 0 }], { duration: 200, fill: 'forwards' })];
    } else if (mode === 'fade') {
      anims = [layer.animate(
        [{ opacity: 0, transform: `translate3d(0,${-dir * 8}px,0)` }],
        { duration: T.out, delay, easing: EASE_IN, fill: 'forwards' }
      )];
    } else {
      const byLine = mode === 'lines';
      anims = order(layer, byLine).map(([el, k]) => el.animate(
        [{ transform: `translate3d(0,${-dir * 125}%,0)` }],
        { duration: T.out, delay: delay + k * (byLine ? T.lineOut : T.wordOut), easing: EASE_IN, fill: 'forwards' }
      ));
    }
    return Promise.all(anims.map(a => a.finished)).catch(() => {});
  }

  // ---------------------------------------------------------------- stack text (left column)
  // [slot, mode, delay in, delay out] — ms, relative to the group starting
  const TEXT = [
    ['count', 'mask', 0, 0],
    ['title', 'mask', 0, 0],
    ['label', 'mask', 70, 16],   // the tag sits under the title, like a subtitle
    ['sub', 'mask', 70, 16],
    ['desc', 'lines', 140, 32]
  ];
  // textPhase: 'in' = showing project `shown` (or rising in), 'out' = leaving,
  // 'empty' = nothing on screen. New text only starts from 'empty'.
  let shown = -1, textPhase = 'empty', textOut = Promise.resolve(), textDir = 1, textHoldUntil = 0, liveTimer;

  function showText(i, dir) {
    const p = P[i];
    const html = { count: words(String(i + 1)), label: words(p.label || ''),
      title: words(p.title), sub: words(p.subtitle || ''), desc: words(p.desc || '') };
    shown = i;
    textPhase = 'in';
    TEXT.forEach(([k, mode, d]) => {
      // Nothing to show (no label, no paragraph): leave the slot empty so it takes no room.
      if (!html[k]) { slots[k].replaceChildren(); return; }
      const layer = document.createElement('span');
      layer.className = 'layer';
      layer.innerHTML = html[k];
      slots[k].replaceChildren(layer);
      enter(layer, dir, d, mode);
    });
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      liveEl.textContent = `Project ${i + 1} of ${N}: ${p.title}. ${p.subtitle}.`;
      prefetch(i); // resting on a project: get its page ready before it's clicked
    }, 700);
  }

  // Resolves once the current text has completely gone.
  function hideText(dir) {
    if (textPhase === 'in') {
      textPhase = 'out';
      clearTimeout(liveTimer);
      const parts = TEXT.map(([k, mode, , d]) => [slots[k].firstElementChild, mode, d]).filter(x => x[0]);
      textOut = Promise.all(parts.map(([layer, mode, d]) => leave(layer, dir, mode, d))).then(() => {
        parts.forEach(([layer]) => layer.remove());
        textPhase = 'empty';
        shown = -1;
      });
    }
    return textPhase === 'empty' ? Promise.resolve() : textOut;
  }

  // ---------------------------------------------------------------- marker
  // A small chevron in the gap left of the stack, pointing at the tile whose text is
  // showing. It rides with that tile (bend included) and comes and goes with the text.
  let markerOn = false, markerIdx = -1;
  function updateMarker() {
    const on = view === 'work' && textPhase === 'in' && cs.open < 0.01 && pl.idx < 0 && !mobile;
    if (on !== markerOn) { markerOn = on; markerEl.classList.toggle('is-on', on); }
    if (shown >= 0) markerIdx = shown;
    if (markerIdx < 0) return;
    const px = colX + panPx - 20, py = tileGeom(markerIdx).cy;
    const cx = stage.x + stage.w / 2 + panPx;
    const dx = (px - cx) / (stage.w / 2), dy = (py - focusY) / (vh / 2);
    const k = 1 + bend * (1 - dy * dy - 0.12 * dx * dx);
    const x = cx + (px - cx) * k - stage.x, y = focusY + (py - focusY) * k;
    setStyle(markerEl, 'transform', `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`);
  }

  // ---------------------------------------------------------------- stack entrances
  // The stack comes up from below the screen as one strip and runs past K tiles
  // before landing with the current project centred. On the landing screen the
  // full-screen clip is the top of that strip, so the projects follow it up.
  function entranceTiles(kind) {
    // At least enough that the top end of the strip has left the screen by the landing.
    const min = Math.ceil((focusY + frameH / 2) / step) + 1;
    return Math.max(kind === 'intro' ? N : CONFIG.returnTiles, min);
  }

  function startEntrance(kind) {
    clearTimeout(entTimer);
    const now = performance.now();
    const K = entranceTiles(kind);
    const dur = reduceMotion ? 1 : kind === 'intro' ? CONFIG.introDuration : CONFIG.returnDuration;
    // Space above the strip's first tile: below the landing clip, a clear gap; coming
    // back from a project, just the usual gap below the screen edge.
    const gap = kind === 'intro' ? Math.round(vh * CONFIG.introGap) : CONFIG.gap;
    // Distance the strip travels: its first tile starts `gap` below the screen.
    const D = vh + gap + frameH / 2 - focusY + K * step;
    ent = { kind, K, D, gap, t0: now, dur, ease: kind === 'intro' ? EASE_SPIN : EASE_RISE, panel: false };
    introPx = prevIntroPx = D;
    target = current = prevCurrent = Math.round(current);
    snapPending = false;
    stackHold = false;
    stackAlpha = 1;
    wheelGate = true;
    textDir = 1;
    textHoldUntil = now + dur * 0.72; // text rises in as the stack settles
    root.classList.add('is-entering');
  }

  function stepEntrance(now) {
    if (!ent) return;
    const k = clamp((now - ent.t0) / ent.dur, 0, 1);
    introPx = ent.D * (1 - ent.ease(k));
    // header and timeline come back once the stack is well on its way
    if (!ent.panel && k > 0.45) { ent.panel = true; root.classList.remove('stack-away'); }
    if (k >= 1) { ent = null; introPx = 0; root.classList.remove('is-entering', 'stack-away'); }
  }

  function cancelEntrance() {
    clearTimeout(entTimer);
    ent = null;
    stackHold = false;
    introPx = prevIntroPx = 0;
    root.classList.remove('is-entering', 'stack-away');
  }

  // Tiles during an entrance. Unlike the stack at rest these don't wrap round:
  // the strip has a top end (the landing clip, or nothing).
  function drawEntrance(now, alpha) {
    const land = mod(Math.round(current), N);
    const rMax = Math.ceil((vh - focusY + frameH / 2) / step) + 1;
    for (let r = -ent.K; r <= rMax; r++) {
      const cy = focusY + r * step + introPx;
      if (cy + frameH / 2 < 0 || cy - frameH / 2 > vh) continue;
      const m = media[mod(land + r, N)];
      updateMedia(m, now);
      R.draw({
        texture: m.texture, texW: m.texture.w, texH: m.texture.h,
        rect: [colX, cy - frameH / 2, frameW, frameH],
        zoom: CONFIG.zoom,
        parallax: clamp((cy - focusY) / (vh / 2 + frameH / 2), -1, 1) * CONFIG.parallax,
        radius: CONFIG.radius,
        focus: smooth(clamp(1 - Math.abs((cy - focusY) / step), 0, 1)),
        alpha
      });
    }
  }

  // ---------------------------------------------------------------- theme
  // The page colour comes from --bg in style.css (the dark screening-room grey); the
  // stack is drawn over it, so WebGL reads it here.
  let bgRGB = [0.95, 0.95, 0.94], bgTarget = bgRGB.slice();
  function readBg(immediate) {
    const c = getComputedStyle(root).getPropertyValue('--bg').trim();
    const m = c.match(/^#([0-9a-f]{6})$/i);
    if (!m) return;
    const n = parseInt(m[1], 16);
    bgTarget = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    if (immediate) bgRGB = bgTarget.slice();
  }

  // ---------------------------------------------------------------- about
  const AB = window.ABOUT || window.CONTACT || {};
  about.title.innerHTML = `<span class="layer">${words(AB.title || 'About')}</span>`;
  const paras = Array.isArray(AB.desc) ? AB.desc : String(AB.desc || '').split(/\n\s*\n/);
  about.desc.innerHTML = paras.filter(Boolean).map(t => `<p>${words(t)}</p>`).join('');
  if (AB.email) {
    about.email.href = 'mailto:' + AB.email;
    about.email.textContent = AB.email;
  } else {
    about.rows[0].hidden = true;
  }
  const links = (AB.links || []).filter(l => l && l.label);
  about.links.innerHTML = links.map(l => l.url
    ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`
    : `<a href="#about" aria-disabled="true" title="Add this link in js/projects.js">${esc(l.label)}</a>`
  ).join('');
  if (!links.length) about.linksRow.hidden = true;

  let copyTimer;
  about.copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(AB.email);
      about.copy.textContent = 'Copied';
    } catch (e) {
      // No clipboard access: select the address so ⌘C / Ctrl+C works.
      const r = document.createRange();
      r.selectNodeContents(about.email.firstChild);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      about.copy.textContent = 'Selected';
    }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (about.copy.textContent = 'Copy'), 1800);
  });

  const portraitMedia = $('[data-portrait]');
  if (AB.portrait) {
    const img = new Image();
    img.alt = siteName;
    img.onload = () => { portraitMedia.innerHTML = ''; portraitMedia.appendChild(img); };
    img.onerror = () => console.warn('Portrait not found:', AB.portrait);
    img.src = AB.portrait;
  }

  // [element, mode, delay in, delay out]
  const aboutParts = [
    [about.title, 'mask', 0, 0],
    [about.desc, 'lines', 100, 16],
    ...about.rows.filter(r => !r.hidden).map((r, k) => [r, 'fade', 230 + k * 70, 32 + k * 10])
  ];

  function showAbout(delay) {
    about.el.getAnimations({ subtree: true }).forEach(a => a.cancel());
    about.el.inert = false;
    about.el.classList.add('is-on');
    aboutParts.forEach(([el, mode, d]) => enter(el, 1, delay + d, mode));
    if (!reduceMotion) $$('.rule', about.el).forEach((r, k) => r.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration: 1200, delay: delay + 230 + k * 90, easing: EASE_OUT, fill: 'backwards' }
    ));
  }

  // While the about text is leaving, project text waits (see the tick loop).
  let aboutLeaving = false, aboutHideId = 0;
  function hideAbout() {
    const id = ++aboutHideId;
    about.el.inert = true;
    aboutLeaving = true;
    return Promise.all(aboutParts.map(([el, mode, , d]) => leave(el, 1, mode, d))).then(() => {
      if (id === aboutHideId) aboutLeaving = false;
      if (view !== 'about') about.el.classList.remove('is-on');
    });
  }

  let portraitTimer;
  function portraitIn(delay) {
    clearTimeout(portraitTimer);
    void portraitEl.offsetWidth; // start from the hidden state so the reveal plays
    portraitEl.style.setProperty('--delay', delay + 'ms');
    portraitEl.dataset.state = 'in';
  }
  function portraitOut() {
    clearTimeout(portraitTimer);
    portraitEl.dataset.state = 'out';
    portraitTimer = setTimeout(() => { if (view !== 'about') delete portraitEl.dataset.state; }, 800);
  }

  // ---------------------------------------------------------------- landing screen
  // A full-screen clip with the name over it. The first scroll (or swipe, or the
  // Scroll button) slides it up, and the stack follows it in from below.
  const IN = window.INTRO === undefined ? {} : window.INTRO;
  const introEl = $('[data-intro]');
  const introOn = !!(IN && introEl);
  // Your reel if one is set; otherwise the placeholder cuts between the project clips.
  const introMedia = introOn && (IN.video ? fileMedia(IN.video) : IN.image ? fileMedia(IN.image) : null);
  const introParts = [];
  if (introOn) {
    const fill = (sel, text) => {
      const el = $(sel, introEl);
      if (text) el.innerHTML = `<span class="layer">${words(text)}</span>`;
      else el.hidden = true;
      return el;
    };
    introParts.push(
      [fill('[data-intro-eyebrow]', IN.eyebrow), 'mask', 0, 0],
      [fill('[data-intro-title]', IN.title || siteName), 'mask', 90, 0],
      [fill('[data-intro-sub]', IN.sub), 'lines', 260, 30]
    );
    $('[data-intro-cue]', introEl).addEventListener('click', () => leaveIntro());
    // Swipe up (touch) or drag up (mouse) also moves on.
    let sy = null;
    introEl.addEventListener('pointerdown', e => { sy = e.clientY; });
    introEl.addEventListener('pointermove', e => { if (sy !== null && sy - e.clientY > 24) { sy = null; leaveIntro(); } });
    introEl.addEventListener('pointerup', () => { sy = null; });
    introEl.addEventListener('pointercancel', () => { sy = null; });
  }
  const introText = () => introParts.filter(([el]) => !el.hidden);

  function showIntro() {
    intro.on = true;
    intro.leaving = false;
    intro.t0 = performance.now();
    introEl.hidden = false;
    appEl.inert = true;
    stackHold = true;
    stackAlpha = 0;
    textHoldUntil = Infinity;
    root.classList.add('stack-away', 'is-intro');
    maskName();
    introText().forEach(([el, mode, d]) => enter(el, 1, 500 + d, mode));
  }

  function leaveIntro() {
    if (!intro.on || intro.leaving) return;
    intro.leaving = true;
    introEl.classList.add('is-leaving');
    appEl.inert = false;
    introText().forEach(([el, mode, , d]) => leave(el, 1, mode, d));
    target = current = prevCurrent = 0; // land on the first project
    startEntrance('intro');
  }

  function endIntro() {
    if (!introEl) return;
    intro.on = intro.leaving = false;
    introEl.hidden = true;
    introEl.classList.remove('is-leaving');
    appEl.inert = false;
    root.classList.remove('is-intro');
  }

  // Where the clip sits: full screen, or (once leaving) `introGap` above the strip's first tile.
  function updateIntro() {
    if (!intro.on) return;
    let top = 0;
    if (intro.leaving) top = ent && ent.kind === 'intro' ? focusY - ent.K * step - frameH / 2 - ent.gap - vh + introPx : -vh;
    intro.top = top;
    if (top + vh <= 0) { endIntro(); return; }
    setStyle(introEl, 'transform', `translate3d(0,${top.toFixed(2)}px,0)`);
  }

  // Contour lines on the clip (CONFIG.introLines; drawn in stack.js): the same map
  // as the backdrop, fixed to the clip so they slide away with it.
  function clipLines() {
    const L = CONFIG.introLines, M = CONFIG.map;
    return {
      z: L.z, seed: L.seed,
      map: [M.scale, L.levels, M.octaves, M.gain],
      style: [L.alpha, L.indexAlpha, L.weight, M.indexEvery],
      vignette: [L.from, L.to]
    };
  }

  // The same lines cut through the name: a mask image of the map over the title's
  // box (see contourMask in stack.js). While the landing screen is up it's drawn
  // afresh about 12 times a second as the map moves slowly through z; each new
  // image is decoded before it replaces the last, so the name never shows uncut.
  const nameMask = { busy: false, url: '', timer: 0, t0: 0 };
  function maskName() {
    clearTimeout(nameMask.timer);
    const L = CONFIG.introLines, M = CONFIG.map;
    const el = $('[data-intro-title]', introEl);
    if (!intro.on || el.hidden) return;
    const off = !L.on || !L.cut || !window.contourMask;
    if (off) { el.style.maskImage = el.style.webkitMaskImage = ''; return; }
    if (!nameMask.t0) nameMask.t0 = performance.now();
    const next = () => { if (!reduceMotion) nameMask.timer = setTimeout(maskName, 80); };
    const r = el.getBoundingClientRect(), base = introEl.getBoundingClientRect();
    if (nameMask.busy || !r.width) { next(); return; }
    nameMask.busy = true;
    const z = L.z + (reduceMotion ? 0 : (performance.now() - nameMask.t0) / 1000 * L.speed);
    window.contourMask({
      width: r.width, height: r.height, dpr,
      origin: [r.left - base.left, r.top - base.top], res: [vw, vh],
      z, seed: L.seed, map: [M.scale, L.levels, M.octaves, M.gain],
      cut: L.cut * parseFloat(getComputedStyle(el).fontSize), indexEvery: M.indexEvery
    }, blob => {
      if (!blob) { nameMask.busy = false; next(); return; }
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      img.decode().catch(() => {}).then(() => {
        nameMask.busy = false;
        if (!intro.on) { URL.revokeObjectURL(url); return; }
        el.style.maskImage = el.style.webkitMaskImage = `url(${url})`;
        el.style.maskSize = el.style.webkitMaskSize = '100% 100%';
        el.style.maskRepeat = el.style.webkitMaskRepeat = 'no-repeat';
        const old = nameMask.url;
        nameMask.url = url;
        if (old) setTimeout(() => URL.revokeObjectURL(old), 500);
      });
    });
    next();
  }
  window.addEventListener('resize', () => maskName());

  function drawIntro(now) {
    if (!intro.on) return;
    const m = introMedia || media[mod(3 + Math.floor((now - intro.t0) / CONFIG.reelCut), N)];
    updateMedia(m, now);
    const away = clamp(-intro.top / vh, 0, 1);
    R.draw({
      lines: CONFIG.introLines.on && (CONFIG.introLines.alpha > 0 || CONFIG.introLines.indexAlpha > 0)
        ? clipLines() : undefined,
      texture: m.texture, texW: m.texture.w, texH: m.texture.h,
      rect: [0, intro.top, vw, vh],
      crop: m === introMedia ? IN.crop : undefined,
      zoom: 1.08,
      parallax: -away * CONFIG.parallax, // the picture lags a little behind the frame as it leaves
      radius: 0, focus: 1,
      alpha: reduceMotion ? 1 : smooth(clamp((now - intro.t0 - 80) / 1000, 0, 1))
    });
  }

  // ---------------------------------------------------------------- project pages
  // The page is ordinary DOM (text, and empty boxes where the stills go); the stills
  // themselves are drawn by the same WebGL renderer as the stack, lined up with
  // those boxes every frame, so they bend and parallax like the tiles do.
  //
  //   hero      full-screen clip, title / subtitle / paragraph on the left
  //   gallery   stills in the stack's column, in pairs and singles
  //   next      a full-screen section holding the next project's tile and its
  //             title. As that section scrolls up, the tile grows to fill it,
  //             reaching full screen just as the section reaches the top, and the
  //             title turns white over it. At that point it looks exactly like the
  //             next project's own hero, so the page is swapped underneath and the
  //             scroll carries straight on, at the same speed, into that project.

  const cs = {
    idx: -1,          // project on the page (-1 = closed)
    side: 'tile',     // where the hero comes from / returns to: 'tile' | 'below' | 'fade'
    open: 0,          // 0 = stack … 1 = project page (already eased)
    tween: null,
    ready: false,     // accepts scrolling
    target: 0, current: 0, applied: null,
    prev: 0,          // where the content was last frame (for the bend)
    maxStep: 0,       // furthest the page content scrolls (= where the next section fills the screen)
    max: 0,           // the scroll target may run a little past that; the excess carries into the next project
    raw: 0, expand: 0,
    alpha: 0,         // stills and next tile fade with the page
    lift: 0,          // px the page has drifted up while animating out
    textDue: false,   // opening: the title rises in once the picture is under it
    textAt: [0, 0],   // where the hero title starts (left, top) with the page at the top
    reveals: [],      // text further down the page, risen in once it scrolls into view
    zone: 'page',     // which stretch the scroll is in: 'page' (the project) or 'next' (the next one growing)
    needFresh: false, // ignore scrolling until a new gesture starts (after landing on a new project)
    frames: [], nextTop: 0, nextEl: null, next: null, intro: null,
    holdAt: 0, holdLen: 1, settle: 0, // the pause while the next tile grows (see pageY)
    galleryTop: 0, galleryBottom: 0, asideH: 0
  };
  let pageToken = 0, pageDrag = null;
  const later = (fn, ms, token) => setTimeout(() => { if (token === pageToken) fn(); }, reduceMotion ? 0 : ms);

  // Placeholder stills: crops of the project's own clip (x, y, w, h in 0–1; a
  // negative width mirrors). `tight` sits close under the previous row.
  const PLACEHOLDER_GALLERY = [
    { aspect: 16 / 9 },
    { aspect: 16 / 9, crop: [0.36, 0.22, 0.56, 0.56], tight: true },
    [{ aspect: 4 / 5, crop: [0.05, 0.06, 0.4, 0.88] }, { aspect: 4 / 5, crop: [0.95, 0.06, -0.4, 0.88] }],
    { text: 'Text can sit between the stills too: a caption, a quote, a credit or a short passage about this part of the shoot.' },
    { aspect: 2.4, crop: [0, 0.22, 1, 0.62] },
    { aspect: 16 / 9, crop: [1, 0, -1, 1], tight: true }
  ];
  const galleryCache = [];
  function galleryFor(i) {
    if (galleryCache[i]) return galleryCache[i];
    const p = P[i];
    const fromFile = g => (typeof g === 'string' ? { m: fileMedia(g) }
      : g && g.text != null ? { text: g.text } // a paragraph between the stills
      : { ...g, m: fileMedia(g.src) });
    const spec = Array.isArray(p.gallery) && p.gallery.length
      ? p.gallery.map(g => (Array.isArray(g) ? g.map(fromFile) : fromFile(g)))
      : PLACEHOLDER_GALLERY.map(g => (Array.isArray(g) ? g.map(x => ({ ...x, m: media[i] })) : g.text != null ? g : { ...g, m: media[i] }));
    return (galleryCache[i] = spec);
  }
  const aspectOf = it => it.aspect || (it.m.w && it.m.h ? it.m.w / it.m.h : 16 / 9);

  // The write-up under the opening image: details (client, role, year…) in the left
  // column, and the text in the image column, its first paragraph set large.
  const paragraphs = v => (Array.isArray(v) ? v : String(v || '').split(/\n\s*\n/)).map(t => String(t).trim()).filter(Boolean);
  function writeUp(p) {
    const text = paragraphs(p.overview);
    const details = Array.isArray(p.details) ? p.details.map(d => (Array.isArray(d) ? d : [d.label, d.value]))
      : Object.entries(p.details || {});
    if (!text.length && !details.length) return '';
    return `<section class="case-about" aria-label="About the project">
        ${details.length ? `<dl class="case-details" data-reveal>${details.map(([k, v]) =>
          `<div><dt>${words(k)}</dt><dd>${words(v)}</dd></div>`).join('')}</dl>` : ''}
        <div class="case-copy">${text.map((t, j) =>
          `<p class="${j ? 'case-body' : 'case-lede'}" data-reveal>${words(t)}</p>`).join('')}</div>
      </section>`;
  }

  function buildPage(i) {
    const p = P[i], n = P[mod(i + 1, N)];
    const items = galleryFor(i);
    let k = 0;
    const frame = it => `<div class="case-frame" data-f="${k++}" style="aspect-ratio:${aspectOf(it).toFixed(4)}"></div>`;
    const rows = items.map(it => {
      if (it.text != null) return `<div class="case-row is-text"><p class="case-text" data-reveal>${words(it.text)}</p></div>`;
      const pair = Array.isArray(it);
      const cls = 'case-row' + (pair ? ' is-pair' : '') + (!pair && it.tight ? ' is-tight' : '');
      return `<div class="${cls}">${(pair ? it : [it]).map(frame).join('')}</div>`;
    }).join('');

    cd.scroll.innerHTML = `
      <section class="case-hero">
        <div class="case-intro">
          <h1 class="title slot" data-ci="title"><span class="layer">${words(p.title)}</span></h1>
          <p class="sub" data-ci="sub">${words(p.subtitle)}</p>
          <p class="desc" data-ci="desc">${words(p.desc)}</p>
        </div>
        <button class="case-cue" type="button" data-cue><span class="hint-line"></span>Scroll</button>
      </section>
      ${writeUp(p)}
      <section class="case-gallery" aria-label="Stills">${rows}</section>
      <section class="case-next">
        <div class="case-next-layer is-ink">
          <div class="case-intro case-next-intro">
            <p class="title slot"><span class="layer"><span class="case-next-label">Next project</span>${words(n.title)}</span></p>
            <p class="sub">${words(n.subtitle)}</p>
            <p class="desc">${words(n.desc)}</p>
          </div>
        </div>
        <div class="case-next-layer is-light" aria-hidden="true">
          <div class="case-intro case-next-intro">
            <p class="title slot"><span class="layer">${words(n.title)}</span></p>
            <p class="sub">${words(n.subtitle)}</p>
            <p class="desc">${words(n.desc)}</p>
          </div>
        </div>
      </section>`;

    const flat = items.flat().filter(it => it.text == null);
    cs.frames = $$('.case-frame', cd.scroll).map((el, j) => ({ el, it: flat[j], x: 0, y: 0, w: 0, h: 0 }));
    cs.reveals = $$('[data-reveal]', cd.scroll).map(el => ({ el, y: 0, done: false }));
    cs.nextEl = $('.case-next', cd.scroll);
    // Two copies of the next project's title, laid out exactly like its hero text
    // (the paragraph is there but hidden): ink on the page, and white clipped to
    // the growing image (which carries its own shade), so the text turns white exactly where the
    // image passes behind it. At the swap only the white copy is left.
    cs.next = {
      ink: $('.case-next-layer.is-ink', cd.scroll), light: $('.case-next-layer.is-light', cd.scroll),
      label: $('.case-next-label', cd.scroll), titleY: 0
    };
    cs.intro = { title: $('[data-ci="title"]', cd.scroll), sub: $('[data-ci="sub"]', cd.scroll), desc: $('[data-ci="desc"]', cd.scroll) };
    $('[data-cue]', cd.scroll).addEventListener('click', () => pageScrollTo(vh));
    cd.index.textContent = `${pad(i + 1)} / ${pad(N)}`;
    cd.asideTitle.textContent = p.title;
    cd.asideCount.textContent = `01 / ${pad(cs.frames.length)}`;
    setStyle(cd.aside, 'transform', 'translate3d(0,-9999px,0)'); // off screen until the stills arrive
    cd.el.classList.remove('text-on');
  }

  function measurePage() {
    if (cs.idx < 0) return;
    cd.scroll.style.transform = 'none';
    const top0 = cd.scroll.getBoundingClientRect().top;
    cs.frames.forEach(f => {
      const r = f.el.getBoundingClientRect();
      f.x = r.left; f.y = r.top - top0; f.w = r.width; f.h = r.height;
    });
    cs.reveals.forEach(r => (r.y = r.el.getBoundingClientRect().top - top0));
    cs.galleryTop = Math.min(...cs.frames.map(f => f.y));
    cs.galleryBottom = Math.max(...cs.frames.map(f => f.y + f.h));
    cs.asideH = cd.aside.offsetHeight;
    cs.nextTop = cs.nextEl.getBoundingClientRect().top - top0;
    const nt = $('.is-ink .title', cd.scroll).getBoundingClientRect();
    cs.next.titleY = nt.top + nt.height / 2 - top0 - cs.nextTop; // title's middle, within the section
    const ht = cs.intro.title.getBoundingClientRect();
    cs.textAt = [ht.left, ht.top - top0];
    // The next section is one screen tall and comes last. Its tile sits `settle` px
    // above the section's middle, so it's centred on screen when the hold begins.
    cs.settle = Math.round(vh * CONFIG.nextSettle);
    cs.holdLen = Math.max(cs.settle * 4, Math.round(vh * CONFIG.nextGrow));
    cs.holdAt = cs.nextTop - cs.settle;
    cs.maxStep = cs.holdAt + cs.holdLen; // the section reaches the top: hand over to the next project
    cs.max = cs.maxStep + cs.holdLen * 0.25; // aim past the hand-off, so the scroll reaches it at pace
    cs.target = clamp(cs.target, 0, cs.max);
    cs.current = clamp(cs.current, 0, cs.max);
    cs.applied = null;
    // Line the hero and "next" titles up with where the title sits on the stack page.
    root.style.setProperty('--intro-top', Math.round(projectEl.getBoundingClientRect().top) + 'px');
  }

  function refreshAspects() {
    cs.frames.forEach(f => (f.el.style.aspectRatio = aspectOf(f.it).toFixed(4)));
  }

  // Scrolling a project page. It has two stretches: the project itself, then the
  // next project's tile growing to fill the screen. Between them, where that tile
  // sits centred at stack size, is a stop: a scroll can carry you up to it but not
  // past it, so to go on you scroll again (a new gesture: not the glide of the
  // flick that got you there, and not a held key). The growing then can't go
  // faster than `nextMinTime` (see updatePage), and you land on the new project at
  // rest, again waiting for a new gesture before it scrolls.
  function pageInput(d, fresh) {
    if (!cs.ready) return;
    if (cs.needFresh) {
      if (!fresh) return;
      cs.needFresh = false;
    }
    if (fresh && Math.abs(cs.target - cs.holdAt) < 0.5) cs.zone = d > 0 ? 'next' : 'page';
    const next = cs.zone === 'next';
    cs.target = clamp(cs.target + d, next ? cs.holdAt : 0, next ? cs.max : cs.holdAt);
    if (next && cs.target > cs.maxStep - 12) cs.target = cs.max; // all but there: finish it
  }
  // Jumps (Home, End, the Scroll cue) all land within the project itself.
  function pageScrollTo(y) {
    if (!cs.ready) return;
    cs.needFresh = false;
    cs.zone = 'page';
    cs.target = clamp(y, 0, cs.holdAt);
  }

  // Touch / pen drag on the page (mouse uses the wheel).
  cd.el.addEventListener('pointerdown', e => {
    if (!cs.ready || e.pointerType === 'mouse' || e.target.closest('a, button')) return;
    pageDrag = { id: e.pointerId, y: e.clientY, sy: e.clientY, t: performance.now(), v: 0, moved: false, fresh: true };
    cd.el.setPointerCapture(e.pointerId);
  });
  cd.el.addEventListener('pointermove', e => {
    if (!pageDrag || e.pointerId !== pageDrag.id) return;
    const now = performance.now(), dy = e.clientY - pageDrag.y, dt = Math.max(8, now - pageDrag.t) / 1000;
    pageDrag.v = 0.75 * (-dy / dt) + 0.25 * pageDrag.v;
    pageDrag.y = e.clientY;
    pageDrag.t = now;
    if (!pageDrag.moved && Math.abs(e.clientY - pageDrag.sy) > 6) pageDrag.moved = true;
    if (pageDrag.moved) { pageInput(-dy, pageDrag.fresh); pageDrag.fresh = false; }
  });
  const endPageDrag = e => {
    if (!pageDrag || e.pointerId !== pageDrag.id) return;
    const d = pageDrag;
    pageDrag = null;
    if (!d.moved) return;
    const v = performance.now() - d.t > 90 ? 0 : clamp(d.v, -6000, 6000);
    pageInput(v * 0.25, false);
  };
  cd.el.addEventListener('pointerup', endPageDrag);
  cd.el.addEventListener('pointercancel', endPageDrag);

  function tweenOpen(to, dur, done) {
    cs.tween = { from: cs.open, to, t0: performance.now(), dur: reduceMotion ? 1 : dur, done };
  }
  function stepTween(now) {
    const t = cs.tween;
    if (!t) return;
    const k = clamp((now - t.t0) / t.dur, 0, 1);
    cs.open = lerp(t.from, t.to, EASE_PAGE(k));
    if (k >= 1) { cs.tween = null; t.done && t.done(); }
  }

  const pageParts = () => [[cs.intro.title, 'mask', 0, 0], [cs.intro.sub, 'mask', 70, 16], [cs.intro.desc, 'lines', 140, 32]];
  function showPageText(delay) {
    cd.el.classList.add('text-on');
    pageParts().forEach(([el, mode, d]) => enter(el, 1, delay + d, mode));
  }

  function openPage(i, side) {
    const token = ++pageToken;
    const p = P[i];
    cs.idx = i;
    cs.side = side;
    buildPage(i);
    cd.el.hidden = cd.chrome.hidden = cd.progress.hidden = cd.meter.hidden = false;
    cd.el.classList.remove('is-closing');
    cs.target = cs.current = cs.prev = 0;
    cs.raw = cs.expand = 0;
    cs.zone = 'page';
    cs.needFresh = false;
    cs.ready = false;
    measurePage();
    cs.open = 0;
    // While this page is being read, the next project loads in the background,
    // so scrolling on into it never waits on a download.
    setTimeout(() => prefetch(mod(i + 1, N)), 900);
    const dur = side === 'tile' ? CONFIG.openDuration : CONFIG.openDuration * 1.15;
    cs.textDue = true; // see drawPage
    tweenOpen(1, dur, () => {
      if (token !== pageToken) return;
      cs.ready = true;
      if (cs.textDue) { cs.textDue = false; showPageText(0); }
    });
    later(() => {
      cd.chrome.classList.add('is-on');
      cd.progress.classList.add('is-on');
      cd.back.focus({ preventScroll: true });
    }, dur * 0.55, token);
    liveEl.textContent = `${p.title}. ${p.subtitle}.`;
  }

  // The next section has reached the top: its tile fills the screen, its title sits
  // exactly where the next project's hero title goes, and nothing is moving. Swap
  // the page underneath, at its top, and only the paragraph is new — it rises in as
  // usual. The rest of the scroll that got us here is dropped: the new project waits
  // for a new gesture.
  function advancePage() {
    const i = mod(cs.idx + 1, N);
    ++pageToken;
    // Replace (not push) so Back returns to the stack rather than stepping through every project.
    try { history.replaceState(null, '', location.href.split('#')[0] + '#work/' + slugOf(P[i])); } catch (e) { /* not fatal */ }
    cs.idx = i;
    buildPage(i);
    cs.target = cs.current = cs.prev = 0;
    measurePage();
    cs.raw = cs.expand = 0;
    cs.zone = 'page';
    cs.needFresh = true;
    cs.applied = 0;
    cd.scroll.style.transform = 'translate3d(0,0,0)';
    // The heading and shade appear at once (they were already on screen); the paragraph rises in.
    cd.el.classList.add('text-on');
    enter(cs.intro.desc, 1, 60, 'lines');
    setTimeout(() => prefetch(mod(i + 1, N)), 900);
    document.title = `${P[i].title} — ${siteName}`;
    liveEl.textContent = `${P[i].title}. ${P[i].subtitle}.`;
  }

  // Everything on the page animates out: text drops out of its masks, images fade
  // and drift up. Going back to Work, the stack then slides up from below and lands
  // on the project you were just on (the last one, if you carried on through several).
  // Returns a promise for the page's text having gone, so the next view's text can follow.
  function closePage(toView) {
    const token = ++pageToken;
    cs.ready = false;
    cs.textDue = false;
    pageDrag = null;
    cs.side = 'fade';
    cd.el.classList.add('is-closing');
    cd.chrome.classList.remove('is-on');
    cd.progress.classList.remove('is-on');
    pageParts().forEach(([el, mode, , d]) => leave(el, 1, mode, d));
    $$('.case-next-intro .title, .case-next-intro .sub', cd.scroll).forEach((el, k) => leave(el, 1, 'mask', (k % 2) * 16));
    if (toView === 'work') {
      // Park the stack (hidden) on this project, ready to come back up.
      const base = Math.round(current);
      current = target = prevCurrent = base + Math.round(wrap(cs.idx - mod(base, N)));
      snapPending = false;
      stackHold = true;
      stackAlpha = 0;
      textHoldUntil = Infinity;
      root.classList.add('stack-away');
      clearTimeout(entTimer);
      entTimer = setTimeout(() => { if (view === 'work' && stackHold) startEntrance('return'); },
        reduceMotion ? 0 : CONFIG.closeDuration * 0.7);
    }
    tweenOpen(0, CONFIG.closeDuration, () => {
      if (token !== pageToken) return;
      cd.el.hidden = cd.chrome.hidden = cd.progress.hidden = cd.meter.hidden = true;
      cd.el.classList.remove('is-closing', 'text-on');
      cd.scroll.innerHTML = '';
      cs.frames = [];
      cs.idx = -1;
    });
    return new Promise(res => setTimeout(res, reduceMotion ? 0 : 320));
  }

  // The next project's tile: stack-sized (a little above the middle of its section),
  // growing to fill the section. `top` = the section's top on screen.
  function nextRect(top, e) {
    return lerpRect([colX, top + vh / 2 - cs.settle - frameH / 2, frameW, frameH], [0, top, vw, vh], e);
  }

  // Page scroll → how far the content has moved. The two are the same until the
  // next project's tile is centred on screen (the stop, see pageInput). Then the
  // content eases to a stop and the scroll grows the tile instead; near the end the
  // content moves up the last bit and comes to rest just as the image fills the
  // screen, so the next project takes over with nothing moving. Overall the content
  // moves `settle` px while the scroll moves `holdLen`, and the tile stays centred.
  function pageY(s) {
    const u = s - cs.holdAt, r = cs.settle, L = 2 * r, G = cs.holdLen;
    if (u <= 0) return s;
    if (r <= 0) return cs.holdAt;
    let d;
    if (u < L) d = L * (1 - (1 - u / L) ** 4) / 4;              // slowing to a stop (speed (1-t)³)
    else if (u < G - L) d = r / 2;                                // still
    else d = r / 2 + (r / 2) * smooth(Math.min(1, (u - (G - L)) / L)); // up the last bit, to rest
    return cs.holdAt + d;
  }
  // Where a point lands after the lens bend (same formula and centre as the shader).
  function lensPt(x, y) {
    const [cx, cy] = lensC;
    const dx = (x - cx) / lensE[0], dy = (y - cy) / lensE[1];
    const k = 1 + bend * (1 - dy * dy - 0.12 * dx * dx);
    return [cx + (x - cx) * k, cy + (y - cy) * k];
  }

  // Per-frame page update. Returns scroll velocity (px/s) for the bend.
  function updatePage(dt) {
    cs.alpha = damp(cs.alpha, view === 'case' ? 1 : 0, view === 'case' ? 4 : 9, dt);
    if (cs.idx < 0) return 0;
    if (aspectDirty) { aspectDirty = false; refreshAspects(); measurePage(); }

    const before = cs.current;
    cs.current = damp(cs.current, cs.target, pageDrag ? 14 : CONFIG.pageDamping, dt);
    if (Math.abs(cs.target - cs.current) < 0.25) cs.current = cs.target;
    // While the next project grows, the scroll can't run faster than `nextMinTime`
    // allows (either way), so a hard flick plays it at that pace instead of rushing it.
    if (cs.current > cs.holdAt || before > cs.holdAt) {
      const lim = (cs.holdLen / CONFIG.nextMinTime) * 1000 * dt;
      cs.current = clamp(cs.current, before - lim, before + lim);
    }
    const s = Math.min(cs.current, cs.maxStep);
    const py = pageY(s);
    const vel = (py - cs.prev) / dt; // the content's speed, so the page flattens while it holds
    cs.prev = py;
    // How far along the next project is: 0 = its section just appearing, 1 = hand-off.
    const arrive = cs.nextTop - vh; // its section starting to come on screen
    cs.raw = clamp((s - arrive) / Math.max(1, cs.maxStep - arrive), 0, 1);
    // The tile rises at stack size until it's centred, then grows while the page holds.
    cs.expand = smooth(clamp((s - cs.holdAt) / cs.holdLen, 0, 1));

    // Closing (other than back into a tile): everything drifts up as it goes.
    cs.lift = cs.side === 'fade' ? (1 - cs.open) * vh * 0.08 : 0;
    const ty = py + cs.lift;
    if (ty !== cs.applied) {
      cs.applied = ty;
      cd.scroll.style.transform = `translate3d(0,${(-ty).toFixed(2)}px,0)`;
    }
    // The write-up and any text between the stills rise in, line by line, as they come into view.
    if (cs.ready) for (const r of cs.reveals) {
      if (r.done || r.y - py > vh * 0.88) continue;
      r.done = true;
      r.el.classList.add('is-in');
      enter(r.el, 1, 0, 'lines');
    }
    setStyle(cd.progressBar, 'transform', `scaleY(${(cs.maxStep ? s / cs.maxStep : 0).toFixed(4)})`);

    // "Next" meter (bottom left) counts up as the next section arrives.
    setStyle(cd.meter, 'opacity', (view === 'case' ? smooth(clamp(cs.raw / 0.25, 0, 1)) : 0).toFixed(3));
    setStyle(cd.meterBar, 'transform', `scaleX(${cs.raw.toFixed(4)})`);
    const count = pad(Math.round(cs.raw * 100));
    if (cd.meterCount.textContent !== count) cd.meterCount.textContent = count;

    // Clip the white copy of the next title to the image (and the ink copy to the
    // rest), following the lens bend at the edges.
    const top = cs.nextTop - ty;
    if (cs.next && top < vh) {
      const e = cs.expand;
      const r = nextRect(top, e);
      const yl = clamp(top + cs.next.titleY, r[1], r[1] + r[3]);
      const l = lensPt(r[0], yl)[0], rt = lensPt(r[0] + r[2], yl)[0];
      const tp = lensPt(r[0] + r[2] / 2, r[1])[1] - top, bt = lensPt(r[0] + r[2] / 2, r[1] + r[3])[1] - top;
      const f = v => v.toFixed(1) + 'px';
      setStyle(cs.next.light, 'clipPath', `inset(${f(tp)} ${f(vw - rt)} ${f(vh - bt)} ${f(l)})`);
      setStyle(cs.next.ink, 'clipPath', `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${f(l)} ${f(tp)}, ${f(rt)} ${f(tp)}, ${f(rt)} ${f(bt)}, ${f(l)} ${f(bt)}, ${f(l)} ${f(tp)})`);
      setStyle(cs.next.label, 'opacity', (1 - clamp(e * 2.5, 0, 1)).toFixed(3));
    }

    // Caption on the left: it scrolls in level with the top of the first still,
    // holds in the middle of the screen while the stills go by, then scrolls away
    // with the bottom of the last one (like a sticky heading).
    let asideOn = false;
    if (!mobile && cs.frames.length) {
      const h = cs.asideH, pin = (vh - h) / 2;
      const y = Math.min(Math.max(cs.galleryTop - py, pin), cs.galleryBottom - py - h);
      setStyle(cd.aside, 'transform', `translate3d(0,${y.toFixed(1)}px,0)`);
      asideOn = y < vh && y + h > 0;
    }
    if (asideOn) {
      let best = 0, bd = Infinity;
      cs.frames.forEach((f, j) => { const d = Math.abs(f.y - py + f.h / 2 - vh / 2); if (d < bd) { bd = d; best = j; } });
      const txt = `${pad(best + 1)} / ${pad(cs.frames.length)}`;
      if (cd.asideCount.textContent !== txt) cd.asideCount.textContent = txt;
    }

    if (view === 'case' && cs.ready && cs.maxStep > 0 && cs.current >= cs.maxStep - 0.25) advancePage();
    return vel;
  }

  // Where the hero plane sits on the stack side of the tween.
  function sideGeom(fadeIn) {
    if (cs.side === 'tile') {
      const g = tileGeom(cs.idx);
      return { rect: g.rect, zoom: CONFIG.zoom, parallax: g.parallax, radius: CONFIG.radius, focus: g.focus, alpha: fadeIn };
    }
    return { rect: [0, vh, vw, vh], zoom: 1.15, parallax: 0, radius: 0, focus: 1, alpha: 1 }; // 'below'
  }

  // The darkening behind the white title is drawn as part of the picture (see the
  // shader), so it moves, grows and bends with it. Opening, it comes in while the
  // picture is still moving quickly and is complete before the long, slow landing,
  // so the lighting never changes on a picture that is settling.
  const shadeFor = k => smooth(clamp((k - 0.1) / 0.7, 0, 1));
  const SHADE = {
    // [alpha at the edge, alpha at a point, that point, where it has faded out], as
    // fractions of the frame: from the left edge, and up from the bottom edge.
    wide: { x: [0.46, 0.2, 0.34, 0.6], y: [0.28, 0.14, 0.16, 0.32] },
    narrow: { x: [0, 0, 0.5, 1], y: [0.55, 0.15, 0.45, 0.7] } // phones: text sits low
  };

  function drawPage(now, fadeIn) {
    const s = pageY(Math.min(cs.current, cs.maxStep));
    // Animating out ('fade'), everything fades with the close and drifts up with the page.
    const fading = cs.side === 'fade';
    const a = fading ? cs.open : cs.alpha;
    const ty = s + cs.lift;

    // stills
    if (a > 0.002) for (const f of cs.frames) {
      const y = f.y - ty;
      if (y > vh || y + f.h < 0) continue;
      const m = f.it.m;
      updateMedia(m, now);
      // No parallax on project pages: each still shows its whole frame, fixed in place.
      R.draw({
        texture: m.texture, texW: m.texture.w, texH: m.texture.h,
        rect: [f.x, y, f.w, f.h], crop: f.it.crop,
        zoom: 1, parallax: 0,
        radius: CONFIG.radius, focus: 1, alpha: a
      });
    }

    // the next project's tile, growing to full screen
    const top = cs.nextTop - ty;
    if (a > 0.002 && top < vh) {
      const e = cs.expand, nm = media[mod(cs.idx + 1, N)];
      updateMedia(nm, now);
      R.draw({
        texture: nm.texture, texW: nm.texture.w, texH: nm.texture.h,
        rect: nextRect(top, e),
        zoom: lerp(CONFIG.zoom, 1, e),
        parallax: 0,
        radius: lerp(CONFIG.radius, 0, e), focus: 1, alpha: a,
        shade: shadeFor(e)
      });
    }

    // the hero — or the tile on its way to becoming it
    // Slow zoom as the hero scrolls away; starts flat so the swap from the
    // previous project's "next" tile doesn't change pace.
    const sf = clamp(s / vh, 0, 1) ** 2;
    const heroRect = [0, -Math.min(s, vh), vw, vh];
    const m = media[cs.idx];
    if (fading) {
      const rect = [0, heroRect[1] - cs.lift, vw, vh];
      if (rect[1] + rect[3] <= 0 || a <= 0.002) return;
      updateMedia(m, now);
      R.draw({ texture: m.texture, texW: m.texture.w, texH: m.texture.h, rect,
        zoom: 1 + 0.25 * sf, parallax: 0, radius: 0, focus: 1, alpha: a, shade: 1 });
      return;
    }
    const o = cs.open, A = sideGeom(fadeIn);
    const rect = lerpRect(A.rect, heroRect, o);
    // The title is white, so it only rises in once the picture is under it.
    if (cs.textDue && rect[0] <= cs.textAt[0] + 20 && rect[1] <= cs.textAt[1] - ty) {
      cs.textDue = false;
      showPageText(0);
    }
    if (rect[1] + rect[3] <= 0 || rect[1] >= vh) return;
    updateMedia(m, now);
    R.draw({
      texture: m.texture, texW: m.texture.w, texH: m.texture.h,
      rect,
      zoom: lerp(A.zoom, 1 + 0.25 * sf, o),
      parallax: lerp(A.parallax, 0, o),
      radius: lerp(A.radius, 0, o),
      focus: lerp(A.focus, 1, o),
      alpha: lerp(A.alpha, 1, o),
      shade: shadeFor(o)
    });
  }

  // ---------------------------------------------------------------- film player
  // The centred project's tile grows into a 16:9 frame (other tiles fade and part
  // around it) and its Vimeo film fades in on top once it's playing. Close, Esc or a
  // click anywhere off the film fades the film (and its sound) out, then the tile
  // shrinks back into the stack. The text on the left stays put throughout.
  const plEl = $('.player'), plBox = $('.player-box'), plClose = $('[data-player-close]');

  // Accepts '123456789', '123456789/abcdef1234' (unlisted), or any vimeo.com /
  // player.vimeo.com address for the video.
  function vimeoOf(p) {
    const m = String((p && p.vimeo) || '').trim().match(/(\d{6,})(?:\/([0-9a-f]{6,})|.*[?&]h=([0-9a-f]+))?/i);
    return m ? { id: m[1], hash: m[2] || m[3] || '' } : null;
  }
  const embedUrl = v => `https://player.vimeo.com/video/${v.id}?${v.hash ? 'h=' + v.hash + '&' : ''}` +
    'autoplay=1&loop=1&title=0&byline=0&portrait=0&dnt=1&playsinline=1#t=0s'; // always from the start

  // The film's frame: as wide as the stage allows, centred on the stack (phones: full width).
  function playerRect(i) {
    const a = Number(P[i].ratio) || 16 / 9;
    let w = mobile ? vw : stage.w * CONFIG.playerWidth, h = w / a;
    const maxH = vh * (mobile ? 0.62 : CONFIG.playerMaxHeight);
    if (h > maxH) { h = maxH; w = h * a; }
    const cx = mobile ? vw / 2 : stage.x + stage.w / 2, cy = mobile ? focusY : vh / 2;
    return [Math.round(cx - w / 2), Math.round(cy - h / 2), Math.round(w), Math.round(h)];
  }

  function tweenPlayer(to, dur, done) {
    pl.tween = { from: pl.open, to, t0: performance.now(), dur: reduceMotion ? 1 : dur, done };
  }
  function stepPlayer(now) {
    const t = pl.tween;
    if (!t) return;
    const k = clamp((now - t.t0) / t.dur, 0, 1);
    pl.open = lerp(t.from, t.to, EASE_RISE(k));
    if (k >= 1) { pl.tween = null; t.done && t.done(); }
  }

  // The film fades in once the tile has finished growing and the film is playing
  // (or has had long enough to load, e.g. when the browser won't autoplay it).
  function revealFilm() {
    if (!pl.grown || !pl.ready || pl.shown || pl.closing) return;
    pl.shown = true;
    pl.shownAt = performance.now();
    plEl.classList.add('is-on');
  }

  function openPlayer(i) {
    const v = vimeoOf(P[i]);
    if (!v || !stackLive()) return;
    const token = ++pl.token;
    Object.assign(pl, { idx: i, open: 0, grown: false, ready: false, shown: false, closing: false, openedAt: performance.now() });
    target = Math.round(current); // settle exactly on it while it grows
    snapPending = false;
    root.classList.add('is-playing', 'has-film');
    plEl.hidden = false;
    plEl.classList.remove('is-on', 'is-grown');

    // The film loads (and starts playing, hidden) in its final frame. With a mouse it
    // starts straight away; on touch screens (phones, tablets) loading the player
    // competes with the tile's growth, so it waits until most of that is done.
    const loadFilm = () => { if (token === pl.token) createFilm(i, v, token); };
    if (TOUCH && !reduceMotion) setTimeout(loadFilm, CONFIG.playerOpen * 0.6); else loadFilm();

    tweenPlayer(1, CONFIG.playerOpen, () => {
      if (token !== pl.token) return;
      pl.grown = true;
      plEl.classList.add('is-grown');
      revealFilm();
    });
    liveEl.textContent = `Playing ${P[i].title}.`;
  }

  function createFilm(i, v, token) {
    const f = document.createElement('iframe');
    f.src = embedUrl(v);
    f.allow = 'autoplay; fullscreen; picture-in-picture';
    f.allowFullscreen = true;
    f.title = `${P[i].title}: film`;
    plBox.appendChild(f);
    pl.frame = f;
    f.addEventListener('mouseenter', () => { pointer.onFilm = true; });
    f.addEventListener('mouseleave', () => { pointer.onFilm = false; });
    const ready = () => { if (token === pl.token) { pl.ready = true; revealFilm(); } };
    if (window.Vimeo && window.Vimeo.Player) {
      try {
        pl.player = new window.Vimeo.Player(f);
        pl.player.on('playing', ready);
        pl.player.ready().then(() => setTimeout(ready, 1500), ready);
        // Vimeo can pick up where a viewer left off: always start from 0:00.
        pl.player.ready()
          .then(() => pl.player && pl.player.getCurrentTime())
          .then(t => { if (t > 0.5 && pl.player) return pl.player.setCurrentTime(0); })
          .catch(() => {});
      } catch (e) { pl.player = null; }
    }
    f.addEventListener('load', () => setTimeout(ready, pl.player ? 3000 : 700));
    setTimeout(ready, 6000); // never leave it hidden
  }

  // Fade the sound with the picture, if the viewer has turned it on (touching the
  // volume of a muted Vimeo player unmutes it, so muted players are left alone).
  function fadeSound(p, ms) {
    if (!p) return;
    p.getMuted().then(muted => {
      if (muted) return;
      return p.getVolume().then(v0 => {
        const t0 = performance.now();
        const stepV = () => {
          const k = Math.min(1, (performance.now() - t0) / ms);
          p.setVolume(v0 * (1 - k)).catch(() => {});
          if (k < 1) setTimeout(stepV, 40);
        };
        stepV();
      });
    }).catch(() => {});
  }

  function removeFilm() {
    if (pl.player) { try { pl.player.destroy().catch(() => {}); } catch (e) { /* gone already */ } pl.player = null; }
    if (pl.frame) { pl.frame.remove(); pl.frame = null; }
    pointer.onFilm = false;
  }

  // `quick` skips waiting for the film to fade (e.g. switching to Contact).
  function closePlayer(quick) {
    if (pl.idx < 0 || (pl.closing && !quick)) return;
    const token = ++pl.token;
    const fading = pl.shown && !quick && !reduceMotion;
    pl.closing = true;
    root.classList.remove('has-film');
    plEl.classList.remove('is-on', 'is-grown');
    if (fading) fadeSound(pl.player, 400);
    const shrink = () => {
      if (token !== pl.token) return;
      removeFilm();
      tweenPlayer(0, CONFIG.playerClose, () => {
        if (token !== pl.token) return;
        Object.assign(pl, { idx: -1, closing: false, grown: false, ready: false, shown: false });
        plEl.hidden = true;
        root.classList.remove('is-playing');
      });
    };
    if (fading) setTimeout(shrink, 420); else shrink();
  }

  plClose.addEventListener('click', () => closePlayer());
  // A click anywhere off the film closes it (not the click that opened it).
  window.addEventListener('click', e => {
    if (pl.idx < 0 || pl.closing || performance.now() - pl.openedAt < 400) return;
    if (e.target.closest && e.target.closest('.player-box')) return;
    closePlayer();
  });

  function openProject(i) {
    if (i < 0) return;
    const p = P[i];
    if (p.link) { window.location.href = p.link; return; }
    if (!CONFIG.projectPages) { openPlayer(i); return; }
    location.hash = '#work/' + slugOf(p);
  }

  // ---------------------------------------------------------------- views
  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (h === 'about' || h === 'contact') return { view: 'about' };
    const m = CONFIG.projectPages && h.match(/^work\/(.+)$/);
    if (m) {
      const i = P.findIndex(p => slugOf(p) === m[1]);
      if (i >= 0) return { view: 'case', index: i };
    }
    return { view: 'work' };
  }

  let viewToken = 0;
  function setView(v, idx, first) {
    const prev = view;
    if (v === prev && (v !== 'case' || idx === cs.idx)) return;
    const token = ++viewToken;
    closePlayer(true);
    view = v;
    root.dataset.view = v;
    const tab = v === 'about' ? 'about' : 'work';
    navLinks.forEach(a => {
      if (a.dataset.viewLink === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    document.title = v === 'about' ? `${siteName} // Contact` : v === 'case' ? `${siteName} // ${P[idx].title}` : baseTitle;
    projectEl.inert = listEl.inert = ticksEl.inert = v !== 'work';
    if (dragging) { dragging = null; root.classList.remove('is-dragging'); }
    // Leaving the landing screen or an entrance part-way (e.g. the address changed).
    if (intro.on) endIntro();
    if (ent || stackHold) cancelEntrance();

    // Whatever is on the left leaves first; the next text starts once it has gone.
    let gone = Promise.resolve();
    if (prev === 'work') gone = hideText(1);
    if (prev === 'about') { gone = hideAbout(); portraitOut(); }
    if (prev === 'case' && v !== 'case') gone = closePage(v);

    // Wider screens pan between Work and Contact. The text column rides along: the
    // old text leaves as the pan sets off and the new text rises in as it slows.
    const panning = !mobile && !first && !reduceMotion;
    const vt0 = performance.now(), textAt = panning ? CONFIG.panDuration * 0.4 : 40;
    if (v === 'about' || prev === 'about') {
      if (panning) tweenPan(v === 'about' ? 1 : 0);
      else { pan = v === 'about' && !mobile ? 1 : 0; panTween = null; }
    }

    if (v === 'about') {
      portraitIn(first ? 300 : prev === 'case' ? 320 : 140);
      gone.then(() => { if (token === viewToken) showAbout(first ? 450 : Math.max(40, textAt - (performance.now() - vt0))); });
    } else if (v === 'case') {
      // Grow out of its tile if the stack is showing; otherwise rise from below.
      openPage(idx, prev === 'work' && !first && stackAlpha > 0.5 ? 'tile' : 'below');
    } else {
      // Back from About with the stack fully gone: bring it back up from below.
      if (prev === 'about' && stackAlpha < 0.08 && !reduceMotion) {
        liftPx = prevLiftPx = 0;
        introPx = prevIntroPx = vh * 0.45;
      }
      textDir = 1;
      // (From a project page the text waits for the stack's entrance instead.)
      if (prev !== 'case') textHoldUntil = performance.now() + (prev === 'about' && panning ? textAt : 240);
    }
  }
  const route = () => { const r = parseHash(); setView(r.view, r.index); };

  function tweenPan(to) { panTween = { from: pan, to, t0: performance.now(), dur: CONFIG.panDuration }; }
  let panCss = '', panTextCss = '', panOn = false;
  function stepPan(now) {
    if (panTween) {
      const k = clamp((now - panTween.t0) / panTween.dur, 0, 1);
      pan = lerp(panTween.from, panTween.to, EASE_PAGE(k));
      if (k >= 1) panTween = null;
    } else pan = view === 'about' && !mobile ? 1 : 0;
    panPx = mobile ? 0 : Math.round(pan * stage.w * 10) / 10;
    const css = panPx + 'px', textCss = (mobile ? 0 : Math.round(pan * textShift * 10) / 10) + 'px';
    if (css !== panCss) { panCss = css; root.style.setProperty('--pan', css); }
    if (textCss !== panTextCss) { panTextCss = textCss; root.style.setProperty('--pan-text', textCss); }
    if ((pan > 0.001) !== panOn) { panOn = !panOn; root.classList.toggle('has-pan', panOn); }
  }

  // The backdrop (see GLOW_FS in stack.js): a contour map from Perlin noise. Moving
  // slowly through the noise's third axis makes the hills rise, merge and split. It
  // is revealed as the landing clip slides off it and stays on through Contact,
  // sliding a little with the pan. Scrolling also pushes it through z: down runs the map on faster,
  // up runs it backwards.
  let backAmt = 0, mapZ = 0, mapCur = 0;
  function backdrop(dt, now) {
    const lit = !intro.on || intro.leaving;   // off only on the landing screen
    // Once the clip starts to leave, the map is already there in full underneath it,
    // so the clip slides off to reveal it rather than it fading up afterwards.
    if (intro.on && intro.leaving) backAmt = CONFIG.backdrop;
    else backAmt = damp(backAmt, lit ? CONFIG.backdrop : 0, lit ? 1.6 : 3, dt);
    const moved = current - mapCur;
    mapCur = current;
    if (!reduceMotion) {
      mapZ += dt * CONFIG.map.speed;
      // the stack is re-based now and then (landing, parking): ignore those jumps
      if (Math.abs(moved) < 0.4) mapZ += moved * CONFIG.map.scrollZ;
    }
    const left = textLeft + pan * textShift;
    return {
      amt: backAmt * (1 - cs.open),
      band: mobile ? [-1e4, -1e4] : [left, left + (view === 'about' || pan > 0.5 ? textWideC : textWide)],
      z: 7.3 + mapZ,
      offset: [-pan * textShift * 0.5, 0],
      map: CONFIG.map
    };
  }

  // ---------------------------------------------------------------- loop
  const cur = { x: 0, y: 0, mode: '', label: '', film: false };
  let lastT = performance.now();
  let t0 = lastT;

  function tick(now) {
    frameNo++;
    if (frameNo % 15 === 0) pauseOffscreenVideos();
    const dt = clamp((now - lastT) / 1000, 0.001, 0.05);
    lastT = now;

    if (snapPending && !dragging && now - lastInput > CONFIG.snapDelay) {
      snapPending = false;
      target = snapTo(target, inputDir);
    }

    current = damp(current, target, dragging && dragging.moved ? CONFIG.dragDamping : CONFIG.damping, dt);
    if (Math.abs(target - current) < 0.0004) current = target;
    if (ent) stepEntrance(now);
    else {
      introPx = damp(introPx, 0, 2.6, dt);
      if (introPx < 0.3) introPx = 0;
    }
    updateIntro();

    // On Contact the stack pans off to the right (wider screens) or fades, lifting
    // away (phones). It fades behind a project page.
    stepPan(now);
    const onWork = view === 'work';
    const stackOn = (onWork && !stackHold) || (view === 'case' && cs.side === 'tile') || (view === 'about' && !mobile);
    stackAlpha = damp(stackAlpha, stackOn ? 1 : 0, stackOn ? 3.6 : 6, dt);
    liftPx = damp(liftPx, 0, 4, dt); // (phones used to lift the stack on Contact; it now just fades in place)

    stepTween(now);
    stepPlayer(now);
    const pageVel = updatePage(dt);

    // Velocity → bend (stack scroll on the stack, page scroll on a project page)
    const projVel = (current - prevCurrent) / dt; // projects / s, for the text
    const stackVel = ((current - prevCurrent) * step + (prevIntroPx - introPx) + (prevLiftPx - liftPx)) / dt;
    prevCurrent = current;
    prevIntroPx = introPx;
    prevLiftPx = liftPx;
    const velPx = lerp(stackVel, pageVel * CONFIG.pageBend, cs.open);
    const bendTarget = clamp((velPx / vh) * CONFIG.bendGain, -CONFIG.bendMax, CONFIG.bendMax);
    bend = damp(bend, bendTarget, CONFIG.bendDamping, dt);
    if (Math.abs(bend) < 1e-5) bend = 0;

    // The centred project is `active` straight away. Its text follows in two steps:
    // the old text leaves as soon as the project changes, and the new text only
    // rises in once that has finished and the stack has slowed, so a fast flick
    // through several projects doesn't flash every title on the way past.
    active = mod(Math.round(current), N);
    if (Math.abs(projVel) > 0.05) textDir = projVel > 0 ? 1 : -1;
    if (onWork) {
      if (textPhase === 'in' && active !== shown) hideText(textDir);
      else if (textPhase === 'empty' && !aboutLeaving && now > textHoldUntil &&
               Math.abs(projVel) < T.resumeSpeed) showText(active, textDir);
    }

    for (let i = 0; i < N; i++) {
      const s = smooth(clamp(1 - Math.abs(wrap(i - current)), 0, 1)).toFixed(3);
      if (tickFills[i]._s !== s) { tickFills[i]._s = s; tickFills[i].style.transform = `scaleX(${s})`; }
    }

    updateMarker();

    // cursor: a dot over the stack, a pill naming what a click does over a tile, and
    // "Close" anywhere off the film while one is open.
    const live = stackLive();
    const fine = pointer.type === 'mouse';
    const playing = pl.idx >= 0 && !pl.closing && view === 'work';
    if (fine && pointer.inWin && frameNo % 3 === 0 && !dragging) {
      const el = document.elementFromPoint(pointer.x, pointer.y);
      if (el) {
        pointer.over = stageEl.contains(el);
        if (el.tagName === 'IFRAME') pointer.onFilm = true;
      }
    }
    // Near or on the film the Close pill steps aside for the normal pointer (Vimeo's
    // own, on the film). "Near" also covers the pointer having gone quiet close to it,
    // which is what moving onto the film looks like from here.
    let nearFilm = false;
    if (playing) {
      const F = playerRect(pl.idx);
      const dist = Math.hypot(Math.max(F[0] - pointer.x, 0, pointer.x - F[0] - F[2]),
                              Math.max(F[1] - pointer.y, 0, pointer.y - F[1] - F[3]));
      nearFilm = pointer.onFilm || dist <= 40 || (now - pointer.t > 150 && dist <= 200);
    }
    const filmCur = playing && fine && pointer.inWin && !nearFilm;
    if (filmCur !== cur.film) { cur.film = filmCur; root.classList.toggle('film-cursor', filmCur); }
    const onStack = fine && pointer.inWin && pointer.over && view === 'work' && !intro.on && !ent && !stackHold;
    const hovered = live && onStack && !dragging ? frameAt(pointer.x, pointer.y) : -1;
    const mode = playing ? (filmCur ? 'frame' : '')
      : !onStack ? '' : dragging && dragging.moved ? 'drag' : hovered >= 0 ? 'frame' : 'dot';
    if (mode && !cur.mode) { cur.x = pointer.x; cur.y = pointer.y; }
    cur.x = damp(cur.x, pointer.x, 20, dt);
    cur.y = damp(cur.y, pointer.y, 20, dt);
    cursorEl.style.transform = `translate3d(${cur.x.toFixed(1)}px,${cur.y.toFixed(1)}px,0)`;
    if (mode !== cur.mode) { cur.mode = mode; cursorEl.dataset.mode = mode; }
    if (playing || hovered >= 0) {
      const p = P[hovered];
      const label = playing ? 'Close'
        : hovered !== active || hitCopy ? 'View'
        : CONFIG.projectPages || p.link ? 'Open'
        : vimeoOf(p) ? 'View' : 'Coming soon';
      if (label !== cur.label) { cur.label = label; cursorLabel.textContent = label; }
    }

    for (let k = 0; k < 3; k++) bgRGB[k] = damp(bgRGB[k], bgTarget[k], 5, dt);

    // The lens is centred on the stack, or on the screen while a page or the
    // landing clip fills it.
    const o = cs.open;
    const lens = Math.max(o, intro.on ? clamp(1 + intro.top / vh, 0, 1) : 0);
    lensC[0] = lerp(stage.x + stage.w / 2 + panPx, vw / 2, lens); lensC[1] = lerp(focusY, vh / 2, lens);
    lensE[0] = lerp(stage.w / 2, vw / 2, lens); lensE[1] = vh / 2;

    // While a film is open and has settled, nothing behind it changes: stop redrawing
    // the canvas (it keeps showing its last frame) so the processor and graphics are
    // free for the film. Closing it, or a resize, wakes it again.
    const still = pl.idx >= 0 && pl.shown && !pl.tween && !pl.closing && now - pl.shownAt > 800 && !redraw;
    redraw = false;
    if (R && !still) {
      R.begin({
        center: lensC, extent: lensE, room: CONFIG.backdrop > 0 ? backdrop(dt, now) : null,
        bend, time: reduceMotion ? 0 : now / 1000, grain: CONFIG.grain, mute: CONFIG.mute, bg: bgRGB,
        shadeX: (mobile ? SHADE.narrow : SHADE.wide).x, shadeY: (mobile ? SHADE.narrow : SHADE.wide).y
      });
      const fadeIn = reduceMotion ? 1 : clamp((now - t0 - 100) / 800, 0, 1);
      const alpha = fadeIn * stackAlpha * (1 - o);
      // A film opening: the other tiles fade and part to make room for its frame.
      const po = pl.idx >= 0 ? pl.open : 0;
      const PR = pl.idx >= 0 ? playerRect(pl.idx) : null;
      const part = PR ? Math.max(0, PR[3] - frameH) / 2 * 1.4 * po : 0;
      if (ent && alpha > 0.002) drawEntrance(now, alpha);
      else for (const c of COPIES) for (let i = 0; i < N && alpha * (1 - po) > 0.002; i++) {
        if (i === cs.idx && !c) continue; // drawn as the page's hero instead
        if (i === pl.idx && !c) continue; // drawn last, on top (below)
        const g = tileGeom(i, c);
        const y = g.cy + Math.sign(g.cy - focusY) * part;
        if (y + frameH < 0 || y - frameH > vh) continue;
        const m = media[i];
        updateMedia(m, now);
        R.draw({
          texture: m.texture, texW: m.texture.w, texH: m.texture.h,
          rect: [g.rect[0], y - frameH / 2, g.rect[2], g.rect[3]],
          zoom: CONFIG.zoom,
          // +1 entering at the bottom → −1 leaving at the top
          parallax: g.parallax,
          radius: CONFIG.radius,
          focus: g.focus,
          alpha: alpha * (1 - po)
        });
      }
      if (PR && !ent && alpha > 0.002) {
        const g = tileGeom(pl.idx), m = media[pl.idx];
        updateMedia(m, now);
        R.draw({
          texture: m.texture, texW: m.texture.w, texH: m.texture.h,
          rect: lerpRect(g.rect, PR, po),
          zoom: lerp(CONFIG.zoom, 1, po),
          parallax: g.parallax * (1 - po),
          radius: CONFIG.radius,
          focus: lerp(g.focus, 1, po),
          alpha
        });
      }
      if (PR) {
        setStyle(plBox, 'transform', `translate3d(${PR[0]}px,${PR[1]}px,0)`);
        setStyle(plBox, 'width', PR[2] + 'px');
        setStyle(plBox, 'height', PR[3] + 'px');
      }
      if (cs.idx >= 0) drawPage(now, fadeIn);
      drawIntro(now);
    }

    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- init
  window.addEventListener('resize', layout);
  window.addEventListener('hashchange', route);
  readBg(true);
  function begin() {
    layout();
    root.dataset.view = 'work';
    const start = parseHash();
    if (start.view !== 'work') {
      stackAlpha = 0;
      setView(start.view, start.index, true);
    } else if (introOn) {
      showIntro();
    } else {
      startEntrance('intro'); // no landing clip: the stack does its run-through on its own
    }
    root.classList.add('is-ready');
    t0 = lastT = performance.now();
    requestAnimationFrame(tick);
  }
  // Start once the typeface has arrived, so no text is laid out or revealed in a
  // stand-in font, but never wait more than a second for it on a slow connection.
  // If it turns up after that, the open project page is measured again.
  const face = getComputedStyle(root).getPropertyValue('--font').trim();
  const fontIn = document.fonts && face
    ? Promise.race([document.fonts.load(`600 16px ${face}`), new Promise(r => setTimeout(r, 1000))]).catch(() => {})
    : Promise.resolve();
  fontIn.then(begin);
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { layout(); });

  // Handy for tuning in the console: window.__stack.CONFIG.damping = 2.5
  window.__stack = {
    CONFIG, go, goTo, setView, openProject,
    get prefetched() { return [...prefetched].sort(); },
    get state() {
      return { target, current, bend, active, view, text: textPhase, shown,
        intro: { on: intro.on, leaving: intro.leaving, top: intro.top },
        entrance: ent ? { kind: ent.kind, tiles: ent.K, offset: introPx } : null, hold: stackHold,
        player: { idx: pl.idx, open: pl.open, grown: pl.grown, ready: pl.ready, shown: pl.shown, closing: pl.closing },
        backdrop: { amt: backAmt },
        page: { idx: cs.idx, open: cs.open, scroll: cs.current, target: cs.target, maxStep: cs.maxStep, max: cs.max, expand: cs.expand, ready: cs.ready } };
    }
  };
})();
