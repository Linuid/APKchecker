// How the AI racers use power-ups, as the game's AI brain does for its class opponents (the Default
// brain; exe VuAiBrain / VuAiBehavior*, E_ai spec). A quick race at 1000 HP races the stage's
// class opponents: personality ClassD, skill 2 (AiPersonalityDB, the Opponents sheet).
// - An AI takes crates as the player does, but throws the power-up away: in its place it picks
//   one of a group that depends on where it is against the player (more than 50 m behind: mostly
//   throwing and seeking; within 50 m: some of everything; more than 50 m ahead: global, dropped
//   things and shields), the one of that group the AIs have used least this race.
// - It uses it ReactionTime x 6..8 s later (skill 2), or sooner when a throwing weapon has another
//   AI car within 80 m ahead, a seeking one 200 m, a shield another AI car within 60 m behind
//   (the player isn't among the cars it watches). A hydra is never used (the brain has nothing
//   for it). Each power-up has a weight (PowerUpWeights, BehaviorWeights: 0 never) that, times
//   Aggro for attacks, is its priority: a new one must beat the last one started, or it is lost.
// - The Death Bat becomes a police chase when the player leads and one flew less than 30 s ago.
// - Rubber band: every BoostFrequency s a boost when the player is over 100 m ahead on a stretch
//   straight enough (bends under BoostBendiness), and one at once after being put back on the
//   track when the player is over 60 m ahead.
// - Losing control: confused or splattered, after its reaction time it steers about at random
//   (a quarter either way) for 4 s.
// Class opponents never use their driver's ability (only the bosses do).
const PACKS = [
  ['Throw', 'Throw', 'Throw', 'Seek', 'LongShot', 'LongShot', 'Global'],     // the player > 50 m ahead
  ['Throw', 'Seek', 'Defense', 'Defense', 'Defense', 'Global', 'Shield'],    // within 50 m
  ['Global', 'Defense', 'Defense', 'Defense', 'Shield'],                     // > 50 m behind
];
const SEPARATION = 50;              // ConstantDB Ai GroupSeparationDistance
const SKILL_DELAY = [[2, 8], [4, 8], [6, 8]];
const KINDS = {                      // behaviour by power-up (VuAiBehaviorFactory 0x140009c60)
  Firework: 'Throw', Fireball: 'Throw', Scattershot: 'Throw', FreezeRay: 'Throw', EarthStrike: 'Throw',
  HomingMissile: 'Seek', Tornado: 'Seek', Lightning: 'Seek', RemoteControl: 'Seek',
  OilSlick: 'Dropped', ChickenCrate: 'Dropped', MysteryCrate: 'Dropped', Fake: 'Dropped', Spring: 'Dropped',
  BasicShield: 'Shield', Toughness: 'Toughness',
  LowGravity: 'Global', BigTires: 'Global', Confusion: 'Global', NitroCar: 'Global', BallChain: 'Global',
  DeathBat: 'LongShot', PoliceChase: 'LongShot', Earthquake: 'LongShot', Boost: 'Boost',
};
const WEIGHT_NAMES = { Throw: 'PowerUpThrow', Seek: 'PowerUpSeek', Dropped: 'PowerUpDropped', Shield: 'PowerUpShield',
  Toughness: 'PowerUpToughness', Global: 'PowerUpGlobal', LongShot: 'PowerUpLongShot', Boost: 'Boost' };
const AGGRESSIVE = new Set(['Throw', 'Seek', 'Global', 'LongShot']);
const HOLD = { Throw: 0.1, Boost: 1 };        // seconds a behaviour stays after it fires (4 otherwise)
const LOSE_CONTROL = 4;

/** What the AI racers share: how often each power-up was used this race, the last Death Bat. */
export class AiPowerUpRace {
  constructor(race, rules, personality) {
    this.race = race;
    this.rules = rules;
    this.personality = personality;
    this.used = {};
    this.lastDeathBat = -Infinity;
    this.groups = Object.fromEntries(rules.groups.map((g) => [g.name, g.powerUps]));
  }

  /** The group's power-up the AIs have used least (0x140018380): the first entry unless one is
   * lower, ties broken at random. */
  leastUsed(group) {
    const names = this.groups[group] ?? [];
    if (!names.length) return null;
    let best = names[0];
    for (const name of names) if ((this.used[name] ?? 0) < (this.used[best] ?? 0)) best = name;
    if ((this.used[best] ?? 0) === (this.used[names[0]] ?? 0)) {
      const ties = names.filter((n) => (this.used[n] ?? 0) === (this.used[best] ?? 0));
      best = ties[Math.floor(Math.random() * ties.length)];
    }
    return best;
  }
}

/** One AI racer's power-up brain. */
export class AiPowerUps {
  constructor(shared, racer, skill = 2) {
    this.shared = shared;
    this.racer = racer;
    this.skill = skill;
    this.active = [];                     // behaviours started or waiting to fire
    this.clock = 0;
    const p = shared.personality;
    this.lastBoost = 10 - (1 + Math.random() * ((p.BoostFrequency ?? 60) - 1));
    this.lose = null;                     // { delay, time }
  }

  get personality() {
    return this.shared.personality;
  }

  /** Each frame while racing: returns nothing; uses power-ups through the car's effects. */
  update(dt) {
    const race = this.shared.race;
    const racer = this.racer;
    this.clock += dt;
    this.#tickBehaviours(dt);
    if (racer.state.finished !== null || racer.physics.crashed) return;
    const candidates = [];
    // a crate's power-up: thrown away, one of the pack's groups chosen instead (0x14000e730)
    const slot = racer.powerUps.slot;
    if (slot.charges > 0 || slot.spinning) {
      Object.assign(slot, { name: null, charges: 0, seq: 0, spinning: false });
      const list = PACKS[this.#pack()];
      const names = list.map((g) => this.shared.leastUsed(g));
      const name = names[Math.floor(Math.random() * names.length)];
      if (name) {
        this.shared.used[name] = (this.shared.used[name] ?? 0) + 1;
        const b = this.#behaviour(name);
        if (b) {
          const [lo, hi] = SKILL_DELAY[Math.min(this.skill, 2)];
          b.delay = (this.personality.ReactionTime ?? 1) * (lo + Math.random() * (hi - lo));
          candidates.push(b);
        }
      }
    }
    // the rubber band's boost (0x14000f1b0)
    const lead = race.player.state.s - racer.state.s;
    const p = this.personality;
    if (this.skill >= 1 && this.clock > this.lastBoost + (p.BoostFrequency ?? 60) && lead > 100
        && racer.physics.boost.count === 0 && race.bendiness(racer) < (p.BoostBendiness ?? 0)) {
      const b = this.#behaviour('Boost');
      if (b) candidates.push(b);
      this.lastBoost = this.clock;
    }
    this.#consider(candidates);
    this.#loseControl(dt);
  }

  /** Put back on the track (0x14003c310): a boost at once when the player is well ahead. */
  recovered() {
    const race = this.shared.race;
    const lead = race.player.state.s - this.racer.state.s;
    if (this.skill >= 1 && lead > 60 && race.bendiness(this.racer) < (this.personality.BoostBendiness ?? 0)) {
      this.racer.effects.apply('Boost', null);
    }
  }

  /** Behind (0), near (1) or ahead of (2) the player. */
  #pack() {
    const gap = this.shared.race.player.state.s - this.racer.state.s;
    if (gap > SEPARATION) return 0;
    if (gap < -SEPARATION) return 2;
    return 1;
  }

  /** A power-up behaviour (VuAiBehavior init 0x140009830): its weight, priority, delay and hold. */
  #behaviour(name) {
    const kind = KINDS[name];
    if (!kind) return null;                                  // the hydra: nothing uses it
    const p = this.personality;
    const weights = Object.assign({}, ...(p.PowerUpWeights ?? []));
    const behaviours = Object.assign({}, ...(p.BehaviorWeights ?? []));
    const w = weights[name] ?? behaviours[WEIGHT_NAMES[kind]] ?? 1;
    const priority = (AGGRESSIVE.has(kind) ? (p.Aggro ?? 1) : 1) * w;
    return { name, kind, priority, delay: (p.ReactionTime ?? 1) * (0.75 + 0.25 * Math.random()), pending: true, hold: HOLD[kind] ?? 4, done: false };
  }

  /** The brain's choice (0x14000dba0): the best candidate starts if it beats the last one started. */
  #consider(candidates) {
    if (!candidates.length) return;
    candidates.sort((a, b) => a.priority - b.priority);
    const best = candidates[candidates.length - 1];
    const last = this.active[this.active.length - 1];
    if ((last ? last.priority * 0.99 : 0) >= best.priority || best.priority <= 1.19e-7) return;
    if (this.active.some((b) => b.name === best.name)) return;
    this.active.push(best);
  }

  #tickBehaviours(dt) {
    for (const b of this.active) {
      if (b.pending) {
        b.delay -= dt;
        if (b.delay <= 0 || this.#early(b)) {
          b.pending = false;
          this.#fire(b);
        }
      } else {
        b.hold -= dt;
        if (b.hold <= 1e-6) b.done = true;
      }
    }
    this.active = this.active.filter((b) => !b.done);
  }

  /** Throw: another AI car 0..80 m ahead; seek: 0..200 m ahead; shield: 0..60 m behind. */
  #early(b) {
    const race = this.shared.race;
    const me = this.racer.state.s;
    const within = (lo, hi) => race.racers.some((r) => r !== this.racer && !r.player && r.state.s - me > lo && r.state.s - me < hi);
    if (b.kind === 'Throw') return within(0, 80);
    if (b.kind === 'Seek') return within(0, 200);
    if (b.kind === 'Shield') return race.racers.some((r) => r !== this.racer && !r.player && me - r.state.s > 0 && me - r.state.s < 60);
    return false;
  }

  /** Uses it (0x140015220), the Death Bat rule first (0x1400150a0). */
  #fire(b) {
    const race = this.shared.race;
    let name = b.name;
    if (name === 'Boost' && this.racer.physics.boost.count > 0) { b.hold = 0.1; return; }
    if (name === 'DeathBat') {
      const leader = race.leader();
      if (leader === race.player && race.clock < this.shared.lastDeathBat + (race.rules.ai?.DeathBatFrequency ?? 30)) name = 'PoliceChase';
      else this.shared.lastDeathBat = race.clock;
    }
    this.racer.effects.apply(name, null);
  }

  /** LoseControl (0x14000ef50): confused or splattered, after ReactionTime x 0.75..1, the steering
   * wanders a quarter either way for 4 s. */
  #loseControl(dt) {
    const effects = this.racer.effects;
    const hit = effects.counts.confused > 0 || effects.has('VuCarSplatEffect');
    if (!this.lose && hit) this.lose = { delay: (this.personality.ReactionTime ?? 1) * (0.75 + 0.25 * Math.random()), time: LOSE_CONTROL };
    const ai = this.racer.ai;
    if (!this.lose || !ai) return;
    if (this.lose.delay > 0) { this.lose.delay -= dt; return; }
    this.lose.time -= dt;
    ai.steeringOffset = this.lose.time > 0 ? (2 * Math.random() - 1) * 0.25 : 0;
    if (this.lose.time <= 0) this.lose = null;
  }
}
