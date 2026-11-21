/*
 * Lumen – Glas-Renderer (WebGL 1) für die Darstellung „Glas“.
 *
 * Eine einzige Leinwand hinter der Startseite zeichnet:
 *   1. die Bühne: Hintergrundbild (eigenes Bild, Bild der App oder erzeugter Verlauf),
 *      mit Überblenden und – beim Blättern ins Raster – zunehmend weich und dunkler,
 *   2. Glasflächen als Gruppen abgerundeter Rechtecke, die weich ineinanderfließen
 *      (Signed Distance Fields, „smooth union“): Dock-Platte mit Wölbung um die gewählte App,
 *      Kapseln für Eingänge mit wanderndem Lichttropfen, Uhr.
 *
 * Wie das Glas das Licht bricht: Die Oberfläche ist innen flach und fällt zum Rand hin rund ab
 * (Viertelkreis über die Breite „bevel“). Je steiler die Oberfläche, desto stärker wird der
 * Blick nach außen abgelenkt – am Rand sieht man also, was NEBEN der Fläche liegt, verzerrt
 * hineingezogen; in der Mitte bleibt das Bild ruhig (dort leicht milchig für die Lesbarkeit).
 * Rot, Grün und Blau werden unterschiedlich stark abgelenkt (feine Farbsäume am Rand).
 * Dazu Glanzlicht auf der Kante, die zum Licht (oben links) zeigt, schwächer auf der
 * gegenüberliegenden, eine feine helle Kante und ein weicher Schatten nach unten.
 *
 * Kosten: gezeichnet wird nur, wenn sich etwas bewegt (sonst steht das letzte Bild);
 * die Glas-Shader laufen nur über den Flächen, nicht über den ganzen Bildschirm.
 * Geht der WebGL-Kontext verloren (z. B. wenn webOS die Grafik einer App im Hintergrund
 * freigibt), wird beim Wiederherstellen alles neu angelegt.
 */
(function (L) {
  'use strict';

  var W = 1920, H = 1080, BW = 480, BH = 270;       // Bühne und Unschärfe-Auflösung
  var MAXR = 10;                                    // Rechtecke je Glasgruppe
  var gl = null, cv = null, P = {}, quad = null, ok = false, lost = false;
  var fbo = null, tmp = [];                          // Hilfstexturen für die Unschärfe
  var cache = {}, order = [];                        // Bühnenbilder: key → {tex, blur, fit, src}
  var cur = null, next = null, fadeT0 = 0, fadeMs = 520, pend = null, want = '';
  var listeners = [];

  // ------------------------------------------------------------------
  // Shader
  // ------------------------------------------------------------------
  var HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
  var VS = [
    'attribute vec2 a_q;',
    'uniform vec4 u_box;',          // x0 y0 x1 y1 (Pixel im Ziel)
    'uniform vec2 u_res;',
    'uniform float u_flip;',        // -1 Bildschirm, +1 Textur
    'varying vec2 v_px;',
    'void main(){',
    '  vec2 px = mix(u_box.xy, u_box.zw, a_q);',
    '  v_px = px;',
    '  vec2 c = px / u_res * 2.0 - 1.0;',
    '  gl_Position = vec4(c.x, c.y * u_flip, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FS_COPY = HEAD + [
    'uniform sampler2D u_t; uniform vec2 u_res; varying vec2 v_px;',
    'void main(){ gl_FragColor = vec4(texture2D(u_t, v_px / u_res).rgb, 1.0); }'
  ].join('\n');

  // 9 Abgriffe als 5 lineare Lesezugriffe, Gauß σ ≈ 3,5 Texel
  var FS_BLUR = HEAD + [
    'uniform sampler2D u_t; uniform vec2 u_res; uniform vec2 u_dir; varying vec2 v_px;',
    'void main(){',
    '  vec2 uv = v_px / u_res;',
    '  vec3 c = texture2D(u_t, uv).rgb * 0.2270270270;',
    '  c += texture2D(u_t, uv + u_dir * 1.3846153846).rgb * 0.3162162162;',
    '  c += texture2D(u_t, uv - u_dir * 1.3846153846).rgb * 0.3162162162;',
    '  c += texture2D(u_t, uv + u_dir * 3.2307692308).rgb * 0.0702702703;',
    '  c += texture2D(u_t, uv - u_dir * 3.2307692308).rgb * 0.0702702703;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  // gemeinsam: Bühne an einer Bildschirmstelle (scharf ↔ weich) und Abdunklung für die Lesbarkeit
  var STAGE = [
    'uniform sampler2D u_ta; uniform sampler2D u_tab; uniform sampler2D u_tb; uniform sampler2D u_tbb;',
    'uniform vec4 u_fa; uniform vec4 u_fb;',        // Zuschnitt (cover): scale.xy, offset.xy
    'uniform float u_mix;',                         // 0 = A, 1 = B
    'uniform float u_dim;',                         // 0..1 dunkler (Raster)
    'uniform float u_grade;',                       // Stärke der Lesbarkeits-Abdunklung
    'uniform vec2 u_res;',
    'vec3 stageCol(vec2 px, float blur){',
    '  vec2 uv = clamp(px / u_res, vec2(0.0), vec2(1.0));',
    '  vec2 a = uv * u_fa.xy + u_fa.zw;',
    '  vec3 c = texture2D(u_ta, a).rgb;',
    '  if (blur > 0.002) c = mix(c, texture2D(u_tab, a).rgb, blur);',
    '  if (u_mix > 0.002) {',
    '    vec2 b = uv * u_fb.xy + u_fb.zw;',
    '    vec3 cb = texture2D(u_tb, b).rgb;',
    '    if (blur > 0.002) cb = mix(cb, texture2D(u_tbb, b).rgb, blur);',
    '    c = mix(c, cb, u_mix);',
    '  }',
    '  return c;',
    '}',
    'float dither(vec2 p){ return (fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }',
    'vec3 grade(vec3 c, vec2 px){',
    '  vec2 uv = px / u_res;',
    '  float top = (1.0 - smoothstep(0.0, 0.30, uv.y)) * 0.30;',
    '  float bot = smoothstep(0.42, 1.0, uv.y) * 0.46;',
    '  float side = (1.0 - smoothstep(0.0, 0.62, uv.x)) * smoothstep(0.30, 0.70, uv.y) * 0.30;',
    '  float k = (1.0 - top * u_grade) * (1.0 - bot * u_grade) * (1.0 - side * u_grade);',
    '  return c * k * (1.0 - u_dim);',
    '}'
  ].join('\n');

  var FS_BG = HEAD + STAGE + [
    'uniform float u_blur; varying vec2 v_px;',
    'void main(){ gl_FragColor = vec4(grade(stageCol(v_px, u_blur), v_px) + vec3(dither(v_px)), 1.0); }'
  ].join('\n');

  // Glas (Version 2): wie Apples Glasmaterial aus Lichtbrechung, Milchglas, Durchscheinen/Tönung,
  // Abdunkeln, Glanzkante und Schatten – dazu Glanzstreifen (Spiegelung) und, in Zeigernähe,
  // Licht und Regenbogen-Schillern auf der Kante.
  var FS_GLASS = HEAD + STAGE + [
    'uniform vec4 u_r[' + MAXR + ']; uniform float u_rr[' + MAXR + ']; uniform float u_n;',
    'uniform float u_k;',
    'uniform float u_bevel; uniform float u_refr; uniform float u_disp; uniform float u_frost;',
    'uniform float u_trans; uniform vec3 u_tc; uniform float u_sat; uniform float u_dark;',
    'uniform float u_spec; uniform float u_sheen; uniform float u_iri; uniform float u_alpha;',
    'uniform float u_shadow; uniform float u_shy; uniform float u_shb; uniform float u_blur;',
    'uniform vec2 u_light; uniform vec4 u_bb; uniform vec3 u_ptr;',
    'varying vec2 v_px;',
    'float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + vec2(r); return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }',
    'float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }',
    'float field(vec2 p){',
    '  float d = 1e4;',
    '  for (int i = 0; i < ' + MAXR + '; i++) {',
    '    if (float(i) >= u_n) break;',
    '    d = smin(d, sdRR(p - u_r[i].xy, u_r[i].zw, u_rr[i]), u_k);',
    '  }',
    '  return d;',
    '}',
    'vec3 look(vec2 q, float frost){ return grade(stageCol(q, max(frost, u_blur)), q); }',
    'vec3 rainbow(float h){ return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67))); }',
    'void main(){',
    '  vec2 p = v_px;',
    '  float d = field(p);',
    '  float cov = clamp(0.5 - d, 0.0, 1.0);',
    '  float sh = 0.0;',
    '  if (u_shadow > 0.0 && cov < 1.0) {',
    '    float ds = field(p - vec2(0.0, u_shy));',
    '    sh = u_shadow * exp(-max(ds, 0.0) / u_shb) * (1.0 - cov);',
    '  }',
    '  if (cov <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, sh * u_alpha); return; }',
    '  vec2 g = vec2(field(p + vec2(1.0, 0.0)) - d, field(p + vec2(0.0, 1.0)) - d);',
    '  vec2 n = g / max(length(g), 0.0001);',                 // zeigt nach außen
    '  float inside = max(-d, 0.0);',
    '  float t = clamp(inside / u_bevel, 0.0, 1.0);',
    '  float s = 1.0 - t;',
    '  float slope = s / sqrt(max(1.0 - s * s, 0.015));',
    '  float bend = slope / (1.0 + 0.5 * slope);',
    '  vec2 off = n * u_refr * bend;',
    '  float frost = u_frost * smoothstep(0.0, 0.85, t);',
    '  vec3 col;',
    '  if (bend < 0.01) col = look(p, frost);',
    '  else {',                                              // Rot, Grün, Blau verschieden stark gebrochen
    '    col.r = look(p + off * (1.0 - u_disp), frost).r;',
    '    col.g = look(p + off, frost).g;',
    '    col.b = look(p + off * (1.0 + u_disp), frost).b;',
    '  }',
    '  float l = dot(col, vec3(0.299, 0.587, 0.114));',
    '  col = mix(vec3(l), col, u_sat);',                        // Farben dahinter leuchten kräftiger
    '  col = mix(u_tc, col, u_trans);',                         // Tönung: wie viel scheint durch
    '  col *= 1.0 - u_dark;',
    '  float fres = s * s * s;',                                 // dicke Kante spiegelt mehr
    '  col += vec3(fres * 0.22 * u_spec);',
    '  float lit = max(dot(n, u_light), 0.0), lit2 = max(dot(n, -u_light), 0.0);',
    '  float edge = 1.0 - smoothstep(0.0, 1.8, inside);',      // scharfe Glanzkante
    '  col += vec3(edge * (0.26 + 0.92 * pow(lit, 1.1) + 0.62 * pow(lit2, 1.3)) * u_spec);',
    '  float band = smoothstep(2.0, 5.0, inside) * (1.0 - smoothstep(5.0, 17.0, inside));',
    '  col += vec3(band * (pow(lit, 2.0) * 0.22 + pow(lit2, 2.4) * 0.11) * u_spec);',
    '  if (u_sheen > 0.0) {',                                   // Spiegelung: schräger Streifen + Glanz oben
    '    vec2 sz = max(u_bb.zw - u_bb.xy, vec2(1.0));',
    '    float diag = dot(p - u_bb.xy, normalize(vec2(1.0, 1.5)));',
    '    float span = length(sz);',
    '    float stripe = exp(-pow((diag - span * 0.32) / (span * 0.09), 2.0)) + 0.55 * exp(-pow((diag - span * 0.47) / (span * 0.035), 2.0));',
    '    float top = 1.0 - smoothstep(0.0, 0.55, (p.y - u_bb.y) / sz.y);',
    '    col += vec3((stripe * 0.75 + top * 0.45) * u_sheen) * smoothstep(0.0, 6.0, inside);',
    '  }',
    '  if (u_ptr.z > 0.0) {',                                   // Zeiger: Licht und Regenbogen auf der Kante
    '    vec2 dv = u_ptr.xy - p;',
    '    float dist = length(dv);',
    '    float fall = exp(-dist / 250.0) * u_ptr.z;',
    '    float rimZ = 1.0 - smoothstep(0.0, 10.0, inside);',
    '    float lp = max(dot(n, dv / max(dist, 1.0)), 0.0);',
    '    vec3 iri = rainbow(atan(n.y, n.x) * 0.477 + dist * 0.0028);',
    '    col += (vec3(pow(lp, 1.4) * 0.6) + iri * u_iri * (0.4 + 0.6 * lp)) * rimZ * fall;',
    '    col += vec3(0.07 * fall) * (1.0 - rimZ);',
    '  }',
    '  col += vec3(dither(p));',
    '  float a = cov * u_alpha;',
    '  gl_FragColor = vec4(col * a, a + sh * u_alpha * (1.0 - cov));',
    '}'
  ].join('\n');

  // ------------------------------------------------------------------
  // Aufbau
  // ------------------------------------------------------------------
  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('Shader: ' + log);
    }
    return s;
  }
  function program(fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a_q');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, '');
      u[name] = gl.getUniformLocation(p, info.name);
    }
    return { p: p, u: u };
  }
  function makeTex(w, h, src) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  }

  function setup() {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    P.copy = program(FS_COPY);
    P.blur = program(FS_BLUR);
    P.bg = program(FS_BG);
    P.glass = program(FS_GLASS);
    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    fbo = gl.createFramebuffer();
    tmp = [makeTex(W / 2, H / 2), makeTex(BW, BH), makeTex(BW, BH)];
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  function init(canvas) {
    cv = canvas;
    try {
      var opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
        preserveDrawingBuffer: false, powerPreference: 'high-performance' };
      gl = cv.getContext('webgl', opts) || cv.getContext('experimental-webgl', opts);
      if (!gl) return (ok = false);
      setup();
      cv.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        lost = true; ok = false;
        emit('lost');
      }, false);
      cv.addEventListener('webglcontextrestored', function () {
        try {
          setup();
          var show = (next && next.key) || (cur && cur.key);
          cache = {}; order = []; cur = next = null;
          lost = false; ok = true;
          // das zuletzt gezeigte Bild neu hochladen (die Quelle liegt noch im Speicher)
          if (show && srcMem[show]) cur = upload(show, srcMem[show]);
          emit('restored');
        } catch (err) { ok = false; }
      }, false);
      ok = true;
    } catch (e) {
      ok = false;
      if (window.console) console.error('Glas: WebGL nicht verfügbar', e);
    }
    return ok;
  }

  function on(fn) { listeners.push(fn); }
  function emit(ev) { listeners.forEach(function (f) { try { f(ev); } catch (e) { /* weiter */ } }); }

  // ------------------------------------------------------------------
  // Bühnenbilder
  // ------------------------------------------------------------------
  var srcMem = {};                       // key → Bildquelle (für Kontextverlust)
  function pass(prog, target, tw, th, tex, dir) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, tw, th);
    gl.useProgram(prog.p);
    gl.uniform4f(prog.u.u_box, 0, 0, tw, th);
    gl.uniform2f(prog.u.u_res, tw, th);
    gl.uniform1f(prog.u.u_flip, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.u.u_t, 0);
    if (dir) gl.uniform2f(prog.u.u_dir, dir[0], dir[1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function upload(key, src) {
    var w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
    if (!w || !h) return null;
    var tex = makeTex(w, h, src);
    var blur = null;
    if (src.lumenSmooth) blur = tex;      // weicher Verlauf: braucht keine eigene Unschärfe
    else {
      blur = makeTex(BW, BH);
      gl.disable(gl.BLEND);
      pass(P.copy, tmp[0], W / 2, H / 2, tex);
      pass(P.copy, tmp[1], BW, BH, tmp[0]);
      for (var k = 0; k < 2; k++) {
        pass(P.blur, tmp[2], BW, BH, k ? blur : tmp[1], [1 / BW, 0]);
        pass(P.blur, blur, BW, BH, tmp[2], [0, 1 / BH]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    // Zuschnitt wie background-size: cover (Mitte bleibt Mitte)
    var ia = w / h, sa = W / H, fit = [1, 1, 0, 0];
    if (ia > sa) { fit[0] = sa / ia; fit[2] = (1 - fit[0]) / 2; }
    else { fit[1] = ia / sa; fit[3] = (1 - fit[1]) / 2; }
    var e = { key: key, tex: tex, blur: blur, fit: fit, w: w, h: h };
    cache[key] = e;
    order = order.filter(function (k) { return k !== key; });
    order.push(key);
    trim();
    return e;
  }

  function trim() {
    while (order.length > 5) {
      var k = null;
      for (var i = 0; i < order.length; i++) {
        var c = order[i];
        if ((cur && cur.key === c) || (next && next.key === c)) continue;
        k = c; break;
      }
      if (!k) return;
      var e = cache[k];
      order.splice(order.indexOf(k), 1);
      delete cache[k];
      delete srcMem[k];
      if (e) { if (e.blur !== e.tex) gl.deleteTexture(e.blur); gl.deleteTexture(e.tex); }
    }
  }

  // Neue Bühne: loader() liefert ein Promise auf ein Bild oder eine Leinwand.
  // instant: ohne Überblenden (z. B. beim Start). Rückgabe: Promise (true = gesetzt)
  function stage(key, loader, instant) {
    want = key;
    if (!ok) return Promise.resolve(false);
    if (cur && cur.key === key && !next) return Promise.resolve(true);
    if (next && next.key === key) return Promise.resolve(true);
    var hit = cache[key];
    var failed = false;
    var p = hit ? Promise.resolve(hit) : Promise.resolve().then(loader).then(function (src) {
      if (!src || !ok) return null;
      srcMem[key] = src;
      return cache[key] || upload(key, src);
    }, function () { failed = true; return null; });
    pend = p;
    return p.then(function (e) {
      if (failed) return want === key ? 'error' : false;
      if (!e || want !== key || !ok) return false;
      order = order.filter(function (k) { return k !== key; });
      order.push(key);
      if (next) {                                       // laufendes Überblenden: nächstliegendes behalten
        var t = fadeT0 ? (Date.now() - fadeT0) / fadeMs : 0;
        if (t >= 0.5) cur = next;
        next = null;
      }
      if (!cur || instant) { cur = e; next = null; }
      else if (cur.key !== key) { next = e; fadeT0 = 0; }
      emit('stage');
      return true;
    }, function () { return false; });
  }
  function stageKey() { return next ? next.key : (cur ? cur.key : ''); }
  function fading() { return !!next; }

  // ------------------------------------------------------------------
  // Zeichnen. scene = { blur, dim, grade, groups: [...] }
  // Gruppe: { rects: [{x,y,w,h,r}], k, bevel, refr, disp, frost, tint, sat, spec, alpha,
  //           shadow, shy, shb, dark, blob: {x,y,w,h,r} | null, btint }
  // Liefert true, solange noch übergeblendet wird (dann im nächsten Bild wieder zeichnen).
  // ------------------------------------------------------------------
  var LIGHT = [-0.55, -0.835];
  function bindStage(prog, mix) {
    var a = cur, b = next || cur;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.tex); gl.uniform1i(prog.u.u_ta, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, a.blur); gl.uniform1i(prog.u.u_tab, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.uniform1i(prog.u.u_tb, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, b.blur); gl.uniform1i(prog.u.u_tbb, 3);
    gl.uniform4fv(prog.u.u_fa, a.fit);
    gl.uniform4fv(prog.u.u_fb, b.fit);
    gl.uniform1f(prog.u.u_mix, mix);
  }

  var rbuf = new Float32Array(MAXR * 4), rrbuf = new Float32Array(MAXR);
  // Interne Auflösung (1 = 1920 × 1080). Die Leinwand bleibt per CSS bildschirmgroß; alle
  // Koordinaten bleiben in Bildschirmpixeln – kleiner heißt nur weniger Arbeit für den Grafikchip.
  var SCALE = 1;
  function scale(s) {
    if (s == null) return SCALE;
    s = Math.max(0.5, Math.min(1, s));
    if (s === SCALE || !cv) return SCALE;
    SCALE = s;
    cv.width = Math.round(W * s);
    cv.height = Math.round(H * s);
    return SCALE;
  }

  function draw(scene, now) {
    if (!ok || !cur) return false;
    now = now || Date.now();
    var mix = 0, busy = false;
    if (next) {
      if (!fadeT0) fadeT0 = now;
      var t = Math.min(1, (now - fadeT0) / fadeMs);
      mix = t * t * (3 - 2 * t);
      if (t >= 1) { cur = next; next = null; mix = 0; } else busy = true;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.disable(gl.BLEND);
    var bg = P.bg;
    gl.useProgram(bg.p);
    gl.uniform4f(bg.u.u_box, 0, 0, W, H);
    gl.uniform2f(bg.u.u_res, W, H);
    gl.uniform1f(bg.u.u_flip, -1);
    bindStage(bg, mix);
    gl.uniform1f(bg.u.u_blur, scene.blur || 0);
    gl.uniform1f(bg.u.u_dim, scene.dim || 0);
    gl.uniform1f(bg.u.u_grade, scene.grade == null ? 1 : scene.grade);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    var groups = scene.groups || [];
    var pt = scene.ptr;
    PTR[0] = pt ? pt.x : 0; PTR[1] = pt ? pt.y : 0; PTR[2] = pt ? pt.a : 0;
    if (groups.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      var g = P.glass;
      gl.useProgram(g.p);
      gl.uniform2f(g.u.u_res, W, H);
      gl.uniform1f(g.u.u_flip, -1);
      bindStage(g, mix);
      gl.uniform1f(g.u.u_dim, scene.dim || 0);
      gl.uniform1f(g.u.u_grade, scene.grade == null ? 1 : scene.grade);
      gl.uniform1f(g.u.u_blur, scene.blur || 0);
      gl.uniform2f(g.u.u_light, LIGHT[0], LIGHT[1]);
      groups.forEach(function (gr) { drawGroup(g, gr); });
    }
    return busy;
  }

  var PTR = [0, 0, 0];
  function drawGroup(g, gr) {
    var rs = gr.rects || [], n = Math.min(rs.length, MAXR);
    if (!n || gr.alpha <= 0.003) return;
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < n; i++) {
      var r = rs[i];
      rbuf[i * 4] = r.x + r.w / 2; rbuf[i * 4 + 1] = r.y + r.h / 2;
      rbuf[i * 4 + 2] = r.w / 2; rbuf[i * 4 + 3] = r.h / 2;
      rrbuf[i] = Math.min(r.r, r.w / 2, r.h / 2);
      x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    gl.uniform4f(g.u.u_bb, x0, y0, x1, y1);
    var shb = gr.shb || 22, shy = gr.shy || 10;
    var m = Math.max(gr.k || 0, (gr.shadow ? shb * 3 + shy : 0), 4);
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
    if (x1 <= x0 || y1 <= y0) return;
    gl.uniform4f(g.u.u_box, x0, y0, x1, y1);
    gl.uniform4fv(g.u.u_r, rbuf);
    gl.uniform1fv(g.u.u_rr, rrbuf);
    gl.uniform1f(g.u.u_n, n);
    gl.uniform1f(g.u.u_k, Math.max(1, gr.k || 1));
    gl.uniform1f(g.u.u_bevel, gr.bevel || 24);
    gl.uniform1f(g.u.u_refr, gr.refr == null ? 26 : gr.refr);
    gl.uniform1f(g.u.u_disp, gr.disp == null ? 0.2 : gr.disp);
    gl.uniform1f(g.u.u_frost, gr.frost == null ? 0.7 : gr.frost);
    gl.uniform1f(g.u.u_trans, gr.trans == null ? 0.86 : gr.trans);
    var tc = gr.tc || [1, 1, 1];
    gl.uniform3f(g.u.u_tc, tc[0], tc[1], tc[2]);
    gl.uniform1f(g.u.u_sat, gr.sat == null ? 1.3 : gr.sat);
    gl.uniform1f(g.u.u_dark, gr.dark || 0);
    gl.uniform1f(g.u.u_spec, gr.spec == null ? 0.8 : gr.spec);
    gl.uniform1f(g.u.u_sheen, gr.sheen || 0);
    gl.uniform1f(g.u.u_iri, gr.iri == null ? 0.55 : gr.iri);
    gl.uniform1f(g.u.u_alpha, gr.alpha == null ? 1 : gr.alpha);
    gl.uniform1f(g.u.u_shadow, gr.shadow || 0);
    gl.uniform1f(g.u.u_shy, shy);
    gl.uniform1f(g.u.u_shb, shb);
    gl.uniform3f(g.u.u_ptr, PTR[0], PTR[1], gr.noPtr ? 0 : PTR[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ------------------------------------------------------------------
  // Hilfen für die Quellen
  // ------------------------------------------------------------------
  function loadImage(src) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        var d = img.decode ? img.decode() : Promise.resolve();
        d.then(function () { res(img); }, function () { res(img); });
      };
      img.onerror = function () { rej(new Error('Bild fehlt: ' + src)); };
      img.src = src;
    });
  }

  L.gfx = {
    init: init, on: on, stage: stage, stageKey: stageKey, fading: fading, draw: draw, loadImage: loadImage, scale: scale,
    ok: function () { return ok; }, lost: function () { return lost; }, size: [W, H]
  };
})(window.Lumen = window.Lumen || {});
