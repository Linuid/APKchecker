// Places in the race in the game's axes (X right, Y forward, Z up), as 4x4 matrices stored
// column by column (as three.js stores them): a car, a point on it, a bone of its driver. The
// scene's axes are the game's turned round: (x, y, z) -> (-x, z, y).
const DEG = Math.PI / 180;

export function identity(out = new Array(16)) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

/** out = a b (a after b). */
export function multiply(a, b, out = new Array(16)) {
  const r = TMP_M;
  for (let c = 0; c < 4; c++) {
    for (let row = 0; row < 4; row++) {
      r[c * 4 + row] = a[row] * b[c * 4] + a[4 + row] * b[c * 4 + 1] + a[8 + row] * b[c * 4 + 2] + a[12 + row] * b[c * 4 + 3];
    }
  }
  for (let i = 0; i < 16; i++) out[i] = r[i];
  return out;
}

/** A matrix from a position and a rotation quaternion [x, y, z, w] (and a uniform scale). */
export function compose(p, q, scale = 1, out = new Array(16)) {
  const [x, y, z, w] = q;
  out[0] = (1 - 2 * (y * y + z * z)) * scale; out[1] = 2 * (x * y + z * w) * scale; out[2] = 2 * (x * z - y * w) * scale; out[3] = 0;
  out[4] = 2 * (x * y - z * w) * scale; out[5] = (1 - 2 * (x * x + z * z)) * scale; out[6] = 2 * (y * z + x * w) * scale; out[7] = 0;
  out[8] = 2 * (x * z + y * w) * scale; out[9] = 2 * (y * z - x * w) * scale; out[10] = (1 - 2 * (x * x + y * y)) * scale; out[11] = 0;
  out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
  return out;
}

/** The game's placement of a thing: {X, Y, Z} position and {X, Y, Z} rotation in degrees, turned
 * about X, then Y, then Z (VuTransformComponent's order). */
export function offset(pos = {}, rot = {}, out = new Array(16)) {
  const [cx, sx] = [Math.cos((rot.X ?? 0) * DEG), Math.sin((rot.X ?? 0) * DEG)];
  const [cy, sy] = [Math.cos((rot.Y ?? 0) * DEG), Math.sin((rot.Y ?? 0) * DEG)];
  const [cz, sz] = [Math.cos((rot.Z ?? 0) * DEG), Math.sin((rot.Z ?? 0) * DEG)];
  // Rz Ry Rx, columns
  out[0] = cz * cy; out[1] = sz * cy; out[2] = -sy; out[3] = 0;
  out[4] = cz * sy * sx - sz * cx; out[5] = sz * sy * sx + cz * cx; out[6] = cy * sx; out[7] = 0;
  out[8] = cz * sy * cx + sz * sx; out[9] = sz * sy * cx - cz * sx; out[10] = cy * cx; out[11] = 0;
  out[12] = pos.X ?? 0; out[13] = pos.Y ?? 0; out[14] = pos.Z ?? 0; out[15] = 1;
  return out;
}

/** A car's model origin and rotation as drawn (between physics steps). */
export function carMatrix(physics, alpha, out = new Array(16)) {
  const pose = physics.pose(alpha, TMP_POSE);
  return compose(pose.p, pose.q, 1, out);
}

/** A three.js object's world matrix (scene axes) in the game's axes. */
export function fromScene(elements, out = new Array(16)) {
  // A M A with A = [[-1, 0, 0], [0, 0, 1], [0, 1, 0]]: rows and columns swapped and signed alike
  const s = [-1, 1, 1];
  const map = [0, 2, 1];
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) out[c * 4 + r] = s[r] * s[c] * elements[map[c] * 4 + map[r]];
    out[c * 4 + 3] = 0;
  }
  out[12] = -elements[12]; out[13] = elements[14]; out[14] = elements[13]; out[15] = 1;
  return out;
}

/** A matrix in the game's axes as a three.js Matrix4's elements (scene axes). */
export function toScene(m, out) {
  return fromScene(m, out);        // the axes' change is its own inverse
}

export function position(m) {
  return [m[12], m[13], m[14]];
}

/** Where a pfx sits on a car (CarEffectDB {Name, Bone, Mount, Pos, Rot}, exe 0x1401b7a40): on the
 * driver's bone, on one of the car's mount points, or on the car, offset by Pos and Rot. Returns
 * a function giving its matrix now. */
export function attachment(racer, where = {}) {
  const local = offset(where.Pos, where.Rot);
  const out = new Array(16);
  if (where.Bone) {
    const bone = racer.driverRoot?.getObjectByName(where.Bone);
    if (bone) {
      return () => {
        bone.updateWorldMatrix(true, false);
        return multiply(fromScene(bone.matrixWorld.elements, TMP_B), local, out);
      };
    }
  }
  let base = identity(new Array(16));
  const mount = where.Mount && racer.physics.spec.mounts?.[where.Mount];
  if (mount) {
    base = compose(mount.position, [0, 0, 0, 1], mount.scale, base);
  }
  const full = multiply(base, local, new Array(16));
  return () => multiply(carMatrix(racer.physics, racer.alpha ?? 1, TMP_C), full, out);
}

const TMP_M = new Array(16);
const TMP_B = new Array(16);
const TMP_C = new Array(16);
const TMP_POSE = { p: [0, 0, 0], q: [0, 0, 0, 1] };
