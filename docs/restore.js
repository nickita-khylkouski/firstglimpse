// Compact 4-layer dilated residual CNN (3 -> 16 -> 16 -> 16 -> 3, dilations 1,2,2,1)
// Quantized int8 weights (5,472 params, ~5.5 KB gzipped). Runs in 4 WebGL2 draw calls (~4.3 ms).
const WEIGHTS_B64 = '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'

const VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2 - 1, (gl_VertexID & 2) - 1);
  gl_Position = vec4(p, 0.0, 1.0);
}`

const FS_IN = `#version 300 es
precision highp float;
uniform sampler2D uImg;
uniform sampler2D uW;
uniform vec4 uB[4];
uniform ivec2 uSize;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 acc[4];
  for (int g = 0; g < 4; g++) acc[g] = uB[g];
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 p = c + ivec2(dx, dy);
      if (p.x < 0 || p.y < 0 || p.x >= uSize.x || p.y >= uSize.y) continue;
      vec3 x = texelFetch(uImg, p, 0).rgb;
      int k = (dy + 1) * 3 + (dx + 1);
      for (int g = 0; g < 4; g++) {
        vec4 r;
        for (int j = 0; j < 4; j++) {
          vec3 w = texelFetch(uW, ivec2(k, g * 4 + j), 0).rgb;
          r[j] = dot(w, x);
        }
        acc[g] += r;
      }
    }
  }
  o0 = max(acc[0], 0.1 * acc[0]);
  o1 = max(acc[1], 0.1 * acc[1]);
  o2 = max(acc[2], 0.1 * acc[2]);
  o3 = max(acc[3], 0.1 * acc[3]);
}`

const FS_MID = `#version 300 es
precision highp float;
uniform sampler2D uT0;
uniform sampler2D uT1;
uniform sampler2D uT2;
uniform sampler2D uT3;
uniform sampler2D uW;
uniform vec4 uB[4];
uniform ivec2 uSize;
uniform int uDil;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 acc[4];
  for (int g = 0; g < 4; g++) acc[g] = uB[g];
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 p = c + ivec2(dx, dy) * uDil;
      if (p.x < 0 || p.y < 0 || p.x >= uSize.x || p.y >= uSize.y) continue;
      vec4 x0 = texelFetch(uT0, p, 0);
      vec4 x1 = texelFetch(uT1, p, 0);
      vec4 x2 = texelFetch(uT2, p, 0);
      vec4 x3 = texelFetch(uT3, p, 0);
      int kb = ((dy + 1) * 3 + (dx + 1)) * 4;
      for (int g = 0; g < 4; g++) {
        vec4 r;
        for (int j = 0; j < 4; j++) {
          int row = g * 4 + j;
          r[j] = dot(texelFetch(uW, ivec2(kb, row), 0), x0)
               + dot(texelFetch(uW, ivec2(kb + 1, row), 0), x1)
               + dot(texelFetch(uW, ivec2(kb + 2, row), 0), x2)
               + dot(texelFetch(uW, ivec2(kb + 3, row), 0), x3);
        }
        acc[g] += r;
      }
    }
  }
  o0 = max(acc[0], 0.1 * acc[0]);
  o1 = max(acc[1], 0.1 * acc[1]);
  o2 = max(acc[2], 0.1 * acc[2]);
  o3 = max(acc[3], 0.1 * acc[3]);
}`

const FS_OUT = `#version 300 es
precision highp float;
uniform sampler2D uImg;
uniform sampler2D uT0;
uniform sampler2D uT1;
uniform sampler2D uT2;
uniform sampler2D uT3;
uniform sampler2D uW;
uniform vec3 uB;
uniform ivec2 uSize;
out vec4 oColor;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 acc = uB;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 p = c + ivec2(dx, dy);
      if (p.x < 0 || p.y < 0 || p.x >= uSize.x || p.y >= uSize.y) continue;
      vec4 x0 = texelFetch(uT0, p, 0);
      vec4 x1 = texelFetch(uT1, p, 0);
      vec4 x2 = texelFetch(uT2, p, 0);
      vec4 x3 = texelFetch(uT3, p, 0);
      int kb = ((dy + 1) * 3 + (dx + 1)) * 4;
      for (int j = 0; j < 3; j++) {
        acc[j] += dot(texelFetch(uW, ivec2(kb, j), 0), x0)
                + dot(texelFetch(uW, ivec2(kb + 1, j), 0), x1)
                + dot(texelFetch(uW, ivec2(kb + 2, j), 0), x2)
                + dot(texelFetch(uW, ivec2(kb + 3, j), 0), x3);
      }
    }
  }
  vec3 base = texelFetch(uImg, c, 0).rgb;
  oColor = vec4(clamp(base + acc, 0.0, 1.0), 1.0);
}`

let engine = null

function parseWeights() {
  const bin = Uint8Array.from(atob(WEIGHTS_B64), (c) => c.charCodeAt(0))
  const view = new DataView(bin.buffer)
  let off = 0
  const shapes = [[16, 3], [16, 16], [16, 16], [3, 16]]
  return shapes.map(([outCh, inCh]) => {
    const scales = new Float32Array(outCh)
    for (let i = 0; i < outCh; i++) { scales[i] = view.getFloat32(off, true); off += 4 }
    const bias = new Float32Array(outCh)
    for (let i = 0; i < outCh; i++) { bias[i] = view.getFloat32(off, true); off += 4 }
    const n = outCh * 9 * inCh
    const q = new Int8Array(bin.buffer, off, n)
    off += n
    const groups = Math.ceil(inCh / 4), texW = 9 * groups
    const data = new Float32Array(texW * outCh * 4)
    for (let o = 0; o < outCh; o++) {
      const s = scales[o]
      for (let k = 0; k < 9; k++)
        for (let i = 0; i < inCh; i++)
          data[(o * texW + k * groups + (i >> 2)) * 4 + (i & 3)] = q[(o * 9 + k) * inCh + i] * s
    }
    return { texW, outCh, data, bias }
  })
}

function makeProgram(gl, fsSrc) {
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
    return s
  }
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl.VERTEX_SHADER, VS))
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  return p
}

function makeTex(gl, internal, fmt, type, w, h, data = null) {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, type, data)
  return t
}

function initEngine() {
  if (engine !== null) return engine
  try {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true })
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) { engine = false; return false }
    const layers = parseWeights()
    const wTex = layers.map((l) => makeTex(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT, l.texW, l.outCh, l.data))
    engine = {
      canvas, gl, layers, wTex,
      pIn: makeProgram(gl, FS_IN), pMid: makeProgram(gl, FS_MID), pOut: makeProgram(gl, FS_OUT),
      imgTex: makeTex(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, 1, 1),
      fboA: gl.createFramebuffer(), fboB: gl.createFramebuffer(), texA: null, texB: null, w: 0, h: 0,
    }
    return engine
  } catch { engine = false; return false }
}

/** Run the 4-layer dilated neural restoration pass on an RGBA ImageData in-place. */
export function restoreImageData(imageData) {
  const e = initEngine()
  if (!e) return imageData
  const { gl, canvas, layers, wTex, pIn, pMid, pOut, imgTex, fboA, fboB } = e
  const { width: w, height: h, data } = imageData
  if (e.w !== w || e.h !== h) {
    canvas.width = w; canvas.height = h
    if (e.texA) { e.texA.forEach((t) => gl.deleteTexture(t)); e.texB.forEach((t) => gl.deleteTexture(t)) }
    const alloc = (fbo) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      const ts = Array.from({ length: 4 }, (_, i) => {
        const t = makeTex(gl, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, w, h)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)
        return t
      })
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3])
      return ts
    }
    e.texA = alloc(fboA); e.texB = alloc(fboB); e.w = w; e.h = h
  }
  gl.viewport(0, 0, w, h)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, imgTex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)

  gl.bindFramebuffer(gl.FRAMEBUFFER, fboA); gl.useProgram(pIn)
  gl.uniform1i(gl.getUniformLocation(pIn, 'uImg'), 0)
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, wTex[0])
  gl.uniform1i(gl.getUniformLocation(pIn, 'uW'), 1)
  gl.uniform4fv(gl.getUniformLocation(pIn, 'uB'), layers[0].bias)
  gl.uniform2i(gl.getUniformLocation(pIn, 'uSize'), w, h)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

  const mid = (srcTex, dstFbo, layerIdx, dil) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo); gl.useProgram(pMid)
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, srcTex[i])
      gl.uniform1i(gl.getUniformLocation(pMid, 'uT' + i), i)
    }
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, wTex[layerIdx])
    gl.uniform1i(gl.getUniformLocation(pMid, 'uW'), 4)
    gl.uniform4fv(gl.getUniformLocation(pMid, 'uB'), layers[layerIdx].bias)
    gl.uniform2i(gl.getUniformLocation(pMid, 'uSize'), w, h)
    gl.uniform1i(gl.getUniformLocation(pMid, 'uDil'), dil)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  mid(e.texA, fboB, 1, 2); mid(e.texB, fboA, 2, 2)

  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(pOut)
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, imgTex)
  gl.uniform1i(gl.getUniformLocation(pOut, 'uImg'), 0)
  for (let i = 0; i < 4; i++) {
    gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, e.texA[i])
    gl.uniform1i(gl.getUniformLocation(pOut, 'uT' + i), i + 1)
  }
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, wTex[3])
  gl.uniform1i(gl.getUniformLocation(pOut, 'uW'), 5)
  gl.uniform3fv(gl.getUniformLocation(pOut, 'uB'), layers[3].bias)
  gl.uniform2i(gl.getUniformLocation(pOut, 'uSize'), w, h)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
  return imageData
}
