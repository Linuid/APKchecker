// What every power-up effect on a car does, as the game's VuCarEffect does it (exe 0x140047b50,
// 0x140047e10, 0x140048950), whatever the effect (CarEffectDB, one entry per effect):
// - It lasts Duration seconds (0: a single frame). Applied again while it lasts, ReapplyType says
//   what happens: Replace (the default) starts the time again, Stack adds the time, Ignore does
//   nothing (car-effects.js).
// - Starting: the player sees who hit them and with what (HitNotification, when another car did
//   it); StartSfx and StartPfx play (again on every re-apply); LoopingSfx and LoopingPfx run while it
//   lasts, on the car, one of its mount points or a bone of its driver.
// - A SplatPfx covers the player's view: an effect SplatPfxDist (8 m) in front of their camera.
// - In its last SoftKillTime seconds its looping pfx and splat stop making new particles.
// - Ending: EndSfx and EndPfx play; ShatterData throws the pieces of the ice cube about.
import { attachment, multiply, offset, carMatrix, position } from '../space.js';

export class CarEffect {
  /** controller: the car's CarEffects; name: the CarEffectDB entry; db: its values. */
  constructor(controller, name, db) {
    this.controller = controller;
    this.race = controller.race;
    this.racer = controller.racer;
    this.car = controller.racer.physics;
    this.name = name;
    this.db = db;
    this.attacker = null;             // the racer who did it, if a car did
    this.reapply = 'Replace';
    this.remaining = 0;
    this.softKill = 0;
    this.loopSfx = null;
    this.loopPfx = null;
    this.splat = null;
  }

  /** Once, when the effect starts on the car (0x140047b50). */
  create(db, name) {
    this.reapply = db.ReapplyType ?? 'Replace';
    if (db.HitNotification && this.attacker && this.racer.player) {
      this.race.powerUpHud?.hit(this.attacker.driver.portrait, `${db.HitNotification.replace(/^UI\/Powerup\//, 'ui/powerups/').replace(/^UI\/CharacterAbility\//, 'ui/abilities/')}.png`);
    }
    this.onStart(db);
  }

  /** When it starts and every time it is applied again (0x140047e10). */
  apply(db) {
    this.db = db;
    const race = this.race;
    if (db.StartSfx) race.sounds.play(db.StartSfx, () => this.#carPosition());
    if (db.StartPfx) race.pfx?.start(db.StartPfx.Name, { follow: attachment(this.racer, db.StartPfx) });
    if (db.LoopingSfx !== this.loopSfxName) {
      this.loopSfx?.stop();
      this.loopSfx = db.LoopingSfx ? race.sounds.play(db.LoopingSfx, () => this.#carPosition()) : null;
      this.loopSfxName = db.LoopingSfx;
    }
    const loop = db.LoopingPfx;
    if (loop?.Name !== this.loopPfxName || this.loopPfxDying) {
      this.loopPfx?.stop(loop?.Name !== this.loopPfxName ? false : true);
      this.loopPfx = loop?.Name ? race.pfx?.start(loop.Name, { follow: attachment(this.racer, loop) }) ?? null : null;
      this.loopPfxName = loop?.Name;
      this.loopPfxDying = false;
    }
    if (db.SplatPfx !== this.splatName || this.splatDying) {
      this.splat?.stop(false);
      this.splat = db.SplatPfx && this.racer.player ? race.pfx?.start(db.SplatPfx, { follow: () => this.#splatMatrix() }) ?? null : null;
      this.splatName = db.SplatPfx;
      this.splatDistance = db.SplatPfxDist ?? 0;
      this.splatDying = false;
    }
    this.softKill = db.SoftKillTime ?? 0;
    this.remaining = this.reapply === 'Stack' ? this.remaining + (db.Duration ?? 0) : (db.Duration ?? 0);
    this.onApply(db);
  }

  /** Each frame (the controller's tick, 0x140059940): true while it lasts. */
  tick(dt) {
    if (this.remaining < this.softKill) {
      if (this.loopPfx && !this.loopPfxDying) { this.loopPfx.stop(true); this.loopPfxDying = true; }
      if (this.splat && !this.splatDying) { this.splat.stop(true); this.splatDying = true; }
    }
    this.onTick(dt);
    this.remaining -= dt;
    return this.remaining > 0;
  }

  /** When it ends, or the car is put back on the track (hard: its looping pfx goes at once). */
  stop(hard = false) {
    this.onStop();
    this.loopSfx?.stop();
    this.loopSfx = null;
    const db = this.db;
    if (db.EndSfx) this.race.sounds.play(db.EndSfx, position(carMatrix(this.car, 1, TMP)));
    this.loopPfx?.stop(!hard);
    this.loopPfx = null;
    if (db.EndPfx) this.race.pfx?.start(db.EndPfx.Name ?? db.EndPfx, { matrix: attachment(this.racer, typeof db.EndPfx === 'object' ? db.EndPfx : {})() });
    this.splat?.stop(false);
    this.splat = null;
    if (db.ShatterData) this.race.props?.shatter(this.racer, db.ShatterData);
  }

  // what each kind of effect does (the game's virtual functions)
  onStart(db) {}
  onApply(db) {}
  onTick(dt) {}
  onPhysicsStep(h) {}
  onStop() {}

  #carPosition() {
    return position(carMatrix(this.car, 1, TMP));
  }

  /** The splat: SplatPfxDist in front of the player's camera, facing as it does (0x140047e10). */
  #splatMatrix() {
    const camera = this.race.cameraMatrix();          // game axes
    return multiply(camera, offset({ Y: this.splatDistance }), this.splatOut ??= new Array(16));
  }
}

const TMP = new Array(16);
