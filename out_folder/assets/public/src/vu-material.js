// The game's shaders for its cars and drivers, as three.js materials. Read from the game's own
// compiled shaders (Car/Buggy, the body atlas; Car/Body, the paint; Car/Window; Character/*):
//
//   base    = texture, or the paint: lerp(PaintColor, decal.rgb * DecalColor, decal.a)
//             times DiffuseColor and the vertex colour (the baked shading); alpha DiffuseAlpha
//   light   = ambient + front * max(-N.L, 0) + back * max(N.L, 0)   (L: the way the sun shines)
//   colour  = base * light + highlight, where highlight = sun specular * SpecularColor *
//             SpecularAmount * max(R.-L, 0)^32 and R is the view bounced off the surface
//   picture = lerp(colour, sky cube map at R, k), k = MaskTexture.r * EnvironmentAmount, or
//             EnvironmentAmount where there is no mask, or PaintReflectivity for the paint
//
// The game looks R up in the sky cube map with its y flipped, in its own axes (X right, Y forward,
// Z up), as the water does. The drivers' normal maps hold x and y only: the game rebuilds z as
// 1 - x^2 - y^2 and doesn't normalise the result. Unlit parts (the Supercar's glow and sparks)
// add their texture to the picture, flicking through its frames (AnimStepU/V frames every
// AnimLoopTimeU/V seconds). The material data comes with the models (extras.vu, see
// tools/web_garage.py in the toolkit).
import * as THREE from 'three';

/** One set of these is shared by all the materials of a view: the scene's light and sky. */
export function skyUniforms() {
  return {
    uAmbient: { value: new THREE.Color() },
    uFront: { value: new THREE.Color() },
    uBack: { value: new THREE.Color() },
    uSpecularLight: { value: new THREE.Color() },
    uLightDir: { value: new THREE.Vector3(0, -1, 0) },     // the way the sunlight travels (scene axes)
    uCube: { value: null },
    uTime: { value: 0 },
  };
}

/** Fills sky uniforms from a scene's lights (title.json: ambient, sunFront, sunBack,
 * sunSpecular, sunDirection) and its sky cube map. */
export function setSky(sky, lights, cube) {
  sky.uAmbient.value.setRGB(...lights.ambient);
  sky.uFront.value.setRGB(...lights.sunFront);
  sky.uBack.value.setRGB(...lights.sunBack);
  sky.uSpecularLight.value.setRGB(...(lights.sunSpecular ?? [0.5, 0.5, 0.5]));
  sky.uLightDir.value.set(...lights.sunDirection).normalize();
  sky.uCube.value = cube;
}

/** A three.js material that draws like the game's material a model came with (its extras.vu),
 * or null for a material without that data. */
export function vuMaterial(source, sky) {
  const vu = source.userData?.vu;
  if (!vu) return null;
  const first = (v, fallback) => (Array.isArray(v) ? v[0] : v ?? fallback);
  const diffuse = vu.DiffuseColor ?? [1, 1, 1];
  const defines = {};
  const uniforms = {
    ...sky,
    uMap: { value: null },
    uMask: { value: null },
    uNormalMap: { value: null },
    uDecal: { value: null },
    uDiffuse: { value: new THREE.Vector4(diffuse[0], diffuse[1], diffuse[2], first(vu.DiffuseAlpha, 1)) },
    uPaint: { value: new THREE.Color(...(vu.PaintColor ?? [1, 0, 0]).slice(0, 3)) },
    uDecalColor: { value: new THREE.Color(...(vu.DecalColor ?? [1, 1, 1]).slice(0, 3)) },
    uSpecularColor: { value: new THREE.Color(...(vu.SpecularColor ?? [1, 1, 1]).slice(0, 3)) },
    uSpecularAmount: { value: first(vu.SpecularAmount, 0) },
    uReflect: { value: vu.shader === 'paint' ? first(vu.PaintReflectivity, 0) : first(vu.EnvironmentAmount, 0) },
    uFlip: { value: new THREE.Vector4(first(vu.AnimStepU, 0), first(vu.AnimStepV, 0), first(vu.AnimLoopTimeU, 0), first(vu.AnimLoopTimeV, 0)) },
    uOpacity: { value: 1 },
    uTint: { value: new THREE.Color(1, 1, 1) },            // the car's colour (a ghost's is cyan)
  };
  const texture = (t) => {
    if (t) t.colorSpace = THREE.NoColorSpace;             // the game's colours, as they are
    return t;
  };
  if (vu.shader === 'paint') {
    defines.VU_PAINT = '';
  } else if (source.map) {
    defines.VU_MAP = '';
    uniforms.uMap.value = texture(source.map);
  }
  if (vu.shader === 'unlit') {
    defines.VU_UNLIT = '';
    if (vu.AnimStepU || vu.AnimStepV) defines.VU_FLIPBOOK = '';
  } else {
    if (source.metalnessMap && vu.environment) {           // the game's MaskTexture, as it is
      defines.VU_MASK = '';
      uniforms.uMask.value = texture(source.metalnessMap);
    }
    if (source.normalMap) {
      defines.VU_NORMAL_MAP = '';
      uniforms.uNormalMap.value = texture(source.normalMap);
    }
    if (uniforms.uSpecularAmount.value > 0) defines.VU_SPECULAR = '';
    if (vu.environment && uniforms.uReflect.value > 0) defines.VU_ENVIRONMENT = '';
  }
  const blend = source.transparent;
  const material = new THREE.ShaderMaterial({
    name: source.name,
    defines,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    vertexColors: source.vertexColors,
    transparent: blend || vu.shader === 'unlit',
    depthWrite: !blend && vu.shader !== 'unlit',
    blending: vu.shader === 'unlit' && !vu.textureAlpha ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: source.side,
  });
  material.userData.vu = vu;
  material.userData.blend = material.transparent;       // see setOpacity
  return material;
}

/** Fades a material (the car select fades its driver in): see-through while below 1. */
export function setOpacity(material, opacity) {
  material.uniforms.uOpacity.value = opacity;
  material.transparent = material.userData.blend || opacity < 1;
}

/** Colours a material's shading (the Skeleton's ghost car, OverrideColor): white is none. */
export function setTint(material, rgb) {
  material.uniforms.uTint.value.setRGB(...rgb);
}

/** Whether a material is a car's paint. */
export function isPaint(material) {
  return 'VU_PAINT' in (material.defines ?? {});
}

/** The paint of a car: colours (0..1 RGB) and a decal texture. */
export function setPaint(material, paint, decal) {
  if (!isPaint(material)) return;
  material.uniforms.uPaint.value.setRGB(...paint.paint);
  material.uniforms.uDecalColor.value.setRGB(...paint.decalColor);
  material.uniforms.uDecal.value = decal;
}

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#ifdef VU_NORMAL_MAP
attribute vec4 tangent;
varying vec4 vTangent;
#endif
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vNormal;
varying vec3 vWorld;

void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 world = modelMatrix * vec4(transformed, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
#ifdef VU_NORMAL_MAP
  vec3 objectTangentVu = tangent.xyz;
  #ifdef USE_SKINNING
  objectTangentVu = (skinMatrix * vec4(objectTangentVu, 0.0)).xyz;
  #endif
  vTangent = vec4(normalize(mat3(modelMatrix) * objectTangentVu), tangent.w);
#endif
  vUv = uv;
#if defined(USE_COLOR_ALPHA)
  vColor = color;
#elif defined(USE_COLOR)
  vColor = vec4(color, 1.0);
#else
  vColor = vec4(1.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uAmbient;
uniform vec3 uFront;
uniform vec3 uBack;
uniform vec3 uSpecularLight;
uniform vec3 uLightDir;
uniform samplerCube uCube;
uniform float uTime;
uniform sampler2D uMap;
uniform sampler2D uMask;
uniform sampler2D uNormalMap;
uniform sampler2D uDecal;
uniform vec4 uDiffuse;
uniform vec3 uPaint;
uniform vec3 uDecalColor;
uniform vec3 uSpecularColor;
uniform float uSpecularAmount;
uniform float uReflect;
uniform vec4 uFlip;
uniform float uOpacity;
uniform vec3 uTint;
#ifdef VU_NORMAL_MAP
varying vec4 vTangent;
#endif
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vNormal;
varying vec3 vWorld;

void main() {
  vec2 uv = vUv;
#ifdef VU_FLIPBOOK
  // the next frame of the sheet every loop / steps seconds
  vec2 steps = max(uFlip.xy, 1.0);
  vec2 loops = max(uFlip.zw, 1e-3);
  uv += vec2(1.0, -1.0) * floor(fract(uTime / loops) * steps) / steps;
#endif
#if defined(VU_PAINT)
  vec4 decal = texture2D(uDecal, uv);
  vec4 base = vec4(mix(uPaint, decal.rgb * uDecalColor, decal.a), 1.0);
#elif defined(VU_MAP)
  vec4 base = texture2D(uMap, uv) * uDiffuse;
#else
  vec4 base = uDiffuse;
#endif
  base *= vColor;
  base.rgb *= uTint;
#ifdef VU_UNLIT
  gl_FragColor = vec4(base.rgb, base.a * uOpacity);
#else
  vec3 n = normalize(vNormal);
  #ifdef DOUBLE_SIDED
  n *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
  #ifdef VU_NORMAL_MAP
  vec2 bump = texture2D(uNormalMap, uv).xy * 2.0 - 1.0;
  vec3 t = normalize(vTangent.xyz - n * dot(n, vTangent.xyz));
  vec3 b = cross(n, t) * vTangent.w;
  n = bump.x * t + bump.y * b + (1.0 - dot(bump, bump)) * n;   // as the game: not normalised
  #endif
  float facing = dot(n, uLightDir);
  vec3 light = uAmbient + uFront * max(-facing, 0.0) + uBack * max(facing, 0.0);
  vec3 colour = base.rgb * light;
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 bounce = view - 2.0 * dot(view, n) * n;
  #ifdef VU_SPECULAR
  float glint = max(dot(bounce, -uLightDir), 0.0);
  glint *= glint; glint *= glint; glint *= glint; glint *= glint; glint *= glint;   // ^32
  colour += uSpecularLight * uSpecularColor * (glint * uSpecularAmount);
  #endif
  #ifdef VU_ENVIRONMENT
  // the game's axes are (-x, z, y) of these; it looks up (x, -y, z) of that
  vec3 sky = textureCube(uCube, vec3(-bounce.x, -bounce.z, bounce.y)).rgb;
  float k = uReflect;
    #ifdef VU_MASK
  k *= texture2D(uMask, uv).r;
    #endif
  colour = mix(colour, sky, k);
  #endif
  gl_FragColor = vec4(colour, base.a * uOpacity);
#endif
}
`;
