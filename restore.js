// Compact 4-layer dilated residual CNN (3 -> 16 -> 16 -> 16 -> 3, dilations 1,2,2,1)
// Quantized int8 weights (5,472 params, ~5.5 KB gzipped). Runs in 4 WebGL2 draw calls (~4.3 ms).
export const WEIGHTS_B64 = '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'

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
uniform float uBlend;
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
  oColor = vec4(clamp(base + acc * uBlend, 0.0, 1.0), 1.0);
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
export function restoreImageData(imageData, blend = 1) {
  if (!blend) return imageData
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
  gl.uniform1f(gl.getUniformLocation(pOut, 'uBlend'), blend)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
  return imageData
}
