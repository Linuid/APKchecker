// The level's colour correction, the pass the game's composer runs over the 3D picture before the
// HUD (VuPurpleGfxComposer 0x140176da0 -> 0x1402df800 -> 0x1403324d0) when Effects/ColorCorrection
// is on (ConfigDB: true), with the level's Contrast, Tint and Gamma Min / Max / Curve
// (VuGfxSettings; tracks/<id>.json glow.colorCorrection, tools/web_glow.py in the toolkit):
//   c = picture + picture.g * Contrast                  (PostProcess/TintContrast)
//   out = saturate(c * Tint)                            while Gamma is 0 / 1 / 1, else
//   out = saturate((c * Tint - Min) / (Max - Min)) ^ Curve         (TintContrastGamma)
// Nothing is done where Contrast is black, Tint white and Gamma 0 / 1 / 1. The settings are the
// level's (VuGlobalGfxSettingsEntity) blended with its zones' (VuRectangularGfxSettingsEntity,
// 0x140268540) at the camera: a zone weighs 1 inside its Inner Radius X % / Y % of its half
// size (its scale along its X and Y) and fades to 0 at its edge, the two axes' fades multiplied
// (0x1401fc120); zones weighing w in all take w of the picture's settings and the level's the
// rest (1 - w), or share it all when w >= 1.
import * as THREE from 'three';

export class ColorGrade {
  /** info: the track json's glow.colorCorrection ({ global, zones }). */
  constructor(info) {
    this.global = info.global;
    this.zones = info.zones ?? [];
    this.target = null;
    this.size = new THREE.Vector2();
    this.material = new THREE.ShaderMaterial({
      name: 'ColorCorrection',
      uniforms: {
        tMap: { value: null },
        uContrast: { value: new THREE.Vector3() },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uMin: { value: 0 },
        uInvScale: { value: 1 },
        uCurve: { value: 1 },
        uGamma: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap;
        uniform vec3 uContrast;
        uniform vec3 uTint;
        uniform float uMin;
        uniform float uInvScale;
        uniform float uCurve;
        uniform float uGamma;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tMap, vUv).rgb;
          c += c.g * uContrast;
          if (uGamma > 0.5) {
            c = clamp((c * uTint - uMin) * uInvScale, 0.0, 1.0);
            c = exp2(log2(max(c, vec3(1e-30))) * uCurve);
          } else {
            c = clamp(c * uTint, 0.0, 1.0);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.current = { ...this.global };
  }

  /** The settings at a point (game axes): the level's blended with its zones'. */
  settingsAt(p) {
    let total = 0;
    const acc = { contrast: [0, 0, 0], tint: [0, 0, 0], gammaMin: 0, gammaMax: 0, gammaCurve: 0 };
    for (const z of this.zones) {
      const w = zoneWeight(z, p);
      if (w > 0) {
        total += w;
        addSettings(acc, z.settings, w);
      }
    }
    if (total >= 1) {
      scaleSettings(acc, 1 / total);
    } else {
      addSettings(acc, this.global, 1 - total);
    }
    return acc;
  }

  /** Draws the scene through the correction onto the canvas (or the current target). eye: the
   * camera in the game's axes. Returns false (drawing nothing) when there is nothing to correct. */
  render(renderer, scene, camera, eye) {
    const s = this.zones.length ? this.settingsAt(eye) : this.global;
    this.current = s;
    const gamma = s.gammaMin !== 0 || s.gammaMax !== 1 || s.gammaCurve !== 1;
    if (!gamma && !s.contrast.some((v) => v !== 0) && !s.tint.some((v) => v !== 1)) return false;
    renderer.getDrawingBufferSize(this.size);
    if (!this.target || this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
        samples: renderer.getContext().getContextAttributes()?.antialias ? 4 : 0,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
      });
      this.target.texture.colorSpace = THREE.NoColorSpace;
    }
    const u = this.material.uniforms;
    u.uContrast.value.set(...s.contrast);
    u.uTint.value.set(...s.tint);
    u.uGamma.value = gamma ? 1 : 0;
    u.uMin.value = s.gammaMin;
    u.uInvScale.value = 1 / Math.max(s.gammaMax - s.gammaMin, 1e-6);
    u.uCurve.value = s.gammaCurve;
    const out = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    u.tMap.value = this.target.texture;
    renderer.setRenderTarget(out);
    renderer.render(this.scene, this.camera);
    return true;
  }

  dispose() {
    this.target?.dispose();
    this.target = null;
    this.material.dispose();
  }
}

/** A zone's weight at p (0x1401fc120): 1 inside its inner rectangle, fading to 0 at its edge. */
function zoneWeight(z, p) {
  const d = [p[0] - z.centre[0], p[1] - z.centre[1], p[2] - z.centre[2]];
  const fx = Math.abs(d[0] * z.x[0] + d[1] * z.x[1] + d[2] * z.x[2]) / z.half[0];
  const fy = Math.abs(d[0] * z.y[0] + d[1] * z.y[1] + d[2] * z.y[2]) / z.half[1];
  if (Math.max(fx, fy) > 1) return 0;
  let w = 1;
  if (fx > z.inner[0]) w = (fx - 1) / (z.inner[0] - 1);
  if (fy > z.inner[1]) w *= (fy - 1) / (z.inner[1] - 1);
  return w;
}

function addSettings(acc, s, w) {
  for (let i = 0; i < 3; i++) {
    acc.contrast[i] += s.contrast[i] * w;
    acc.tint[i] += s.tint[i] * w;
  }
  acc.gammaMin += s.gammaMin * w;
  acc.gammaMax += s.gammaMax * w;
  acc.gammaCurve += s.gammaCurve * w;
}

function scaleSettings(acc, k) {
  for (let i = 0; i < 3; i++) {
    acc.contrast[i] *= k;
    acc.tint[i] *= k;
  }
  acc.gammaMin *= k;
  acc.gammaMax *= k;
  acc.gammaCurve *= k;
}
