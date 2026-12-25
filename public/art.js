// Original artwork for Diamond Shop BD: cut diamonds, the hero and the category pictures.
// Everything is drawn by code, so there are no image files and nothing borrowed from a game.
const Art = (() => {
  // ---- 3D diamond ----
  const PALETTES = {
    ice: ['#04263f', '#0b6fa8', '#35cdf0', '#c9f8ff', '#ffffff'],
    gold: ['#4a1d02', '#b45a06', '#ffb021', '#ffe9a8', '#ffffff'],
    rose: ['#43061f', '#b0145a', '#ff5c93', '#ffd0df', '#ffffff'],
    green: ['#033323', '#0a8a57', '#3fe0a0', '#cdffe9', '#ffffff']
  };

  const ring = (radius, y, offset) => (i) => {
    const a = ((i + offset) * Math.PI) / 4;
    return [radius * Math.cos(a), y, radius * Math.sin(a)];
  };
  const table = ring(0.56, 0.46, 0);
  const crown = ring(0.83, 0.3, 0.5);
  const girdle = ring(1, 0.06, 0);
  const girdleMid = ring(1, 0.06, 0.5);
  const pavilion = ring(0.52, -0.5, 0.5);
  const tip = [0, -1.02, 0];
  const FACES = [Array.from({ length: 8 }, (_, i) => table(i))];
  for (let i = 0; i < 8; i++) {
    FACES.push(
      [table(i), crown(i), table(i + 1)],
      [table(i), crown(i - 1), girdle(i), crown(i)],
      [crown(i), girdle(i), girdleMid(i)],
      [crown(i), girdleMid(i), girdle(i + 1)],
      [tip, pavilion(i - 1), girdle(i), pavilion(i)],
      [pavilion(i), girdle(i), girdleMid(i)],
      [pavilion(i), girdleMid(i), girdle(i + 1)]
    );
  }

  const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const RAMPS = Object.fromEntries(Object.entries(PALETTES).map(([name, list]) => [name, list.map(toRgb)]));

  function rampColor(ramp, value, alpha) {
    const x = Math.min(0.999, Math.max(0, value)) * (ramp.length - 1);
    const i = Math.floor(x);
    const c = ramp[i].map((v, k) => Math.round(v + (ramp[i + 1][k] - v) * (x - i)));
    return `rgba(${c},${alpha})`;
  }

  function drawGem(canvas, spin, palette = 'ice', tilt = 0.42) {
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const scale = size * 0.46;
    const [cs, ss, ct, st] = [Math.cos(spin), Math.sin(spin), Math.cos(tilt), Math.sin(tilt)];
    const turn = ([x, y, z]) => {
      const x1 = x * cs + z * ss;
      const z1 = z * cs - x * ss;
      return [x1, y * ct - z1 * st, y * st + z1 * ct];
    };
    const faces = FACES.map((face) => {
      const p = face.map(turn);
      const [a, b, c] = [p[0], p[1], p[2]];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(...n);
      // The diamond is convex, so a face points away from the middle.
      const out = n[0] * a[0] + n[1] * (a[1]) + n[2] * a[2] < 0 ? -1 : 1;
      n = n.map((k) => (k * out) / len);
      return { p, n };
    });

    ctx.clearRect(0, 0, size, size);
    ctx.lineJoin = 'round';
    const paint = (face, alpha, edge) => {
      const [x, y, z] = face.n;
      const key = Math.max(0, x * -0.45 + y * 0.75 + z * 0.48);
      const sparkle = 0.5 + 0.5 * Math.sin(x * 9 + y * 6.5 + z * 4 + 1.2);
      const value = 0.1 + 0.42 * sparkle + 0.32 * key + 0.5 * Math.pow(key, 14);
      ctx.beginPath();
      face.p.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](size / 2 + px * scale, size * 0.43 - py * scale));
      ctx.closePath();
      ctx.fillStyle = rampColor(RAMPS[palette], value, alpha);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${edge})`;
      ctx.lineWidth = size / 220;
      ctx.stroke();
    };
    // The far side shows through the near side, as in a real stone.
    faces.filter((f) => f.n[2] <= 0).forEach((f) => paint(f, 1, 0.12));
    faces.filter((f) => f.n[2] > 0).forEach((f) => paint(f, 0.7, 0.4));
  }

  const cache = {};
  function gemUrl(palette = 'ice', spin = 0.35) {
    const key = palette + spin;
    if (!cache[key]) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 192;
      drawGem(canvas, spin, palette);
      cache[key] = canvas.toDataURL();
    }
    return cache[key];
  }

  // Slowly turns the diamond. It rests when hidden and for people who prefer less motion.
  function spinGem(canvas) {
    drawGem(canvas, 0.35);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let last = 0;
    const frame = (now) => {
      if (now - last > 40 && canvas.offsetParent) {
        last = now;
        drawGem(canvas, 0.35 + now / 2600);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  // ---- Hero: an original character ----
  const HERO = `
  <svg viewBox="0 0 300 330" aria-hidden="true" class="w-full h-full">
    <defs>
      <linearGradient id="hVisor" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6feff"/><stop offset=".35" stop-color="#4fe0f5"/><stop offset="1" stop-color="#0b6fa8"/></linearGradient>
      <linearGradient id="hHood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2c6374"/><stop offset=".55" stop-color="#173d4b"/><stop offset="1" stop-color="#0c2530"/></linearGradient>
      <linearGradient id="hCoat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#235363"/><stop offset="1" stop-color="#0a1f29"/></linearGradient>
      <linearGradient id="hSkin" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d99a6c"/><stop offset="1" stop-color="#8f5636"/></linearGradient>
      <linearGradient id="hHot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd166"/><stop offset="1" stop-color="#ff7a1a"/></linearGradient>
    </defs>
    <!-- coat and shoulders -->
    <path d="M18 330 L34 262 Q42 236 76 226 L116 210 H186 L226 226 Q260 236 268 262 L284 330Z" fill="url(#hCoat)"/>
    <path d="M22 312 L36 258 Q44 234 80 226 L98 262 L64 330 H18Z" fill="#2f6f82"/>
    <path d="M36 258 Q44 234 80 226 L86 238 Q56 246 48 266Z" fill="#7fe9f7"/>
    <path d="M280 312 L266 258 Q258 234 222 226 L204 262 L238 330 H284Z" fill="#12323e"/>
    <path d="M266 258 Q258 234 222 226 L216 238 Q246 246 254 266Z" fill="#ff8a2a"/>
    <!-- chest straps -->
    <path d="M98 238 L112 230 L176 330 H150Z" fill="#081a22"/><path d="M103 236 L108 233 L170 330 H161Z" fill="url(#hHot)"/>
    <path d="M204 238 L190 230 L166 268 L176 284Z" fill="#081a22"/>
    <!-- collar -->
    <path d="M100 214 L122 188 H180 L202 214 L178 246 L151 256 L124 246Z" fill="#0b222c"/>
    <path d="M100 214 L122 190 L134 236 L124 246Z" fill="#2f6f82"/>
    <!-- hood -->
    <path d="M151 22 C92 24 70 72 74 124 C76 160 88 190 116 214 L151 226 L186 214 C214 190 226 160 228 124 C232 72 210 24 151 22Z" fill="url(#hHood)"/>
    <path d="M151 22 C92 24 70 72 74 124 C76 160 88 190 116 214 L120 206 C98 184 88 156 87 124 C85 78 102 40 151 34Z" fill="#6fdcee"/>
    <path d="M151 22 C210 24 232 72 228 124 C226 160 214 190 186 214 L183 207 C206 184 216 156 217 124 C219 78 200 40 151 32Z" fill="#e8701a"/>
    <path d="M151 46 C112 48 98 84 100 126 C102 160 114 184 132 202 H170 C188 184 200 160 202 126 C204 84 190 48 151 46Z" fill="#061218"/>
    <!-- face -->
    <path d="M110 108 C108 150 118 180 134 198 L151 206 L168 198 C184 180 194 150 192 108 C186 82 116 82 110 108Z" fill="url(#hSkin)"/>
    <path d="M151 90 C186 88 194 104 192 122 C192 154 182 182 168 198 L151 206Z" fill="#5b2f1d" opacity=".35"/>
    <!-- mask -->
    <path d="M111 146 L151 156 L191 146 C189 170 180 188 168 199 L151 208 L134 199 C122 188 113 170 111 146Z" fill="#163a47"/>
    <path d="M111 146 L151 156 V208 L134 199 C122 188 113 170 111 146Z" fill="#24586a"/>
    <path d="M136 170 L166 170 L162 192 L151 197 L140 192Z" fill="#0a1f29"/>
    <path d="M141 176 H161 M142 182 H160 M144 188 H158" stroke="#4fe0f5" stroke-width="2" stroke-linecap="round"/>
    <!-- visor -->
    <path d="M97 110 L112 101 L151 107 L190 101 L205 110 L200 136 L172 145 L151 136 L130 145 L102 136Z" fill="#071821"/>
    <path d="M106 113 L115 107 L148 112 V130 L129 138 L109 132Z" fill="url(#hVisor)"/>
    <path d="M196 113 L187 107 L154 112 V130 L173 138 L193 132Z" fill="url(#hVisor)"/>
    <path d="M112 112 L126 111 L117 132 L110 129Z M160 114 L168 112 L160 131 L156 130Z" fill="#fff" opacity=".75"/>
    <!-- hair -->
    <path d="M104 100 C108 66 134 52 160 56 C186 58 198 78 199 98 L188 88 L186 102 L172 86 L166 104 L152 84 L140 103 L134 86 L120 102 L118 90Z" fill="url(#hHot)"/>
    <path d="M118 78 C130 62 148 58 162 62 C146 64 134 72 128 84Z" fill="#fff3c9" opacity=".8"/>
    <!-- hood emblem -->
    <path d="M143 28 H159 L165 35 L151 48 L137 35Z" fill="#c9f8ff"/><path d="M151 28 V48 L165 35 L159 28Z" fill="#35cdf0"/>
  </svg>`;

  // ---- Category pictures ----
  const gem = (x, y, size, palette, spin) =>
    `<image href="${gemUrl(palette, spin)}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
  const PICTURES = {
    uid: () => gem(28, 8, 84, 'ice', 0.35),
    weekly: () => `
      <rect x="34" y="20" width="66" height="62" rx="8" fill="#eaf7fa"/><path d="M34 28a8 8 0 0 1 8-8h50a8 8 0 0 1 8 8v10H34Z" fill="#ff7a1a"/>
      <path d="M50 13v14M84 13v14" stroke="#c9d9de" stroke-width="5" stroke-linecap="round"/>
      <path d="M44 50h8M62 50h8M80 50h8M44 62h8M44 74h8" stroke="#9db8c1" stroke-width="6" stroke-linecap="round"/>
      ${gem(58, 42, 54, 'ice', 0.6)}`,
    diamond: () => gem(16, 12, 48, 'ice', 0.9) + gem(78, 12, 46, 'ice', 0.1) + gem(0, 42, 52, 'ice', 0.5) + gem(88, 42, 52, 'ice', 0.7) + gem(36, 24, 70, 'ice', 0.35),
    weeklylite: () => `${gem(20, 14, 74, 'ice', 0.2)}<path d="M92 8 58 54h20L68 92l40-50H86Z" fill="#ffb021" stroke="#07141a" stroke-width="4" stroke-linejoin="round"/><path d="M92 8 58 54h10L88 18Z" fill="#ffe9a8"/>`,
    like: () => `
      <path d="M34 46h16v38H34a5 5 0 0 1-5-5V51a5 5 0 0 1 5-5Z" fill="#ffb021"/>
      <path d="M54 46 70 14c9 0 13 7 11 15l-3 13h24c7 0 11 6 9 12l-7 24c-1 4-5 7-9 7H54Z" fill="#ff5c93"/>
      <path d="M54 46 70 14c4 0 7 1 9 4L62 50v35h-8Z" fill="#ffd0df"/>${gem(86, 2, 40, 'ice', 0.5)}`,
    indonesia: () => `
      <circle cx="62" cy="50" r="36" fill="#eaf7fa"/><path d="M26 50a36 36 0 0 1 72 0Z" fill="#f0353d"/>
      <path d="M62 14v72M26 50h72M62 14c-22 20-22 52 0 72M62 14c22 20 22 52 0 72" stroke="#07141a" stroke-opacity=".28" stroke-width="2.5" fill="none"/>
      ${gem(76, 42, 52, 'ice', 0.6)}`,
    levelup: () => `
      <path d="M70 52 104 74v16L70 68 36 90V74Z" fill="#b45a06"/><path d="M70 34l34 22v16L70 50 36 72V56Z" fill="#ff7a1a"/>
      ${gem(43, 2, 54, 'gold', 0.35)}`
  };
  const picture = (id) => `<svg viewBox="0 0 140 100" aria-hidden="true" class="w-full h-full">${(PICTURES[id] || PICTURES.uid)()}</svg>`;

  return { HERO, spinGem, gemUrl, picture };
})();
