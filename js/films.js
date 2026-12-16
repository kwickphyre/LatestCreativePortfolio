/*
  Placeholder "films": small animated canvas scenes that stand in for real footage
  until you drop your own videos into projects.js. Each one is drawn into an
  offscreen canvas that the WebGL stack uses as a texture — exactly the same path
  a <video> element takes, so swapping in real reels needs no other changes.
*/
(function () {
  'use strict';
  const TAU = Math.PI * 2;

  function rng(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }
  // Layered sines — cheap, smooth 1D "terrain".
  function ridge(x, s) {
    return Math.sin(x * 0.0031 + s) * 0.5 +
      Math.sin(x * 0.0072 + s * 2.13) * 0.27 +
      Math.sin(x * 0.0169 + s * 3.37) * 0.14 +
      Math.sin(x * 0.041 + s * 5.71) * 0.06;
  }
  function vgrad(ctx, y0, y1, stops) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }
  function glow(ctx, x, y, r, stops) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [o, c] of stops) g.addColorStop(o, c);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function terrain(ctx, w, h, base, amp, color, offset, seed) {
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, h * (base - amp * ridge(x + offset, seed)));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  const SCENES = {
    // Dusk mountains, slow pan, valley mist
    mountains: {
      draw(ctx, w, h, t) {
        ctx.fillStyle = vgrad(ctx, 0, h, [[0, '#223040'], [0.5, '#7d8fa1'], [0.78, '#c3ccd4'], [1, '#d9dee2']]);
        ctx.fillRect(0, 0, w, h);
        glow(ctx, w * 0.72, h * 0.34, h * 0.6, [[0, 'rgba(255,236,214,0.5)'], [1, 'rgba(255,236,214,0)']]);
        const L = [
          [0.50, 0.15, '#7a8a9a', 6, 1.3],
          [0.61, 0.12, '#56677a', 11, 4.1],
          [0.73, 0.10, '#37465a', 18, 7.7],
          [0.88, 0.07, '#1c2633', 30, 2.9]
        ];
        L.forEach(([base, amp, col, sp, s], i) => {
          terrain(ctx, w, h, base, amp, col, t * sp, s);
          if (i < L.length - 1) {
            const y0 = h * (base - amp * 0.2);
            ctx.fillStyle = vgrad(ctx, y0, h * (base + 0.16), [[0, 'rgba(205,213,220,0)'], [1, 'rgba(205,213,220,0.6)']]);
            ctx.fillRect(0, y0, w, h * (0.16 + amp * 0.2) + 1);
          }
        });
        for (let i = 0; i < 3; i++) {
          const x = ((t * (9 + i * 5) + i * 420) % (w * 1.8)) - w * 0.4;
          ctx.save();
          ctx.translate(x, h * (0.6 + i * 0.11));
          ctx.scale(3.2, 0.55);
          glow(ctx, 0, 0, h * 0.24, [[0, 'rgba(228,233,237,0.32)'], [1, 'rgba(228,233,237,0)']]);
          ctx.restore();
        }
      }
    },

    // Low sun over water, shimmering reflection
    sea: {
      setup() {
        const r = rng(7);
        return { glints: Array.from({ length: 90 }, () => ({ x: r(), y: r(), l: r(), p: r() * TAU })) };
      },
      draw(ctx, w, h, t, S) {
        const hz = h * 0.57;
        ctx.fillStyle = vgrad(ctx, 0, hz, [[0, '#d6a592'], [0.6, '#efcab5'], [1, '#f8e4d3']]);
        ctx.fillRect(0, 0, w, hz + 1);
        const sx = w * 0.63, sy = hz - h * 0.1 + Math.sin(t * 0.07) * h * 0.012;
        glow(ctx, sx, sy, h * 0.65, [[0, 'rgba(255,240,220,0.95)'], [0.22, 'rgba(255,226,200,0.4)'], [1, 'rgba(255,226,200,0)']]);
        ctx.beginPath(); ctx.arc(sx, sy, h * 0.045, 0, TAU); ctx.fillStyle = '#fff7ec'; ctx.fill();
        ctx.fillStyle = vgrad(ctx, hz, h, [[0, '#c9aba1'], [0.3, '#8e8e98'], [1, '#3c4d5f']]);
        ctx.fillRect(0, hz, w, h - hz);
        for (let i = 0; i < 70; i++) {
          const k = i / 70;
          const y = hz + Math.pow(k, 1.7) * (h - hz) + 1;
          const len = (0.015 + 0.22 * k) * w * (0.55 + 0.45 * Math.sin(t * 1.6 + i * 2.3));
          ctx.fillStyle = `rgba(255,236,214,${0.55 * (1 - k * 0.6)})`;
          ctx.fillRect(sx - len / 2 + Math.sin(t * 0.9 + i) * k * 22, y, len, 1 + k * 2.5);
        }
        for (const g of S.glints) {
          const y = hz + Math.pow(g.y, 1.5) * (h - hz);
          const a = 0.28 * (0.5 + 0.5 * Math.sin(t * 2 + g.p));
          ctx.fillStyle = `rgba(255,255,255,${a})`;
          ctx.fillRect((g.x * w + t * 6 * (0.5 + g.y)) % w, y, 6 + g.l * 40 * g.y, 1 + g.y * 1.5);
        }
        const bx = ((w * 0.22 + t * 3) % (w + 60)) - 30;
        ctx.fillStyle = 'rgba(58,58,68,0.75)';
        ctx.fillRect(bx, hz - 3, 15, 3);
        ctx.beginPath(); ctx.moveTo(bx + 6, hz - 3); ctx.lineTo(bx + 6, hz - 17); ctx.lineTo(bx + 14, hz - 4); ctx.fill();
      }
    },

    // Neon night, rain
    neon: {
      setup(w, h) {
        const r = rng(21);
        const blds = [];
        let x = -10;
        while (x < w) {
          const bw = 40 + r() * 110, bh = h * (0.22 + r() * 0.42);
          const wins = [];
          for (let yy = h - bh + 12; yy < h - 10; yy += 14)
            for (let xx = x + 8; xx < x + bw - 10; xx += 12)
              if (r() < 0.32) wins.push([xx, yy, r()]);
          blds.push({ x, bw, bh, wins });
          x += bw + 3;
        }
        return { blds, rain: Array.from({ length: 170 }, () => ({ x: r(), y: r(), s: 0.6 + r() * 0.8 })) };
      },
      draw(ctx, w, h, t, S) {
        ctx.fillStyle = vgrad(ctx, 0, h, [[0, '#06050b'], [1, '#171029']]);
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'lighter';
        glow(ctx, w * (0.26 + Math.sin(t * 0.21) * 0.03), h * 0.42, h * 0.75, [[0, 'rgba(255,45,120,0.55)'], [1, 'rgba(255,45,120,0)']]);
        glow(ctx, w * (0.76 + Math.cos(t * 0.17) * 0.03), h * 0.3, h * 0.7, [[0, 'rgba(40,200,255,0.45)'], [1, 'rgba(40,200,255,0)']]);
        glow(ctx, w * 0.55, h * 0.8, h * 0.38, [[0, 'rgba(255,170,60,0.32)'], [1, 'rgba(255,170,60,0)']]);
        ctx.globalCompositeOperation = 'source-over';
        for (const b of S.blds) {
          ctx.fillStyle = '#0b0912';
          ctx.fillRect(b.x, h - b.bh, b.bw, b.bh);
          for (const [xx, yy, s] of b.wins) {
            if (Math.sin(t * (0.3 + s) + s * 40) < -0.6) continue;
            ctx.fillStyle = s < 0.5 ? 'rgba(255,190,140,0.55)' : 'rgba(150,200,255,0.45)';
            ctx.fillRect(xx, yy, 5, 7);
          }
        }
        const flick = Math.sin(t * 23) > -0.9 ? 1 : 0.25;
        ctx.globalCompositeOperation = 'lighter';
        glow(ctx, w * 0.24, h * 0.47, h * 0.16, [[0, `rgba(255,60,130,${0.6 * flick})`], [1, 'rgba(255,60,130,0)']]);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgba(255,120,170,${flick})`;
        ctx.fillRect(w * 0.19, h * 0.465, w * 0.1, 3);
        ctx.strokeStyle = 'rgba(190,215,255,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const d of S.rain) {
          const y = ((d.y * h + t * h * 1.4 * d.s) % (h + 30)) - 15;
          const x = (d.x * w + t * 20) % w;
          ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 16 * d.s);
        }
        ctx.stroke();
      }
    },

    // Out-of-focus florals, drifting bokeh
    bokeh: {
      setup() {
        const r = rng(5);
        const cols = [[255, 246, 236], [255, 214, 196], [236, 150, 140], [255, 232, 210]];
        return { p: Array.from({ length: 42 }, () => ({ x: r(), y: r(), r: 0.04 + r() * 0.16, c: cols[(r() * 4) | 0], a: 0.2 + r() * 0.45, s: 0.01 + r() * 0.03, ph: r() * TAU })) };
      },
      draw(ctx, w, h, t, S) {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#eebdb2'); g.addColorStop(0.55, '#f6ddd0'); g.addColorStop(1, '#e8ab9d');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        const br = h * (0.44 + Math.sin(t * 0.5) * 0.015);
        glow(ctx, w * 0.7, h * 0.55, br, [[0, 'rgba(200,80,85,0.75)'], [0.45, 'rgba(214,110,105,0.45)'], [1, 'rgba(230,150,140,0)']]);
        glow(ctx, w * 0.64, h * 0.5, br * 0.5, [[0, 'rgba(170,50,70,0.5)'], [1, 'rgba(170,50,70,0)']]);
        for (const p of S.p) {
          const y = ((((p.y - t * p.s) % 1) + 1) % 1) * h * 1.3 - h * 0.15;
          const x = p.x * w + Math.sin(t * 0.4 + p.ph) * 18;
          const R = p.r * h;
          const [cr, cg, cb] = p.c;
          const gr = ctx.createRadialGradient(x, y, R * 0.72, x, y, R);
          gr.addColorStop(0, `rgba(${cr},${cg},${cb},${p.a})`);
          gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
        }
      }
    },

    // Interior, sun moving through window panes
    window: {
      setup() {
        const r = rng(11);
        return { motes: Array.from({ length: 42 }, () => ({ x: r(), y: r(), s: r(), p: r() * TAU })) };
      },
      draw(ctx, w, h, t, S) {
        const fy = h * 0.8;
        ctx.fillStyle = vgrad(ctx, 0, fy, [[0, '#d6c8b7'], [1, '#e8ddd0']]);
        ctx.fillRect(0, 0, w, fy);
        ctx.fillStyle = vgrad(ctx, fy, h, [[0, '#b59c84'], [1, '#8a705c']]);
        ctx.fillRect(0, fy, w, h - fy);
        ctx.fillStyle = '#efe7dc';
        ctx.fillRect(0, fy - h * 0.03, w, h * 0.03);

        const ox = w * (0.14 + 0.06 * Math.sin(t * 0.06)), oy = h * 0.1;
        const pw = w * 0.085, ph = h * 0.22, gx = w * 0.012, gy = h * 0.025;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, w, fy - h * 0.03); ctx.clip();
        ctx.translate(ox, oy);
        ctx.transform(1, 0, 0.35, 1, 0, 0);
        for (let pass = 0; pass < 2; pass++) {
          ctx.fillStyle = pass ? 'rgba(255,242,218,0.6)' : 'rgba(255,236,205,0.22)';
          const g = pass ? 0 : 5;
          for (let c = 0; c < 3; c++)
            for (let r = 0; r < 2; r++)
              ctx.fillRect(c * (pw + gx) - g, r * (ph + gy) - g, pw + g * 2, ph + g * 2);
        }
        ctx.translate(pw * 1.7, ph * 2.15);
        ctx.rotate(Math.sin(t * 0.7) * 0.05);
        ctx.fillStyle = 'rgba(140,110,85,0.2)';
        for (let i = 0; i < 7; i++) {
          ctx.save();
          ctx.rotate(-1.2 + i * 0.38 + Math.sin(t * 0.9 + i) * 0.035);
          ctx.beginPath(); ctx.ellipse(0, -ph * 0.55, pw * 0.13, ph * 0.5, 0, 0, TAU); ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        for (const m of S.motes) {
          const x = ox + w * 0.08 + m.x * w * 0.42 + Math.sin(t * 0.2 + m.p) * 12;
          const y = oy + ((((m.y - t * 0.012 * (0.4 + m.s)) % 1) + 1) % 1) * h * 0.62;
          ctx.fillStyle = `rgba(255,250,238,${0.55 * (0.5 + 0.5 * Math.sin(t + m.p))})`;
          ctx.beginPath(); ctx.arc(x, y, 0.8 + m.s * 1.4, 0, TAU); ctx.fill();
        }
        // bench + vase
        ctx.fillStyle = '#7c6552';
        ctx.fillRect(w * 0.6, fy - h * 0.17, w * 0.28, h * 0.026);
        ctx.fillRect(w * 0.615, fy - h * 0.15, w * 0.008, h * 0.15);
        ctx.fillRect(w * 0.857, fy - h * 0.15, w * 0.008, h * 0.15);
        const vg = ctx.createLinearGradient(w * 0.79, 0, w * 0.83, 0);
        vg.addColorStop(0, '#f4efe8'); vg.addColorStop(1, '#c9bdb0');
        ctx.fillStyle = vg;
        ctx.beginPath(); ctx.ellipse(w * 0.81, fy - h * 0.23, w * 0.02, h * 0.065, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(80,64,50,0.55)'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(w * 0.81, fy - h * 0.29); ctx.quadraticCurveTo(w * 0.8, fy - h * 0.42, w * 0.77 + Math.sin(t * 0.8) * 2, fy - h * 0.5);
        ctx.moveTo(w * 0.81, fy - h * 0.29); ctx.quadraticCurveTo(w * 0.83, fy - h * 0.4, w * 0.85 + Math.sin(t * 0.7) * 2, fy - h * 0.46);
        ctx.stroke();
      }
    },

    // Desert road, dunes, heat haze
    desert: {
      draw(ctx, w, h, t) {
        const hz = h * 0.5;
        ctx.fillStyle = vgrad(ctx, 0, hz, [[0, '#ead9c0'], [1, '#f2c597']]);
        ctx.fillRect(0, 0, w, hz + 2);
        glow(ctx, w * 0.5, hz, h * 0.55, [[0, 'rgba(255,236,200,0.9)'], [1, 'rgba(255,236,200,0)']]);
        terrain(ctx, w, h, 0.53, 0.05, '#e3a676', t * 3, 2.2);
        terrain(ctx, w, h, 0.6, 0.06, '#d58552', t * 7, 5.1);
        terrain(ctx, w, h, 0.71, 0.07, '#c06a3a', t * 12, 8.3);
        const vx = w * 0.5, vy = hz + h * 0.02;
        ctx.fillStyle = '#3b2c24';
        ctx.beginPath(); ctx.moveTo(vx - 1.5, vy); ctx.lineTo(vx + 1.5, vy); ctx.lineTo(vx + w * 0.34, h); ctx.lineTo(vx - w * 0.34, h); ctx.fill();
        ctx.fillStyle = '#f1dcc0';
        const N = 10;
        for (let k = 0; k < N; k++) {
          const s = ((k + t * 1.4) % N) / N, s2 = s + 0.035;
          const y1 = vy + (h - vy) * s * s, y2 = vy + (h - vy) * s2 * s2;
          const a = 0.5 + s * s * 9, b = 0.5 + s2 * s2 * 9;
          ctx.beginPath(); ctx.moveTo(vx - a / 2, y1); ctx.lineTo(vx + a / 2, y1); ctx.lineTo(vx + b / 2, y2); ctx.lineTo(vx - b / 2, y2); ctx.fill();
        }
        for (let i = 0; i < 7; i++) {
          ctx.fillStyle = 'rgba(255,235,205,0.16)';
          ctx.fillRect(0, hz + i * 3 + Math.sin(t * 3 + i) * 1.5, w, 1.5);
        }
      }
    },

    // Brutalist facade, sweeping shadow, passers-by
    concrete: {
      draw(ctx, w, h, t) {
        ctx.fillStyle = vgrad(ctx, 0, h, [[0, '#cdd3d8'], [1, '#e9ecee']]);
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#a9a6a1';
        ctx.fillRect(w * 0.06, h * 0.08, w * 0.2, h);
        ctx.fillStyle = '#8e8a85';
        for (let i = 0; i < 5; i++) ctx.fillRect(w * (0.085 + i * 0.036), h * 0.14, w * 0.012, h * 0.8);
        ctx.fillStyle = '#bcb8b2';
        ctx.fillRect(w * 0.3, h * 0.22, w * 0.64, h);
        const cols = 8, rows = 5, x0 = w * 0.33, y0 = h * 0.27, cw = (w * 0.58) / cols, rh = (h * 0.68) / rows;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const x = x0 + c * cw, y = y0 + r * rh;
          ctx.fillStyle = '#8f8b85'; ctx.fillRect(x + cw * 0.1, y + rh * 0.12, cw * 0.8, rh * 0.62);
          ctx.fillStyle = '#75716c'; ctx.fillRect(x + cw * 0.1, y + rh * 0.12, cw * 0.8, rh * 0.2);
          ctx.fillStyle = '#cbc7c1'; ctx.fillRect(x + cw * 0.06, y + rh * 0.62, cw * 0.88, rh * 0.16);
        }
        const p = 0.5 - 0.5 * Math.cos(t * 0.08);
        const sx = w * (1.25 - p * 1.4);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = 'rgba(90,95,112,0.5)';
        ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(w * 2, 0); ctx.lineTo(w * 2, h); ctx.lineTo(sx - h * 0.7, h); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#2b2b30';
        for (let i = 0; i < 3; i++) {
          const x = ((t * (11 + i * 3) + i * 260) % (w + 40)) - 20, y = h * 0.965;
          const step = Math.sin(t * 6 + i) * 2;
          ctx.fillRect(x - 1.5, y - 15, 3.5, 9);
          ctx.beginPath(); ctx.arc(x, y - 18, 2.2, 0, TAU); ctx.fill();
          ctx.fillRect(x - 1.5 + step * 0.5, y - 6, 1.5, 6);
          ctx.fillRect(x + 0.5 - step * 0.5, y - 6, 1.5, 6);
        }
      }
    },

    // Studio still life on a turntable
    studio: {
      draw(ctx, w, h, t) {
        ctx.fillStyle = vgrad(ctx, 0, h, [[0, '#c9c0b5'], [0.62, '#e6e0d8'], [1, '#d9d2c8']]);
        ctx.fillRect(0, 0, w, h);
        glow(ctx, w * 0.3, h * 0.1, h * 0.95, [[0, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
        const cx = w * 0.5, cy = h * 0.56, R = h * 0.2;
        const a = t * 0.5;
        const oz = Math.sin(a);
        const ox = cx + Math.cos(a) * w * 0.2, orr = h * 0.055 * (1 + oz * 0.15), oy = cy + R - orr - oz * h * 0.03;
        const small = () => {
          ctx.save(); ctx.translate(ox, oy + orr * 0.95); ctx.scale(1, 0.2);
          glow(ctx, 0, 0, orr * 1.6, [[0, 'rgba(70,45,30,0.35)'], [1, 'rgba(70,45,30,0)']]);
          ctx.restore();
          const g = ctx.createRadialGradient(ox - orr * 0.4, oy - orr * 0.45, orr * 0.05, ox, oy, orr);
          g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#e4ddd2'); g.addColorStop(1, '#a89f94');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(ox, oy, orr, 0, TAU); ctx.fill();
        };
        if (oz < 0) small();
        ctx.save(); ctx.translate(cx + R * 0.15, cy + R * 0.98); ctx.scale(1, 0.18);
        glow(ctx, 0, 0, R * 1.35, [[0, 'rgba(70,45,30,0.45)'], [1, 'rgba(70,45,30,0)']]);
        ctx.restore();
        const hx = cx - R * 0.35 + Math.cos(t * 0.25) * R * 0.12, hy = cy - R * 0.4;
        const g = ctx.createRadialGradient(hx, hy, R * 0.05, cx, cy, R * 1.02);
        g.addColorStop(0, '#f2b59b'); g.addColorStop(0.35, '#cf6a45'); g.addColorStop(0.85, '#7c2f1a'); g.addColorStop(1, '#5f2414');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,200,0.18)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, R - 1, -0.2, 1.2); ctx.stroke();
        if (oz >= 0) small();
      }
    }
  };

  // 16:9, like real footage. The tiles are wider than this, so each one shows a
  // crop with spare image above and below for the parallax to travel through.
  function create(name, w = 1024, h = 576) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const scene = SCENES[name] || SCENES.studio;
    const state = scene.setup ? scene.setup(w, h) : {};
    let seed = 0;
    for (const ch of name || '') seed = (seed * 31 + ch.charCodeAt(0)) % 997;
    const offset = seed * 0.37;
    return {
      canvas, width: w, height: h,
      draw(t) {
        ctx.save();
        scene.draw(ctx, w, h, t + offset, state);
        ctx.restore();
      }
    };
  }

  window.Films = { create, names: Object.keys(SCENES) };
})();
