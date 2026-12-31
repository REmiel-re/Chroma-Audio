// Fullscreen only. Both modes share the player's animation clock and one camera.
const fullscreenMotion = (() => {
  const backdrop = $("#motionBackdrop"), plane = $("#motionPlane"), lyrics = $("#lyricPlane");
  const power = .618, idleDelay = 5000, enterDuration = 900;
  let enterTime = 0;
  let enabled = false, held = false, lastInput = 0, split = 0;
  const point = () => ({ x: 0, y: 0 });
  const pointer = point(), aim = point(), from = point();
  const common = point(), back = point(), ring = point(), text = point();
  let automatic = false, blend = 1, duration = 360;

  // Plan one point ahead so adjacent cubic curves share a velocity, not a stop.
  let shot = null;
  function waypoint(heading) {
    const radius = .50 + Math.random() * .32;
    return { x: Math.cos(heading) * radius, y: Math.sin(heading) * radius, heading };
  }
  function leg(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    return { x: dx / length, y: dy / length, duration: 5000 + 4300 * length };
  }
  function nextShot(previous) {
    const from = previous?.to || point();
    const to = previous?.next || waypoint(Math.random() * 2 * Math.PI);
    const incoming = leg(from, to), duration = incoming.duration;
    let next, outgoing;
    // Reject abrupt reversals. Fall back to a quarter turn in the same direction.
    for (let i = 0; i <= 8; i++) {
      const turn = from.x * to.y - from.y * to.x;
      const sign = i === 8 ? (turn < 0 ? -1 : 1) : (Math.random() < .5 ? -1 : 1);
      next = waypoint(to.heading + sign * (i === 8 ? Math.PI / 2 : .95 + Math.random() * 1.37));
      outgoing = leg(to, next);
      if (incoming.x * outgoing.x + incoming.y * outgoing.y > -.75) break;
    }
    const tx = incoming.x + outgoing.x, ty = incoming.y + outgoing.y, len = Math.hypot(tx, ty);
    const ux = tx / len, uy = ty / len;
    // Bound both handles by the distance to the unit circle along the tangent.
    const dot = Math.abs(to.x * ux + to.y * uy);
    const room = Math.sqrt(1 - to.x * to.x - to.y * to.y + dot * dot) - dot;
    const speed = Math.min(.084 + .028 * Math.random(), .95 * room * 3000 / Math.max(duration, outgoing.duration));
    const velocity = { x: ux * speed, y: uy * speed };
    const start = previous?.velocity || { x: incoming.x * .084, y: incoming.y * .084 };
    const k = duration / 3000;
    return {
      from, to, next, velocity, duration, elapsed: 0,
      c1: { x: from.x + start.x * k, y: from.y + start.y * k },
      c2: { x: to.x - velocity.x * k, y: to.y - velocity.y * k },
    };
  }
  function wander(dt) {
    if (!shot) shot = nextShot();
    shot.elapsed += dt;
    while (shot.elapsed >= shot.duration) {
      const remainder = shot.elapsed - shot.duration;
      shot = nextShot(shot);
      shot.elapsed = remainder;
    }
    const { from, c1, c2, to } = shot, t = shot.elapsed / shot.duration, a = 1 - t;
    return {
      x: .9 * (a*a*a*from.x + 3*a*a*t*c1.x + 3*a*t*t*c2.x + t*t*t*to.x),
      y: .74 * (a*a*a*from.y + 3*a*a*t*c1.y + 3*a*t*t*c2.y + t*t*t*to.y),
    };
  }

  function activity() {
    lastInput = performance.now();
  }
  function center() {
    held = false;
    pointer.x = pointer.y = 0;
    activity();
  }
  // Observe the whole fullscreen surface, including native controls. Never
  // capture the pointer itself: buttons and the volume slider own their input.
  function followPointer(e) {
    if (!enabled) return;
    if (e.pointerType === "touch" && e.target.closest("#fsDock,#fxMenu")) return;
    if (e.type === "pointerdown") held = true;
    activity();
    pointer.x = Math.min(1, Math.max(-1, 2 * e.clientX / innerWidth - 1));
    pointer.y = Math.min(1, Math.max(-1, 2 * e.clientY / innerHeight - 1));
  }
  for (const type of ["pointermove", "pointerdown"])
    visualEl.addEventListener(type, followPointer, {capture: true, passive: true});
  window.addEventListener("pointerup", e => {
    if (!enabled) return;
    held = false;
    if (e.pointerType === "touch") center();
    else activity();
  });
  visualEl.addEventListener("pointerleave", center);
  visualEl.addEventListener("wheel", activity, { passive: true });
  window.addEventListener("pointercancel", center);
  window.addEventListener("blur", center);
  document.addEventListener("visibilitychange", center);
  document.addEventListener("keydown", activity);

  // Apply layout before the player's fullscreen resize and lyric measurements.
  document.addEventListener("fullscreenchange", () => {
    enabled = document.fullscreenElement === visualEl && parallaxEnabled;
    visualEl.classList.toggle("motion", enabled);
    visualEl.classList.toggle("ribbon-motion", enabled && visualMode === "ribbon");
    center();
    enterTime = 0;
    split = 0;
    shot = null;
    automatic = false;
    blend = 1;
    for (const p of [aim, from, common, back, ring, text]) p.x = p.y = 0;
    for (const el of [plane, canvas, lyrics, backdrop]) {
      el.style.removeProperty("transform");
      el.style.removeProperty("transform-origin");
    }
    poses.clear();
    lastDrift = "";
  }, true);

  function updateAim(dt, now) {
    const idle = idleMotionEnabled && !held && !document.hidden &&
      now - lastInput >= idleDelay && isPlaybackActive();
    // Blend absolute targets, never add the idle path to the last pointer pose.
    const target = idle ? wander(dt) : pointer;
    if (idle !== automatic) {
      automatic = idle;
      Object.assign(from, aim);
      blend = 0;
      duration = idle ? 1600 + 1400 * Math.hypot(target.x - aim.x, target.y - aim.y) : 360;
    }
    blend = Math.min(1, blend + dt / duration);
    const t = blend * blend * (3 - 2 * blend);
    aim.x = from.x + (target.x - from.x) * t;
    aim.y = from.y + (target.y - from.y) * t;
  }

  const poses = new Map();
  let lastDrift = "";
  function pose(el, tx, ty, z, pitch, yaw, roll, ox = 50, oy = 50) {
    const origin = ox.toFixed(3) + "% " + oy.toFixed(3) + "%";
    const transform = `translate3d(${tx.toFixed(3)}%,${ty.toFixed(3)}%,${z.toFixed(2)}px) rotateX(${pitch.toFixed(2)}deg) rotateY(${yaw.toFixed(2)}deg) rotateZ(${roll.toFixed(2)}deg)`;
    const prev = poses.get(el);
    if (prev?.origin !== origin) el.style.transformOrigin = origin;
    if (prev?.transform !== transform) el.style.transform = transform;
    if (prev?.origin !== origin || prev?.transform !== transform)
      poses.set(el, { origin, transform });
  }
  function follow(p, gain, dt, lag) {
    const k = 1 - Math.exp(-dt / lag);
    p.x += (aim.x * power * gain - p.x) * k;
    p.y += (aim.y * power * gain - p.y) * k;
  }
  function frame(dt, now, w, h) {
    if (!enabled || !visualEnabled) return;
    // Start with a flat frame even if fullscreen negotiation took a while.
    // The same ease controls both the resting angles and live pointer response.
    const t = enterTime / enterDuration;
    const reveal = t * t * t * (10 + t * (6 * t - 15));
    enterTime = Math.min(enterDuration, enterTime + dt);
    updateAim(dt, now);
    follow(common, 1, dt, 112);
    follow(back, 1, dt, 215);
    const scale = (1 + .08 * reveal) / 1.08;
    const drift = `translate3d(${(-back.x * 2.55 * reveal).toFixed(3)}%,${(-back.y * 2.65 * reveal).toFixed(3)}%,0) scale(${scale.toFixed(5)})`;
    if (lastDrift !== drift) backdrop.style.transform = lastDrift = drift;

    // Reuse ring-shift's layout decision, including pending lyrics on track changes.
    const pair = visualMode === "ring" && visualEl.classList.contains("ring-left") && w / h >= 1.08;
    const target = pair ? 1 : 0;
    split += (target - split) * (1 - Math.exp(-dt / 95));
    if (Math.abs(split - target) < .0001) split = target;
    const gain = (1 - split) * reveal;
    const x = common.x * gain, y = common.y * gain;
    pose(plane, x * 4.6, y * 4.9, 0, -y * 10, x * 13, -x * 1.5);
    if (visualMode !== "ring") return;

    const focus = .10 * Math.tanh(aim.x * 1.8);
    follow(ring, .68 - focus, dt, 120);
    follow(text, .68 + focus, dt, 210);
    const s = split * reveal, room = Math.min(1, Math.max(.2, (w / h - 1) * 1.6));
    pose(canvas, s * room * (-3.2 + ring.x * 5.8), s * ring.y * 5.8, s * w * .032,
      -s * ring.y * 11, s * (15 + ring.x * 13), -s * ring.x * 1.65, 50 - s * 100 / 6, 50 - s);
    pose(lyrics, s * text.x * 4.7, s * text.y * 4.7, -s * w * .012,
      -s * text.y * 7, s * (-15 * (1 - .2 * s) + text.x * 8), -s * text.x * .85, 50 + s * 25, 50 - s);
  }
  return { frame };
})();
