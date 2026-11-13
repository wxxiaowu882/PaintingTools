/**
 * 晓图 · Camera Raw 风格滤镜引擎（JPG/PNG）
 * 自研近似 ACR / Photopea 类滑条；非第三方源码。
 */
(function (global) {
  'use strict';

  var VS = [
    'attribute vec2 a_pos;',
    'varying vec2 v_uv;',
    'void main(){',
    '  v_uv = a_pos * 0.5 + 0.5;',
    '  gl_Position = vec4(a_pos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FS_BLUR = [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform sampler2D u_tex;',
    'uniform vec2 u_texel;',
    'uniform vec2 u_dir;',
    'void main(){',
    '  vec2 stepv = u_texel * u_dir;',
    '  vec3 c = texture2D(u_tex, v_uv).rgb * 0.227027;',
    '  c += texture2D(u_tex, v_uv + stepv * 1.384615).rgb * 0.316216;',
    '  c += texture2D(u_tex, v_uv - stepv * 1.384615).rgb * 0.316216;',
    '  c += texture2D(u_tex, v_uv + stepv * 3.230769).rgb * 0.070270;',
    '  c += texture2D(u_tex, v_uv - stepv * 3.230769).rgb * 0.070270;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  var FS_MAIN = [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform sampler2D u_src;',
    'uniform sampler2D u_blurS;',
    'uniform sampler2D u_blurL;',
    'uniform float u_exposure;',
    'uniform float u_contrast;',
    'uniform float u_highlights;',
    'uniform float u_shadows;',
    'uniform float u_whites;',
    'uniform float u_blacks;',
    'uniform float u_temp;',
    'uniform float u_tint;',
    'uniform float u_vibrance;',
    'uniform float u_saturation;',
    'uniform float u_texture;',
    'uniform float u_clarity;',
    'uniform float u_dehaze;',
    'uniform float u_lumaNR;',
    'uniform float u_colorNR;',
    'uniform sampler2D u_curve;',
    'uniform float u_curveOn;',
    'vec3 srgbToLin(vec3 c){ return pow(max(c, 0.0), vec3(2.2)); }',
    'vec3 linToSrgb(vec3 c){ return pow(max(c, 0.0), vec3(1.0/2.2)); }',
    'float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    'vec3 safeColor(vec3 c){ return clamp(c, 0.0, 8.0); }',
    'vec3 applyWB(vec3 c, float temp, float tint){',
    '  float t = clamp(temp, -100.0, 100.0) / 100.0;',
    '  float g = clamp(tint, -100.0, 100.0) / 100.0;',
    '  c.r *= 1.0 + 0.18 * t;',
    '  c.b *= 1.0 - 0.18 * t;',
    '  c.g *= 1.0 - 0.12 * g;',
    '  c.r *= 1.0 + 0.06 * g;',
    '  c.b *= 1.0 + 0.06 * g;',
    '  return safeColor(c);',
    '}',
    'vec3 applyExposure(vec3 c, float ev){',
    '  return safeColor(c * pow(2.0, clamp(ev, -5.0, 5.0)));',
    '}',
    // 对比度：在感知近似空间绕中灰，并限制倍率，避免线性域炸出青红块
    'vec3 applyContrast(vec3 c, float amt){',
    '  float a = clamp(amt, -100.0, 100.0) / 100.0;',
    '  float k = 1.0 + a * 0.85;',
    '  vec3 s = linToSrgb(c);',
    '  s = (s - 0.5) * k + 0.5;',
    '  return safeColor(srgbToLin(clamp(s, 0.0, 1.0)));',
    '}',
    // 高光/阴影：用加减偏移，禁止「负高光 → 乘大倍率」爆亮
    'vec3 applyHiSh(vec3 c, float hi, float sh){',
    '  float y = luma(c);',
    '  float hm = smoothstep(0.40, 0.98, y);',
    '  float sm = 1.0 - smoothstep(0.02, 0.50, y);',
    '  float hd = clamp(hi, -100.0, 100.0) / 100.0;',
    '  float sd = clamp(sh, -100.0, 100.0) / 100.0;',
    '  vec3 outc = c;',
    '  outc -= hm * hd * 0.45 * c;',
    '  outc += sm * sd * 0.28;',
    '  return safeColor(outc);',
    '}',
    // 白/黑场：软端点，负向不把像素打到负值后再被后续运算翻成伪色
    'vec3 applyWBEnds(vec3 c, float whites, float blacks){',
    '  float y = luma(c);',
    '  float wm = smoothstep(0.55, 1.0, y);',
    '  float bm = 1.0 - smoothstep(0.0, 0.40, y);',
    '  float w = clamp(whites, -100.0, 100.0) / 100.0;',
    '  float b = clamp(blacks, -100.0, 100.0) / 100.0;',
    '  vec3 outc = c;',
    '  outc += wm * w * 0.22 * max(c, vec3(1e-4));',
    '  // 负黑色压暗部；正黑色抬暗部，幅度封顶',
    '  outc += bm * b * 0.18;',
    '  outc = max(outc, vec3(0.0));',
    '  return safeColor(outc);',
    '}',
    'vec3 applySatVib(vec3 c, float sat, float vib){',
    '  float y = luma(c);',
    '  vec3 gray = vec3(y);',
    '  float s = 1.0 + clamp(sat, -100.0, 100.0) / 100.0;',
    '  c = mix(gray, c, s);',
    '  float mx = max(c.r, max(c.g, c.b));',
    '  float mn = min(c.r, min(c.g, c.b));',
    '  float satAmt = mx > 1e-5 ? (mx - mn) / mx : 0.0;',
    '  float v = clamp(vib, -100.0, 100.0) / 100.0;',
    '  float boost = (1.0 - satAmt) * v;',
    '  c = mix(gray, c, clamp(1.0 + boost, 0.0, 2.5));',
    '  return safeColor(c);',
    '}',
    'vec3 applyLocal(vec3 c, vec3 blurS, vec3 blurL, float tex, float clar, float dehaze){',
    '  float y = max(luma(c), 1e-4);',
    '  float ys = luma(blurS);',
    '  float yl = luma(blurL);',
    '  float td = (y - ys) * (clamp(tex, -100.0, 100.0) / 100.0) * 1.1;',
    '  float mid = smoothstep(0.15, 0.35, y) * (1.0 - smoothstep(0.65, 0.9, y));',
    '  float cd = (y - yl) * (clamp(clar, -100.0, 100.0) / 100.0) * 1.2 * mid;',
    '  float localAmt = clamp(td + cd, -0.55, 0.55);',
    '  c += (c / y) * localAmt;',
    '  c = safeColor(c);',
    '  // 祛雾：软混合，禁止大除法造成青红炸裂',
    '  float dh = clamp(dehaze, -100.0, 100.0) / 100.0;',
    '  if (abs(dh) > 1e-4){',
    '    float haze = clamp(min(blurL.r, min(blurL.g, blurL.b)), 0.0, 1.0);',
    '    float strength = abs(dh) * 0.55;',
    '    vec3 dehazed = c - (haze * strength) * sign(dh);',
    '    float lift = 1.0 + 0.18 * dh;',
    '    dehazed = (dehazed - 0.18) * lift + 0.18;',
    '    c = mix(c, safeColor(dehazed), clamp(abs(dh), 0.0, 1.0));',
    '  }',
    '  return safeColor(c);',
    '}',
    'vec3 applyNR(vec3 c, vec3 blurS, vec3 blurL, float lumaNR, float colorNR){',
    '  float ln = clamp(lumaNR / 100.0, 0.0, 1.0);',
    '  float cn = clamp(colorNR / 100.0, 0.0, 1.0);',
    '  if (ln < 1e-4 && cn < 1e-4) return c;',
    '  float y = max(luma(c), 1e-4);',
    '  float ys = max(luma(blurS), 1e-4);',
    '  float yl = max(luma(blurL), 1e-4);',
    '  float yOut = mix(y, ys, ln);',
    '  vec3 chrom = c / y;',
    '  vec3 chromB = blurL / yl;',
    '  vec3 chromOut = mix(chrom, chromB, cn);',
    '  return safeColor(max(chromOut * yOut, 0.0));',
    '}',
    'void main(){',
    '  vec3 src = texture2D(u_src, v_uv).rgb;',
    '  vec3 blurS = texture2D(u_blurS, v_uv).rgb;',
    '  vec3 blurL = texture2D(u_blurL, v_uv).rgb;',
    '  vec3 c = srgbToLin(src);',
    '  vec3 bs = srgbToLin(blurS);',
    '  vec3 bl = srgbToLin(blurL);',
    '  c = applyWB(c, u_temp, u_tint);',
    '  c = applyExposure(c, u_exposure);',
    '  c = applyHiSh(c, u_highlights, u_shadows);',
    '  c = applyWBEnds(c, u_whites, u_blacks);',
    '  c = applyContrast(c, u_contrast);',
    '  c = applyLocal(c, bs, bl, u_texture, u_clarity, u_dehaze);',
    '  c = applyNR(c, bs, bl, u_lumaNR, u_colorNR);',
    '  c = applySatVib(c, u_saturation, u_vibrance);',
    '  c = clamp(linToSrgb(c), 0.0, 1.0);',
    '  if (u_curveOn > 0.5){',
    '    c.r = texture2D(u_curve, vec2(clamp(c.r, 0.0, 1.0), 0.5)).r;',
    '    c.g = texture2D(u_curve, vec2(clamp(c.g, 0.0, 1.0), 0.5)).r;',
    '    c.b = texture2D(u_curve, vec2(clamp(c.b, 0.0, 1.0), 0.5)).r;',
    '  }',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var info = gl.getShaderInfoLog(sh) || 'shader compile failed';
      gl.deleteShader(sh);
      throw new Error(info);
    }
    return sh;
  }

  function link(gl, vsSrc, fsSrc) {
    var p = gl.createProgram();
    var vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
    var fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      var info = gl.getProgramInfoLog(p) || 'program link failed';
      gl.deleteProgram(p);
      throw new Error(info);
    }
    return p;
  }

  function createTex(gl) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function createFbo(gl, w, h) {
    var tex = createTex(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo: fbo, tex: tex, w: w, h: h };
  }

  function CameraRawEngine(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false
    });
    if (!this.gl) throw new Error('WebGL 不可用');
    var gl = this.gl;
    this.progBlur = link(gl, VS, FS_BLUR);
    this.progMain = link(gl, VS, FS_MAIN);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 1, -1, -1, 1,
      -1, 1, 1, -1, 1, 1
    ]), gl.STATIC_DRAW);
    this.srcTex = createTex(gl);
    this.curveTex = createTex(gl);
    this.w = 0;
    this.h = 0;
    this._targets = null;
    this.params = CameraRawEngine.defaultParams();
    this._curveLut = new Uint8Array(256 * 4);
    this._uploadCurveLut(CameraRawEngine.defaultCurvePoints());
  }

  CameraRawEngine.defaultCurvePoints = function () {
    return [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  };

  CameraRawEngine.defaultParams = function () {
    return {
      exposure: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      whites: 0,
      blacks: 0,
      temperature: 0,
      tint: 0,
      vibrance: 0,
      saturation: 0,
      texture: 0,
      clarity: 0,
      dehaze: 0,
      noiseReduction: 0,
      colorNoiseReduction: 0,
      curvePoints: CameraRawEngine.defaultCurvePoints()
    };
  };

  /**
   * 自然三次样条（按 x）：过全部控制点、C2 连续，拐弯明显圆滑（避免折线观感）。
   * 结果钳制到 [0,1]，避免调色过冲出界。
   */
  CameraRawEngine.evalCurveY = function (points, t) {
    var pts = (points || []).slice().sort(function (a, b) { return a.x - b.x; });
    var n = pts.length;
    if (!n) return t;
    if (t <= pts[0].x) return pts[0].y;
    if (t >= pts[n - 1].x) return pts[n - 1].y;
    if (n === 2) {
      var u0 = (pts[1].x - pts[0].x) < 1e-8 ? 0 : (t - pts[0].x) / (pts[1].x - pts[0].x);
      return pts[0].y + (pts[1].y - pts[0].y) * u0;
    }

    var i;
    var h = new Array(n - 1);
    for (i = 0; i < n - 1; i++) {
      h[i] = pts[i + 1].x - pts[i].x;
      if (h[i] < 1e-8) h[i] = 1e-8;
    }

    var alpha = new Array(n);
    alpha[0] = 0;
    for (i = 1; i < n - 1; i++) {
      alpha[i] =
        (3 / h[i]) * (pts[i + 1].y - pts[i].y) -
        (3 / h[i - 1]) * (pts[i].y - pts[i - 1].y);
    }

    var l = new Array(n);
    var mu = new Array(n);
    var z = new Array(n);
    var c = new Array(n);
    var b = new Array(n - 1);
    var d = new Array(n - 1);
    l[0] = 1;
    mu[0] = 0;
    z[0] = 0;
    for (i = 1; i < n - 1; i++) {
      l[i] = 2 * (pts[i + 1].x - pts[i - 1].x) - h[i - 1] * mu[i - 1];
      if (Math.abs(l[i]) < 1e-12) l[i] = 1e-12;
      mu[i] = h[i] / l[i];
      z[i] = (alpha[i] - h[i - 1] * z[i - 1]) / l[i];
    }
    l[n - 1] = 1;
    z[n - 1] = 0;
    c[n - 1] = 0;
    for (i = n - 2; i >= 0; i--) {
      c[i] = z[i] - mu[i] * c[i + 1];
      b[i] = (pts[i + 1].y - pts[i].y) / h[i] - h[i] * (c[i + 1] + 2 * c[i]) / 3;
      d[i] = (c[i + 1] - c[i]) / (3 * h[i]);
    }

    var seg = 0;
    for (i = 0; i < n - 1; i++) {
      if (t >= pts[i].x && t <= pts[i + 1].x) { seg = i; break; }
    }
    var dx = t - pts[seg].x;
    var y = pts[seg].y + b[seg] * dx + c[seg] * dx * dx + d[seg] * dx * dx * dx;
    return Math.max(0, Math.min(1, y));
  };

  CameraRawEngine.prototype._uploadCurveLut = function (points) {
    var gl = this.gl;
    var lut = this._curveLut;
    var identity = true;
    for (var i = 0; i < 256; i++) {
      var t = i / 255;
      var y = CameraRawEngine.evalCurveY(points, t);
      y = Math.max(0, Math.min(1, y));
      var v = Math.round(y * 255);
      var o = i * 4;
      lut[o] = v; lut[o + 1] = v; lut[o + 2] = v; lut[o + 3] = 255;
      if (v !== i) identity = false;
    }
    this._curveIdentity = identity;
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
  };

  CameraRawEngine.prototype.setCurvePoints = function (points) {
    var pts = (points || CameraRawEngine.defaultCurvePoints()).map(function (p) {
      return {
        x: Math.max(0, Math.min(1, Number(p.x))),
        y: Math.max(0, Math.min(1, Number(p.y)))
      };
    }).sort(function (a, b) { return a.x - b.x; });
    if (!pts.length || pts[0].x > 0) pts.unshift({ x: 0, y: pts[0] ? pts[0].y : 0 });
    if (pts[pts.length - 1].x < 1) pts.push({ x: 1, y: pts[pts.length - 1].y });
    // 端点钉在 x=0 / x=1
    pts[0].x = 0;
    pts[pts.length - 1].x = 1;
    this.params.curvePoints = pts;
    this._uploadCurveLut(pts);
    this.render();
  };

  CameraRawEngine.prototype._ensureTargets = function (w, h) {
    if (this._targets && this._targets.w === w && this._targets.h === h) return;
    var gl = this.gl;
    if (this._targets) {
      ['blurS', 'blurL', 'tmp'].forEach(function (k) {
        var t = this._targets[k];
        if (!t) return;
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }.bind(this));
    }
    this._targets = {
      w: w,
      h: h,
      blurS: createFbo(gl, w, h),
      blurL: createFbo(gl, w, h),
      tmp: createFbo(gl, w, h)
    };
  };

  CameraRawEngine.prototype.setImage = function (img) {
    var gl = this.gl;
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    var maxEdge = 2400;
    var scale = Math.min(1, maxEdge / Math.max(w, h));
    this.w = Math.max(1, Math.round(w * scale));
    this.h = Math.max(1, Math.round(h * scale));
    this.fullW = w;
    this.fullH = h;
    this._sourceImg = img;
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    if (scale < 1) {
      var off = document.createElement('canvas');
      off.width = this.w;
      off.height = this.h;
      off.getContext('2d').drawImage(img, 0, 0, this.w, this.h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    }
    this._ensureTargets(this.w, this.h);
    this.render();
  };

  CameraRawEngine.prototype.setParams = function (partial) {
    var curve = null;
    for (var k in partial) {
      if (!Object.prototype.hasOwnProperty.call(partial, k) || !(k in this.params)) continue;
      if (k === 'curvePoints') curve = partial[k];
      else this.params[k] = partial[k];
    }
    if (curve) this.setCurvePoints(curve);
    else this.render();
  };

  CameraRawEngine.prototype.resetParams = function () {
    this.params = CameraRawEngine.defaultParams();
    this._uploadCurveLut(this.params.curvePoints);
    this.render();
  };

  CameraRawEngine.prototype._drawQuad = function (prog) {
    var gl = this.gl;
    var loc = gl.getAttribLocation(prog, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  CameraRawEngine.prototype._blur = function (srcTex, outTarget, radiusPx) {
    var gl = this.gl;
    var tmp = this._targets.tmp;
    var prog = this.progBlur;
    gl.useProgram(prog);
    var uTex = gl.getUniformLocation(prog, 'u_tex');
    var uTexel = gl.getUniformLocation(prog, 'u_texel');
    var uDir = gl.getUniformLocation(prog, 'u_dir');
    var passes = Math.max(1, Math.min(6, Math.round(radiusPx / 2)));
    var cur = srcTex;
    var ping = tmp;
    var pong = outTarget;
    for (var i = 0; i < passes; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, ping.fbo);
      gl.viewport(0, 0, this.w, this.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cur);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uTexel, 1 / this.w, 1 / this.h);
      gl.uniform2f(uDir, 1, 0);
      this._drawQuad(prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pong.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ping.tex);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uDir, 0, 1);
      this._drawQuad(prog);
      cur = pong.tex;
    }
    if (cur !== outTarget.tex) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, outTarget.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cur);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uDir, 0, 0);
      this._drawQuad(prog);
    }
  };

  CameraRawEngine.prototype.render = function () {
    if (!this.w || !this.h) return;
    var gl = this.gl;
    var p = this.params;
    var needBlur =
      Math.abs(p.texture) > 0.01 ||
      Math.abs(p.clarity) > 0.01 ||
      Math.abs(p.dehaze) > 0.01 ||
      p.noiseReduction > 0.01 ||
      p.colorNoiseReduction > 0.01;
    if (needBlur) {
      this._blur(this.srcTex, this._targets.blurS, 2.5);
      this._blur(this.srcTex, this._targets.blurL, 8);
    } else {
      this._blur(this.srcTex, this._targets.blurS, 1);
      this._blur(this.srcTex, this._targets.blurL, 1);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.progMain);
    var prog = this.progMain;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_src'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._targets.blurS.tex);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_blurS'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this._targets.blurL.tex);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_blurL'), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_curve'), 3);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_curveOn'), this._curveIdentity ? 0.0 : 1.0);

    gl.uniform1f(gl.getUniformLocation(prog, 'u_exposure'), p.exposure);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_contrast'), p.contrast);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_highlights'), p.highlights);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_shadows'), p.shadows);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_whites'), p.whites);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_blacks'), p.blacks);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_temp'), p.temperature);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_tint'), p.tint);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_vibrance'), p.vibrance);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_saturation'), p.saturation);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_texture'), p.texture);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_clarity'), p.clarity);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_dehaze'), p.dehaze);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_lumaNR'), p.noiseReduction);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_colorNR'), p.colorNoiseReduction);
    this._drawQuad(prog);
  };

  CameraRawEngine.prototype.exportBlob = function (type, quality) {
    var self = this;
    type = type || 'image/jpeg';
    quality = quality == null ? 0.92 : quality;
    return new Promise(function (resolve, reject) {
      try {
        self.canvas.toBlob(function (blob) {
          if (!blob) reject(new Error('导出失败'));
          else resolve(blob);
        }, type, quality);
      } catch (e) {
        reject(e);
      }
    });
  };

  // 采样画布像素：用于自动化验收是否出现伪色爆块
  CameraRawEngine.prototype.sampleStats = function () {
    var gl = this.gl;
    var w = Math.min(this.w, 64);
    var h = Math.min(this.h, 64);
    var tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    var ctx = tmp.getContext('2d');
    ctx.drawImage(this.canvas, 0, 0, w, h);
    var data = ctx.getImageData(0, 0, w, h).data;
    var clipped = 0;
    var weird = 0;
    var n = w * h;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 252 && g > 252 && b > 252) clipped++;
      // 青红块：高饱和且通道极端分离
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 230 && mn < 40 && (Math.abs(r - b) > 180 || Math.abs(g - r) > 180)) weird++;
    }
    return { clippedRatio: clipped / n, weirdRatio: weird / n, n: n };
  };

  global.CameraRawEngine = CameraRawEngine;
})(typeof window !== 'undefined' ? window : globalThis);
