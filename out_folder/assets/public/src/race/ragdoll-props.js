// The animals that go limp when hit (VuAnimatedBreakableRagdollEntity, exe ctor 0x14009e9f0;
// S\specs3\smash.md): VillageA's shark hanging at the harbour by shortcut A, SwampA's gators. Each is
// an animated model (playing the clip the race starts it on, or standing in its rest pose) with a
// box that breaks the way race/breakables.js breaks the scenery's props (they are breakable items of
// their own kinds there): a car touching it faster than its PropDB Threshold Speed along the contact
// normal, or a smashing car (contact 0x1400a1130; no speed penalty), an explosion within its
// BreakableDist (0x14009fc70: thrown away from it at BreakableSpeed), a missile (0x14009fab0: at the
// missile's velocity). Then (the tick 0x1400a05c0):
// - its model stops animating and its RagdollDB ragdoll (Vu3dDrawRagdollComponent's Ragdoll Type)
//   starts from the pose it is in (0x14029a860), every body moving at the hit's velocity; hit by a
//   car, plus a random push in the hit's frame (Min / Max Lin Vel, m/s: sideways, along the hit, up)
//   and a random spin about its own axes (Min / Max Ang Vel), each body moving as one rigid thing
//   turning about the first body; its Pfx (with the hit's velocity) and Sfx play there, and the
//   car's camera shakes (breakables.js);
// - it stays for Fade Delay, then fades out over Fade Time (alpha = time left / Fade Time) and is
//   gone. The shark's ragdoll hangs by a joint to the world 12 m up its tail (its Point2Point
//   constraint with no second body), so it swings there; it stays the whole race (Fade Delay 2000 s).
// The ragdolls touch only the track (as the thrown drivers do here). Each browser makes its own.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Ragdoll, RagdollRig } from './ragdoll.js';
import { toScene } from './space.js';

const DEG = Math.PI / 180;
const ZERO = [0, 0, 0];

export class RagdollProps {
  /** breakables: the race's Breakables; items: its items whose kind has `ragdoll`. */
  constructor(breakables, items) {
    this.b = breakables;
    this.race = breakables.race;
    this.mixer = new THREE.AnimationMixer(breakables.group);
    this.list = [];
    for (const item of items) {
      const npc = this.#make(item);
      if (npc) this.list.push(npc);
    }
  }

  /** Its model drawn where it stands (materials of its own, to fade), playing its clip. */
  #make(item) {
    const kind = item.kind;
    const gltf = kind.gltf;
    if (!gltf) return null;
    const root = SkeletonUtils.clone(gltf.scene);
    const materials = new Map();
    const own = (m) => {
      if (!materials.has(m)) {
        const c = this.b.convert(m, false).clone();
        c.userData.alphaTest = c.alphaTest;
        materials.set(m, c);
      }
      return materials.get(m);
    };
    root.traverse((node) => {
      if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map(own) : own(node.material);
      if (node.isSkinnedMesh) node.frustumCulled = false;     // posed away from its bind pose's bounds
    });
    const place = new THREE.Group();
    place.name = item.name;
    place.matrixAutoUpdate = false;
    place.matrix.fromArray(toScene(gameMatrix(item), new Array(16)));
    place.add(root);
    this.b.group.add(place);
    const npc = { item, root, place, materials: [...materials.values()], action: null, ragdoll: null, follow: null, time: 0, gone: false };
    item.npc = npc;
    // the clip the race starts it on (the shark's Shark_Dead, looping); none: its rest pose
    const play = (kind.ragdoll.plays ?? []).find((p) => p.on === 'init' || p.on === 'preGame');
    const clip = play && loopClip(gltf.animations.find((c) => c.name === play.clip), play);
    if (clip) {
      const action = this.mixer.clipAction(clip, root);
      action.setLoop(play.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = play.timeFactor ?? 1;
      action.time = play.loop ? (play.start ?? 0) % clip.duration : Math.min(play.start ?? 0, clip.duration);
      action.play();
      npc.action = action;
    }
    return npc;
  }

  /** Once a frame (the race's dt, nothing while paused): the clips, the limp ones fading. */
  update(dt) {
    this.mixer.update(dt);
    for (const npc of this.list) {
      if (!npc.ragdoll || npc.gone) continue;
      // the fade (0x1400a05c0): opaque for Fade Delay, then alpha = time left / Fade Time
      const fadeTime = npc.item.kind.ragdoll.fadeTime;
      const alpha = fadeTime > 0 ? Math.min(1, Math.max(0, npc.time / fadeTime)) : 1;
      if (alpha < 1) {
        for (const m of npc.materials) {
          if (!m.transparent) {
            m.transparent = true;
            m.needsUpdate = true;
          }
          m.opacity = alpha;
          if (m.userData.alphaTest > 0) m.alphaTest = m.userData.alphaTest * alpha;
        }
      }
      npc.time -= dt;
      if (npc.time < 0) this.#gone(npc);
    }
  }

  /** Hit (breakables.js broke its item): limp from the pose it is in. velocity: the hit's (the car's,
   * the missile's, away from the explosion); racer: the car that hit it, or null. */
  limp(item, velocity = ZERO, racer = null) {
    const npc = item.npc;
    if (!npc || npc.ragdoll || npc.gone) return;
    const data = item.kind.ragdoll;
    const def = data.def;
    if (npc.action) {
      npc.action.stop();
      npc.action = null;
    }
    if (!def?.Bodies?.length) {
      this.#gone(npc);
      return;
    }
    const friction = this.race.physicsData?.surfaces?.[def.SurfaceType] ?? 0.5;
    const ragdoll = new Ragdoll(this.race.world, def, friction);
    const rig = new RagdollRig(npc.root, ragdoll);
    npc.place.updateWorldMatrix(true, true);
    const starts = rig.starts();
    // the ragdoll's velocity (0x1400a05c0): the hit's; a car's hit adds a push in its frame and a spin
    const V = [velocity[0], velocity[1], velocity[2]];
    let W = [0, 0, 0];
    if (racer) {
      const B = hitBasis(velocity);
      const lerp = (a, b) => a + (b - a) * Math.random();
      const l = [0, 1, 2].map((i) => lerp(data.minLin[i], data.maxLin[i]));
      for (let i = 0; i < 3; i++) V[i] += B[0][i] * l[0] + B[1][i] * l[1] + B[2][i] * l[2];
      const a = [0, 1, 2].map((i) => lerp(data.minAng[i], data.maxAng[i]) * DEG);
      const R = item.R;
      W = [0, 1, 2].map((i) => R[i * 3] * a[0] + R[i * 3 + 1] * a[1] + R[i * 3 + 2] * a[2]);
    }
    // every body as one rigid thing turning about the first one (0x14029a860)
    const first = starts[def.Bodies[0].Name] ?? gameMatrix(item);
    const c = [first[12], first[13], first[14]];
    const at = (p) => {
      const r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      return [V[0] + W[1] * r[2] - W[2] * r[1], V[1] + W[2] * r[0] - W[0] * r[2], V[2] + W[0] * r[1] - W[1] * r[0]];
    };
    ragdoll.start(starts, at, W, gameMatrix(item));
    npc.ragdoll = ragdoll;
    npc.follow = () => rig.follow(ragdoll);
    this.race.ragdolls?.followers.add(npc.follow);
    npc.time = data.fadeDelay + data.fadeTime;
    this.b.stats.ragdolls = (this.b.stats.ragdolls ?? 0) + 1;
  }

  /** Faded out (0x1400a0550): not drawn, its ragdoll out of the world. */
  #gone(npc) {
    npc.gone = true;
    npc.place.visible = false;
    npc.ragdoll?.stop();
    if (npc.follow) this.race.ragdolls?.followers.delete(npc.follow);
    npc.follow = null;
  }

  dispose() {
    for (const npc of this.list) {
      if (npc.follow) this.race.ragdolls?.followers.delete(npc.follow);
      npc.ragdoll?.stop();
    }
    this.mixer.stopAllAction();
    this.list = [];
  }
}

/** An item's matrix in the game's axes (columns; its scale kept). */
function gameMatrix(item) {
  const R = item.R;
  const s = item.s ?? [1, 1, 1];
  return [R[0] * s[0], R[3] * s[0], R[6] * s[0], 0, R[1] * s[1], R[4] * s[1], R[7] * s[1], 0,
    R[2] * s[2], R[5] * s[2], R[8] * s[2], 0, item.p[0], item.p[1], item.p[2], 1];
}

/** The hit's frame (0x14024eae0 with up = Z): X = f x up, Y = f, Z = X x f; the world's axes when
 * f is none or straight up. Rows X, Y, Z. */
function hitBasis(f) {
  const X = [f[1], -f[0], 0];
  const Z = [X[1] * f[2] - X[2] * f[1], X[2] * f[0] - X[0] * f[2], X[0] * f[1] - X[1] * f[0]];
  const lx = Math.hypot(...X); const lf = Math.hypot(...f); const lz = Math.hypot(...Z);
  if (lx * lx < 1.1754944e-38 || lf * lf < 1.1754944e-38 || lz * lz < 1.1754944e-38) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return [X.map((v) => v / lx), f.map((v) => v / lf), Z.map((v) => v / lz)];
}

/** A clip as the game loops it: with its first keys again at the loop's period (frames / 30 s), so
 * its last frame blends back into its first (as race/track.js's animated props). */
function loopClip(base, play) {
  if (!base || !play.loop || !(play.period > base.duration + 1e-4)) return base ?? null;
  const clip = base.clone();
  clip.tracks = clip.tracks.map((track) => {
    const n = track.times.length;
    if (n < 2) return track;
    const size = track.getValueSize();
    const times = new Float32Array(n + 1);
    times.set(track.times);
    times[n] = play.period;
    const values = new track.values.constructor(track.values.length + size);
    values.set(track.values);
    values.set(track.values.subarray(0, size), n * size);
    return new track.constructor(track.name, times, values);
  });
  clip.duration = play.period;
  return clip;
}
