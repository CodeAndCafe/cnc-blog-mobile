export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
}

export function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Multiply(a: Float32Array, b: Float32Array, out = new Float32Array(16)): Float32Array {
  for (let col = 0; col < 4; col += 1) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / Math.max(0.1, aspect);
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function mat4LookAt(
  ex: number,
  ey: number,
  ez: number,
  tx: number,
  ty: number,
  tz: number,
): Float32Array {
  let zx = ex - tx;
  let zy = ey - ty;
  let zz = ez - tz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  // Up = (0, 1, 0)
  let xx = zz;
  let xy = 0;
  let xz = -zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-5) {
    xx = 1;
    xy = 0;
    xz = 0;
  } else {
    xx /= len;
    xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * ex + xy * ey + xz * ez);
  m[13] = -(yx * ex + yy * ey + yz * ez);
  m[14] = -(zx * ex + zy * ey + zz * ez);
  m[15] = 1;
  return m;
}

/** Composes T * Ry(ry) * Rx(rx) * Rz(rz) * S so local face orientation stays vertical under arbitrary world Y-yaw. */
export function mat4EulerTRS(
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): Float32Array {
  const cx = Math.cos(rx);
  const sxr = Math.sin(rx);
  const cy = Math.cos(ry);
  const syr = Math.sin(ry);
  const cz = Math.cos(rz);
  const szr = Math.sin(rz);

  const m = new Float32Array(16);
  m[0] = (cy * cz + syr * sxr * szr) * sx;
  m[1] = (cx * szr) * sx;
  m[2] = (-syr * cz + cy * sxr * szr) * sx;
  m[4] = (-cy * szr + syr * sxr * cz) * sy;
  m[5] = (cx * cz) * sy;
  m[6] = (syr * szr + cy * sxr * cz) * sy;
  m[8] = (syr * cx) * sz;
  m[9] = (-sxr) * sz;
  m[10] = (cy * cx) * sz;
  m[12] = tx;
  m[13] = ty;
  m[14] = tz;
  m[15] = 1;
  return m;
}

export function mat4Invert(m: Float32Array): Float32Array | null {
  const inv = new Float32Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-8) return null;
  const id = 1 / det;

  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * id;
  inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * id;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * id;
  inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * id;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * id;
  inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * id;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * id;
  inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * id;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * id;
  inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * id;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * id;
  inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * id;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * id;
  inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * id;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * id;
  inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * id;
  return inv;
}

export function buildOrbitViewProj(
  yaw: number,
  pitch: number,
  distance: number,
  targetX: number,
  targetZ: number,
  aspect: number,
): { viewProj: Float32Array; eye: [number, number, number] } {
  const cosP = Math.cos(pitch);
  const ex = targetX + Math.sin(yaw) * cosP * distance;
  const ey = Math.sin(pitch) * distance;
  const ez = targetZ + Math.cos(yaw) * cosP * distance;
  const view = mat4LookAt(ex, ey, ez, targetX, 0, targetZ);
  const proj = mat4Perspective(0.68, aspect, 0.1, 14);
  return { viewProj: mat4Multiply(proj, view), eye: [ex, ey, ez] };
}

/** Projects a 3D world point to 2D canvas pixel coordinates + clip depth. */
export function projectWorldPoint(
  vp: Float32Array,
  wx: number,
  wy: number,
  wz: number,
  w: number,
  h: number,
): { x: number; y: number; depth: number; wClip: number } {
  const cx = vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12];
  const cy = vp[1] * wx + vp[5] * wy + vp[9] * wz + vp[13];
  const cz = vp[2] * wx + vp[6] * wy + vp[10] * wz + vp[14];
  const cw = vp[3] * wx + vp[7] * wy + vp[11] * wz + vp[15];
  const invW = Math.abs(cw) > 1e-6 ? 1 / cw : 1;
  return {
    x: (cx * invW * 0.5 + 0.5) * w,
    y: (0.5 - cy * invW * 0.5) * h,
    depth: cz * invW,
    wClip: cw,
  };
}

/** Exact ray-plane intersection against y = 0 board surface from NDC [-1..1]. */
export function unprojectRayToBoardPlane(
  viewProj: Float32Array,
  ndcX: number,
  ndcY: number,
): { x: number; z: number } | null {
  const inv = mat4Invert(viewProj);
  if (!inv) return null;
  const mul = (z: number): [number, number, number] => {
    const x = inv[0] * ndcX + inv[4] * ndcY + inv[8] * z + inv[12];
    const y = inv[1] * ndcX + inv[5] * ndcY + inv[9] * z + inv[13];
    const zz = inv[2] * ndcX + inv[6] * ndcY + inv[10] * z + inv[14];
    const w = inv[3] * ndcX + inv[7] * ndcY + inv[11] * z + inv[15];
    const iw = Math.abs(w) > 1e-6 ? 1 / w : 1;
    return [x * iw, y * iw, zz * iw];
  };
  const nearP = mul(-1);
  const farP = mul(1);
  const dy = farP[1] - nearP[1];
  if (Math.abs(dy) < 1e-6) return null;
  const t = -nearP[1] / dy;
  if (t < 0) return null;
  return {
    x: nearP[0] + (farP[0] - nearP[0]) * t,
    z: nearP[2] + (farP[2] - nearP[2]) * t,
  };
}

export function hexToRgba(hex: string, alpha = 1): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0.87, 0.66, 0.27, alpha];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
}

// ---------------------------------------------------------------------------
// Procedural 3D Meshes
// ---------------------------------------------------------------------------
export function createBoardTopMesh(): MeshData {
  return {
    positions: new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 2, 1, 0, 3, 2]),
  };
}

export function createBoxMesh(): MeshData {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const faces: ReadonlyArray<{ norm: [number, number, number]; verts: ReadonlyArray<[number, number, number]> }> = [
    { norm: [0, 1, 0], verts: [[-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { norm: [0, -1, 0], verts: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5]] },
    { norm: [0, 0, 1], verts: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { norm: [0, 0, -1], verts: [[0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5]] },
    { norm: [1, 0, 0], verts: [[0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]] },
    { norm: [-1, 0, 0], verts: [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5]] },
  ];
  faces.forEach((f, fi) => {
    const base = fi * 4;
    for (const v of f.verts) {
      p.push(v[0], v[1], v[2]);
      n.push(f.norm[0], f.norm[1], f.norm[2]);
    }
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  });
  return {
    positions: new Float32Array(p),
    normals: new Float32Array(n),
    uvs: new Float32Array(uv),
    indices: new Uint16Array(idx),
  };
}

/** 6-face ivory die mesh mapped cleanly onto the 3x2 createDiceAtlasCanvas() texture. */
export function createDiceCubeMesh(): MeshData {
  const base = createBoxMesh();
  const faceOrder = [0, 5, 2, 3, 1, 4]; // +Y=1, -Y=6, +Z=3, -Z=4, +X=2, -X=5
  const uvs = new Float32Array(24 * 2);
  for (let fi = 0; fi < 6; fi += 1) {
    const atlasFace = faceOrder[fi];
    const col = atlasFace % 3;
    const row = Math.floor(atlasFace / 3);
    const u0 = col / 3 + 0.008;
    const u1 = (col + 1) / 3 - 0.008;
    const v0 = row / 2 + 0.01;
    const v1 = (row + 1) / 2 - 0.01;
    const off = fi * 8;
    uvs[off] = u0; uvs[off + 1] = v0;
    uvs[off + 2] = u1; uvs[off + 3] = v0;
    uvs[off + 4] = u1; uvs[off + 5] = v1;
    uvs[off + 6] = u0; uvs[off + 7] = v1;
  }
  return { ...base, uvs };
}

/** Pitched-roof miniature 3D house mesh (origin at bottom center, unit height ~1). */
export function createHouseMesh(): MeshData {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const addQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    norm: [number, number, number],
  ) => {
    const base = p.length / 3;
    for (const v of [a, b, c, d]) {
      p.push(v[0], v[1], v[2]);
      n.push(norm[0], norm[1], norm[2]);
    }
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const addTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    norm: [number, number, number],
  ) => {
    const base = p.length / 3;
    for (const v of [a, b, c]) {
      p.push(v[0], v[1], v[2]);
      n.push(norm[0], norm[1], norm[2]);
    }
    uv.push(0, 0, 1, 0, 0.5, 1);
    idx.push(base, base + 1, base + 2);
  };
  const w = 0.5, d = 0.42, h = 0.62, top = 1.04;
  // Walls
  addQuad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], [0, 0, 1]);
  addQuad([w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d], [0, 0, -1]);
  addQuad([w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d], [1, 0, 0]);
  addQuad([-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d], [-1, 0, 0]);
  // Gable roof slopes + triangular ends
  addQuad([-w * 1.08, h, d * 1.08], [w * 1.08, h, d * 1.08], [w * 1.08, top, 0], [-w * 1.08, top, 0], [0, 0.72, 0.69]);
  addQuad([w * 1.08, h, -d * 1.08], [-w * 1.08, h, -d * 1.08], [-w * 1.08, top, 0], [w * 1.08, top, 0], [0, 0.72, -0.69]);
  addTri([w, h, d], [w, h, -d], [w, top, 0], [1, 0, 0]);
  addTri([-w, h, -d], [-w, h, d], [-w, top, 0], [-1, 0, 0]);
  return {
    positions: new Float32Array(p),
    normals: new Float32Array(n),
    uvs: new Float32Array(uv),
    indices: new Uint16Array(idx),
  };
}

/** Cylinder mesh (used for brass token pedestals & 3D spinning gold coins). */
export function createCylinderMesh(segments = 16): MeshData {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  // Top cap center
  p.push(0, 0.5, 0);
  n.push(0, 1, 0);
  uv.push(0.5, 0.5);
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a) * 0.5;
    const s = Math.sin(a) * 0.5;
    p.push(c, 0.5, s);
    n.push(0, 1, 0);
    uv.push(0.5 + c, 0.5 + s);
  }
  for (let i = 0; i < segments; i += 1) {
    idx.push(0, i + 2, i + 1);
  }

  // Side wall
  const sideBase = p.length / 3;
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    p.push(ca * 0.5, 0.5, sa * 0.5, ca * 0.5, -0.5, sa * 0.5);
    n.push(ca, 0, sa, ca, 0, sa);
    uv.push(i / segments, 0, i / segments, 1);
  }
  for (let i = 0; i < segments; i += 1) {
    const k = sideBase + i * 2;
    idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  return {
    positions: new Float32Array(p),
    normals: new Float32Array(n),
    uvs: new Float32Array(uv),
    indices: new Uint16Array(idx),
  };
}

/** Flat ring mesh on XZ plane (for active turn gold ring & shockwave ripples). */
export function createRingMesh(segments = 24, innerRatio = 0.76): MeshData {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    p.push(ca * innerRatio, 0, sa * innerRatio, ca, 0, sa);
    n.push(0, 1, 0, 0, 1, 0);
    uv.push(i / segments, 0, i / segments, 1);
  }
  for (let i = 0; i < segments; i += 1) {
    const k = i * 2;
    idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  return {
    positions: new Float32Array(p),
    normals: new Float32Array(n),
    uvs: new Float32Array(uv),
    indices: new Uint16Array(idx),
  };
}

/** Upright quad mesh centered on bottom edge for billboarded token artwork medallions. */
export function createBillboardQuadMesh(): MeshData {
  return {
    positions: new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

// ---------------------------------------------------------------------------
// GLSL ES 3.00 Shaders (Zero Dependencies)
// ---------------------------------------------------------------------------
export const TEXTURED_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec2 vUv;
out vec3 vNorm;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  vUv = aUv;
  gl_Position = uViewProj * wp;
}`;

export const TEXTURED_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vNorm;
in vec3 vWorldPos;
uniform sampler2D uTex;
uniform vec3 uEyePos;
uniform vec4 uTint;
uniform float uCircleMask;
out vec4 outColor;
void main() {
  vec4 tex = texture(uTex, vUv);
  if (uCircleMask > 0.5) {
    vec2 d = vUv - vec2(0.5);
    float dist = length(d);
    if (dist > 0.49) discard;
    if (dist > 0.42) {
      outColor = vec4(uTint.rgb, 1.0);
      return;
    }
    if (tex.a < 0.08) {
      outColor = vec4(mix(vec3(0.08, 0.12, 0.1), uTint.rgb, 0.25), 1.0);
      return;
    }
    outColor = vec4(tex.rgb, 1.0);
    return;
  }
  vec3 N = normalize(vNorm);
  vec3 L = normalize(vec3(-0.35, 0.88, 0.35));
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 H = normalize(L + V);
  float diff = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.24;
  float hemi = 0.72 + 0.28 * diff;
  vec3 col = tex.rgb * uTint.rgb * hemi + vec3(1.0, 0.96, 0.86) * spec;
  outColor = vec4(col, tex.a * uTint.a);
}`;

export const INSTANCED_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 3) in vec4 aInstPosRot;
layout(location = 4) in vec3 aInstScale;
layout(location = 5) in vec4 aInstColor;
uniform mat4 uViewProj;
out vec3 vNorm;
out vec3 vWorldPos;
out vec4 vColor;
void main() {
  float c = cos(aInstPosRot.w);
  float s = sin(aInstPosRot.w);
  vec3 scaled = aPos * aInstScale;
  vec3 rotP = vec3(scaled.x * c - scaled.z * s, scaled.y, scaled.x * s + scaled.z * c);
  vec3 rotN = normalize(vec3(aNorm.x * c - aNorm.z * s, aNorm.y, aNorm.x * s + aNorm.z * c));
  vec3 wp = rotP + aInstPosRot.xyz;
  vWorldPos = wp;
  vNorm = rotN;
  vColor = aInstColor;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const INSTANCED_FS = `#version 300 es
precision highp float;
in vec3 vNorm;
in vec3 vWorldPos;
in vec4 vColor;
uniform vec3 uEyePos;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNorm);
  vec3 L = normalize(vec3(-0.38, 0.86, 0.34));
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 H = normalize(L + V);
  float diff = max(dot(N, L), 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.2) * 0.2;
  float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.36;
  vec3 lit = vColor.rgb * (0.48 + 0.56 * diff) + vec3(1.0, 0.95, 0.82) * (spec + rim);
  outColor = vec4(lit, vColor.a);
}`;
