/* PEW1 — Graffiti aerosol background.
   A 2D canvas spray-can system: stipple particles with a dense core and a soft
   misty halo (like a real spray cone), plus occasional drips that slide and taper.
   Subtle spray-orange mist over a near-black navy wall. Mobile-friendly (2D canvas).
   Exposes window.PEW1Aerosol.init(canvas, opts) -> { destroy }.  */
(function () {
  'use strict';

  function init(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    var isMobile = Math.min(window.innerWidth, window.innerHeight) < 720;
    var dpr = Math.min(window.devicePixelRatio || 1, opts.maxDPR || (isMobile ? 1.5 : 2));

    // brand colors
    var BASE_TOP = opts.baseTop || [10, 15, 46];   // #0A0F2E navy
    var BASE_BOT = opts.baseBot || [5, 6, 10];      // #05060A near-black
    var ORANGE = opts.orange || [255, 122, 0];      // #FF7A00
    var BONE = opts.bone || [245, 244, 240];        // #F5F4F0

    // tuning (kept subtle so text stays legible)
    var INTENSITY = opts.intensity != null ? opts.intensity : 1;     // global spray opacity
    var FADE = opts.fade != null ? opts.fade : 0.018;                // how fast old spray fades to base
    var DENSITY = (opts.density != null ? opts.density : 1) * (isMobile ? 0.6 : 1);

    var W = 0, H = 0;
    function resize() {
      var cw = canvas.clientWidth || window.innerWidth;
      var ch = canvas.clientHeight || window.innerHeight;
      W = Math.max(2, Math.floor(cw * dpr));
      H = Math.max(2, Math.floor(ch * dpr));
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W; canvas.height = H;
        paintBase(1); // hard reset to base
      }
    }

    function baseColorAt(ny) {
      // ny 0 (top) .. 1 (bottom)
      var t = Math.max(0, Math.min(1, ny));
      return [
        BASE_TOP[0] + (BASE_BOT[0] - BASE_TOP[0]) * t,
        BASE_TOP[1] + (BASE_BOT[1] - BASE_TOP[1]) * t,
        BASE_TOP[2] + (BASE_BOT[2] - BASE_TOP[2]) * t,
      ];
    }

    // draw the base wall (or fade toward it)
    function paintBase(alpha) {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(' + BASE_TOP[0] + ',' + BASE_TOP[1] + ',' + BASE_TOP[2] + ',' + alpha + ')');
      g.addColorStop(1, 'rgba(' + BASE_BOT[0] + ',' + BASE_BOT[1] + ',' + BASE_BOT[2] + ',' + alpha + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    resize();
    paintBase(1);

    // ---- spray-cone stipple ----
    // lays a soft misty dab at (x,y): dense speckle core + sparse outer mist
    function dab(x, y, radius, strength, hue) {
      var n = Math.floor(radius * 0.7 * DENSITY * strength) + 8;
      for (var i = 0; i < n; i++) {
        // bias toward center (core dense, edges misty)
        var rr = Math.pow(Math.random(), 1.7);
        var ang = Math.random() * Math.PI * 2;
        var r = rr * radius;
        var px = x + Math.cos(ang) * r;
        var py = y + Math.sin(ang) * r;
        // alpha falls off toward the edge -> soft halo
        var edge = 1 - rr;
        var a = (0.10 + 0.30 * edge) * strength * INTENSITY;
        // most specks orange; a few pale highlights for grain shimmer
        var col = ORANGE;
        if (Math.random() < 0.06) col = BONE, a *= 0.5;
        var size = Math.random() < 0.8 ? (0.7 + Math.random() * 1.4) : (1.6 + Math.random() * 1.8);
        ctx.fillStyle = 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + a.toFixed(3) + ')';
        ctx.fillRect(px, py, size, size);
      }
    }

    // continuous stroke between two points (so fast moves stay connected)
    function strokeSpray(x0, y0, x1, y1, radius, strength, hue) {
      var dx = x1 - x0, dy = y1 - y0;
      var dist = Math.hypot(dx, dy);
      var steps = Math.max(1, Math.floor(dist / (radius * 0.35)));
      for (var i = 0; i <= steps; i++) {
        var t = i / steps;
        dab(x0 + dx * t, y0 + dy * t, radius, strength, hue);
      }
    }

    // ---- drips (the graffiti tell) ----
    var drips = [];
    function spawnDrip(x, y) {
      drips.push({
        x: x, y: y,
        vy: (0.3 + Math.random() * 0.5) * dpr,
        w: (0.8 + Math.random() * 1.6) * dpr,
        life: 1,
        max: 60 + Math.random() * 120,
        age: 0,
      });
    }
    function updateDrips() {
      for (var i = drips.length - 1; i >= 0; i--) {
        var d = drips[i];
        var ny = d.y / H;
        d.vy += 0.012 * dpr;               // gravity
        var px = d.x, py = d.y;
        d.y += d.vy;
        d.age++;
        // taper width + fade as it runs out of paint
        var taper = 1 - d.age / d.max;
        if (taper <= 0) { drips.splice(i, 1); continue; }
        var a = 0.10 * taper * INTENSITY;
        ctx.strokeStyle = 'rgba(' + ORANGE[0] + ',' + ORANGE[1] + ',' + ORANGE[2] + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = Math.max(0.5, d.w * taper);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
        // tiny bead at the head
        if (Math.random() < 0.4) {
          ctx.fillStyle = 'rgba(' + ORANGE[0] + ',' + ORANGE[1] + ',' + ORANGE[2] + ',' + (a * 1.3).toFixed(3) + ')';
          ctx.fillRect(d.x - d.w * taper * 0.5, d.y, Math.max(0.6, d.w * taper), Math.max(0.6, d.w * taper));
        }
        if (d.y > H) drips.splice(i, 1);
      }
    }

    // ---- pointer ----
    var ptr = { x: -1, y: -1, lx: -1, ly: -1, active: false, speed: 0 };
    function onMove(cx, cy) {
      var rect = canvas.getBoundingClientRect();
      var x = (cx - rect.left) * dpr;
      var y = (cy - rect.top) * dpr;
      if (!ptr.active) { ptr.lx = x; ptr.ly = y; }
      ptr.x = x; ptr.y = y; ptr.active = true;
    }
    var mm = function (e) { onMove(e.clientX, e.clientY); };
    var tm = function (e) { if (e.touches[0]) onMove(e.touches[0].clientX, e.touches[0].clientY); };
    window.addEventListener('mousemove', mm, { passive: true });
    window.addEventListener('touchmove', tm, { passive: true });

    // ---- ambient wandering can (alive but calm when idle) ----
    var t0 = performance.now();
    var amb = { x: W * 0.5, y: H * 0.4, lx: W * 0.5, ly: H * 0.4 };

    // seed a few faint clouds so it isn't empty at load
    for (var s = 0; s < 10; s++) {
      dab(W * (0.1 + Math.random() * 0.8), H * (0.1 + Math.random() * 0.8), (50 + Math.random() * 70) * dpr, 0.7);
    }

    var running = true, rafId = null, lastT = performance.now();
    function frame(now) {
      if (!running) return;
      resize();
      // fade old spray gently toward the base wall -> ghostly trails
      var fadeA = FADE;
      paintBase(fadeA);

      // pointer spray
      if (ptr.active) {
        var sp = Math.hypot(ptr.x - ptr.lx, ptr.y - ptr.ly);
        ptr.speed = sp;
        var radius = (26 + Math.min(60, sp * 0.4)) * dpr;
        var strength = 0.6 + Math.min(0.8, sp / (40 * dpr));
        strokeSpray(ptr.lx, ptr.ly, ptr.x, ptr.y, radius, strength);
        // drips where the can lingers / sprays heavy
        if (sp < 6 * dpr && Math.random() < 0.04) spawnDrip(ptr.x + (Math.random() - 0.5) * radius, ptr.y + radius * 0.3);
        if (sp > 18 * dpr && Math.random() < 0.02) spawnDrip(ptr.x, ptr.y + radius * 0.4);
        ptr.lx = ptr.x; ptr.ly = ptr.y;
        // pointer goes idle if no events
        if (now - (ptr._t || 0) > 120) ptr.active = false;
        ptr._t = now;
      }

      // ambient slow lissajous spray
      var tt = (now - t0) * 0.00016;
      amb.lx = amb.x; amb.ly = amb.y;
      amb.x = W * (0.5 + 0.34 * Math.sin(tt * 1.1) * Math.cos(tt * 0.5));
      amb.y = H * (0.45 + 0.32 * Math.sin(tt * 0.8 + 1.2));
      strokeSpray(amb.lx, amb.ly, amb.x, amb.y, 40 * dpr, 0.5);
      if (Math.random() < 0.02) spawnDrip(amb.x, amb.y + 18 * dpr);

      updateDrips();

      rafId = requestAnimationFrame(frame);
    }
    rafId = requestAnimationFrame(frame);

    function onVis() {
      if (document.hidden) { running = false; if (rafId) cancelAnimationFrame(rafId); }
      else if (!running) { running = true; lastT = performance.now(); rafId = requestAnimationFrame(frame); }
    }
    document.addEventListener('visibilitychange', onVis);

    return {
      destroy: function () {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('mousemove', mm);
        window.removeEventListener('touchmove', tm);
        document.removeEventListener('visibilitychange', onVis);
      }
    };
  }

  window.PEW1Aerosol = { init: init };
})();
