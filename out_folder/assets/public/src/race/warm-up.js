// Everything the race may draw made ready while it loads, so nothing stalls a frame later on.
//
// WebGL compiles a material's shader program the first time it is drawn, and uploads a texture
// the first time it is used: in a race that happened when a part of the level first came into
// view, at the first power-up of a kind, the first crate, the first broken prop or the first ghost
// car, each a frame of 50-200 ms on a phone. Here, before the race shows: every effect's
// materials and models are made (pfx), the power-ups' models and the props' broken pieces are
// put into the scene for a moment, and see-through copies are made of the materials the race fades
// (cars and drivers under the Skeleton's ghost, power-up models fading out, broken pieces fading),
// as those are other programs (three.js's OPAQUE); then the whole scene's programs are compiled
// (in parallel where the browser can: KHR_parallel_shader_compile) and its textures uploaded.
// The see-through copies are kept until the race ends: a program lives while a material uses it.
import * as THREE from 'three';

export async function warmUp(race) {
  const t0 = performance.now();
  const renderer = race.renderer;
  const scene = race.track.scene;
  const holder = new THREE.Group();
  holder.name = 'warm-up';
  const kept = [];                 // the see-through copies (disposed with the race)
  const borrowed = [];             // loaded models put in the scene for the moment
  race.pfx?.prepare();
  // the power-ups' and abilities' models: the race shows copies of these (same programs)
  const models = await Promise.all([...(race.models?.models?.values() ?? [])].map((p) => Promise.resolve(p).catch(() => null)));
  for (const model of models) {
    if (model?.root && !model.root.parent) {
      holder.add(model.root);
      borrowed.push(model.root);
    }
  }
  // the broken props' pieces (breakables.js: copies of these materials, see-through as they fade)
  for (const kind of race.breakables?.kinds ?? []) {
    for (const piece of kind.pieceTemplate ?? []) {
      for (const part of piece.parts) {
        for (const m of [part.material].flat()) {
          holder.add(new THREE.Mesh(part.geometry, m));
          if (!m.transparent) holder.add(new THREE.Mesh(part.geometry, seeThrough(m, kept)));
        }
      }
    }
  }
  // the game's own materials (cars, drivers, power-up models) faded: their see-through programs
  const faded = [];
  const visit = (node) => {
    if (!node.isMesh) return;
    const materials = [node.material].flat();
    if (materials.some((m) => m?.uniforms?.uOpacity && !m.transparent)) faded.push(node);
  };
  for (const r of race.racers ?? []) r.root.traverse(visit);
  for (const root of borrowed) root.traverse(visit);
  for (const node of faded) {
    const copy = node.clone(false);
    copy.material = [node.material].flat().map((m) => (m?.uniforms?.uOpacity && !m.transparent ? seeThrough(m, kept) : m));
    if (!Array.isArray(node.material)) copy.material = copy.material[0];
    holder.add(copy);
  }
  scene.add(holder);
  try {
    await renderer.compileAsync(scene, race.camera);
    // the textures to the GPU now too (not at their first draw)
    const textures = new Set();
    scene.traverse((node) => {
      if (!node.material) return;
      for (const m of [node.material].flat()) collectTextures(m, textures);
    });
    for (const t of textures) if (uploadable(t)) renderer.initTexture(t);
    race.warmUp = { ms: Math.round(performance.now() - t0), programs: renderer.info.programs?.length ?? 0, textures: textures.size, variants: kept.length };
  } catch (error) {
    console.warn('warm-up:', error);
  } finally {
    holder.removeFromParent();
    for (const root of borrowed) root.removeFromParent();
  }
  return kept;
}

/** A see-through copy of a material (kept: its program stays compiled). */
function seeThrough(m, kept) {
  const copy = m.clone();
  copy.transparent = true;
  kept.push(copy);
  return copy;
}

function collectTextures(m, out) {
  for (const key of ['map', 'alphaMap', 'emissiveMap', 'lightMap', 'aoMap', 'specularMap', 'normalMap', 'bumpMap', 'envMap']) {
    if (m[key]?.isTexture) out.add(m[key]);
  }
  for (const u of Object.values(m.uniforms ?? {})) {
    if (u?.value?.isTexture) out.add(u.value);
    else if (Array.isArray(u?.value)) for (const v of u.value) if (v?.isTexture) out.add(v);
  }
}

/** Whether a texture has its picture (a render target's has none to upload). */
function uploadable(t) {
  if (t.isRenderTargetTexture || t.isDepthTexture || t.isFramebufferTexture || t.isVideoTexture) return false;
  const image = t.isCubeTexture ? t.image?.[0] : t.image;
  if (!image) return false;
  if (image instanceof HTMLImageElement) return image.complete && image.naturalWidth > 0;
  return true;
}
