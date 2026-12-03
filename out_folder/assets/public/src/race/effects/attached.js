// The power-ups that hang a ragdoll on the car they hit (B_victims 4 and 5):
// - The ball and chain (VuCarAttachRagdollEffect, exe 0x1400459b0): its ragdoll (RagdollDB
//   PowerUp_BallChain, a 500 kg ball on four 50 kg links) drops from above the car's BallChain
//   mount point, its Root welded there, every body moving as that point of the car does. For
//   Duration seconds the car tows it; its weight is all that slows the car. Hit again, only the
//   time starts again.
// - The remote control (VuCarRemoteControlEffect, 0x14004b6f0): an antenna (PowerUp_RemoteControl)
//   on the car's RemoteControl mount point, sparking at its tip (RagdollPfx). Once every driver
//   has decided (the game's PostDecision tick), the car steers and accelerates as the car that
//   sent it does, for as long as that car's camera sees this one's middle; out of its sight, the
//   effect ends.
import { RagdollRig, invert } from '../ragdoll.js';
import { carMatrix, compose, fromScene, identity, multiply, offset } from '../space.js';
import { register } from './car-effects.js';
import { CarEffect } from './effect.js';

/** Hangs ragdoll db.Ragdoll on the car at mount point db.MountPoint, welded by body
 * db.AttachedBody, drawn as db.ModelAsset. Returns { name, model(), remove() } or null. */
function hang(effect, db) {
  const { race, racer, car } = effect;
  const ragdoll = race.ragdolls.kit(racer, db.Ragdoll);
  if (!ragdoll) return null;
  const at = car.spec.mounts?.[db.MountPoint]?.position ?? [0, 0, 0];
  const model = multiply(carMatrix(car, 1, new Array(16)), compose(at, [0, 0, 0, 1], 1, new Array(16)), new Array(16));
  const { P, V, W } = car;
  const velocity = (p) => [
    V[0] + W[1] * (p[2] - P[2]) - W[2] * (p[1] - P[1]),
    V[1] + W[2] * (p[0] - P[0]) - W[0] * (p[2] - P[2]),
    V[2] + W[0] * (p[1] - P[1]) - W[1] * (p[0] - P[0]),
  ];
  ragdoll.start(null, velocity, [...W], model);
  // welded at the mount point, seen from the car's body (its centre of mass, the car's axes)
  const com = car.com;
  ragdoll.weld(car.body, db.AttachedBody ?? 'Root', compose([at[0] - com[0], at[1] - com[1], at[2] - com[2]], [0, 0, 0, 1], 1, new Array(16)));
  const handle = race.props.place(db.ModelAsset, identity(new Array(16)));
  let rig = null;
  // drawn with the car: the bodies seen from where the car is drawn, not where its physics is
  const drawn = new Array(16);
  const now = new Array(16);
  const correction = new Array(16);
  const follow = () => {
    if (!rig || !ragdoll.active) return;
    multiply(carMatrix(car, racer.alpha ?? 1, drawn), invert(carMatrix(car, 1, now), now), correction);
    rig.follow(ragdoll, correction);
  };
  handle.onLoad = (m) => {
    rig = new RagdollRig(m.root, ragdoll);
    follow();
  };
  race.ragdolls.followers.add(follow);
  return {
    name: db.Ragdoll,
    model: () => handle.model,
    remove() {
      race.ragdolls.followers.delete(follow);
      ragdoll.stop();
      handle.remove();
    },
  };
}

class VuCarAttachRagdollEffect extends CarEffect {
  onApply(db) {
    if (this.hung && this.hung.name === db.Ragdoll) return;      // hit again: only the time again
    this.hung?.remove();
    this.hung = hang(this, db);
  }

  onStop() {
    this.hung?.remove();
    this.hung = null;
  }
}

class VuCarRemoteControlEffect extends VuCarAttachRagdollEffect {
  onStart() {
    this.controller.control = (input) => this.#control(input);
  }

  onApply(db) {
    const fresh = this.hung?.name !== db.Ragdoll;
    super.onApply(db);
    const p = db.RagdollPfx;
    if ((fresh || !this.sparks) && p?.Name) {
      this.sparks?.stop(true);
      this.sparks = this.race.pfx?.start(p.Name, { follow: () => this.#tip(p) }) ?? null;
    }
  }

  onStop() {
    this.sparks?.stop(true);
    this.sparks = null;
    this.controller.control = null;
    super.onStop();
  }

  /** The car's input once every driver has decided: the sender's steering (its own steering sign
   * in it, none while it can't drive) and throttle, while the sender's camera sees this car. */
  #control(input) {
    const sender = this.attacker;
    if (!sender?.physics?.input || this.remaining <= 0) return input;
    if (!this.race.eyeOf(sender).sees(this.car.P)) {
      this.remaining = 0;
      return input;
    }
    return { ...input, steering: sender.physics.steering, throttle: sender.physics.throttleInput };
  }

  /** The antenna's tip: the model's bone RagdollPfx names, offset by its Pos and Rot. */
  #tip(p) {
    this.tipOut ??= new Array(16);
    const bone = this.hung?.model()?.root.getObjectByName(p.Bone);
    if (!bone) return carMatrix(this.car, this.racer.alpha ?? 1, this.tipOut);
    bone.updateWorldMatrix(true, false);
    return multiply(fromScene(bone.matrixWorld.elements, TMP), offset(p.Pos, p.Rot, TMP_O), this.tipOut);
  }
}

const TMP = new Array(16);
const TMP_O = new Array(16);

register({ VuCarAttachRagdollEffect, VuCarRemoteControlEffect });
