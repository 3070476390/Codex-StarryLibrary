(() => {
  'use strict';

  const WIDTH = 1672, HEIGHT = 941, LOOP = 16, PAD = 40;
  const TAU = Math.PI * 2;
  const smooth = u => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

  // Approximate the outside edge of the hair and wings at each height.
  // Fade distant snow out before it reaches the portrait.
  const contour = [
    [0, 1135, 1330], [60, 1110, 1360], [148, 1052, 1395],
    [219, 1080, 1441], [280, 1073, 1475], [319, 1050, 1570],
    [342, 973, 1610], [400, 903, 1680], [478, 827, 1720],
    [565, 786, 1720], [646, 773, 1720], [764, 749, 1720],
    [825, 765, 1720], [886, 688, 1720], [990, 652, 1720]
  ];
  function portrait(x, y) {
    if (x < 610) return 0;
    let i = 1;
    while (i < contour.length - 1 && y > contour[i][0]) ++i;
    const a = contour[i - 1], b = contour[i], k = (y - a[0]) / (b[0] - a[0]);
    const left = a[1] + k * (b[1] - a[1]);
    const right = a[2] + k * (b[2] - a[2]);
    return smooth((Math.min(x - left, right - x) + 24) / 34);
  }

  // Cache the depth-of-field kernels. A tilted, slightly uneven core gives
  // in-focus flakes a more irregular silhouette than a circular light spot.
  function sprite(blur, warm, angle) {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    const g = c.getContext('2d');
    g.translate(24, 24);
    g.rotate(angle);
    g.scale(blur ? 0.94 : 0.78, 1);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 24);
    const rgb = warm ? '255,224,176' : '241,249,255';
    for (const [r, alpha] of (blur
      ? [[0, 1], [0.27, 0.87], [0.54, 0.46], [0.83, 0.08], [1, 0]]
      : [[0, 1], [0.30, 0.98], [0.51, 0.74], [0.69, 0.26], [1, 0]])) {
      glow.addColorStop(r, 'rgba(' + rgb + ',' + alpha + ')');
    }
    g.fillStyle = glow;
    g.fillRect(-24, -24, 48, 48);
    if (!blur) {
      g.globalAlpha = 0.52;
      g.translate(6, -5);
      g.scale(0.52, 0.65);
      g.fillRect(-24, -24, 48, 48);
    }
    return c;
  }

  const lamps = [[349, 377, 163], [558, 432, 94], [696, 478, 61], [750, 490, 42]];
  function amber(x, y) {
    if (x < 180 || x > 798 || y < 210 || y > 545) return 0;
    let a = 0;
    for (const [cx, cy, r] of lamps) {
      const dx = x - cx, dy = y - cy;
      a = Math.max(a, 1 - (dx * dx + dy * dy) / (r * r));
    }
    return a * a;
  }

  window.createSnowfall = function createSnowfall() {
    let seed = 0x7182cafe;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const range = (a, b) => a + (b - a) * random();
    const flakes = [];
    function layer(count, v0, v1, r0, r1, a0, a1, front, blur) {
      const sprites = [-0.7, 0.2, 1.35, 2.42].map(angle =>
        [sprite(blur, false, angle), sprite(blur, true, angle)]);
      for (let i = 0; i < count; ++i) {
        const speed = range(v0, v1);
        flakes.push({
          pair: sprites[i % sprites.length], front, speed,
          x0: range(0, WIDTH + 2 * PAD), offset: range(0, LOOP),
          lifetime: (HEIGHT + 2 * PAD) / speed,
          r: range(r0, r1), alpha: range(a0, a1),
          drift: range(-0.23, -0.055) * speed, sway: speed * range(0.07, 0.19),
          flutter: range(0.85, 2.1), phase: range(0, TAU)
        });
      }
    }
    // Faster paths are visible for a shorter time, reducing near-field density.
    layer(275, 26, 52, 1.55, 3.6, 0.32, 0.70, 0, true);
    layer(287, 54, 91, 3.0, 6.1, 0.57, 0.95, 0.15, false);
    layer(185, 87, 143, 5.0, 10.5, 0.64, 0.98, 0.85, false);
    layer(68, 148, 223, 9.8, 22.5, 0.33, 0.63, 0.85, true);

    return function drawSnow(ctx, t) {
      const clock = ((t % LOOP) + LOOP) % LOOP;
      const wind = TAU * clock / LOOP;
      ctx.save();
      const opacity = ctx.globalAlpha;
      // Cropped screens can exclude much of the original street. Keep the
      // original paths but skip sprites fully outside the physical canvas.
      const m = ctx.getTransform();
      const crop = !m.b && !m.c && m.a > 0 && m.d > 0;
      const left = crop ? (-2 - m.e) / m.a : -Infinity;
      const right = crop ? (ctx.canvas.width + 2 - m.e) / m.a : Infinity;
      const top = crop ? (-2 - m.f) / m.d : -Infinity;
      const bottom = crop ? (ctx.canvas.height + 2 - m.f) / m.d : Infinity;
      for (const f of flakes) {
        // Each path emits another flake every 16 s. Slow paths can have two
        // or three flakes in flight, so no layer needs a uniform fall speed.
        for (let age = (clock + f.offset) % LOOP; age < f.lifetime; age += LOOP) {
          const angle = age * f.flutter + f.phase;
          const y = f.speed * age - PAD + 0.22 * f.sway * Math.sin(1.4 * angle);
          if (y + f.r < top || y - f.r > bottom) continue;
          const breeze = Math.sin(wind + y * 0.0035) + 0.34 * Math.sin(3 * wind + y * 0.006);
          const px = f.x0 + f.drift * age + f.sway * (Math.sin(angle) + 1.6 * breeze);
          const span = WIDTH + 2 * PAD;
          const x = ((px % span) + span) % span - PAD;
          if (x + f.r < left || x - f.r > right) continue;
          let a = opacity * f.alpha * (1 - (1 - f.front) * portrait(x, y));
          if (x > 1010 && y < 500) {
            const dx = (x - 1255) / 131, dy = (y - 282) / 112;
            a *= smooth((dx * dx + dy * dy - 0.74) / 1.34);
          }
          if (a < 0.003) continue;
          const r = f.r * (0.94 + 0.06 * Math.sin(2.3 * angle));
          const warmth = amber(x, y);
          ctx.globalAlpha = a * (1 - 0.52 * warmth);
          ctx.drawImage(f.pair[0], x - r, y - r, 2 * r, 2 * r);
          if (warmth > 0.01) {
            ctx.globalAlpha = a * 0.83 * warmth;
            ctx.drawImage(f.pair[1], x - r, y - r, 2 * r, 2 * r);
          }
        }
      }
      ctx.restore();
    };
  };
})();
