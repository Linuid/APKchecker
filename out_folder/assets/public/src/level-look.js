// How the game draws its scenery, shared by the title backdrop and the race tracks.
//
// Beach Buggy Racing lights its scenery in plain (gamma) colour space:
//   colour = texture * vertex colour * (ambient + baked.rgb + front * max(N.L, 0) * shadow
//            + back * max(-N.L, 0))
// so colour management is off, textures are used as they are, and Lambert materials with a
// front light and an opposite back light (intensity PI, which cancels Lambert's 1/PI)
// reproduce that formula. baked is the level's baked vertex lighting (the game's per-instance
// COLOR1, VuVertexColorComponent: rgb light added by the level's lamps, a = 0 in the sun's
// baked shadow), the track .glb's COLOR_1 (tools/web_shadows.py); shadow is baked.a here, and
// race/shadows.js swaps in the shadow maps inside their cascades, as the game's shaders do.
// The foliage sprites come lit already (their vertex colours: ambient + baked light + front *
// baked shadow, the game's per-sprite colour) and unlit; those the game draws without fog
// (VuFoliageEntity Fog Enabled off, the default) are named ..._NoFog. The sky dome takes no
// light and no fog.
import * as THREE from 'three';

/** The level's lights (a scene json's `lights`: ambient, sunFront, sunBack, sunDirection) as
 * three.js lights; `layer`, if given, is another layer they also light (the water's mirror). */
export function sceneryLights(light, layer) {
  const sun = new THREE.Vector3(...light.sunDirection).normalize();
  const ambient = new THREE.AmbientLight(new THREE.Color(...light.ambient), Math.PI);
  const front = new THREE.DirectionalLight(new THREE.Color(...light.sunFront), Math.PI);
  front.position.copy(sun).multiplyScalar(-1000);
  const back = new THREE.DirectionalLight(new THREE.Color(...light.sunBack), Math.PI);
  back.position.copy(sun).multiplyScalar(1000);
  const lights = [ambient, front, back];
  if (layer !== undefined) for (const l of lights) l.layers.enable(layer);
  return lights;
}

/** Converts the materials of a level model loaded from a scene .glb, once per material:
 * scrolling ({ material name: [u, v] seconds per repeat }) says which textures slide; each
 * sliding texture goes into `slides` as { texture, loop }; additive names the materials the game
 * draws adding their light (a track json's glow.additive); sun (a scene json's
 * lights.sunDirection) tells the baked lighting which light is the sun's. Returns the converter:
 * (material, inSky, baked) -> material; baked: the mesh has the baked lighting (COLOR_1). */
export function sceneryMaterials(scrolling = {}, slides = [], additive = [], sun = [0, -1, 0]) {
  const done = new Map();
  const adds = new Set(additive);
  const toward = { value: new THREE.Vector3(...sun).normalize().negate() };
  return (m, inSky, baked = false) => {
    const key = `${m.uuid}:${inSky}:${baked}`;
    if (!done.has(key)) done.set(key, convert(m, inSky, scrolling[m.name], slides, adds.has(m.name), baked ? toward : null));
    return done.get(key);
  };
}

function convert(m, inSky, scroll, slides, adds = false, baked = null) {
  for (const key of ['map', 'emissiveMap']) {
    if (m[key]) m[key].colorSpace = THREE.NoColorSpace;          // keep the game's colours
  }
  if (inSky) {
    m.fog = false;
    return m;
  }
  if (m.isMeshBasicMaterial && m.name.endsWith('_NoFog')) m.fog = false;   // the sprites the game draws without fog
  const out = adds ? additiveMaterial(m) : m.isMeshBasicMaterial ? m : new THREE.MeshLambertMaterial({   // basic: unlit (lava, glow, sprites)
    name: m.name, map: m.map, color: m.color, vertexColors: m.vertexColors,
    emissive: m.emissive, emissiveMap: m.emissiveMap,
    transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
    side: m.side, depthWrite: m.depthWrite,
  });
  if (baked && out.isMeshLambertMaterial) bakedLighting(out, baked);
  if (scroll) {
    // Copies of the textures, so nothing else that shares the image slides with them.
    for (const key of ['map', 'emissiveMap']) {
      if (!out[key]) continue;
      out[key] = out[key].clone();
      slides.push({ texture: out[key], loop: scroll });
    }
  }
  return out;
}

/** A material the game draws adding its light (its VuMaterialAsset's translucency type 13,
 * AdditiveAboveWater: the pipeline state 0x1402b8f50 blends SRC_ALPHA, ONE): the texture's colour
 * added in, times its alpha and the material's DiffuseAlpha (the glTF opacity); no light, no fog,
 * no vertex colours (Car/Headlight's and Pfx/Beam's pixel shaders), no depth written. The
 * lighthouse's beams and CaveA's light shafts. */
function additiveMaterial(m) {
  return new THREE.MeshBasicMaterial({
    name: m.name, map: m.map, color: m.color, opacity: m.opacity, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: m.side,
  });
}

/** The baked lighting (COLOR_1: color_1 in three.js) on a Lambert material: rgb added to the
 * light, a times the sun's front light (vuFront, which race/shadows.js replaces by the shadow
 * maps inside their cascades). The sun's light is the directional light shining its way. */
function bakedLighting(material, toward) {
  const lights = THREE.ShaderChunk.lights_fragment_begin;
  if (!lights.includes(DIRECTIONAL)) {
    console.warn('level-look: three.js lighting changed; no baked lighting');
    return;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uVuLookSun = toward;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 color_1;\nvarying vec4 vVuBaked;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvVuBaked = color_1;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vVuBaked;\nuniform vec3 uVuLookSun;')
      .replace('#include <lights_fragment_begin>', `float vuFront = vVuBaked.a;
vec3 vuLookSun = normalize( ( viewMatrix * vec4( uVuLookSun, 0.0 ) ).xyz );
${lights.replace(DIRECTIONAL, `${DIRECTIONAL}\n\t\tif ( dot( directLight.direction, vuLookSun ) > 0.999 ) directLight.color *= vuFront;`)}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse += vVuBaked.rgb * material.diffuseColor;');
  };
  material.customProgramCacheKey = () => 'vu-baked';
  material.userData.baked = true;
}

const DIRECTIONAL = 'getDirectionalLightInfo( directionalLight, directLight );';

/** Moves the sliding textures on: as the game's shader, by fmod(time, loop) / loop. */
export function slide(slides, time) {
  for (const { texture, loop } of slides) {
    texture.offset.set(loop[0] ? (time % loop[0]) / loop[0] : 0, loop[1] ? (time % loop[1]) / loop[1] : 0);
  }
}

export function hasAncestor(node, name) {
  for (let n = node.parent; n; n = n.parent) if (n.name === name) return true;
  return false;
}
