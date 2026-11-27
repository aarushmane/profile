/* Live LiDAR pane: a simulated robot maps a room with a multi-beam scanner.
   The cloud is projected in 3D and drawn as characters. Drag to orbit,
   click the floor to send a waypoint; the robot plans with A* and steers there. */
(() => {
  const canvas = document.querySelector('.lidar');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const statusEl = name => document.querySelector(`[data-l="${name}"]`);
  const ui = { pose: statusEl('pose'), pts: statusEl('pts'), state: statusEl('state') };

  /* ---------- World (metres, z up) ---------- */
  const W = 10, H = 7, WALL = 1.4;
  const segs = [];
  const wall = (x1, y1, x2, y2, h = WALL) => segs.push([x1, y1, x2, y2, h]);
  const box = (x, y, w, d, h) => { wall(x, y, x + w, y, h); wall(x + w, y, x + w, y + d, h); wall(x + w, y + d, x, y + d, h); wall(x, y + d, x, y, h); };
  wall(0, 0, W, 0); wall(W, 0, W, H); wall(W, H, 0, H); wall(0, H, 0, 0);
  wall(5.6, 0, 5.6, 2.6);
  wall(0, 4.6, 2.4, 4.6);
  box(2.6, 1.6, 1.2, 1.0, 0.75);
  box(7.4, 4.8, 1.4, 0.8, 0.9);
  const posts = [[7.2, 2.2, 0.45, 1.0], [3.8, 5.4, 0.3, 1.2]];

  const cast = (ox, oy, dx, dy, max) => {
    let best = max, h = 0;
    for (const [x1, y1, x2, y2, sh] of segs) {
      const ex = x2 - x1, ey = y2 - y1, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((x1 - ox) * ey - (y1 - oy) * ex) / den;
      const u = ((x1 - ox) * dy - (y1 - oy) * dx) / den;
      if (t > 1e-4 && t < best && u >= 0 && u <= 1) { best = t; h = sh; }
    }
    for (const [cx, cy, r, ch] of posts) {
      const fx = ox - cx, fy = oy - cy, b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r, disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 1e-4 && t < best) { best = t; h = ch; }
    }
    return [best, h];
  };
  const clearance = (x, y) => {
    let d = Infinity;
    for (const [x1, y1, x2, y2] of segs) {
      const ex = x2 - x1, ey = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey)));
      d = Math.min(d, Math.hypot(x - x1 - t * ex, y - y1 - t * ey));
    }
    for (const [cx, cy, r] of posts) d = Math.min(d, Math.hypot(x - cx, y - cy) - r);
    return d;
  };

  /* ---------- Occupancy grid + A* ---------- */
  const RES = 0.25, GW = W / RES, GH = H / RES, ROBOT_R = 0.38;
  const free = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) free[j * GW + i] = clearance((i + .5) * RES, (j + .5) * RES) > ROBOT_R ? 1 : 0;
  const cellOf = (x, y) => [Math.floor(x / RES), Math.floor(y / RES)];
  const isFree = (x, y) => { const [i, j] = cellOf(x, y); return i >= 0 && j >= 0 && i < GW && j < GH && free[j * GW + i] === 1; };
  const astar = (sx, sy, gx, gy) => {
    const [si, sj] = cellOf(sx, sy), [gi, gj] = cellOf(gx, gy);
    const start = sj * GW + si, goal = gj * GW + gi;
    const g = new Float32Array(GW * GH).fill(Infinity), from = new Int32Array(GW * GH).fill(-1), closed = new Uint8Array(GW * GH);
    const open = [start]; g[start] = 0;
    const hfn = n => Math.hypot(n % GW - gi, Math.floor(n / GW) - gj);
    while (open.length) {
      let k = 0;
      for (let q = 1; q < open.length; q++) if (g[open[q]] + hfn(open[q]) < g[open[k]] + hfn(open[k])) k = q;
      const n = open.splice(k, 1)[0];
      if (n === goal) break;
      closed[n] = 1;
      const ni = n % GW, nj = Math.floor(n / GW);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ai = ni + di, aj = nj + dj;
        if (ai < 0 || aj < 0 || ai >= GW || aj >= GH) continue;
        const a = aj * GW + ai;
        if (!free[a] || closed[a] || (di && dj && (!free[nj * GW + ai] || !free[aj * GW + ni]))) continue;
        const cost = g[n] + (di && dj ? Math.SQRT2 : 1);
        if (cost < g[a]) { if (g[a] === Infinity) open.push(a); g[a] = cost; from[a] = n; }
      }
    }
    if (from[goal] === -1 && goal !== start) return null;
    const path = [];
    for (let n = goal; n !== -1; n = from[n]) path.unshift([(n % GW + .5) * RES, (Math.floor(n / GW) + .5) * RES]);
    path[path.length - 1] = [gx, gy];
    return path;
  };

  /* ---------- Robot + scanner ---------- */
  const robot = { x: 1.4, y: 1.3, th: 0.3, v: 0, path: null, goal: null, idle: 0 };
  const tour = [[4.6, 1.0], [4.8, 3.9], [8.6, 1.2], [8.9, 3.4], [6.2, 6.1], [1.4, 6.0], [1.2, 3.3], [1.4, 1.3]];
  let tourIndex = 0, state = 'mapping';
  const SENSOR_Z = 0.35, RANGE = 8, BEAMS = [-15, -10, -6, -3, 0, 3, 7].map(d => Math.tan(d * Math.PI / 180));
  const MAX = 18000, px = new Float32Array(MAX), py = new Float32Array(MAX), pz = new Float32Array(MAX), born = new Float32Array(MAX);
  let head = 0, count = 0, sweep = 0, clock = 0;
  const RAYS_PER_REV = 260, REV_PER_S = 0.8;
  const noise = () => (Math.random() - .5) * 0.03;
  const addPoint = (x, y, z) => { px[head] = x; py[head] = y; pz[head] = z; born[head] = clock; head = (head + 1) % MAX; count = Math.min(MAX, count + 1); };
  const fire = angle => {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const [t, h] = cast(robot.x, robot.y, dx, dy, RANGE);
    for (const tan of BEAMS) {
      let d = -1, z = 0;
      if (tan < 0 && SENSOR_Z / -tan < t) d = SENSOR_Z / -tan;
      else { const zt = SENSOR_Z + t * tan; if (t < RANGE && zt >= 0 && zt <= h) { d = t; z = zt; } }
      if (d > 0.15) addPoint(robot.x + dx * d + noise(), robot.y + dy * d + noise(), z);
    }
  };
  const setGoal = (x, y, fromUser) => {
    const path = astar(robot.x, robot.y, x, y);
    if (!path) { state = 'no path'; return false; }
    robot.path = path; robot.goal = [x, y]; robot.idle = 0;
    state = fromUser ? `waypoint ${x.toFixed(1)}, ${y.toFixed(1)} · A* ${path.length} cells` : 'mapping';
    return true;
  };
  const step = dt => {
    clock += dt;
    const rays = RAYS_PER_REV * REV_PER_S * dt;
    for (let k = 0; k < rays; k++) { sweep += 2 * Math.PI / RAYS_PER_REV; fire(sweep); }
    if (robot.path) {
      while (robot.path.length > 1 && Math.hypot(robot.path[0][0] - robot.x, robot.path[0][1] - robot.y) < 0.45) robot.path.shift();
      const [tx, ty] = robot.path[0];
      const dist = Math.hypot(tx - robot.x, ty - robot.y);
      let err = Math.atan2(ty - robot.y, tx - robot.x) - robot.th;
      err = Math.atan2(Math.sin(err), Math.cos(err));
      robot.th += Math.max(-2.2, Math.min(2.2, 3 * err)) * dt;
      robot.v += ((robot.path.length === 1 ? Math.min(0.9, dist * 1.4) : 0.9) * Math.max(0, Math.cos(err)) - robot.v) * Math.min(1, 4 * dt);
      const nx = robot.x + Math.cos(robot.th) * robot.v * dt, ny = robot.y + Math.sin(robot.th) * robot.v * dt;
      if (clearance(nx, ny) > 0.2) { robot.x = nx; robot.y = ny; }
      if (robot.path.length === 1 && dist < 0.08) { robot.path = null; robot.v = 0; state = state.startsWith('waypoint') ? 'arrived' : state; }
    } else if ((robot.idle += dt) > (state === 'arrived' ? 4 : 0.6)) {
      tourIndex = (tourIndex + 1) % tour.length;
      setGoal(...tour[tourIndex], false);
    }
  };

  /* ---------- Camera ---------- */
  const cam = { yaw: -2.2, pitch: 0.82, dist: 13, tx: W / 2, ty: H / 2, tz: 0.3 };
  let eye, fwd, right, up, focal, cx, cy;
  const basis = () => {
    const cp = Math.cos(cam.pitch);
    eye = [cam.tx + cam.dist * cp * Math.cos(cam.yaw), cam.ty + cam.dist * cp * Math.sin(cam.yaw), cam.tz + cam.dist * Math.sin(cam.pitch)];
    fwd = norm([cam.tx - eye[0], cam.ty - eye[1], cam.tz - eye[2]]);
    right = norm([fwd[1], -fwd[0], 0]);
    up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  };
  const norm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  const toFloor = (sx, sy) => {
    const a = (sx - cx) / focal, b = -(sy - cy) / focal;
    const d = [fwd[0] + right[0] * a + up[0] * b, fwd[1] + right[1] * a + up[1] * b, fwd[2] + right[2] * a + up[2] * b];
    if (d[2] >= 0) return null;
    const t = -eye[2] / d[2];
    return [eye[0] + d[0] * t, eye[1] + d[1] * t];
  };

  /* ---------- Glyph renderer ---------- */
  const RAMP = '.·:;+=*#';
  let cw = 7, ch = 13, cols = 0, rows = 0, dpr = 1, w = 0, h = 0, atlas = null, score = null, glyph = null;
  const readColors = () => { const s = getComputedStyle(root); return ['--ink-3', '--ink-2', '--accent', '--ink'].map(v => s.getPropertyValue(v).trim()); };
  const buildAtlas = () => {
    const font = '500 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.font = font;
    cw = Math.max(6, ctx.measureText('M').width); ch = 13;
    atlas = document.createElement('canvas');
    atlas.width = Math.ceil(cw * dpr * RAMP.length + 2 * cw * dpr); atlas.height = Math.ceil(ch * dpr * 4);
    const a = atlas.getContext('2d');
    a.scale(dpr, dpr); a.font = font; a.textBaseline = 'middle'; a.textAlign = 'center';
    readColors().forEach((color, tier) => {
      a.fillStyle = color;
      [...RAMP, '@', 'x'].forEach((c, i) => a.fillText(c, i * cw + cw / 2, tier * ch + ch / 2 + .5));
    });
  };
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    buildAtlas();
    cols = Math.floor(w / cw); rows = Math.floor(h / ch);
    score = new Float32Array(cols * rows); glyph = new Int16Array(cols * rows);
    focal = Math.min(w * 1.05, h * 1.3) * 0.9; cx = w / 2; cy = h / 2;
  };
  const plot = (x, y, z, tier, bright, special) => {
    const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
    const zc = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
    if (zc < 0.5) return;
    const sx = cx + (dx * right[0] + dy * right[1] + dz * right[2]) / zc * focal;
    const sy = cy - (dx * up[0] + dy * up[1] + dz * up[2]) / zc * focal;
    const c = Math.floor(sx / cw), r = Math.floor(sy / ch);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const fog = Math.max(0.25, Math.min(1, 1.55 - zc / (cam.dist * 1.25)));
    const s = tier * 10 + bright * fog;
    const k = r * cols + c;
    if (s > score[k]) { score[k] = s; glyph[k] = special != null ? special : Math.min(RAMP.length - 1, Math.floor(bright * fog * RAMP.length)); }
  };
  const draw = () => {
    basis();
    score.fill(0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let x = 0; x <= W; x += 0.5) for (let y = 0; y <= H; y += 0.5) plot(x, y, 0, 0, 0.05);
    for (let n = 0; n < count; n++) {
      const age = clock - born[n];
      const tier = age < 0.35 ? 2 : age < 3.5 ? 1 : 0;
      plot(px[n], py[n], pz[n], tier, (pz[n] > 0 ? 0.55 + pz[n] * 0.3 : 0.32) + (tier === 2 ? 0.2 : 0));
    }
    if (robot.path) for (const [x, y] of robot.path) plot(x, y, 0.02, 1, 0.12);
    if (robot.goal && robot.path) plot(robot.goal[0], robot.goal[1], 0.02, 2, 1, RAMP.length + 1);
    for (let d = 0.18; d <= 0.5; d += 0.08) plot(robot.x + Math.cos(robot.th) * d, robot.y + Math.sin(robot.th) * d, SENSOR_Z, 3, 0.4);
    plot(robot.x, robot.y, SENSOR_Z, 3, 1, RAMP.length);
    const sw = cw * dpr, sh = ch * dpr;
    for (let k = 0; k < score.length; k++) {
      if (!score[k]) continue;
      const tier = Math.floor(score[k] / 10);
      ctx.drawImage(atlas, glyph[k] * sw, tier * sh, sw, sh, (k % cols) * sw, Math.floor(k / cols) * sh, sw, sh);
    }
  };
  let lastStatus = 0;
  const status = () => {
    if (!ui.pose) return;
    const deg = ((robot.th * 180 / Math.PI) % 360 + 360) % 360;
    ui.pose.textContent = `x ${robot.x.toFixed(2)}  y ${robot.y.toFixed(2)}  θ ${deg.toFixed(0).padStart(3, ' ')}°`;
    ui.pts.textContent = `${count.toLocaleString('en-US')} pts`;
    ui.state.textContent = state;
  };

  /* ---------- Interaction ---------- */
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false, type: e.pointerType }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = canvas.clientWidth / canvas.getBoundingClientRect().width;
    const dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    cam.yaw = drag.yaw - dx * 0.008;
    if (drag.type === 'mouse') cam.pitch = Math.max(0.3, Math.min(1.35, drag.pitch + dy * 0.006));
    request();
  });
  const end = e => {
    if (!drag) return;
    if (!drag.moved) {
      const r = canvas.getBoundingClientRect();
      basis();
      const k = canvas.clientWidth / r.width;
      const hit = toFloor((e.clientX - r.left) * k, (e.clientY - r.top) * k);
      if (!hit || !isFree(...hit)) state = 'blocked: pick open floor';
      else setGoal(hit[0], hit[1], true);
      if (reduce.matches) status();
      request();
    }
    drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('keydown', e => {
    const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key];
    if (!k) return;
    e.preventDefault();
    cam.yaw += k[0]; cam.pitch = Math.max(0.3, Math.min(1.35, cam.pitch + k[1]));
    request();
  });
  document.addEventListener('lidar:goto', e => {
    const { x, y } = e.detail;
    e.detail.ok = x >= 0 && y >= 0 && x <= W && y <= H && isFree(x, y) && setGoal(x, y, true);
    request();
  });
  document.addEventListener('lidar:scan', () => { count = 0; head = 0; state = 'rescanning'; request(); });
  document.addEventListener('themechange', () => { buildAtlas(); request(); });

  /* ---------- Loop ---------- */
  let running = false, visible = true, frame = 0, last = 0, pending = false;
  const request = () => { if (!running && !pending) { pending = true; requestAnimationFrame(() => { pending = false; draw(); }); } };
  const tick = now => {
    frame = requestAnimationFrame(tick);
    if (now - last < 1000 / 30) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    step(dt);
    draw();
    if (now - lastStatus > 250) { lastStatus = now; status(); }
  };
  const sync = () => {
    const should = visible && !document.hidden && !reduce.matches;
    if (should && !running) { running = true; last = 0; frame = requestAnimationFrame(tick); }
    if (!should && running) { running = false; cancelAnimationFrame(frame); }
  };
  const prewarm = seconds => { for (let t = 0; t < seconds; t += 1 / 30) step(1 / 30); };

  const start = () => {
    resize();
    if (reduce.matches) {
      for (const [x, y] of [[1.4, 1.3], [4.7, 3.6], [8.4, 2.2], [5.5, 5.8]]) { robot.x = x; robot.y = y; for (let a = 0; a < 2 * Math.PI; a += 2 * Math.PI / RAYS_PER_REV) fire(a); }
      robot.x = 1.4; robot.y = 1.3; clock = 10; state = 'static map · motion reduced';
    } else { setGoal(...tour[0], false); prewarm(1.2); }
    status(); draw();
    new ResizeObserver(() => { resize(); draw(); }).observe(canvas);
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(canvas);
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', sync);
    sync();
  };
  (document.fonts?.load('500 12px "JetBrains Mono"') || Promise.resolve()).then(start, start);
})();
