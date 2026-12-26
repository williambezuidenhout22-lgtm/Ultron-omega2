// Holographic AI core. Drawn on a canvas; no images or libraries.
(() => {
  const cv = document.getElementById('core'), g = cv.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, R = 0, mode = 'idle', t = 0, last = 0, spin = 0, energy = 0;

  new ResizeObserver(() => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5); // capped to stay smooth on budget phones
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.min(W, H) * 0.47;
    draw();
  }).observe(cv);

  // One pre-rendered glow sprite (much faster than shadowBlur)
  const glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  const gg = glow.getContext('2d'), gr = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,190,190,1)'); gr.addColorStop(.25, 'rgba(255,26,43,.75)'); gr.addColorStop(1, 'rgba(139,0,0,0)');
  gg.fillStyle = gr; gg.fillRect(0, 0, 64, 64);
  const dot = (x, y, s, a) => { g.globalAlpha = a; g.drawImage(glow, x - s, y - s, s * 2, s * 2); g.globalAlpha = 1; };

  const parts = Array.from({ length: 70 }, () => ({ a: Math.random() * 6.283, d: .25 + Math.random() * .9, v: (Math.random() - .5) * .5, s: 1 + Math.random() * 3 }));

  // Android figure: horizontal slices [height, half-width, half-depth] in units of R
  const figure = [
    [-.56,.02,.02],[-.54,.10,.11],[-.50,.16,.18],[-.43,.21,.23],[-.34,.23,.25],[-.24,.22,.25],[-.15,.20,.23],[-.07,.17,.20],[-.01,.12,.16],[.03,.07,.11],
    [.06,.08,.09],[.12,.09,.09],[.17,.13,.11],[.22,.27,.14],[.28,.40,.17],[.36,.46,.19],[.45,.43,.17],[.55,.34,.14]
  ];
  const N = 28;

  function drawFigure() {
    const yaw = Math.sin(t * .55) * .6, c = Math.cos(yaw), s = Math.sin(yaw), k = R * .86;
    const P = (i, j) => {
      const [y, w, d] = figure[i], a = j / N * 6.283;
      const x = Math.sin(a) * w, z = Math.cos(a) * d;
      const xr = x * c + z * s, zr = z * c - x * s;
      return [W / 2 + xr * k, H / 2 + y * k + zr * k * .08, zr];
    };
    const flick = .9 + Math.random() * .1;
    const seg = (p, q, width, base) => {
      const front = (p[2] + q[2]) > 0;
      g.strokeStyle = front ? `rgba(255,40,55,${base * flick})` : `rgba(150,0,12,${base * .35})`;
      g.lineWidth = width; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
    };
    for (let i = 0; i < figure.length; i++) for (let j = 0; j < N; j++) seg(P(i, j), P(i, j + 1), 1, .65);
    for (let i = 0; i < figure.length - 1; i++) for (let j = 0; j < N; j += 2) seg(P(i, j), P(i + 1, j), 1, .4);

    // Single visor across the front of the head
    g.lineCap = 'round';
    for (let j = -4; j < 4; j++) {
      const p = P(5, j), q = P(5, j + 1);
      g.strokeStyle = 'rgba(255,30,45,.95)'; g.lineWidth = Math.max(3, R * .035);
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
    }
    g.lineCap = 'butt';
    const e = P(5, Math.sin(t * 1.7) * 3.5);
    dot(e[0], e[1], R * .11, 1);

    // Heart of the machine + scan beam
    const h = P(14, 0);
    dot(h[0], h[1], R * (.09 + energy * .05 + Math.sin(t * 3) * .012), .95);
    const sy = H / 2 + (-.56 + (t * .3 % 1) * 1.11) * k;
    g.fillStyle = 'rgba(255,26,43,.22)'; g.fillRect(W / 2 - R * .45, sy, R * .9, 2);
  }

  function ring(rad, tiltX, roll, speed, dashes, width, alpha) {
    const cx = W / 2, cy = H / 2, c = Math.cos(roll), s = Math.sin(roll);
    const off = spin * speed;
    for (const front of [false, true]) {
      g.strokeStyle = front ? `rgba(255,30,45,${alpha})` : `rgba(139,0,0,${alpha * .6})`;
      g.lineWidth = width; g.beginPath();
      for (let i = 0; i < 96; i++) {
        if (dashes && i % dashes[0] >= dashes[1]) continue;
        const a = i / 96 * 6.283 + off, b = (i + 1) / 96 * 6.283 + off;
        if ((Math.sin(a) > 0) !== front) continue;
        const pt = v => { const x = Math.cos(v) * R * rad, y = Math.sin(v) * R * rad * tiltX; return [cx + x * c - y * s, cy + x * s + y * c]; };
        const p = pt(a), q = pt(b);
        g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]);
      }
      g.stroke();
    }
    const x = Math.cos(off * 2) * R * rad, y = Math.sin(off * 2) * R * rad * tiltX;
    dot(cx + x * c - y * s, cy + x * s + y * c, R * .05, alpha);
  }

  function draw() {
    if (!R) return;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    dot(W / 2, H / 2, R * (1.05 + energy * .2), .17 + energy * .12);

    for (const p of parts) {
      const d = mode === 'thinking' ? (((p.d - t * .35) % 1) + 1) % 1 + .12 : p.d;
      const a = p.a + t * p.v;
      dot(W / 2 + Math.cos(a) * d * R * 1.1, H / 2 + Math.sin(a) * d * R, p.s * 1.6, .3 + .3 * Math.sin(t * 2 + p.a * 5));
    }

    ring(1.00, 1,   0,   .10, [8, 6], 1.5, .7);
    ring(.93,  1,   0,  -.22, [3, 1], 5,   .45);
    ring(.86,  .34, -.35, .5, null,   1.6, .85);
    ring(.86,  .34,  .35, -.4, [24, 20], 2.5, .8);
    drawFigure();
    ring(.72,  .18, 0,   .8,  [12, 8], 2,  .9);
    ring(.60,  .2,  0,  -.6,  null,    1,  .5);

    // Base projector
    for (let i = 1; i <= 3; i++) {
      g.strokeStyle = `rgba(255,26,43,${.5 / i})`; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(W / 2, H / 2 + R * .53, R * .22 * i, R * .05 * i, 0, 0, 6.283); g.stroke();
    }

    // Voice waveform around the core
    if (mode === 'listening' || mode === 'speaking') {
      g.strokeStyle = 'rgba(255,60,70,.9)'; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i < 72; i++) {
        const a = i / 72 * 6.283, len = R * .012 + Math.abs(Math.sin(t * 9 + i * 1.9) * Math.sin(t * 3 + i * .4)) * R * .1;
        g.moveTo(W / 2 + Math.cos(a) * R * 1.02, H / 2 + Math.sin(a) * R * 1.02);
        g.lineTo(W / 2 + Math.cos(a) * (R * 1.02 + len), H / 2 + Math.sin(a) * (R * 1.02 + len));
      }
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden || now - last < 32) return; // about 30 fps saves battery
    const dt = Math.min((now - last) / 1000, .1); last = now;
    t += dt * (calm ? .25 : 1);
    spin += dt * ({ idle: .6, listening: 1.3, thinking: 3.2, speaking: 1.6 }[mode]) * (calm ? .25 : 1);
    const target = mode === 'idle' ? 0 : mode === 'speaking' ? .6 + Math.sin(t * 11) * .4 : .55;
    energy += (target - energy) * .25;
    draw();
  }
  requestAnimationFrame(loop);

  window.Core = { set: m => { mode = m; } };
})();
