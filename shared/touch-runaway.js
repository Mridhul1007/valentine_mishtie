/*
 * Runaway "No" button for phones.
 *
 * A phone has no cursor that can warn the button before a finger arrives, so instead:
 *  - while it sits next to Yes, the No button trembles nervously;
 *  - any touch near it makes it break loose and dash away from the finger
 *    (a touch right on it makes it jump to the far side of the screen);
 *  - once loose it keeps wandering around the screen, faster after every try,
 *    bouncing off the edges and keeping clear of the Yes button;
 *  - sliding a finger towards it makes it keep running ahead of the finger.
 *
 * Desktop behaviour (hover makes it jump) stays in each page; this only reacts to touch.
 *
 * Usage:
 *   const runaway = TouchRunaway({
 *     noBtn, yesBtn,
 *     isActive: () => true while No is still a "No" (not turned into a Yes),
 *     isShown:  () => true while the question is on screen,
 *     bounds:   () => ({ left, top, right, bottom }) area the button may use, in viewport px,
 *     detach:   () => make the button free-floating (position: fixed) — the engine sets left/top,
 *     attempt:  () => the page's reaction to a try (new text, bigger Yes, alarm, …),
 *     attempts: () => number of tries so far,
 *   });
 *   runaway.recentTouch()  // true right after a touch, to ignore the mouse/click events phones also send
 */
(function () {
  "use strict";

  var CSS =
    ".tr-nervous { animation: tr-nervous 1.8s ease-in-out infinite; }" +
    ".tr-free { position: fixed !important; transition: none !important; animation: none !important; margin: 0 !important; }" +
    "@keyframes tr-nervous {" +
    "  0%, 66%, 100% { transform: translate(0, 0) rotate(0deg); }" +
    "  70% { transform: translate(-3px, 0) rotate(-5deg); }" +
    "  74% { transform: translate(3px, -1px) rotate(5deg); }" +
    "  78% { transform: translate(-3px, 1px) rotate(-4deg); }" +
    "  82% { transform: translate(2px, 0) rotate(3deg); }" +
    "  86% { transform: translate(0, 0) rotate(0deg); }" +
    "}" +
    "@media (prefers-reduced-motion: reduce) { .tr-nervous { animation: none; } }";

  function TouchRunaway(o) {
    if (!document.getElementById("tr-style")) {
      var style = document.createElement("style");
      style.id = "tr-style";
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    var btn = o.noBtn;
    var free = false, stopped = false;
    var x = 0, y = 0, vx = 0, vy = 0;
    var last = 0, raf = 0, lastTouch = -Infinity, lastAttempt = -Infinity;

    var coarse = window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches;
    if (coarse) btn.classList.add("tr-nervous");

    function cruise() { return Math.min(60 + o.attempts() * 25, 280); }
    function place() { btn.style.left = x + "px"; btn.style.top = y + "px"; }

    function inflatedHit(px, py, r, pad) {
      return px >= r.left - pad && px <= r.right + pad && py >= r.top - pad && py <= r.bottom + pad;
    }
    function overlapsYes(nx, ny, w, h, pad) {
      var r = o.yesBtn.getBoundingClientRect();
      return nx + w > r.left - pad && nx < r.right + pad && ny + h > r.top - pad && ny < r.bottom + pad;
    }

    function release() {
      if (free) return;
      btn.classList.remove("tr-nervous");
      var r = btn.getBoundingClientRect();
      o.detach();
      btn.classList.add("tr-free");
      x = r.left;
      y = r.top;
      place();
      var a = Math.random() * Math.PI * 2;
      vx = Math.cos(a) * cruise();
      vy = Math.sin(a) * cruise();
      free = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }

    function stop() {
      stopped = true;
      free = false;
      cancelAnimationFrame(raf);
      btn.classList.remove("tr-free", "tr-nervous");
    }

    function tick(now) {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!o.isActive()) { stop(); return; }
      if (!o.isShown()) return;

      var b = o.bounds(), w = btn.offsetWidth, h = btn.offsetHeight;

      // Wander: small random turns.
      var turn = (Math.random() - 0.5) * 3 * dt, c = Math.cos(turn), s = Math.sin(turn);
      var nvx = vx * c - vy * s, nvy = vx * s + vy * c;
      vx = nvx;
      vy = nvy;

      // Dashes slow down to cruising speed; slow drifts speed up to it.
      var sp = Math.hypot(vx, vy) || 1, target = cruise();
      var ns = sp + (target - sp) * Math.min(1, dt * (sp > target ? 2.2 : 1.2));
      vx *= ns / sp;
      vy *= ns / sp;

      // Keep clear of the Yes button.
      if (overlapsYes(x, y, w, h, 24)) {
        var yr = o.yesBtn.getBoundingClientRect();
        var dx = x + w / 2 - (yr.left + yr.right) / 2, dy = y + h / 2 - (yr.top + yr.bottom) / 2;
        var d = Math.hypot(dx, dy) || 1;
        vx += (dx / d) * 1400 * dt;
        vy += (dy / d) * 1400 * dt;
      }

      x += vx * dt;
      y += vy * dt;
      if (x < b.left) { x = b.left; vx = Math.abs(vx); }
      if (x + w > b.right) { x = Math.max(b.left, b.right - w); vx = -Math.abs(vx); }
      if (y < b.top) { y = b.top; vy = Math.abs(vy); }
      if (y + h > b.bottom) { y = Math.max(b.top, b.bottom - h); vy = -Math.abs(vy); }
      place();
    }

    // Jump to the spot farthest from the finger that isn't on top of Yes.
    function jumpFar(px, py) {
      var b = o.bounds(), w = btn.offsetWidth, h = btn.offsetHeight, best = null, bestScore = -1;
      for (var i = 0; i < 30; i++) {
        var nx = b.left + Math.random() * Math.max(0, b.right - b.left - w);
        var ny = b.top + Math.random() * Math.max(0, b.bottom - b.top - h);
        var score = overlapsYes(nx, ny, w, h, 24) ? 0 : Math.hypot(nx + w / 2 - px, ny + h / 2 - py);
        if (score > bestScore) { bestScore = score; best = [nx, ny]; }
      }
      x = best[0];
      y = best[1];
      place();
    }

    function flee(px, py, direct) {
      release();
      if (direct) jumpFar(px, py);
      var w = btn.offsetWidth, h = btn.offsetHeight;
      var dx = x + w / 2 - px, dy = y + h / 2 - py, d = Math.hypot(dx, dy) || 1;
      var dash = 700 + o.attempts() * 60;
      vx = (dx / d) * dash;
      vy = (dy / d) * dash;
      var now = performance.now();
      if (now - lastAttempt > 650) {
        lastAttempt = now;
        o.attempt();
        if (!o.isActive()) stop();
      }
    }

    function onTouch(e) {
      lastTouch = performance.now();
      var starting = e.type === "touchstart";
      if (stopped || !o.isActive() || !o.isShown()) return;
      var r = btn.getBoundingClientRect();
      if (!r.width) return;
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var reach = Math.max(r.width, r.height) / 2 + 80;
      var yr = o.yesBtn.getBoundingClientRect();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        // Touches on Yes, or taps meant for another button (Back, sound…), don't count as going for No.
        if (starting && inflatedHit(t.clientX, t.clientY, yr, 0)) continue;
        var other = starting && t.target && t.target.closest ? t.target.closest("button, a, input") : null;
        if (other && other !== btn) continue;
        var onIt = inflatedHit(t.clientX, t.clientY, r, 6);
        if (onIt || Math.hypot(t.clientX - cx, t.clientY - cy) < reach) {
          flee(t.clientX, t.clientY, onIt);
          break;
        }
      }
    }

    document.addEventListener("touchstart", onTouch, { passive: true, capture: true });
    document.addEventListener("touchmove", onTouch, { passive: true, capture: true });

    return {
      handlesTouch: true,
      recentTouch: function () { return performance.now() - lastTouch < 800; },
      stop: stop,
    };
  }

  window.TouchRunaway = TouchRunaway;
})();
