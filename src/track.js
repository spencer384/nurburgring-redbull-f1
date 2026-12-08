import * as THREE from 'three';

export class TrackSystem {
  constructor(data) {
    this.name = data.name;
    this.totalLength = data.totalLength;
    this.trackWidth = data.trackWidth;
    this.halfWidth = data.trackWidth * 0.5;
    this.curbWidth = data.curbWidth;
    this.barrierDist = data.barrierDist;
    this.points = data.points;
    this.n = data.points.length;
    this.sectors = data.sectors || [0, Math.floor(this.n / 3), Math.floor((2 * this.n) / 3)];
    this.segLength = this.totalLength / this.n;
  }

  getPoint(idx) {
    const i = ((idx % this.n) + this.n) % this.n;
    return this.points[i];
  }

  /**
   * Sample smooth interpolated position, tangent, right vector & curvature at continuous index s in [0, n)
   */
  sample(s) {
    const wrapped = ((s % this.n) + this.n) % this.n;
    const i0 = Math.floor(wrapped);
    const i1 = (i0 + 1) % this.n;
    const t = wrapped - i0;
    const p0 = this.points[i0];
    const p1 = this.points[i1];

    const x = p0.x + (p1.x - p0.x) * t;
    const y = p0.y + (p1.y - p0.y) * t;
    const z = p0.z + (p1.z - p0.z) * t;

    let tx = p0.tx + (p1.tx - p0.tx) * t;
    let ty = p0.ty + (p1.ty - p0.ty) * t;
    let tz = p0.tz + (p1.tz - p0.tz) * t;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;

    const rx = -tz;
    const rz = tx;
    const curv = p0.curv + (p1.curv - p0.curv) * t;

    return { x, y, z, tx, ty, tz, rx, rz, curv, s: wrapped };
  }

  /**
   * Find closest spline sample to (x, z), using optional hint index for O(1) lookup
   */
  findClosest(x, z, hintIdx = -1) {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIdx >= 0) {
      const windowSize = 26;
      for (let off = -windowSize; off <= windowSize; off++) {
        const i = ((hintIdx + off) % this.n + this.n) % this.n;
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      // Fallback to global search if car jumped far away
      if (bestDistSq > 1600) {
        hintIdx = -1;
      }
    }

    if (hintIdx < 0) {
      for (let i = 0; i < this.n; i++) {
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    // Refine fractional position along segment
    const p = this.points[bestIdx];
    const pNext = this.points[(bestIdx + 1) % this.n];
    const segX = pNext.x - p.x;
    const segZ = pNext.z - p.z;
    const segLenSq = segX * segX + segZ * segZ || 1;
    const proj = ((x - p.x) * segX + (z - p.z) * segZ) / segLenSq;
    const frac = Math.max(-0.5, Math.min(1.0, proj));
    const s = ((bestIdx + frac) % this.n + this.n) % this.n;
    const sample = this.sample(s);

    // Signed lateral offset (+right, -left)
    const dx = x - sample.x;
    const dz = z - sample.z;
    const lateral = dx * sample.rx + dz * sample.rz;

    // Surface classification
    const absLat = Math.abs(lateral);
    let surface = 'TRACK';
    if (absLat > this.halfWidth + this.curbWidth) {
      surface = 'GRASS';
    } else if (absLat > this.halfWidth) {
      surface = 'CURB';
    }

    return {
      idx: bestIdx,
      s,
      sample,
      lateral,
      absLat,
      surface,
      distToBarrier: this.barrierDist - 1.3 - absLat
    };
  }

  /**
   * Compute heading angle (Y rotation in Three.js where -Z is forward) from tangent
   */
  static headingFromTangent(tx, tz) {
    return Math.atan2(-tx, -tz);
  }

  /**
   * Get starting grid position & heading for slot (0 = pole, 1 = P2, ...)
   */
  getGridSlot(slotIndex) {
    const backMeters = 8.0 + slotIndex * 8.0;
    const backSamples = backMeters / this.segLength;
    const s = ((this.n - backSamples) % this.n + this.n) % this.n;
    const sample = this.sample(s);
    const latOffset = slotIndex % 2 === 0 ? -3.2 : 3.2;
    return {
      x: sample.x + sample.rx * latOffset,
      y: sample.y + 0.02,
      z: sample.z + sample.rz * latOffset,
      heading: TrackSystem.headingFromTangent(sample.tx, sample.tz),
      s
    };
  }
}
