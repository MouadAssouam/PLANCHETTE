// The GLSL of the simulated head (spec ghost-trial, task 1; GT-1). Pure strings, no DOM.
//
// One fragment shader ray-marches signed distance functions: skull, jaw, cheeks, nose, brows, eyes with lids, lips,
// ears, hair, neck, glasses and three ICU items, on a pillow and a gown. The march runs in camera space (x right,
// y up, z toward the viewer, 1 unit = 10 cm); the head's points are taken into its own frame by the drawn rotation.
// A second, small shader adds the camera: a little blur and sensor noise.

export const VERTEX_SHADER = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const SCENE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uRes;
uniform float uFocal;
uniform vec3 uCenter;      // head centre in camera space
uniform mat3 uR;           // columns: the head's right, up and forward axes in camera space
uniform vec4 uF0;          // headWidth, jaw, noseLength, noseWidth
uniform vec4 uF1;          // browHeight, eyeSpacing, age, hair (0 none, 1 short, 2 long)
uniform vec4 uF2;          // glasses, item (0 none, 1 cannula, 2 breathing tube, 3 feeding tube), texture, eye hue
uniform vec3 uSkin;        // linear skin albedo
uniform vec3 uHair;        // linear hair colour, grey already blended in
uniform vec3 uLightDir;    // toward the light, camera space
uniform vec3 uLightCol;
uniform vec3 uAmbient;
uniform float uExposure;
uniform vec4 uGlass;        // the demo mirror's dark glass: rgb as it is shown, and w = 1 where it is asked for
uniform vec4 uLook;         // the demo mirror's signs of the condition: pallor, lid droop, neck brace, head bandage; all 0 in the trial
out vec4 outColor;

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdE(vec3 p, vec3 r) { float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-5); }
float sdCap(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// ---- The head, in its own frame: +x is the image's right when the head faces the camera, +y up, +z out of the nose.
float headSkin(vec3 p) {
  float W = uF0.x;
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float d = sdE(p - vec3(0.0, 0.25, -0.10), vec3(0.75 * W, 0.92, 0.90));
  float jaw = sdE(p - vec3(0.0, -0.62, 0.15), vec3(0.56 * W * uF0.y, 0.50, 0.66));
  d = smin(d, jaw, 0.40);
  d = smin(d, length(q - vec3(0.42 * W, -0.30, 0.55)) - 0.31, 0.30);                   // cheeks
  d = smin(d, sdE(p - vec3(0.0, -1.0, 0.52), vec3(0.23, 0.15, 0.20)), 0.14);            // chin
  d = smin(d, sdCap(q, vec3(0.06, 0.20 + uF1.x, 0.80), vec3(0.58 * W, 0.17 + uF1.x, 0.52), 0.075), 0.10);   // brow ridge
  // nose
  float nl = uF0.z; float nw = uF0.w;
  float bridge = sdCap(p, vec3(0.0, 0.10, 0.74), vec3(0.0, -0.36, 0.90 + 0.10 * nl), 0.085 * nw);
  float tip = length(p - vec3(0.0, -0.40, 0.97 + 0.10 * nl)) - 0.125 * nw;
  float wings = length(q - vec3(0.16 * nw, -0.43, 0.82)) - 0.095;
  float nose = smin(smin(bridge, tip, 0.10), wings, 0.08);
  d = smin(d, nose, 0.09);
  d = smax(d, -sdE(vec3(q.x, p.y, p.z) - vec3(0.065, -0.50, 0.93), vec3(0.04, 0.03, 0.05)), 0.02);   // nostrils
  // eye region: the lid shell around the eyeball, with the almond opening cut
  vec3 ec = vec3(0.31 * uF1.y, 0.08, 0.62);
  d = smax(d, -(length(q - ec - vec3(0.0, 0.0, 0.05)) - 0.150), 0.03);   // a cavity for the eyeball
  float lid = length(q - ec) - 0.148;
  // A tired or drowsy patient's upper lid hangs low (uLook.y): the opening is lower and narrower. At 0 it is as it was.
  float opening = sdE(q - ec - vec3(0.0, -0.024 * uLook.y, 0.13), vec3(0.125, 0.052 * (1.0 - 0.7 * uLook.y), 0.12));
  lid = smax(lid, -opening, 0.012);
  d = smin(d, lid, 0.06);
  // lips and the mouth line
  float upper = sdE(p - vec3(0.0, -0.68, 0.78), vec3(0.20, 0.045, 0.075));
  float lower = sdE(p - vec3(0.0, -0.785, 0.77), vec3(0.18, 0.05, 0.075));
  d = smin(d, smin(upper, lower, 0.03), 0.035);
  d = smax(d, -sdE(p - vec3(0.0, -0.735, 0.84), vec3(0.21, 0.010, 0.10)), 0.012);
  // ears
  d = smin(d, sdE(vec3(q.x, p.y, p.z) - vec3(0.76 * W, 0.02, -0.06), vec3(0.055, 0.21, 0.13)), 0.05);
  // neck
  d = smin(d, sdCap(p, vec3(0.0, -0.85, -0.12), vec3(0.0, -2.2, -0.40), 0.43), 0.35);
  return d;
}

float hairSDF(vec3 p) {
  float W = uF0.x;
  float shell = sdE(p - vec3(0.0, 0.28, -0.10), vec3(0.75 * W + 0.05, 0.95, 0.90 + 0.05));
  float r1 = p.y - 0.60;
  float r2 = min(-p.z - 0.05, p.y + 0.25);
  float r3 = min(abs(p.x) - 0.62 * W, min(p.y - 0.08, 0.25 - p.z));
  float region = max(r1, max(r2, r3));
  float d = max(shell, -region);
  if (uF1.w > 1.5) {
    float longShell = sdE(p - vec3(0.0, -0.35, -0.30), vec3(0.84 * W, 1.30, 0.76));
    float lr = max(min(abs(p.x) - 0.60 * W, 0.10 - p.z), min(-p.z - 0.30, 1.2));
    float lh = max(longShell, -lr);
    lh = max(lh, -(p.y + 1.55));
    d = min(d, lh);
  }
  return d;
}

float glasses(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  vec3 c = vec3(0.34 * uF1.y, 0.06, 0.90);
  float ring = length(vec2(length(q.xy - c.xy) - 0.245, q.z - c.z)) - 0.026;
  float bridge = sdCap(q, vec3(0.0, 0.10, 0.91), vec3(0.11 * uF1.y, 0.10, 0.91), 0.022);
  float arm = sdCap(q, vec3(0.58 * uF0.x, 0.10, 0.88), vec3(0.79 * uF0.x, 0.10, 0.0), 0.022);
  return min(min(ring, bridge), arm);
}

// ICU items. All are drawn for +x and mirrored where the item is paired.
float cannula(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float W = uF0.x;
  float d = sdCap(q, vec3(0.07, -0.50, 0.93), vec3(0.07, -0.43, 1.00), 0.03);
  d = min(d, sdCap(q, vec3(0.07, -0.52, 0.98), vec3(0.32, -0.52, 0.88), 0.03));
  d = min(d, sdCap(q, vec3(0.32, -0.52, 0.88), vec3(0.62 * W, -0.25, 0.60), 0.03));
  d = min(d, sdCap(q, vec3(0.62 * W, -0.25, 0.60), vec3(0.78 * W, 0.05, 0.22), 0.03));
  d = min(d, sdCap(q, vec3(0.78 * W, 0.05, 0.22), vec3(0.82 * W, 0.28, 0.0), 0.03));
  d = min(d, sdCap(q, vec3(0.82 * W, 0.28, 0.0), vec3(0.84 * W, -0.25, -0.12), 0.03));
  d = min(d, sdCap(q, vec3(0.84 * W, -0.25, -0.12), vec3(0.5, -1.1, 0.35), 0.03));
  d = min(d, sdCap(q, vec3(0.5, -1.1, 0.35), vec3(0.0, -1.22, 0.62), 0.03));
  d = min(d, sdCap(p, vec3(0.0, -1.22, 0.62), vec3(0.0, -2.0, 0.9), 0.03));
  return d;
}
float breathingTube(vec3 p) {
  float d = sdCap(p, vec3(0.0, -0.73, 0.80), vec3(0.0, -0.78, 1.25), 0.115);
  d = min(d, sdCap(p, vec3(0.0, -0.78, 1.25), vec3(0.10, -1.30, 1.65), 0.115));
  d = min(d, sdCap(p, vec3(0.10, -1.30, 1.65), vec3(0.55, -2.0, 1.75), 0.115));
  d = min(d, sdCap(p, vec3(0.0, -0.80, 1.18), vec3(0.0, -0.80, 1.34), 0.15));   // the connector
  return d;
}
float feedingTube(vec3 p) {
  vec3 q = vec3(p.x, p.y, p.z);
  float d = sdCap(q, vec3(0.065, -0.50, 0.93), vec3(0.30, -0.47, 0.90), 0.036);
  d = min(d, sdCap(q, vec3(0.30, -0.47, 0.90), vec3(0.56, -0.22, 0.66), 0.036));
  d = min(d, sdCap(q, vec3(0.56, -0.22, 0.66), vec3(0.78 * uF0.x, 0.05, 0.30), 0.036));
  d = min(d, sdCap(q, vec3(0.78 * uF0.x, 0.05, 0.30), vec3(0.83 * uF0.x, 0.24, 0.0), 0.036));
  d = min(d, sdCap(q, vec3(0.83 * uF0.x, 0.24, 0.0), vec3(0.82 * uF0.x, -0.30, -0.20), 0.036));
  d = min(d, sdCap(q, vec3(0.82 * uF0.x, -0.30, -0.20), vec3(0.9, -1.2, 0.0), 0.036));
  return d;
}

float tapeBand(vec3 p) {   // 0 or 1: is this point of the face under tape?
  float t = 0.0;
  if (uF2.y > 1.5 && uF2.y < 2.5) {   // breathing tube: a strip across the upper lip and cheeks
    t = step(abs(p.y + 0.52), 0.07) * step(abs(p.x), 0.52) * step(0.35, p.z);
  } else if (uF2.y > 2.5) {           // feeding tube: a patch on the nose and one on the cheek
    t = max(step(length(p - vec3(0.14, -0.36, 0.93)), 0.15), step(length(p - vec3(0.40, -0.40, 0.80)), 0.12));
  }
  return t;
}

// The demo mirror's signs of the condition (uLook; never drawn in the trial).
float neckBrace(vec3 p) {   // a foam collar round the neck, with a rest under the chin
  float d = sdCap(p, vec3(0.0, -0.98, -0.14), vec3(0.0, -1.86, -0.33), 0.57);
  d = max(d, abs(p.y + 1.42) - 0.34);
  d = smin(d, sdE(p - vec3(0.0, -1.16, 0.36), vec3(0.34, 0.11, 0.24)), 0.08);
  return d;
}
float headBandage(vec3 p) {   // a gauze band round the head, over the forehead and the hair
  float d = sdE(p - vec3(0.0, 0.25, -0.10), vec3(0.75 * uF0.x + 0.075, 0.92 + 0.075, 0.90 + 0.075));
  return max(d, abs(p.y - 0.50) - 0.12);
}

vec2 mapScene(vec3 pc) {
  vec3 p = (pc - uCenter) * uR;
  vec3 q = vec3(abs(p.x), p.y, p.z);
  vec2 res = vec2(headSkin(p), 1.0);
  res = opU(res, vec2(length(q - vec3(0.31 * uF1.y, 0.08, 0.62)) - 0.13, 2.0));
  if (uF1.w > 0.5) res = opU(res, vec2(hairSDF(p), 5.0));
  if (uF2.x > 0.5) res = opU(res, vec2(glasses(p), 8.0));
  if (uF2.y > 0.5 && uF2.y < 1.5) res = opU(res, vec2(cannula(p), 6.0));
  if (uF2.y > 1.5 && uF2.y < 2.5) res = opU(res, vec2(breathingTube(p), 11.0));
  if (uF2.y > 2.5) res = opU(res, vec2(feedingTube(p), 12.0));
  if (uLook.z > 0.5) res = opU(res, vec2(neckBrace(p), 13.0));
  if (uLook.w > 0.5) res = opU(res, vec2(headBandage(p), 14.0));
  // the bed: gown and pillow stay where they are when the head turns
  float gown = sdE(pc - (uCenter + vec3(0.0, -3.0, -0.5)), vec3(2.3, 0.95, 1.2));
  float pillow = sdE(pc - (uCenter + vec3(0.0, -0.5, -2.2)), vec3(16.0, 11.0, 1.0));
  res = opU(res, vec2(gown, 9.0));
  res = opU(res, vec2(pillow, 10.0));
  return res;
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * mapScene(p + e.xyy).x + e.yyx * mapScene(p + e.yyx).x + e.yxy * mapScene(p + e.yxy).x + e.xxx * mapScene(p + e.xxx).x);
}

float softShadow(vec3 ro, vec3 rd) {
  float res = 1.0; float t = 0.03;
  for (int i = 0; i < 22; i++) {
    float h = mapScene(ro + rd * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.01 || t > 4.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ambientOcc(vec3 p, vec3 n) {
  float occ = 0.0; float sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.02 + 0.09 * float(i);
    occ += (h - mapScene(p + n * h).x) * sca;
    sca *= 0.8;
  }
  return clamp(1.0 - 2.2 * occ, 0.0, 1.0);
}

vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

vec3 background(vec2 uv) {
  // A pale ward wall with a soft vertical falloff, lit like the rest.
  float g = 0.55 + 0.25 * (uv.y + 0.5);
  return vec3(0.70, 0.74, 0.76) * g;
}

void main() {
  vec2 px = gl_FragCoord.xy - 0.5 * uRes;
  vec3 rd = normalize(vec3(px.x, px.y, -uFocal));
  vec3 ro = vec3(0.0);
  vec3 lit = uLightCol;
  vec3 light = normalize(uLightDir);
  vec3 col = background(gl_FragCoord.xy / uRes) * (uAmbient * 1.6 + lit * max(light.z, 0.2) * 0.55);

  // the bounding sphere around the head, neck and bed: rays that miss it see only the wall
  vec3 oc = ro - uCenter;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - 18.0;
  float disc = b * b - c;
  float id = -1.0;
  if (disc > 0.0) {
    float t = max(0.0, -b - sqrt(disc));
    float tMax = -b + sqrt(disc);
    for (int i = 0; i < 96; i++) {
      vec3 pos = ro + rd * t;
      vec2 h = mapScene(pos);
      if (h.x < 0.0012 * t) { id = h.y; break; }
      t += h.x * 0.85;
      if (t > tMax) break;
    }
    if (id > 0.0) {
      vec3 pos = ro + rd * t;
      vec3 n = calcNormal(pos);
      vec3 pl = (pos - uCenter) * uR;
      vec3 ql = vec3(abs(pl.x), pl.y, pl.z);
      vec3 albedo = vec3(0.5);
      float spec = 0.0; float rough = 30.0;
      float sss = 0.0;
      if (id < 1.5) {
        albedo = uSkin;
        float age = uF1.z;
        float grain = vnoise(pl * 14.0 + uF2.z * 50.0);
        float lines = vnoise(vec3(pl.x * 3.0, pl.y * 26.0, pl.z * 3.0) + uF2.z * 30.0);
        albedo *= 1.0 + (grain - 0.5) * 0.10 - age * 0.20 * smoothstep(0.55, 0.9, lines) * smoothstep(0.55, 0.15, pl.y) * smoothstep(-0.3, 0.2, pl.y);
        // cheeks and nose tip are redder; the eye sockets and under the nose are darker
        float flush = smoothstep(0.30, 0.0, length(ql - vec3(0.40, -0.30, 0.62))) * 0.25 + smoothstep(0.17, 0.0, length(pl - vec3(0.0, -0.40, 1.0))) * 0.25;
        albedo *= vec3(1.0 + flush, 1.0 - flush * 0.6, 1.0 - flush * 0.7);
        // brows
        float browD = sdCap(ql, vec3(0.06, 0.205 + uF1.x, 0.80), vec3(0.56 * uF0.x, 0.175 + uF1.x, 0.53), 0.05);
        if (browD < 0.0 && pl.z > 0.4) albedo = mix(albedo, uHair * 0.8, 0.9 * smoothstep(0.012, -0.012, browD) + 0.1);
        // lips
        float lipD = min(sdE(pl - vec3(0.0, -0.68, 0.78), vec3(0.205, 0.05, 0.08)), sdE(pl - vec3(0.0, -0.785, 0.77), vec3(0.185, 0.055, 0.08)));
        if (lipD < 0.012 && pl.z > 0.6) albedo = mix(albedo, albedo * vec3(1.05, 0.52, 0.54) + vec3(0.01, 0.0, 0.0), 0.85);
        // the mouth line and nostrils are dark
        float mouthLine = sdE(pl - vec3(0.0, -0.735, 0.84), vec3(0.215, 0.022, 0.10));
        if (mouthLine < 0.0 && pl.z > 0.6) albedo *= 0.25;
        if (length(ql - vec3(0.065, -0.50, 0.95)) < 0.05 && pl.y < -0.46) albedo *= 0.15;
        // eyelid crease and lashes: a dark line on the lid edge (lower, with a drooping lid)
        float lidEdge = abs(sdE(ql - vec3(0.31 * uF1.y, 0.08 - 0.024 * uLook.y, 0.75), vec3(0.125, 0.052 * (1.0 - 0.7 * uLook.y), 0.12)));
        if (lidEdge < 0.014 && pl.z > 0.6) albedo *= 0.42;
        // pallor (uLook.x): the skin greyed toward a sallow tone, and shadows under the eyes
        float grey = dot(albedo, vec3(0.30, 0.59, 0.11));
        albedo = mix(albedo, vec3(grey) * vec3(1.02, 1.0, 0.86), 0.5 * uLook.x);
        float under = smoothstep(0.16, 0.02, length((ql - vec3(0.31 * uF1.y, -0.07, 0.68)) * vec3(0.8, 1.6, 1.0)));
        albedo = mix(albedo, albedo * vec3(0.62, 0.52, 0.66), 0.85 * uLook.x * under);
        // tape
        if (tapeBand(pl) > 0.5) { albedo = vec3(0.62, 0.60, 0.55); spec = 0.02; }
        spec = max(spec, 0.05); sss = 1.0;
      } else if (id < 2.5) {
        vec3 en = normalize(pl - vec3(sign(pl.x) * 0.31 * uF1.y, 0.08, 0.62));
        float ang = en.z;
        albedo = vec3(0.72, 0.68, 0.66);
        if (ang > 0.86) {
          float rr = (1.0 - ang) / 0.14;
          albedo = hsv(uF2.w, 0.55, 0.30) * (0.7 + 0.5 * smoothstep(1.0, 0.3, rr));
          if (ang > 0.975) albedo = vec3(0.01);
          if (rr > 0.88) albedo *= 0.4;
        }
        spec = 0.5; rough = 90.0;
      } else if (id < 5.5) { albedo = uHair; spec = 0.06; rough = 20.0; albedo *= 0.8 + 0.4 * vnoise(pl * 45.0); }
      else if (id < 6.5) { albedo = vec3(0.60, 0.72, 0.66); spec = 0.2; rough = 60.0; }
      else if (id < 8.5) { albedo = vec3(0.04, 0.04, 0.05); spec = 0.5; rough = 70.0; }
      else if (id < 9.5) { albedo = vec3(0.45, 0.60, 0.72); }
      else if (id < 10.5) { albedo = vec3(0.78, 0.78, 0.76); }
      else if (id < 11.5) { albedo = vec3(0.78, 0.82, 0.85); spec = 0.25; rough = 60.0; }
      else if (id < 12.5) { albedo = vec3(0.75, 0.80, 0.70); spec = 0.2; rough = 60.0; }
      else if (id < 13.5) {   // the neck brace: off-white foam, a darker strap round its middle
        albedo = vec3(0.80, 0.77, 0.70) * (0.92 + 0.16 * vnoise(pl * 30.0));
        if (abs(pl.y + 1.42) < 0.05) albedo = vec3(0.30, 0.34, 0.40);
        spec = 0.05; rough = 20.0;
      }
      else {                   // the bandage: white gauze with its weave
        float weave = 0.5 + 0.5 * sin(pl.x * 160.0) * sin(pl.y * 160.0);
        albedo = vec3(0.88, 0.87, 0.84) * (0.9 + 0.1 * weave);
        spec = 0.03; rough = 15.0;
      }
      // the tube and the tape over the lip
      float sh = softShadow(pos + n * 0.01, light);
      float ao = ambientOcc(pos, n);
      float ndl = dot(n, light);
      float wrap = sss > 0.5 ? 0.35 : 0.0;
      float diff = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
      vec3 sssTint = sss > 0.5 ? mix(vec3(1.0), vec3(1.15, 0.72, 0.62), clamp(1.0 - ndl, 0.0, 1.0) * 0.5) : vec3(1.0);
      vec3 h = normalize(light - rd);
      float sp = spec * pow(max(dot(n, h), 0.0), rough) * sh;
      col = albedo * sssTint * (lit * diff * sh + uAmbient * (0.55 + 0.45 * n.y) * ao) + lit * sp;
      if (id > 8.5 && id < 10.5) col = albedo * (lit * clamp(ndl, 0.0, 1.0) * sh * 0.8 + uAmbient * ao * 1.2);
    }
  }
  col *= uExposure;
  col = col / (1.0 + 0.22 * col) * 1.22;
  vec3 shown = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  // The demo mirror's glass (uGlass.w = 1; never the trial's camera pass): where the ray ends on the wall or the pillow
  // the pixel is the board's own dark glass, uGlass.rgb, given as it is shown — no tone curve and no light — and the
  // alpha says so, so the camera pass leaves it alone. The gown and everything of the patient are drawn as they always
  // were. With uGlass.w = 0 every pixel and the alpha are what they were.
  float onGlass = uGlass.w * (id <= 0.0 || (id > 9.5 && id < 10.5) ? 1.0 : 0.0);
  shown = mix(shown, uGlass.rgb, onGlass);
  outColor = vec4(shown, 1.0 - onGlass);
}`;

export const POST_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform float uBlur;
uniform float uNoise;
uniform float uFrame;
uniform float uSeed;
out vec4 outColor;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 px = 1.0 / uRes;
  vec4 scene = texture(uTex, uv);
  // The glass behind the face (alpha below a half; the demo mirror only) is shown as it was written: no blur, no grain.
  if (scene.a < 0.5) { outColor = vec4(scene.rgb, 1.0); return; }
  vec3 c = scene.rgb;
  if (uBlur > 0.01) {
    float s = uBlur;
    float w1 = exp(-1.0 / (2.0 * s * s + 1e-4));
    float w2 = exp(-2.0 / (2.0 * s * s + 1e-4));
    vec3 acc = c; float wsum = 1.0;
    acc += (texture(uTex, uv + vec2(px.x, 0.0)).rgb + texture(uTex, uv - vec2(px.x, 0.0)).rgb + texture(uTex, uv + vec2(0.0, px.y)).rgb + texture(uTex, uv - vec2(0.0, px.y)).rgb) * w1; wsum += 4.0 * w1;
    acc += (texture(uTex, uv + px).rgb + texture(uTex, uv - px).rgb + texture(uTex, uv + vec2(px.x, -px.y)).rgb + texture(uTex, uv + vec2(-px.x, px.y)).rgb) * w2; wsum += 4.0 * w2;
    c = acc / wsum;
  }
  vec2 seedv = gl_FragCoord.xy + vec2(uFrame * 17.31 + uSeed * 3.7, uFrame * 5.13 + uSeed * 11.1);
  float n = hash12(seedv) + hash12(seedv + 41.7) + hash12(seedv + 97.3) - 1.5;   // about normal, sd 0.5
  float chroma = hash12(seedv + 7.7) - 0.5;
  c += vec3(n * 2.0 * uNoise) + vec3(chroma * 0.6 * uNoise);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
