// Injected test pilot: flies whole services through the public input layer only (input.hold / input.press), faster than real time.
(() => {
  const { game, input, live, ui, mission, radio } = window.__SIM__;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const P = (window.__PILOT__ = { t: 0, log: [], step: '', budget: 45, max: 200, stat: {}, skip: true, warp: true, manual: false, calls: [] });
  let cd = {};
  const once = (id, every = 1) => { if ((cd[id] ?? -99) < P.t - every) { cd[id] = P.t; input.press(id); return true; } return false; };
  const say = (m) => P.log.push(`${P.t.toFixed(0)}s ${m}`);
  const free = () => { for (const k of ['pitch', 'roll', 'yaw', 'throttle', 'wheelBrake']) input.hold(k, 0); };

  function ground(s, S) {
    const p = S.pose, e = s.end, along = (q) => { const a = Math.sin(q.heading), c = Math.cos(q.heading), dx = p.x - q.x, dz = p.z - q.z; return { v: dx * a + dz * c, lat: dx * c - dz * a }; };
    const steer = (h, k = 2.5) => clamp(wrap(h - S.heading) * k, -1, 1), keys = s.step?.keys ?? [], thr = (v) => input.hold('throttle', clamp((v - S.throttle) * 6, -1, 1));
    free();
    if (s.landing) {
      // Roll-out, then the stand
      if (keys.includes('spoilers')) { const L = s.land, a = along(L); thr(0); if (!S.spoilersOut) once('spoilers', 2); input.hold('yaw', steer(L.heading - clamp(a.lat / 90, -0.3, 0.3), 3)); if (S.speed < 45) input.hold('wheelBrake', 0.7); return; }
      if (live.path) return taxi(s, S, steer, thr, s.stand ? 25 : 0);
      if (keys.includes('engine')) { thr(0); input.hold('wheelBrake', 1); if (!S.parkingBrake) once('parkingBrake', 3); else if (S.anyRunning) once('engine', 15); return; }
      thr(0); input.hold('wheelBrake', 0.6);
      return;
    }
    if (!S.running.every(Boolean)) { if (!S.starting?.some?.(Boolean)) once('engine', 25); return; }
    if (live.call) once('radio', 3);
    if (live.path) return taxi(s, S, steer, thr, 0);
    if (!e) return;
    const a = along(e), lined = Math.abs(a.lat) < 9 && Math.abs(wrap(e.heading - S.heading)) < 0.14 && a.v > -40;
    if ((!lined || keys.includes('radio')) && !P.go) {
      if (S.parkingBrake) once('parkingBrake', 3);
      input.hold('yaw', steer(e.heading - clamp(a.lat / 45, -1, 1), 3));
      const v = lined ? 0 : 5;
      thr(S.speed < v ? 0.3 : 0); input.hold('wheelBrake', S.speed > v + 1 || !v ? 0.5 : 0);
      return;
    }
    P.go = true;
    if (S.parkingBrake) once('parkingBrake', 3);
    if (S.flapIndex < 1) once('flapsDown');
    thr(1);
    input.hold('yaw', steer(e.heading - clamp(a.lat / 80, -0.3, 0.3), 3));
    if (S.ias > s.spec.vRotate) { P.rot ??= { v: S.speed, d: a.v }; input.hold('pitch', clamp((0.17 - S.pitchAng) * 7, -1, 1)); }
  }
  function taxi(s, S, steer, thr, stop) {
    const p = S.pose, L = s.taxi, l = L[L.length - 1], q = s.pathAt(s.taxiS + s.spec.nose * 0.5 + 14), h = Math.atan2(q.x - p.x, q.z - p.z), e = Math.abs(wrap(h - S.heading)), far = Math.hypot(l.x - p.x, l.z - p.z);
    const v = stop && far < stop ? 0 : e > 0.25 ? 4 : far < 90 ? 6 : 12;
    if (S.parkingBrake) once('parkingBrake', 3);
    if (S.spoilersOut) once('spoilers', 3);
    input.hold('yaw', steer(h, 3));
    thr(S.speed < v ? 0.32 : 0);
    input.hold('wheelBrake', S.speed > v + 1 || !v ? 0.6 : 0);
    P.stat.offTaxi = Math.max(P.stat.offTaxi ?? 0, s.world.airports.some((a) => a.contains(p.x, p.z)) ? 0 : 1);
  }
  function air(s, S) {
    const A = s.auto, sp = s.spec, up = s.phase !== 'approach' && !s.established;
    free();
    if (live.call) once('radio', 3);
    if (!P.up) { P.up = { t: P.t, spd: S.ias }; say(`airborne at ${(S.ias * 1.944).toFixed(0)} kt`); }
    if (!A.on) {
      input.hold('pitch', clamp((0.15 - S.pitchAng) * 6 + S.angVel.x * 2, -1, 1));
      input.hold('roll', clamp((0 - S.rollAng) * 3, -1, 1));
      if (S.gearDown && !sp.fixedGear && S.agl > 25 && up) once('gear', 6);
      if (S.agl > 180) once('autopilot', 4);
      return;
    }
    // What the co-pilot of the assisted profile does by itself, the realistic pilot does by hand
    const u = sp.cls === 'light' ? 0.42 : sp.power === 'jet' ? 1 : 0.75, D = live.left;
    if (up) { if (S.gearDown && !sp.fixedGear && S.agl > 25 && S.vs > 1) once('gear', 6); if (S.flapIndex && S.ias > sp.vRotate * 1.28) once('flapsUp', 3); }
    if (s.phase === 'approach' && !A.appr) once('approach', 5);
    if (s.phase === 'approach' && S.assist !== 'beginner') {
      if (D < 26 * u && S.ias < sp.vApproach * 1.6 && S.flapIndex < 1) once('flapsDown', 2);
      if (s.established && D < 14 * u) { if (!S.gearDown) once('gear', 6); if (S.flapIndex < sp.flapSteps && S.ias < sp.vApproach * 1.4) once('flapsDown', 4); }
      if (S.ias > A.spd + 12 && S.throttle < 0.1 && !S.spoilersOut) once('spoilers', 4); else if (S.spoilersOut && S.ias < A.spd + 3) once('spoilers', 2);
    }
    if (P.skip && live.skip && s.phase === 'cruise') { if (once('skip', 20)) say(`skip at ${live.left.toFixed(0)} km left`); }
    else if (P.warp && s.warp < live.warpMax) once('warpUp', 0.4);
    const r = (P.stat.air ??= { alt: 0, kt: 0, gsMin: 9 });
    r.alt = Math.max(r.alt, Math.round(S.altitude)); r.kt = Math.max(r.kt, Math.round(S.tas * 1.944));
  }

  P.engage = () => {
    const s = game.session, orig = s.update.bind(s), D = 1 / 60;
    P.t = 0; P.log = []; P.step = ''; P.stat = {}; P.go = false; P.up = P.rot = null; cd = {}; P.phase = ''; P.calls = []; P.lastT = undefined;
    let n = 0, still = 0;
    s.update = () => {
      const t0 = performance.now();
      for (let i = 0; i < P.max && !s.ended && game.session === s && ui.get().screen === 'playing'; i++) {
        if (i) input.update(D);
        P.t += D;
        const S = s.sim, x = s.step?.text ?? '';
        if (x !== P.step) { P.step = x; say('· ' + x); }
        if (s.phase !== P.phase) { P.phase = s.phase; say(`[${s.phase}] ${live.left.toFixed(1)} km left, ${Math.round(S.altitude)} m, ${(S.ias * 1.944).toFixed(0)} kt`); }
        const R = radio.get().lines, last = R[R.length - 1];
        if (last && last.id !== P.lastLine) { P.lastLine = last.id; for (const l of R.slice(-2)) if (!P.calls.some((c) => c.id === l.id)) P.calls.push(l); }
        if (P.every && P.t - (P.lastT ?? -99) >= P.every) { P.lastT = P.t; say(`  ${s.phase} ${live.left.toFixed(0)} km (desc ${s.toDescent.toFixed(0)}) alt ${S.altitude.toFixed(0)}>${s.auto.alt.toFixed(0)} agl ${S.agl.toFixed(0)} ${(S.ias * 1.944).toFixed(0)}/${(s.auto.speedNow() * 1.944).toFixed(0)} kt vs ${S.vs.toFixed(1)} ${s.auto.lat}/${s.auto.vert} thr ${S.throttle.toFixed(2)} sp ${S.spoilersOut ? 1 : 0} x${s.warp.toFixed(0)}/${live.warpMax} fuel ${(S.fuel / 1000).toFixed(1)}`); }
        if (S.crashed) free(); else if (S.onGround) ground(s, S); else air(s, S);
        orig(D);
        still = S.onGround && S.speed < 0.2 && S.anyRunning && !s.ending ? still + D : 0;
        if (still > 60) { still = 0; P.stat.stuck = (P.stat.stuck ?? 0) + 1; say(`STUCK at ${S.pose.x.toFixed(0)},${S.pose.z.toFixed(0)}`); }
        const q = S.pose;
        if (!Number.isFinite(q.x + q.y + q.z)) { P.log.push('NaN'); s.finish(false, 'NaN'); break; }
        if (performance.now() - t0 > P.budget) break;
      }
      n++;
    };
  };
  P.brief = () => { const s = game.session, S = s?.sim, r = ui.get().results; return { t: +P.t.toFixed(0), step: P.step, phase: P.phase, x: S && +S.pose.x.toFixed(0), y: S && +S.pose.y.toFixed(0), z: S && +S.pose.z.toFixed(0), kt: S && Math.round(S.ias * 1.944), agl: S && +S.agl.toFixed(0), left: +live.left.toFixed(1), warp: s?.warp, warn: live.warn, thr: S && +S.throttle.toFixed(2), ap: s?.auto && [s.auto.on, s.auto.lat, s.auto.vert, s.auto.appr], fuel: S && Math.round(S.fuel), busy: game.earth?.busy, world: game.world?.id, task: mission.get().text, stat: P.stat, res: r && ui.get().screen === 'results' ? { ok: r.success, reason: r.reason, total: r.total, stars: r.stars, time: +r.time.toFixed(0), lines: r.lines.map((l) => `${l.label}: ${l.value}/${l.max} (${l.detail})`) } : null }; };
})();
