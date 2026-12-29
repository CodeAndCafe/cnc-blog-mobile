import type { LocaleCode, ThemeMode } from '../../../shell/shellTypes';
import { BOARD_TILES } from '../boardData';
import { getTileBuildingAnchorNorm } from '../monopolyBoardMath';
import type { MonopolyGameState, TokenId } from '../monopolyTypes';
import {
  computeAtlasSignature,
  createDiceAtlasCanvas,
  getLoadedTokenImage,
  renderMonopolyBoardAtlas,
} from './mobileBoardAtlas';
import { Board3DSimulation, normToWorldXZ } from './mobileBoard3dSim';
import {
  INSTANCED_FS,
  INSTANCED_VS,
  TEXTURED_FS,
  TEXTURED_VS,
  buildOrbitViewProj,
  createBillboardQuadMesh,
  createBoardTopMesh,
  createBoxMesh,
  createCylinderMesh,
  createDiceCubeMesh,
  createHouseMesh,
  createRingMesh,
  hexToRgba,
  mat4EulerTRS,
  mat4Identity,
  unprojectRayToBoardPlane,
  type MeshData,
} from './mobileWebglGeometry';

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  vboPos: WebGLBuffer;
  vboNorm: WebGLBuffer;
  vboUv: WebGLBuffer;
  ibo: WebGLBuffer;
  instVbo?: WebGLBuffer;
  indexCount: number;
}

const MAX_INSTANCES = 220;
const INSTANCE_STRIDE_FLOATS = 11; // pos3 + rotY1 + scale3 + color4

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createGpuMesh(gl: WebGL2RenderingContext, mesh: MeshData, instanced: boolean): GpuMesh | null {
  const vao = gl.createVertexArray();
  const vboPos = gl.createBuffer();
  const vboNorm = gl.createBuffer();
  const vboUv = gl.createBuffer();
  const ibo = gl.createBuffer();
  if (!vao || !vboPos || !vboNorm || !vboUv || !ibo) return null;

  gl.bindVertexArray(vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, vboPos);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, vboNorm);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, vboUv);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

  let instVbo: WebGLBuffer | undefined;
  if (instanced) {
    const buf = gl.createBuffer();
    if (buf) {
      instVbo = buf;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, MAX_INSTANCES * INSTANCE_STRIDE_FLOATS * 4, gl.DYNAMIC_DRAW);
      const strideBytes = INSTANCE_STRIDE_FLOATS * 4;
      // aInstPosRot (loc 3): vec4
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, strideBytes, 0);
      gl.vertexAttribDivisor(3, 1);
      // aInstScale (loc 4): vec3
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 3, gl.FLOAT, false, strideBytes, 16);
      gl.vertexAttribDivisor(4, 1);
      // aInstColor (loc 5): vec4
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 4, gl.FLOAT, false, strideBytes, 28);
      gl.vertexAttribDivisor(5, 1);
    }
  }

  gl.bindVertexArray(null);
  return { vao, vboPos, vboNorm, vboUv, ibo, instVbo, indexCount: mesh.indices.length };
}

function createGlTexture(gl: WebGL2RenderingContext, source: TexImageSource | null, mipmap: boolean): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (source) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
  } else {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

export class MobileWebglScene {
  private gl: WebGL2RenderingContext;
  private texProg: WebGLProgram;
  private instProg: WebGLProgram;

  private boardMesh: GpuMesh;
  private diceMesh: GpuMesh;
  private billboardMesh: GpuMesh;
  private boxInstMesh: GpuMesh;
  private houseInstMesh: GpuMesh;
  private cylInstMesh: GpuMesh;
  private ringInstMesh: GpuMesh;

  private boardAtlasCanvas: HTMLCanvasElement;
  private boardTex: WebGLTexture;
  private diceTex: WebGLTexture;
  private tokenTexMap = new Map<TokenId, WebGLTexture>();
  private tokenTexLoaded = new Set<TokenId>();

  private instScratch = new Float32Array(MAX_INSTANCES * INSTANCE_STRIDE_FLOATS);
  private lastAtlasSig = '';
  private imageLoadGen = 0;
  private lastViewProj: Float32Array = mat4Identity();
  private anisoExt: { MAX_TEXTURE_MAX_ANISOTROPY_EXT: number; TEXTURE_MAX_ANISOTROPY_EXT: number } | null;

  private uTexVP: WebGLUniformLocation | null;
  private uTexModel: WebGLUniformLocation | null;
  private uTexSampler: WebGLUniformLocation | null;
  private uTexEye: WebGLUniformLocation | null;
  private uTexTint: WebGLUniformLocation | null;
  private uTexCircle: WebGLUniformLocation | null;
  private uInstVP: WebGLUniformLocation | null;
  private uInstEye: WebGLUniformLocation | null;

  private constructor(
    gl: WebGL2RenderingContext,
    texProg: WebGLProgram,
    instProg: WebGLProgram,
    meshes: {
      board: GpuMesh;
      dice: GpuMesh;
      billboard: GpuMesh;
      boxInst: GpuMesh;
      houseInst: GpuMesh;
      cylInst: GpuMesh;
      ringInst: GpuMesh;
    },
    boardAtlasCanvas: HTMLCanvasElement,
    boardTex: WebGLTexture,
    diceTex: WebGLTexture,
  ) {
    this.gl = gl;
    this.texProg = texProg;
    this.instProg = instProg;
    this.boardMesh = meshes.board;
    this.diceMesh = meshes.dice;
    this.billboardMesh = meshes.billboard;
    this.boxInstMesh = meshes.boxInst;
    this.houseInstMesh = meshes.houseInst;
    this.cylInstMesh = meshes.cylInst;
    this.ringInstMesh = meshes.ringInst;
    this.boardAtlasCanvas = boardAtlasCanvas;
    this.boardTex = boardTex;
    this.diceTex = diceTex;
    this.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') as typeof this.anisoExt;

    this.uTexVP = gl.getUniformLocation(texProg, 'uViewProj');
    this.uTexModel = gl.getUniformLocation(texProg, 'uModel');
    this.uTexSampler = gl.getUniformLocation(texProg, 'uTex');
    this.uTexEye = gl.getUniformLocation(texProg, 'uEyePos');
    this.uTexTint = gl.getUniformLocation(texProg, 'uTint');
    this.uTexCircle = gl.getUniformLocation(texProg, 'uCircleMask');
    this.uInstVP = gl.getUniformLocation(instProg, 'uViewProj');
    this.uInstEye = gl.getUniformLocation(instProg, 'uEyePos');
  }

  static tryCreate(canvas: HTMLCanvasElement): MobileWebglScene | null {
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        antialias: true,
        alpha: false,
        depth: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return null;
    }
    if (!gl) return null;

    const texProg = linkProgram(gl, TEXTURED_VS, TEXTURED_FS);
    const instProg = linkProgram(gl, INSTANCED_VS, INSTANCED_FS);
    if (!texProg || !instProg) return null;

    const board = createGpuMesh(gl, createBoardTopMesh(), false);
    const dice = createGpuMesh(gl, createDiceCubeMesh(), false);
    const billboard = createGpuMesh(gl, createBillboardQuadMesh(), false);
    const boxInst = createGpuMesh(gl, createBoxMesh(), true);
    const houseInst = createGpuMesh(gl, createHouseMesh(), true);
    const cylInst = createGpuMesh(gl, createCylinderMesh(18), true);
    const ringInst = createGpuMesh(gl, createRingMesh(26, 0.78), true);
    if (!board || !dice || !billboard || !boxInst || !houseInst || !cylInst || !ringInst) {
      return null;
    }

    const atlasCanvas = document.createElement('canvas');
    const boardTex = createGlTexture(gl, null, true);
    const diceCanvas = createDiceAtlasCanvas();
    const diceTex = createGlTexture(gl, diceCanvas, true);
    if (!boardTex || !diceTex) return null;

    return new MobileWebglScene(
      gl,
      texProg,
      instProg,
      { board, dice, billboard, boxInst, houseInst, cylInst, ringInst },
      atlasCanvas,
      boardTex,
      diceTex,
    );
  }

  private ensureAtlas(
    state: MonopolyGameState,
    locale: LocaleCode,
    theme: ThemeMode,
    selectedTileIndex: number | null,
    onAsyncDirty: () => void,
  ): void {
    const sig = computeAtlasSignature(state, locale, theme, selectedTileIndex, this.imageLoadGen);
    if (sig === this.lastAtlasSig) return;
    this.lastAtlasSig = sig;
    const ok = renderMonopolyBoardAtlas(
      this.boardAtlasCanvas,
      state,
      locale,
      theme,
      selectedTileIndex,
      () => {
        this.imageLoadGen += 1;
        onAsyncDirty();
      },
    );
    if (!ok) return;

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.boardTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.boardAtlasCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (this.anisoExt) {
      const maxAniso = gl.getParameter(this.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
      gl.texParameterf(
        gl.TEXTURE_2D,
        this.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(4, maxAniso || 1),
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private ensureTokenTexture(tokenId: TokenId, onAsyncDirty: () => void): WebGLTexture | null {
    const gl = this.gl;
    let tex = this.tokenTexMap.get(tokenId) ?? null;
    if (!tex) {
      tex = createGlTexture(gl, null, false);
      if (tex) this.tokenTexMap.set(tokenId, tex);
    }
    if (!tex || this.tokenTexLoaded.has(tokenId)) return tex;

    const img = getLoadedTokenImage(tokenId, onAsyncDirty);
    if (img) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.tokenTexLoaded.add(tokenId);
    }
    return tex;
  }

  private drawInstancedBatch(mesh: GpuMesh, count: number): void {
    if (count <= 0 || !mesh.instVbo) return;
    const gl = this.gl;
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instVbo);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.instScratch.subarray(0, count * INSTANCE_STRIDE_FLOATS),
    );
    gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_SHORT, 0, count);
    gl.bindVertexArray(null);
  }

  private pushInst(
    idx: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    sx: number,
    sy: number,
    sz: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): number {
    if (idx >= MAX_INSTANCES) return idx;
    const off = idx * INSTANCE_STRIDE_FLOATS;
    const arr = this.instScratch;
    arr[off] = x;
    arr[off + 1] = y;
    arr[off + 2] = z;
    arr[off + 3] = rotY;
    arr[off + 4] = sx;
    arr[off + 5] = sy;
    arr[off + 6] = sz;
    arr[off + 7] = r;
    arr[off + 8] = g;
    arr[off + 9] = b;
    arr[off + 10] = a;
    return idx + 1;
  }

  render(
    sim: Board3DSimulation,
    state: MonopolyGameState,
    locale: LocaleCode,
    theme: ThemeMode,
    selectedTileIndex: number | null,
    pixelW: number,
    pixelH: number,
    onAsyncDirty: () => void,
  ): void {
    const gl = this.gl;
    this.ensureAtlas(state, locale, theme, selectedTileIndex, onAsyncDirty);

    gl.viewport(0, 0, pixelW, pixelH);
    if (theme === 'light') {
      gl.clearColor(0.89, 0.91, 0.89, 1);
    } else {
      gl.clearColor(0.045, 0.085, 0.072, 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const aspect = Math.max(0.2, pixelW / Math.max(1, pixelH));
    const { viewProj, eye } = buildOrbitViewProj(
      sim.camera.yaw,
      sim.camera.pitch,
      sim.camera.distance,
      sim.camera.targetX,
      sim.camera.targetZ,
      aspect,
    );
    this.lastViewProj = viewProj;

    // -----------------------------------------------------------------
    // 1. OPAQUE Textured 1024x1024 Board Surface FIRST (y = +0.002)
    //    (Drawn before alpha-blended shadows/rings so transparency composites cleanly!)
    // -----------------------------------------------------------------
    gl.depthMask(true);
    gl.useProgram(this.texProg);
    gl.uniformMatrix4fv(this.uTexVP, false, viewProj);
    gl.uniform3f(this.uTexEye, eye[0], eye[1], eye[2]);
    gl.uniform1i(this.uTexSampler, 0);
    gl.activeTexture(gl.TEXTURE0);

    gl.uniformMatrix4fv(this.uTexModel, false, mat4EulerTRS(0, 0.002, 0, 0, 0, 0, 1, 1, 1));
    gl.uniform4f(this.uTexTint, 1, 1, 1, 1);
    gl.uniform1f(this.uTexCircle, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.boardTex);
    gl.bindVertexArray(this.boardMesh.vao);
    gl.drawElements(gl.TRIANGLES, this.boardMesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // Physics-Tumbled 3D Ivory Dice (opaque)
    const d = sim.dice;
    const diceTint: [number, number, number] =
      d.isDoubles && d.hasRolled ? [1.0, 0.96, 0.78] : [1, 1, 1];
    gl.uniform4f(this.uTexTint, diceTint[0], diceTint[1], diceTint[2], 1);
    gl.bindTexture(gl.TEXTURE_2D, this.diceTex);
    gl.bindVertexArray(this.diceMesh.vao);
    const m1 = mat4EulerTRS(d.x1, d.y1 + 0.002, d.z1, d.rx1, d.ry1, d.rz1, 0.056, 0.056, 0.056);
    gl.uniformMatrix4fv(this.uTexModel, false, m1);
    gl.drawElements(gl.TRIANGLES, this.diceMesh.indexCount, gl.UNSIGNED_SHORT, 0);
    const m2 = mat4EulerTRS(d.x2, d.y2 + 0.002, d.z2, d.rx2, d.ry2, d.rz2, 0.056, 0.056, 0.056);
    gl.uniformMatrix4fv(this.uTexModel, false, m2);
    gl.drawElements(gl.TRIANGLES, this.diceMesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // -----------------------------------------------------------------
    // 2. OPAQUE Sculpted Tabletop Plinth + Hotels (GPU-Instanced Boxes)
    // -----------------------------------------------------------------
    gl.useProgram(this.instProg);
    gl.uniformMatrix4fv(this.uInstVP, false, viewProj);
    gl.uniform3f(this.uInstEye, eye[0], eye[1], eye[2]);

    let boxCount = 0;
    // Strictly below board surface (y = +0.002) with >= 0.008 depth separation -> ZERO Z-fighting!
    boxCount = this.pushInst(boxCount, 0, -0.068, 0, 0, 1.14, 0.022, 1.14, 0.14, 0.08, 0.04, 1);
    boxCount = this.pushInst(boxCount, 0, -0.036, 0, 0, 1.07, 0.044, 1.07, 0.31, 0.17, 0.09, 1);
    boxCount = this.pushInst(boxCount, 0, -0.010, 0, 0, 1.028, 0.008, 1.028, 0.85, 0.65, 0.28, 1);

    // 3D Extruded Hotels + Elastic Drop-In
    for (const tile of BOARD_TILES) {
      const prop = state.properties[tile.index];
      if (!prop || !prop.hotel) continue;
      const anchor = getTileBuildingAnchorNorm(tile.index, 0, 1);
      const w = normToWorldXZ(anchor.x, anchor.y);
      const dropT = sim.buildingDropTimers.get(tile.index);
      let dropY = 0;
      let sc = 1;
      if (dropT !== undefined) {
        const p = Math.min(1, dropT / 0.65);
        dropY = (1 - p) * (1 - p) * 0.18;
        sc = 1 + Math.sin(p * Math.PI * 2) * (1 - p) * 0.22;
      }
      const rot = anchor.alongX ? 0 : Math.PI * 0.5;
      boxCount = this.pushInst(
        boxCount,
        w.x,
        0.003 + 0.022 * sc + dropY,
        w.z,
        rot,
        0.044 * sc,
        0.044 * sc,
        0.028 * sc,
        0.82,
        0.13,
        0.16,
        1,
      );
      boxCount = this.pushInst(
        boxCount,
        w.x,
        0.003 + 0.048 * sc + dropY,
        w.z,
        rot,
        0.032 * sc,
        0.012 * sc,
        0.022 * sc,
        0.92,
        0.72,
        0.24,
        1,
      );
    }
    this.drawInstancedBatch(this.boxInstMesh, boxCount);

    // -----------------------------------------------------------------
    // 3. OPAQUE 3D Extruded Gable-Roof Houses (GPU-Instanced)
    // -----------------------------------------------------------------
    let houseCount = 0;
    for (const tile of BOARD_TILES) {
      const prop = state.properties[tile.index];
      if (!prop || prop.hotel || prop.houses <= 0) continue;
      const dropT = sim.buildingDropTimers.get(tile.index);
      let dropY = 0;
      let sc = 1;
      if (dropT !== undefined) {
        const p = Math.min(1, dropT / 0.65);
        dropY = (1 - p) * (1 - p) * 0.16;
        sc = 1 + Math.sin(p * Math.PI * 2) * (1 - p) * 0.2;
      }
      for (let hIdx = 0; hIdx < prop.houses; hIdx += 1) {
        const anchor = getTileBuildingAnchorNorm(tile.index, hIdx, prop.houses);
        const w = normToWorldXZ(anchor.x, anchor.y);
        const rot = anchor.alongX ? 0 : Math.PI * 0.5;
        houseCount = this.pushInst(
          houseCount,
          w.x,
          0.003 + dropY,
          w.z,
          rot,
          0.017 * sc,
          0.025 * sc,
          0.018 * sc,
          0.13,
          0.74,
          0.35,
          1,
        );
      }
    }
    this.drawInstancedBatch(this.houseInstMesh, houseCount);

    // -----------------------------------------------------------------
    // 4. OPAQUE Brass Token Pedestals (GPU-Instanced Cylinders)
    // -----------------------------------------------------------------
    let cylCount = 0;
    for (const tok of sim.tokens.values()) {
      const rgba = hexToRgba(tok.color, 1);
      cylCount = this.pushInst(
        cylCount,
        tok.x,
        tok.y + 0.009,
        tok.z,
        0,
        0.044 * tok.scaleX,
        0.012 * tok.scaleY,
        0.044 * tok.scaleX,
        0.86,
        0.68,
        0.28,
        1,
      );
      cylCount = this.pushInst(
        cylCount,
        tok.x,
        tok.y + 0.017,
        tok.z,
        0,
        0.036 * tok.scaleX,
        0.006 * tok.scaleY,
        0.036 * tok.scaleX,
        rgba[0],
        rgba[1],
        rgba[2],
        1,
      );
    }
    this.drawInstancedBatch(this.cylInstMesh, cylCount);

    // -----------------------------------------------------------------
    // 5. OPAQUE Camera-Facing Token Medallions (tilted cleanly with camera pitch!)
    // -----------------------------------------------------------------
    gl.useProgram(this.texProg);
    gl.uniform1f(this.uTexCircle, 1);
    gl.bindVertexArray(this.billboardMesh.vao);
    const billboardPitch = -sim.camera.pitch * 0.82;
    for (const tok of sim.tokens.values()) {
      const tex = this.ensureTokenTexture(tok.tokenId, onAsyncDirty);
      if (!tex) continue;
      const rgba = hexToRgba(tok.color, 1);
      const size = (tok.isTurn ? 0.082 : 0.068) * tok.scaleX;
      const mTok = mat4EulerTRS(
        tok.x,
        tok.y + 0.02,
        tok.z,
        billboardPitch,
        sim.camera.yaw,
        0,
        size,
        size * tok.scaleY,
        1,
      );
      gl.uniformMatrix4fv(this.uTexModel, false, mTok);
      gl.uniform4f(this.uTexTint, rgba[0], rgba[1], rgba[2], 1);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawElements(gl.TRIANGLES, this.billboardMesh.indexCount, gl.UNSIGNED_SHORT, 0);
    }

    // -----------------------------------------------------------------
    // 6. ALPHA-BLENDED Ground Shadows, Rings & VFX (depthMask = false!)
    // -----------------------------------------------------------------
    gl.depthMask(false);
    gl.useProgram(this.instProg);

    let shadowCoinCount = 0;
    for (const tok of sim.tokens.values()) {
      const shScale = Math.max(0.55, 1 - tok.y * 4);
      shadowCoinCount = this.pushInst(
        shadowCoinCount,
        tok.x,
        0.004,
        tok.z,
        0,
        0.048 * shScale,
        0.001,
        0.048 * shScale,
        0.03,
        0.04,
        0.04,
        0.44,
      );
    }
    const d1Sh = Math.max(0.55, 1 - (d.y1 - 0.028) * 2.5);
    const d2Sh = Math.max(0.55, 1 - (d.y2 - 0.028) * 2.5);
    shadowCoinCount = this.pushInst(
      shadowCoinCount,
      d.x1,
      0.004,
      d.z1,
      0,
      0.064 * d1Sh,
      0.001,
      0.064 * d1Sh,
      0,
      0,
      0,
      0.38,
    );
    shadowCoinCount = this.pushInst(
      shadowCoinCount,
      d.x2,
      0.004,
      d.z2,
      0,
      0.064 * d2Sh,
      0.001,
      0.064 * d2Sh,
      0,
      0,
      0,
      0.38,
    );

    for (const p of sim.particles) {
      const localAge = p.age - p.delay;
      if (localAge < 0) continue;
      if (p.kind === 'coin' || p.kind === 'bezier_coin') {
        const fade =
          p.kind === 'coin'
            ? Math.max(0, 1 - Math.max(0, (localAge - p.life * 0.65) / (p.life * 0.35)))
            : Math.sin(Math.min(1, localAge / p.life) * Math.PI);
        shadowCoinCount = this.pushInst(
          shadowCoinCount,
          p.x,
          p.y,
          p.z,
          p.rotY,
          p.scale,
          p.scale * 0.32,
          p.scale,
          p.color[0],
          p.color[1],
          p.color[2],
          fade,
        );
      }
    }
    this.drawInstancedBatch(this.cylInstMesh, shadowCoinCount);

    let fxBoxCount = 0;
    if (sim.cardSpotlight) {
      const sp = sim.cardSpotlight;
      const isCh = sp.deck === 'chance';
      const pulse = 0.65 + 0.35 * Math.sin(sim.timeSec * 11);
      const col: [number, number, number] = isCh ? [0.98, 0.72, 0.16] : [0.22, 0.78, 0.95];
      fxBoxCount = this.pushInst(fxBoxCount, sp.wx, 0.055, sp.wz, sim.timeSec * 1.6, 0.052, 0.11 * pulse, 0.052, col[0], col[1], col[2], 0.32 * pulse);
      fxBoxCount = this.pushInst(fxBoxCount, sp.deckWx, 0.06, sp.deckWz, -sim.timeSec * 1.4, 0.095, 0.12 * pulse, 0.125, col[0], col[1], col[2], 0.28 * pulse);
    }
    for (const p of sim.particles) {
      const localAge = p.age - p.delay;
      if (localAge < 0) continue;
      if (p.kind === 'jail_bar') {
        const fade =
          localAge > p.life * 0.72
            ? Math.max(0, 1 - (localAge - p.life * 0.72) / (p.life * 0.28))
            : 1;
        fxBoxCount = this.pushInst(
          fxBoxCount,
          p.x,
          p.y,
          p.z,
          0,
          p.scale,
          0.11,
          p.scale,
          p.color[0],
          p.color[1],
          p.color[2],
          fade,
        );
      } else if (p.kind === 'confetti') {
        const fade = Math.max(0, 1 - Math.max(0, (localAge - p.life * 0.7) / (p.life * 0.3)));
        fxBoxCount = this.pushInst(
          fxBoxCount,
          p.x,
          p.y,
          p.z,
          p.rotY,
          p.scale,
          0.005,
          p.scale * 0.55,
          p.color[0],
          p.color[1],
          p.color[2],
          fade,
        );
      } else if (p.kind === 'spark') {
        const fade = Math.max(0, 1 - localAge / p.life);
        const s = p.scale * (1 - (localAge / p.life) * 0.5);
        fxBoxCount = this.pushInst(
          fxBoxCount,
          p.x,
          p.y,
          p.z,
          p.rotY,
          s,
          s,
          s,
          p.color[0],
          p.color[1],
          p.color[2],
          fade,
        );
      }
    }
    this.drawInstancedBatch(this.boxInstMesh, fxBoxCount);

    let ringCount = 0;
    for (const tok of sim.tokens.values()) {
      if (!tok.isTurn) continue;
      const pulse = 1 + Math.sin(sim.timeSec * 4.5) * 0.08;
      ringCount = this.pushInst(
        ringCount,
        tok.x,
        0.006,
        tok.z,
        sim.timeSec * 1.4,
        0.038 * pulse,
        1,
        0.038 * pulse,
        0.96,
        0.78,
        0.18,
        0.92,
      );
    }
    if (sim.cardSpotlight) {
      const sp = sim.cardSpotlight;
      const isCh = sp.deck === 'chance';
      const pulse = 0.85 + 0.22 * Math.sin(sim.timeSec * 9);
      const cA: [number, number, number] = isCh ? [0.99, 0.76, 0.16] : [0.22, 0.75, 0.97];
      const cB: [number, number, number] = isCh ? [0.93, 0.27, 0.27] : [0.08, 0.74, 0.66];
      ringCount = this.pushInst(ringCount, sp.wx, 0.008, sp.wz, sim.timeSec * 2, 0.065 * pulse, 1, 0.065 * pulse, cA[0], cA[1], cA[2], 0.95);
      ringCount = this.pushInst(ringCount, sp.wx, 0.009, sp.wz, -sim.timeSec * 1.5, 0.092 * pulse, 1, 0.092 * pulse, cB[0], cB[1], cB[2], 0.72);
      ringCount = this.pushInst(ringCount, sp.deckWx, 0.008, sp.deckWz, -sim.timeSec * 2, 0.098 * pulse, 1, 0.098 * pulse, cA[0], cA[1], cA[2], 0.92);
      ringCount = this.pushInst(ringCount, sp.deckWx, 0.009, sp.deckWz, sim.timeSec * 1.5, 0.128 * pulse, 1, 0.128 * pulse, cB[0], cB[1], cB[2], 0.68);
    }
    if (d.shockProgress > 0 && d.shockProgress < 1) {
      const r = 0.04 + d.shockProgress * 0.16;
      const alpha = (1 - d.shockProgress) * (d.isDoubles ? 0.92 : 0.65);
      ringCount = this.pushInst(ringCount, 0, 0.007, 0.11, 0, r, 1, r, 0.98, 0.84, 0.22, alpha);
    }
    for (const p of sim.particles) {
      const localAge = p.age - p.delay;
      if (p.kind !== 'ripple' || localAge < 0) continue;
      const t = Math.min(1, localAge / p.life);
      const rad = 0.02 + (1 - (1 - t) * (1 - t)) * p.scale;
      ringCount = this.pushInst(
        ringCount,
        p.x,
        0.007,
        p.z,
        0,
        rad,
        1,
        rad,
        p.color[0],
        p.color[1],
        p.color[2],
        (1 - t) * p.color[3],
      );
    }
    this.drawInstancedBatch(this.ringInstMesh, ringCount);

    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  rayPickBoardWorld(ndcX: number, ndcY: number): { x: number; z: number } | null {
    return unprojectRayToBoardPlane(this.lastViewProj, ndcX, ndcY);
  }

  dispose(): void {
    const gl = this.gl;
    const delMesh = (m: GpuMesh) => {
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.vboPos);
      gl.deleteBuffer(m.vboNorm);
      gl.deleteBuffer(m.vboUv);
      gl.deleteBuffer(m.ibo);
      if (m.instVbo) gl.deleteBuffer(m.instVbo);
    };
    delMesh(this.boardMesh);
    delMesh(this.diceMesh);
    delMesh(this.billboardMesh);
    delMesh(this.boxInstMesh);
    delMesh(this.houseInstMesh);
    delMesh(this.cylInstMesh);
    delMesh(this.ringInstMesh);
    gl.deleteTexture(this.boardTex);
    gl.deleteTexture(this.diceTex);
    for (const tex of this.tokenTexMap.values()) gl.deleteTexture(tex);
    this.tokenTexMap.clear();
    gl.deleteProgram(this.texProg);
    gl.deleteProgram(this.instProg);
  }
}
