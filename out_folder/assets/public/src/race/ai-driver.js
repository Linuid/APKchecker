// The AI racers' driving on the game's car physics: throttle and steering, as the game's AI hands
// them to its cars (VuAiDriver, smoothed the same way: a critically damped spring at 10 per
// second). It aims at the racing line a little ahead, in a lane of its own that it changes now
// and then or to get round a car in the way, and holds the speed the line allows there times its
// pace, braking for the bends. (The game's own AI brains and personalities are for later.)
import * as THREE from 'three';
import { smoothCD } from './smooth.js';

const LANE_CHANGE = [2, 6];          // seconds between lane changes
const LOOK = 10;                     // metres ahead a racer watches for cars in its lane
const GAP = 2.6;                     // metres side to side two cars need to pass
const SMOOTH = 10;                   // the game's input smoothing (VuAiDriver)

export class AiDriver {
  /** pace: the share of the line's speed this racer drives at. */
  constructor(line, pace, random = Math.random) {
    this.line = line;
    this.pace = pace;
    this.random = random;
    this.lane = 0;
    this.laneTimer = 0;
    this.out = { throttle: 0, steering: 0, slide: false };
    this.steeringOffset = 0;             // losing control (ai-power-ups.js): added to the steering
    this.smoothed = { throttle: { value: 0, velocity: 0 }, steering: { value: 0, velocity: 0 } };
  }

  /** The controls for this frame. car: its CarPhysics; at: its place along the line
   * ({ s, side }); others: the other racers' { s, side, speed }. */
  drive(car, at, dt, others) {
    const { line } = this;
    const speed = Math.max(0, car.forwardSpeed);
    const room = Math.max(0, line.widthAt(at.s) / 2 - 2);
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.lane = (this.random() * 2 - 1) * room * 0.5;
      this.laneTimer = LANE_CHANGE[0] + this.random() * (LANE_CHANGE[1] - LANE_CHANGE[0]);
    }
    let limit = Math.min(line.speedLimitAt(at.s + speed * 0.5), line.speedLimitAt(at.s + 4)) * this.pace;
    for (const other of others) {
      const ahead = other.s - at.s;
      if (ahead <= 0 || ahead > LOOK || Math.abs(other.side - this.lane) > GAP) continue;
      if (other.speed < speed) {
        const left = other.side - GAP - 0.3;
        const right = other.side + GAP + 0.3;
        this.lane = Math.abs(left) <= room && (Math.abs(right) > room || Math.abs(left - at.side) < Math.abs(right - at.side)) ? left : right;
        this.lane = Math.max(-room, Math.min(room, this.lane));
        this.laneTimer = 1.5;
        if (ahead < 5) limit = Math.min(limit, other.speed);
      }
    }
    // steering: pure pursuit, the turn that arcs onto the aim point, given as the -s|s| x rate
    // the chassis sets (car.js)
    const aim = line.point(at.s + 6 + speed * 0.4, this.lane, TMP);
    const P = car.P;
    const Y = car.Y;
    // the aim point in the game's axes (the line is in the scene's: x -> -x, y <-> z)
    const dx = -aim.x - P[0];
    const dy = aim.z - P[1];
    const fl = Math.hypot(Y[0], Y[1]) || 1;
    const fx = Y[0] / fl; const fy = Y[1] / fl;
    const angle = Math.atan2(fx * dy - fy * dx, fx * dx + fy * dy);     // + to the left
    const wanted = speed > 1 ? (2 * speed * Math.sin(angle)) / Math.max(Math.hypot(dx, dy), 1) : angle;
    const rate = steeringRate(car);
    let steering = rate > 0 ? -Math.sign(wanted) * Math.sqrt(Math.min(1, Math.abs(wanted) / rate)) : 0;
    // throttle: up to the line's speed, braking hard when well over it
    let throttle = 1;
    if (speed > limit + 2) throttle = -1;
    else if (speed > limit) throttle = 0;
    steering = Math.max(-1, Math.min(1, steering + this.steeringOffset));
    this.out.steering = smoothCD(this.smoothed.steering, steering, dt, SMOOTH);
    this.out.throttle = smoothCD(this.smoothed.throttle, throttle, dt, SMOOTH);
    return this.out;
  }
}

/** How fast (rad/s) the car turns at full steering now (car.js' chassis). */
export function steeringRate(car) {
  const c = car.spec.chassis;
  if (!car.contacts) return car.airSteering * (Math.PI / 180) * car.steerFactor;
  const mph = car.speed * 2.2369363;
  const f = Math.min(1, Math.max(0, (mph - c.slowSteeringBoatSpeed) / (c.fastSteeringBoatSpeed - c.slowSteeringBoatSpeed)));
  return ((1 - f) * car.slowSteering + f * car.fastSteering) * (Math.PI / 180) * car.steerFactor;
}

const TMP = new THREE.Vector3();
