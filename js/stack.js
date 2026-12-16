/*
  WebGL renderer for the project stack.

  Every frame is a finely subdivided plane, so its edges can bend. The vertex
  shader applies a lens-style warp around the centre of the stage:

      p' = centre + (p - centre) * (1 + bend * (1 - y² - 0.12·x²))

  bend > 0 (scrolling down)  → the middle swells and the sides bow outwards
  bend < 0 (scrolling up)    → the middle pinches and the sides bow inwards
  bend = 0 (at rest)         → flat

  That matches the reference clip: the shape follows scroll velocity and relaxes
  as the scroll eases out. The fragment shader handles cover-fit, the inner
  parallax, rounded corners, focus (dims frames away from centre), the shade behind
  a project title, and grain.
  An optional crop (part of the texture, in 0–1 UV; a negative width mirrors it)
  lets one clip stand in for several different-looking stills.
*/
(function () {
  'use strict';

  const VS = `
    attribute vec2 a_pos;
    uniform vec2 u_res;
    uniform vec4 u_rect;
    uniform vec2 u_center;
    uniform vec2 u_extent;
    uniform float u_bend;
    varying vec2 v_uv;
    void main() {
      vec2 p = u_rect.xy + a_pos * u_rect.zw;
      vec2 d = (p - u_center) / u_extent;
      float f = 1.0 - d.y * d.y - 0.12 * d.x * d.x;
      p = u_center + (p - u_center) * (1.0 + u_bend * f);
      vec2 c = p / u_res * 2.0 - 1.0;
      gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
      v_uv = a_pos;
    }
  `;

  const FS = `
    precision highp float;
    uniform sampler2D u_tex;
    uniform vec2 u_texSize;
    uniform vec4 u_rect;
    uniform float u_zoom;
    uniform float u_parallax;
    uniform float u_radius;
    uniform float u_dpr;
    uniform float u_focus;
    uniform float u_time;
    uniform float u_grain;
    uniform float u_alpha;
    uniform float u_mute;
    uniform vec3 u_bg;
    uniform vec4 u_crop;
    uniform float u_shade;  // 0…1: the darkening behind a project title, as part of the picture
    uniform vec4 u_shadeX;  // from the left edge: alpha at the edge, alpha at .z, fades out by .w
    uniform vec4 u_shadeY;  // the same, up from the bottom edge
    varying vec2 v_uv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float ramp(float t, vec4 s) {
      return t < s.z ? mix(s.x, s.y, t / s.z) : mix(s.y, 0.0, clamp((t - s.z) / (s.w - s.z), 0.0, 1.0));
    }

    void main() {
      vec2 size = u_rect.zw;
      float planeAR = size.x / size.y;
      float texAR = (u_texSize.x * abs(u_crop.z)) / (u_texSize.y * u_crop.w);
      vec2 scale = vec2(1.0);
      if (planeAR > texAR) scale.y = texAR / planeAR; else scale.x = planeAR / texAR;
      scale /= u_zoom;
      vec2 uv = (v_uv - 0.5) * scale;
      uv.y += u_parallax * (0.5 - scale.y * 0.5);
      uv += 0.5;
      uv = u_crop.xy + uv * u_crop.zw;
      vec3 col = texture2D(u_tex, uv).rgb;

      vec2 q = v_uv - 0.5;
      col *= 1.0 - dot(q, q) * 0.32;

      float l = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 muted = mix(vec3(l), u_bg, 0.3);
      col = mix(col, muted, (1.0 - u_focus) * u_mute);

      col *= (1.0 - u_shade * ramp(v_uv.x, u_shadeX)) * (1.0 - u_shade * ramp(1.0 - v_uv.y, u_shadeY));

      col += (hash(gl_FragCoord.xy + fract(u_time * 7.0) * 317.0) - 0.5) * u_grain;

      vec2 lp = v_uv * size;
      vec2 hs = size * 0.5;
      vec2 dd = abs(lp - hs) - (hs - u_radius);
      float sd = length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0) - u_radius;
      float a = clamp(0.5 - sd * u_dpr, 0.0, 1.0) * u_alpha;
      gl_FragColor = vec4(col * a, a);
    }
  `;

  const FULL = [0, 0, 1, 1];

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  class StackRenderer {
    constructor(canvas) {
      const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
      if (!gl) throw new Error('WebGL unavailable');
      this.canvas = canvas;
      this.gl = gl;

      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      this.prog = prog;

      // Subdivided unit plane
      const SX = 24, SY = 32;
      const verts = [], idx = [];
      for (let y = 0; y <= SY; y++) for (let x = 0; x <= SX; x++) verts.push(x / SX, y / SY);
      for (let y = 0; y < SY; y++) for (let x = 0; x < SX; x++) {
        const i = y * (SX + 1) + x;
        idx.push(i, i + 1, i + SX + 1, i + 1, i + SX + 2, i + SX + 1);
      }
      this.count = idx.length;
      this.vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      this.ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

      this.aPos = gl.getAttribLocation(prog, 'a_pos');
      this.u = {};
      ['u_res', 'u_rect', 'u_center', 'u_extent', 'u_bend', 'u_tex', 'u_texSize', 'u_zoom', 'u_parallax',
        'u_radius', 'u_dpr', 'u_focus', 'u_time', 'u_grain', 'u_alpha', 'u_mute', 'u_bg', 'u_crop',
        'u_shade', 'u_shadeX', 'u_shadeY']
        .forEach(n => (this.u[n] = gl.getUniformLocation(prog, n)));

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }

    createTexture() {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 200, 200, 255]));
      return { tex, w: 1, h: 1 };
    }

    upload(t, source, w, h) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      try {
        if (t.w !== w || t.h !== h) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
          t.w = w; t.h = h;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
        }
        return true;
      } catch (e) {
        // Usually a file:// security error for real video — see projects.js
        if (!t.warned) { console.warn('Texture upload failed:', e.message); t.warned = true; }
        return false;
      }
    }

    resize(w, h, dpr) {
      this.w = w; this.h = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    begin(g) {
      const gl = this.gl, u = this.u;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.enableVertexAttribArray(this.aPos);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.uniform2f(u.u_res, this.w, this.h);
      gl.uniform2f(u.u_center, g.center[0], g.center[1]);
      gl.uniform2f(u.u_extent, g.extent[0], g.extent[1]);
      gl.uniform1f(u.u_bend, g.bend);
      gl.uniform1f(u.u_dpr, this.dpr);
      gl.uniform1f(u.u_time, g.time);
      gl.uniform1f(u.u_grain, g.grain);
      gl.uniform1f(u.u_mute, g.mute);
      gl.uniform3f(u.u_bg, g.bg[0], g.bg[1], g.bg[2]);
      gl.uniform4fv(u.u_shadeX, g.shadeX || [0, 0, 0.5, 1]);
      gl.uniform4fv(u.u_shadeY, g.shadeY || [0, 0, 0.5, 1]);
      gl.uniform1i(u.u_tex, 0);
      gl.activeTexture(gl.TEXTURE0);
    }

    draw(f) {
      const gl = this.gl, u = this.u;
      gl.bindTexture(gl.TEXTURE_2D, f.texture.tex);
      gl.uniform2f(u.u_texSize, f.texW, f.texH);
      gl.uniform4f(u.u_rect, f.rect[0], f.rect[1], f.rect[2], f.rect[3]);
      gl.uniform1f(u.u_zoom, f.zoom);
      gl.uniform1f(u.u_parallax, f.parallax);
      gl.uniform1f(u.u_radius, f.radius);
      gl.uniform1f(u.u_focus, f.focus);
      gl.uniform1f(u.u_alpha, f.alpha);
      gl.uniform1f(u.u_shade, f.shade || 0);
      const c = f.crop || FULL;
      gl.uniform4f(u.u_crop, c[0], c[1], c[2], c[3]);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  window.StackRenderer = StackRenderer;
})();
