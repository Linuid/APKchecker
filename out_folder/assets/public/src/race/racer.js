// A car in the race, the player's or an AI racer's: its car, driver and paint (copies from
// garage-models.js), driven by the game's car physics (physics/car.js) and drawn where the
// physics has it: the body between the last two physics steps, the wheels up and down on their
// suspension, spinning with the ground and the front ones steering, the suspension rig's arms
// following the wheels.
import * as THREE from 'three';
import { gameToScene } from '../garage-models.js';
import { DriverAnimator } from './driver-anim.js';
import { setOpacity, setTint } from '../vu-material.js';

// the physics' wheels (the suspension's Corners) and the car model's wheel nodes
const WHEEL_NODES = { Front_L: 'Wheel_FL', Front_R: 'Wheel_FR', Rear_L: 'Wheel_RL', Rear_R: 'Wheel_RR' };
const UP = new THREE.Vector3(0, 1, 0);
const AXLE = new THREE.Vector3(1, 0, 0);

export class Racer {
  /** entry: { car, driver, paint, player } (garage.json entries). */
  constructor(entry, pace) {
    Object.assign(this, entry);
    this.pace = pace;             // the AI's share of the racing line's speed
    this.state = { s: 0, side: 0, off: 0, speed: 0, finished: null };
    this.root = new THREE.Group();
    this.wheels = [];
    this.physics = null;          // its CarPhysics
    this.ai = null;               // its AiDriver (the player's car gets one after the finish)
  }

  async load(models) {
    const [car, driver] = await Promise.all([models.copy(this.car.file), models.copy(this.driver.file)]);
    await models.paint(car.paints, this.paint);
    this.carRoot = car.root;
    this.driverRoot = driver.root;
    this.mixer = driver.mixer;
    this.idle = driver.idle;
    this.clips = driver.clips ?? [];
    this.parts = car.root;
    driver.root.position.copy(gameToScene(this.car.driverOffset));
    car.root.add(driver.root);
    this.root.add(car.root);
    // what the power-ups change in how it looks
    this.hidden = false;              // blinking after being put back
    this.wheelWidth = 1;              // spiked tyres: twice as wide
    this.alpha = 1;                   // how far the picture is into the next physics step
    // the driver as the game animates it: the hands on the wheel with the steering (TurnLR), the
    // start, happy, angry, hit and finish animations (driver-anim.js)
    this.driverAnim = new DriverAnimator(this);
  }

  /** The Skeleton's ghost look (the car and driver drawn see-through in a colour), or back to normal:
   * { opacity, tint: [r, g, b] or null }. The racer's materials become its own the first time. */
  setLook({ opacity, tint }) {
    if (!this.ownMaterials) {
      this.root.traverse((node) => {
        if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map((m) => m.clone()) : node.material.clone();
      });
      this.ownMaterials = true;
    }
    this.root.traverse((node) => {
      if (!node.isMesh) return;
      for (const m of [node.material].flat()) {
        if (!m.uniforms?.uOpacity) continue;
        setOpacity(m, opacity);
        setTint(m, tint ?? [1, 1, 1]);
      }
    });
  }

  /** Plays a driver animation of CarDB's Animations (the dance, the burning) instead of the idle
   * one until stopped; null when the model hasn't that clip. */
  playDriverClip(name) {
    const clip = name && this.clips.find((c) => name.endsWith(c.name));
    if (!clip || !this.mixer) return null;
    this.idle?.stop();
    const action = this.mixer.clipAction(clip).reset().play();
    return {
      stop: () => {
        action.stop();
        this.idle?.reset().play();
      },
    };
  }

  /** Ties the drawn wheels and suspension joints to the physics' wheels. */
  attach(physics) {
    this.physics = physics;
    this.wheels = physics.wheels.map((w) => {
      const node = this.parts.getObjectByName(WHEEL_NODES[w.bone] ?? w.bone);
      const joint = this.parts.getObjectByName(w.bone);
      return {
        physics: w,
        node,
        base: node?.position.clone(),
        baseQ: node?.quaternion.clone(),
        joint: joint !== node ? joint : null,
        jointBase: joint?.position.clone(),
      };
    });
  }

  /** Draws the car where its physics is, `alpha` of the way from the last step to the next. */
  sync(alpha, dt) {
    this.alpha = alpha;
    const pose = this.physics.pose(alpha, POSE);
    // the game's axes to the scene's: (x, y, z) -> (-x, z, y); a quaternion's axis turns the same way
    this.root.position.set(-pose.p[0], pose.p[2], pose.p[1]);
    this.root.quaternion.set(-pose.q[0], pose.q[2], pose.q[1], pose.q[3]);
    this.root.visible = !this.hidden;
    // big tyres (the effect's WheelScale, all ways) and spiked ones (WheelScaleX: wider)
    const size = this.physics.wheelScale;
    for (const w of this.wheels) {
      const p = w.physics;
      if (w.node) {
        w.node.position.copy(w.base);
        w.node.position.y += p.position;
        w.node.quaternion.setFromAxisAngle(UP, p.front ? p.steer : 0).multiply(w.baseQ);
        // the left wheels are the right ones turned round: they spin the other way about their axle
        w.node.quaternion.multiply(TMP_Q.setFromAxisAngle(AXLE, p.left ? p.spin : -p.spin));
        w.node.scale.set(size * this.wheelWidth, size, size);
      }
      if (w.joint) {
        w.joint.position.copy(w.jointBase);
        w.joint.position.y += p.position;
      }
    }
    this.state.speed = this.physics.speed;
    if (!this.ragdolled) this.mixer?.update(dt);     // a thrown driver's bones follow the ragdoll
  }
}

const POSE = { p: [0, 0, 0], q: [0, 0, 0, 1] };
const TMP_Q = new THREE.Quaternion();
