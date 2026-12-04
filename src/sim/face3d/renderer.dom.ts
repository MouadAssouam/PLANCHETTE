// The WebGL2 renderer of the simulated head (spec ghost-trial, task 1; GT-1, GT-2). Dev and demo only: it is loaded
// by dynamic import from the ?trial= replay and from the pages under trial/, never from the patient bundle.
//
// Two passes: the ray-marched scene into a texture, then the camera (blur and noise) onto the canvas. One renderer draws
// one patient at a time; setPatient() sets the face, the light and the camera, draw() sets the pose.

import type { HeadPose } from '../../tracking/pose.ts';
import type { Patient } from './patient.ts';
import { FRAME_HEIGHT, FRAME_WIDTH, sceneUniforms } from './scene.ts';
import type { SceneUniforms } from './scene.ts';
import { POST_FRAGMENT, SCENE_FRAGMENT, VERTEX_SHADER } from './shader.ts';

export type FaceRenderer = {
  readonly canvas: HTMLCanvasElement;
  /** The GPU the browser gave WebGL, for the report. */
  readonly gpu: string;
  /** False until the first frame is drawn: the shaders may still be compiling. */
  readonly ready: boolean;
  setPatient(patient: Patient): void;
  /**
   * The glass behind the patient, as the demo mirror asks for it: the wall and the pillow are drawn in this
   * colour, each channel 0 to 1 as it is shown, and the rest of the frame as it always was. Null — the trial's camera
   * pass, and every tool page — draws the ward's wall: the frames the tracker reads are not touched.
   */
  setGlass(rgb: readonly [number, number, number] | null): void;
  /**
   * A null pose draws the bed with no head in the frame (the face is out of view). Returns false when nothing was drawn
   * because the shaders are not compiled yet.
   */
  draw(seenPose: HeadPose | null, frameIndex: number): boolean;
  dispose(): void;
};

/** The uniforms both passes take, located once the programs are linked. */
type Uniforms = {
  readonly res: WebGLUniformLocation | null;
  readonly focal: WebGLUniformLocation | null;
  readonly center: WebGLUniformLocation | null;
  readonly R: WebGLUniformLocation | null;
  readonly f0: WebGLUniformLocation | null;
  readonly f1: WebGLUniformLocation | null;
  readonly f2: WebGLUniformLocation | null;
  readonly skin: WebGLUniformLocation | null;
  readonly hair: WebGLUniformLocation | null;
  readonly lightDir: WebGLUniformLocation | null;
  readonly lightCol: WebGLUniformLocation | null;
  readonly ambient: WebGLUniformLocation | null;
  readonly exposure: WebGLUniformLocation | null;
  readonly glass: WebGLUniformLocation | null;
  readonly look: WebGLUniformLocation | null;
  readonly pTex: WebGLUniformLocation | null;
  readonly pRes: WebGLUniformLocation | null;
  readonly pBlur: WebGLUniformLocation | null;
  readonly pNoise: WebGLUniformLocation | null;
  readonly pFrame: WebGLUniformLocation | null;
  readonly pSeed: WebGLUniformLocation | null;
};

/** What a page asks of the renderer when it is made. */
export type FaceRendererOptions = {
  /**
   * `true` for a tool page that reads its pixels back the moment the renderer is made: the trial's camera pass
   * (trial/pass.dom.ts) draws a frame and has the landmarker read the canvas at once, so a frame drawn before the shaders
   * are done would be read as a frame with no face in it. The making of the renderer then waits for the shaders, as it
   * always did. Left out on a page a person watches: the making returns at once, the shaders compile in the background,
   * and `draw` says false until they are done.
   */
  readonly blockUntilReady?: boolean;
  /** The glass behind the patient from the first frame (`setGlass`); left out, the ward's wall is drawn. */
  readonly glass?: readonly [number, number, number] | null;
};

/**
 * Compiles and links one program. Where the browser has `KHR_parallel_shader_compile` the work goes on in the
 * background and this returns at once; `programReady` says when it is done. Where it has not, the browser compiles it
 * here, blocking, as this renderer did before.
 *
 * Why it matters: the scene is a ray-marched shader, and on a real GPU through Windows its compilation held the page's
 * main thread for seven seconds — measured in the system browser: no frame from 0.36 s to 7.8 s after the
 * load, with the wake-up card frozen on the screen. The browser's software renderer, the one the tests run on, compiles
 * it in a blink, which is why no test had seen it.
 */
function startProgram(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  if (program === null) throw new Error('face3d: no program');
  const shaders: readonly (readonly [number, string])[] = [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, fragment]];
  for (const [type, source] of shaders) {
    const shader = gl.createShader(type);
    if (shader === null) throw new Error('face3d: no shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return program;
}

/**
 * The blocking question: whether the program is linked and good. The browser answers it only once the link is done, so a
 * page that asks it waits — which is what a tool page wants, and what a page a person watches must never do. Throws when
 * the program failed, with its log and its shaders'.
 */
function programLinked(gl: WebGL2RenderingContext, program: WebGLProgram): boolean {
  if (gl.getProgramParameter(program, gl.LINK_STATUS) === true) return true;
  const shaders = (gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader) ?? '');
  const logs = [gl.getProgramInfoLog(program) ?? '', ...shaders].filter((log) => log.trim().length > 0);
  throw new Error(`face3d: shader failed: ${logs.join(' | ')}`);
}

/**
 * True when the program is linked and good, false while it is still compiling in the background, never waiting. With the
 * extension the completion status is asked first: that question is the one that does not wait. Throws when it failed.
 */
function programReady(gl: WebGL2RenderingContext, program: WebGLProgram, parallel: KHR_parallel_shader_compile | null): boolean {
  if (parallel !== null && gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) !== true) return false;
  return programLinked(gl, program);
}

export function createFaceRenderer(canvas: HTMLCanvasElement, options: FaceRendererOptions = {}): FaceRenderer {
  canvas.width = FRAME_WIDTH;
  canvas.height = FRAME_HEIGHT;
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  if (gl === null) throw new Error('face3d: WebGL2 is not available');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info === null ? 'unknown' : String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  const parallel = gl.getExtension('KHR_parallel_shader_compile');

  const scene = startProgram(gl, SCENE_FRAGMENT);
  const post = startProgram(gl, POST_FRAGMENT);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, FRAME_WIDTH, FRAME_HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let current: Patient | null = null;
  let u: Uniforms | null = null;
  let glass: readonly [number, number, number] | null = options.glass ?? null;

  /**
   * The uniform locations, once both programs are linked; null until then. They are not asked for earlier: the question
   * itself makes the browser stop and wait for the link, which is the wait this renderer is kept free of.
   */
  const uniforms = (): Uniforms | null => {
    if (u !== null) return u;
    if (!programReady(gl, scene, parallel) || !programReady(gl, post, parallel)) return null;
    const loc = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);
    u = {
      res: loc(scene, 'uRes'), focal: loc(scene, 'uFocal'), center: loc(scene, 'uCenter'), R: loc(scene, 'uR'),
      f0: loc(scene, 'uF0'), f1: loc(scene, 'uF1'), f2: loc(scene, 'uF2'), skin: loc(scene, 'uSkin'), hair: loc(scene, 'uHair'),
      lightDir: loc(scene, 'uLightDir'), lightCol: loc(scene, 'uLightCol'), ambient: loc(scene, 'uAmbient'), exposure: loc(scene, 'uExposure'),
      glass: loc(scene, 'uGlass'), look: loc(scene, 'uLook'),
      pTex: loc(post, 'uTex'), pRes: loc(post, 'uRes'), pBlur: loc(post, 'uBlur'), pNoise: loc(post, 'uNoise'), pFrame: loc(post, 'uFrame'), pSeed: loc(post, 'uSeed'),
    };
    return u;
  };
  // A tool page waits here, with the blocking question, for as long as the shaders take.
  if (options.blockUntilReady && (!programLinked(gl, scene) || !programLinked(gl, post) || uniforms() === null)) {
    throw new Error('face3d: shaders are not ready');
  }

  const draw = (seenPose: HeadPose | null, frameIndex: number): boolean => {
    if (current === null) throw new Error('face3d: setPatient() first');
    const un = uniforms();
    if (un === null) return false;                   // still compiling: nothing is drawn, and nothing is waited for here
    const s: SceneUniforms = sceneUniforms(current, seenPose);
    gl.viewport(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.useProgram(scene);
    gl.uniform2f(un.res, FRAME_WIDTH, FRAME_HEIGHT);
    gl.uniform1f(un.focal, s.focal);
    gl.uniform3fv(un.center, s.center);
    gl.uniformMatrix3fv(un.R, false, s.rotation);
    gl.uniform4fv(un.f0, s.f0);
    gl.uniform4fv(un.f1, s.f1);
    gl.uniform4fv(un.f2, s.f2);
    gl.uniform3fv(un.skin, s.skin);
    gl.uniform3fv(un.hair, s.hair);
    gl.uniform3fv(un.lightDir, s.lightDir);
    gl.uniform3fv(un.lightCol, s.lightColour);
    gl.uniform3fv(un.ambient, s.ambient);
    gl.uniform1f(un.exposure, s.exposure);
    gl.uniform4f(un.glass, glass?.[0] ?? 0, glass?.[1] ?? 0, glass?.[2] ?? 0, glass === null ? 0 : 1);
    gl.uniform4fv(un.look, s.look);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(post);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(un.pTex, 0);
    gl.uniform2f(un.pRes, FRAME_WIDTH, FRAME_HEIGHT);
    gl.uniform1f(un.pBlur, s.blurPx);
    gl.uniform1f(un.pNoise, s.noise);
    gl.uniform1f(un.pFrame, frameIndex % 4096);
    gl.uniform1f(un.pSeed, current.seed % 9973);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };

  return {
    canvas,
    gpu,
    get ready(): boolean {
      return u !== null;
    },
    setPatient(patient: Patient): void {
      current = patient;
    },
    setGlass(next: readonly [number, number, number] | null): void {
      glass = next;
    },
    draw,
    dispose(): void {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
