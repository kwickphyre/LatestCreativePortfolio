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

  Underneath the frames, a full-screen pass paints the backdrop: a contour map
  drawn from Perlin noise, slowly changing shape (see GLOW_FS).
*/
(function () {
  'use strict';

  // Perlin noise and its fractal sum, shared by the backdrop map and the intro's
  // glass map so the two line up exactly.
  const NOISE = `
    // Classic Perlin noise 3D (Stefan Gustavson, MIT)
    vec3 mod289(vec3 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
    vec4 mod289(vec4 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
    vec4 permute(vec4 x){ return mod289(((x*34.0)+10.0)*x); }
    vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
    vec3 fade(vec3 t){ return t*t*t*(t*(t*6.0-15.0)+10.0); }
    float cnoise(vec3 P){
      vec3 Pi0 = floor(P), Pi1 = Pi0 + 1.0;
      Pi0 = mod289(Pi0); Pi1 = mod289(Pi1);
      vec3 Pf0 = fract(P), Pf1 = Pf0 - 1.0;
      vec4 ix = vec4(Pi0.x, Pi1.x, Pi0.x, Pi1.x);
      vec4 iy = vec4(Pi0.yy, Pi1.yy);
      vec4 iz0 = Pi0.zzzz, iz1 = Pi1.zzzz;
      vec4 ixy = permute(permute(ix) + iy);
      vec4 ixy0 = permute(ixy + iz0), ixy1 = permute(ixy + iz1);
      vec4 gx0 = ixy0 * (1.0/7.0);
      vec4 gy0 = fract(floor(gx0) * (1.0/7.0)) - 0.5;
      gx0 = fract(gx0);
      vec4 gz0 = 0.5 - abs(gx0) - abs(gy0);
      vec4 sz0 = step(gz0, vec4(0.0));
      gx0 -= sz0 * (step(0.0, gx0) - 0.5);
      gy0 -= sz0 * (step(0.0, gy0) - 0.5);
      vec4 gx1 = ixy1 * (1.0/7.0);
      vec4 gy1 = fract(floor(gx1) * (1.0/7.0)) - 0.5;
      gx1 = fract(gx1);
      vec4 gz1 = 0.5 - abs(gx1) - abs(gy1);
      vec4 sz1 = step(gz1, vec4(0.0));
      gx1 -= sz1 * (step(0.0, gx1) - 0.5);
      gy1 -= sz1 * (step(0.0, gy1) - 0.5);
      vec3 g000 = vec3(gx0.x,gy0.x,gz0.x), g100 = vec3(gx0.y,gy0.y,gz0.y);
      vec3 g010 = vec3(gx0.z,gy0.z,gz0.z), g110 = vec3(gx0.w,gy0.w,gz0.w);
      vec3 g001 = vec3(gx1.x,gy1.x,gz1.x), g101 = vec3(gx1.y,gy1.y,gz1.y);
      vec3 g011 = vec3(gx1.z,gy1.z,gz1.z), g111 = vec3(gx1.w,gy1.w,gz1.w);
      vec4 n0 = taylorInvSqrt(vec4(dot(g000,g000), dot(g010,g010), dot(g100,g100), dot(g110,g110)));
      g000 *= n0.x; g010 *= n0.y; g100 *= n0.z; g110 *= n0.w;
      vec4 n1 = taylorInvSqrt(vec4(dot(g001,g001), dot(g011,g011), dot(g101,g101), dot(g111,g111)));
      g001 *= n1.x; g011 *= n1.y; g101 *= n1.z; g111 *= n1.w;
      float n000 = dot(g000, Pf0);
      float n100 = dot(g100, vec3(Pf1.x, Pf0.yz));
      float n010 = dot(g010, vec3(Pf0.x, Pf1.y, Pf0.z));
      float n110 = dot(g110, vec3(Pf1.xy, Pf0.z));
      float n001 = dot(g001, vec3(Pf0.xy, Pf1.z));
      float n101 = dot(g101, vec3(Pf1.x, Pf0.y, Pf1.z));
      float n011 = dot(g011, vec3(Pf0.x, Pf1.yz));
      float n111 = dot(g111, Pf1);
      vec3 f = fade(Pf0);
      vec4 nz = mix(vec4(n000,n100,n010,n110), vec4(n001,n101,n011,n111), f.z);
      vec2 nyz = mix(nz.xy, nz.zw, f.y);
      return 2.2 * mix(nyz.x, nyz.y, f.x);
    }

    // Each octave is turned and offset so the noise lattice never lines up.
    float fbm(vec3 p, float octaves, float gain){
      float sum = 0.0, amp = 1.0, norm = 0.0;
      mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 8; i++){
        float w = clamp(octaves - float(i), 0.0, 1.0);
        if (w <= 0.0) break;
        sum += w * amp * cnoise(p);
        norm += w * amp;
        amp *= gain;
        p.xy = rot * p.xy * 2.0 + 17.3;
        p.z *= 1.5;
      }
      return sum / norm;
    }
  `;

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
    #extension GL_OES_standard_derivatives : enable
    precision highp float;
    uniform vec2 u_res;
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
    // The landing clip's contour lines (see main.js, CONFIG.introLines). Off for
    // everything else.
    uniform float u_lines;  // strength (0 = none)
    uniform float u_lz;     // the map's position along z (held still on the clip)
    uniform vec2 u_lseed;   // offset into the noise, so this map differs from the backdrop's
    uniform vec4 u_lmap;    // scale, contour levels, octaves, gain
    uniform vec4 u_lstyle;  // line alpha, index line alpha, width (px), every Nth is an index line
    uniform vec2 u_lvig;    // where the lines begin and where they're full, down the clip (0 = top, 1 = bottom)
    varying vec2 v_uv;
${NOISE}

    // Even, pattern-free noise (Dave Hoskins' hash12).
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float ramp(float t, vec4 s) {
      return t < s.z ? mix(s.x, s.y, t / s.z) : mix(s.y, 0.0, clamp((t - s.z) / (s.w - s.z), 0.0, 1.0));
    }

    // Plane position (0–1) to texture position: cover-fit, parallax, crop.
    vec2 texUV(vec2 vuv) {
      vec2 size = u_rect.zw;
      float planeAR = size.x / size.y;
      float texAR = (u_texSize.x * abs(u_crop.z)) / (u_texSize.y * u_crop.w);
      vec2 scale = vec2(1.0);
      if (planeAR > texAR) scale.y = texAR / planeAR; else scale.x = planeAR / texAR;
      scale /= u_zoom;
      vec2 uv = (vuv - 0.5) * scale;
      uv.y += u_parallax * (0.5 - scale.y * 0.5);
      uv += 0.5;
      return u_crop.xy + uv * u_crop.zw;
    }

    // The contour map drawn on the clip itself (so the lines leave with it), along
    // its bottom only: full behind the name, fading out softly up the picture.
    // Returns how much white to lay over the picture.
    float clipLines(vec2 size) {
      vec2 uv = (v_uv * size - 0.5 * u_res) / u_res.y;
      float v = (fbm(vec3(uv * u_lmap.x + u_lseed, u_lz), u_lmap.z, u_lmap.w) * 0.5 + 0.5) * u_lmap.y;
      float fw = max(fwidth(v), 1e-4);
      float d = abs(fract(v - 0.5) - 0.5) / fw;   // device px to the nearest line
      float idx = floor(v + 0.5);
      bool isIndex = u_lstyle.w > 0.5 && mod(idx, u_lstyle.w) < 0.5;
      float w = (isIndex ? 1.9 : 1.0) * u_lstyle.z * u_dpr;
      float line = 1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d);
      float vig = smoothstep(u_lvig.x, u_lvig.y, v_uv.y);
      return line * (isIndex ? u_lstyle.y : u_lstyle.x) * vig * u_lines;
    }

    void main() {
      vec2 size = u_rect.zw;
      vec3 col = texture2D(u_tex, texUV(v_uv)).rgb;

      vec2 q = v_uv - 0.5;
      col *= 1.0 - dot(q, q) * 0.32;

      float l = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 muted = mix(vec3(l), u_bg, 0.3);
      col = mix(col, muted, (1.0 - u_focus) * u_mute);

      col *= (1.0 - u_shade * ramp(v_uv.x, u_shadeX)) * (1.0 - u_shade * ramp(1.0 - v_uv.y, u_shadeY));

      col += (hash(gl_FragCoord.xy) - 0.5) * u_grain;
      if (u_lines > 0.0) col = mix(col, vec3(1.0), clipLines(size));

      vec2 lp = v_uv * size;
      vec2 hs = size * 0.5;
      vec2 dd = abs(lp - hs) - (hs - u_radius);
      float sd = length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0) - u_radius;
      float a = clamp(0.5 - sd * u_dpr, 0.0, 1.0) * u_alpha;
      gl_FragColor = vec4(col * a, a);
    }
  `;

  // The backdrop behind the stack: one long, dark gradient through four colours that
  // slides slowly across the page and turns a little as it goes, so only part of it
  // is on screen at once (the classic oversized animated gradient). The colours are
  // blended in OKLab, so neighbouring colours meet cleanly instead of turning muddy
  // grey or brown in between. It is calmer behind the text column, and a one-step
  // dither keeps the dark blend from showing stripes (it is not grain: it can't be
  // seen).
  const GLOW_VS = `
    attribute vec2 a_pos;
    uniform vec2 u_res;
    varying vec2 v_pos;
    void main() {
      v_pos = a_pos * u_res;
      gl_Position = vec4(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0, 0.0, 1.0);
    }
  `;

  const GLOW_FS = `
    #extension GL_OES_standard_derivatives : enable
    precision highp float;
    uniform vec2 u_res;
    uniform vec3 u_bg;          // the page grey
    uniform float u_amt;        // 0 = plain grey, 1 = the full map
    uniform vec2 u_band;        // left and right of the text column: the map is quieter there
    uniform float u_dpr;
    uniform float u_z;          // how far through the noise's third axis we are (time)
    uniform vec2 u_offset;      // slides the map (with the Contact pan)
    uniform float u_scale;      // size of the hills
    uniform float u_octaves;
    uniform float u_gain;
    uniform float u_levels;     // contour lines per unit of height
    uniform float u_weight;     // line width in CSS px
    uniform float u_indexEvery; // every Nth line heavier (0 = off)
    uniform float u_alpha;      // ordinary line brightness
    uniform float u_indexAlpha; // index line brightness
    uniform float u_bands;      // terrace shading between lines
    varying vec2 v_pos;

${NOISE}
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 p = v_pos;
      vec2 uv = (p + u_offset - 0.5 * u_res) / u_res.y;
      float h = fbm(vec3(uv * u_scale, u_z), u_octaves, u_gain) * 0.5 + 0.5;

      float v = h * u_levels;                     // height in contour steps
      float fw = max(fwidth(v), 1e-4);            // its change across one device pixel
      float d = abs(fract(v - 0.5) - 0.5) / fw;   // device px to the nearest line
      float idx = floor(v + 0.5);
      bool isIndex = u_indexEvery > 0.5 && mod(idx, u_indexEvery) < 0.5;
      float w = (isIndex ? 1.9 : 1.0) * u_weight * u_dpr;
      float a = isIndex ? u_indexAlpha : u_alpha;
      float line = 1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d);

      float quiet = smoothstep(u_band.x - 160.0, u_band.x + 40.0, p.x) * (1.0 - smoothstep(u_band.y - 40.0, u_band.y + 160.0, p.x));
      float amt = u_amt * (1.0 - 0.4 * quiet);
      vec3 col = u_bg + u_bands * (floor(v) / max(u_levels, 1.0) - 0.5) * 0.18 * amt;
      col = mix(col, vec3(0.925), line * a * amt);
      col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      gl_FragColor = vec4(col, 1.0);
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

  // Both programs read their one attribute from slot 0, so switching between them
  // never leaves a stray attribute pointing at the wrong buffer.
  function link(gl, vs, fs) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    return prog;
  }

  class StackRenderer {
    constructor(canvas) {
      const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
      if (!gl) throw new Error('WebGL unavailable');
      // fwidth, for contour lines of an even width (both shaders use it): this must
      // be switched on before either is compiled.
      gl.getExtension('OES_standard_derivatives');
      this.canvas = canvas;
      this.gl = gl;

      const prog = link(gl, VS, FS);
      this.prog = prog;

      // The room behind the stack (see GLOW_FS): one full-screen quad.
      this.glowProg = link(gl, GLOW_VS, GLOW_FS);
      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      this.gu = {};
      ['u_res', 'u_bg', 'u_amt', 'u_band', 'u_dpr', 'u_z', 'u_offset', 'u_scale', 'u_octaves', 'u_gain',
       'u_levels', 'u_weight', 'u_indexEvery', 'u_alpha', 'u_indexAlpha', 'u_bands']
        .forEach(n => (this.gu[n] = gl.getUniformLocation(this.glowProg, n)));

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

      this.u = {};
      ['u_res', 'u_rect', 'u_center', 'u_extent', 'u_bend', 'u_tex', 'u_texSize', 'u_zoom', 'u_parallax',
        'u_radius', 'u_dpr', 'u_focus', 'u_time', 'u_grain', 'u_alpha', 'u_mute', 'u_bg', 'u_crop',
        'u_shade', 'u_shadeX', 'u_shadeY', 'u_lines', 'u_lz', 'u_lseed', 'u_lmap', 'u_lstyle', 'u_lvig']
        .forEach(n => (this.u[n] = gl.getUniformLocation(prog, n)));

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }

    createTexture(grey = 200) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([grey, grey, grey, 255]));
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

    // The backdrop, painted under everything (see GLOW_FS).
    // `r` = { amt, band: [left, right], z, offset: [x, y], map: the contour settings }.
    drawRoom(r, g) {
      const gl = this.gl, u = this.gu;
      gl.useProgram(this.glowProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(u.u_res, this.w, this.h);
      gl.uniform3f(u.u_bg, g.bg[0], g.bg[1], g.bg[2]);
      gl.uniform1f(u.u_amt, r.amt);
      gl.uniform2f(u.u_band, r.band[0], r.band[1]);
      gl.uniform1f(u.u_dpr, this.dpr);
      gl.uniform1f(u.u_z, r.z);
      gl.uniform2f(u.u_offset, r.offset[0], r.offset[1]);
      const m = r.map;
      gl.uniform1f(u.u_scale, m.scale);
      gl.uniform1f(u.u_octaves, m.octaves);
      gl.uniform1f(u.u_gain, m.gain);
      gl.uniform1f(u.u_levels, m.levels);
      gl.uniform1f(u.u_weight, m.weight);
      gl.uniform1f(u.u_indexEvery, m.indexEvery);
      gl.uniform1f(u.u_alpha, m.alpha);
      gl.uniform1f(u.u_indexAlpha, m.indexAlpha);
      gl.uniform1f(u.u_bands, m.bands);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND);
    }

    begin(g) {
      const gl = this.gl, u = this.u;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (g.room) this.drawRoom(g.room, g);
      gl.useProgram(this.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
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
      // `f.lines` = { z, seed: [x, y], map: [scale, levels, octaves, gain],
      //              style: [alpha, index alpha, width, index every], vignette: [from, to] }
      const l = f.lines;
      gl.uniform1f(u.u_lines, l ? 1 : 0);
      if (l) {
        gl.uniform1f(u.u_lz, l.z);
        gl.uniform2fv(u.u_lseed, l.seed);
        gl.uniform4fv(u.u_lmap, l.map);
        gl.uniform4fv(u.u_lstyle, l.style);
        gl.uniform2fv(u.u_lvig, l.vignette);
      }
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  window.StackRenderer = StackRenderer;

  // A mask image of the clip's contour lines over one rectangle of it: white where
  // things show, clear along the lines. js/main.js lays it over the name on the
  // landing screen (CSS mask-image), so the lines cut through the letters and the
  // clip shows through the cuts. Drawn with the same noise and numbers as
  // clipLines() in FS, so each cut lines up with a line on the clip.
  const MASK_VS = `
    attribute vec2 a_pos;
    void main() { gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }
  `;
  const MASK_FS = `
    #extension GL_OES_standard_derivatives : enable
    precision highp float;
    uniform vec2 u_origin;   // the rectangle's top left on the clip (CSS px)
    uniform vec2 u_size;     // its size (CSS px)
    uniform vec2 u_res;      // the clip's size (CSS px)
    uniform float u_dpr;
    uniform float u_z;
    uniform vec2 u_seed;
    uniform vec4 u_map;      // scale, levels, octaves, gain
    uniform vec2 u_cut;      // cut width (CSS px), every Nth line is an index line (cut wider)
${NOISE}
    void main() {
      vec2 local = vec2(gl_FragCoord.x, u_size.y * u_dpr - gl_FragCoord.y) / u_dpr;
      vec2 uv = (u_origin + local - 0.5 * u_res) / u_res.y;
      float v = (fbm(vec3(uv * u_map.x + u_seed, u_z), u_map.z, u_map.w) * 0.5 + 0.5) * u_map.y;
      float d = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-4);
      bool isIndex = u_cut.y > 0.5 && mod(floor(v + 0.5), u_cut.y) < 0.5;
      float w = (isIndex ? 1.9 : 1.0) * u_cut.x * u_dpr;
      float keep = smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d);
      gl_FragColor = vec4(keep);   // premultiplied white
    }
  `;
  let maskKit = null;
  // o = { width, height, dpr, origin: [x, y], res: [w, h], z, seed: [x, y],
  //       map: [scale, levels, octaves, gain], cut, indexEvery }
  // → a data: URL, or with `done`, the image is encoded off the main thread and
  //   handed to done(blob) (the canvas is copied at once, so it can be reused).
  window.contourMask = function (o, done) {
    if (!maskKit) {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
      if (!gl) return null;
      gl.getExtension('OES_standard_derivatives');
      const prog = link(gl, MASK_VS, MASK_FS);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const u = {};
      ['u_origin', 'u_size', 'u_res', 'u_dpr', 'u_z', 'u_seed', 'u_map', 'u_cut']
        .forEach(n => (u[n] = gl.getUniformLocation(prog, n)));
      maskKit = { c, gl, prog, buf, u };
    }
    const { c, gl, prog, buf, u } = maskKit;
    c.width = Math.max(1, Math.round(o.width * o.dpr));
    c.height = Math.max(1, Math.round(o.height * o.dpr));
    gl.viewport(0, 0, c.width, c.height);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u.u_origin, o.origin[0], o.origin[1]);
    gl.uniform2f(u.u_size, c.width / o.dpr, c.height / o.dpr);
    gl.uniform2f(u.u_res, o.res[0], o.res[1]);
    gl.uniform1f(u.u_dpr, o.dpr);
    gl.uniform1f(u.u_z, o.z);
    gl.uniform2fv(u.u_seed, o.seed);
    gl.uniform4fv(u.u_map, o.map);
    gl.uniform2f(u.u_cut, o.cut, o.indexEvery);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (done) { c.toBlob(done, 'image/png'); return null; }
    return c.toDataURL('image/png');
  };
})();
