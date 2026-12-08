import * as THREE from 'three';

export const AI_TEAMS = [
  { name: 'LEC #16', team: 'Ferrari',      color: '#dc0000', accent: '#ffd100', lane: 2.2,  pace: 0.91 },
  { name: 'HAM #44', team: 'Mercedes',     color: '#00d2be', accent: '#1a1d24', lane: -2.0, pace: 0.89 },
  { name: 'NOR #4',  team: 'McLaren',      color: '#ff8000', accent: '#111622', lane: 1.4,  pace: 0.87 },
  { name: 'ALO #14', team: 'Aston Martin', color: '#006f62', accent: '#cedc00', lane: -1.6, pace: 0.84 }
];

/**
 * Clone the Red Bull F1 GLB model and apply distinct rival team livery colors
 */
export function cloneRivalCar(baseModel, teamSpec) {
  const clone = baseModel.clone(true);
  const primary = new THREE.Color(teamSpec.color);
  const accent = new THREE.Color(teamSpec.accent);

  clone.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mat = child.material.clone();
    if (mat.name === 'Body') {
      mat.map = null;
      mat.color.copy(primary);
      mat.metalness = 0.32;
      mat.roughness = 0.32;
      mat.needsUpdate = true;
    } else if (mat.name === 'Front Wing') {
      mat.color.copy(accent);
      mat.needsUpdate = true;
    }
    child.material = mat;
  });

  return clone;
}

export class AIRacerController {
  constructor(car, track, teamSpec) {
    this.car = car;
    this.track = track;
    this.baseLane = teamSpec.lane;
    this.pace = teamSpec.pace;
    this.targetLane = teamSpec.lane;
    this.laneTimer = 0;
  }

  computeInput(dt, allCars) {
    const info = this.track.findClosest(this.car.position.x, this.car.position.z, this.car.lastSplineIdx);

    // Look ahead on spline (further ahead at higher speeds)
    const lookAheadSteps = Math.max(4, Math.min(14, Math.round(this.car.speed * 0.16)));
    const targetSample = this.track.sample(info.s + lookAheadSteps);

    // Subtle dynamic lane shift & basic collision avoidance
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 2.0 + Math.random() * 2.5;
      this.targetLane = this.baseLane + (Math.random() - 0.5) * 2.4;
    }

    let avoidOffset = 0;
    for (const other of allCars) {
      if (other === this.car) continue;
      const dx = other.position.x - this.car.position.x;
      const dz = other.position.z - this.car.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 11.0 && dist > 0.1) {
        const rightProj = dx * info.sample.rx + dz * info.sample.rz;
        avoidOffset += rightProj >= 0 ? -2.8 : 2.8;
      }
    }

    const desiredLat = Math.max(-5.2, Math.min(5.2, this.targetLane + avoidOffset));
    const tx = targetSample.x + targetSample.rx * desiredLat;
    const tz = targetSample.z + targetSample.rz * desiredLat;

    // Desired heading toward lookahead target
    const desiredHeading = Math.atan2(-(tx - this.car.position.x), -(tz - this.car.position.z));
    let angleErr = desiredHeading - this.car.heading;
    while (angleErr > Math.PI) angleErr -= Math.PI * 2;
    while (angleErr < -Math.PI) angleErr += Math.PI * 2;

    const steer = Math.max(-1, Math.min(1, angleErr * 2.4));

    // Check upcoming curvature over next 18 samples to brake smoothly for hairpins
    let maxCurv = 0;
    for (let k = 2; k <= 18; k += 2) {
      const sPt = this.track.sample(info.s + k);
      const c = Math.abs(sPt.curv);
      if (c > maxCurv) maxCurv = c;
    }

    // Target cornering speed based on curvature
    const cornerSpeed = Math.max(24, Math.min(this.car.maxSpeed * this.pace, 14.5 / (maxCurv + 0.14)));
    let throttle = 0;
    let brake = 0;
    if (this.car.speed < cornerSpeed) {
      throttle = 1.0;
    } else if (this.car.speed > cornerSpeed + 6.0) {
      brake = Math.min(1.0, (this.car.speed - cornerSpeed) / 18.0);
    }

    const drs = maxCurv < 0.045 && Math.abs(angleErr) < 0.08 && this.car.speed > 45;
    return { throttle, brake, steer, drs };
  }
}
