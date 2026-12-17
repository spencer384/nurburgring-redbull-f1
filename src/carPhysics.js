import * as THREE from 'three';

export class CarPhysics {
  constructor(meshGroup, track, options = {}) {
    this.group = meshGroup;
    this.track = track;
    this.name = options.name || 'VER #1';
    this.teamColor = options.teamColor || '#1e41ff';
    this.isPlayer = Boolean(options.isPlayer);

    // 2D World-space kinematics (true velocity vector for realistic slip angle & drift)
    this.position = new THREE.Vector3();
    this.vx = 0;
    this.vz = 0;
    this.heading = 0;       // Y-rotation: 0 faces -Z
    this.yawRate = 0;       // rad/s
    this.speed = 0;         // signed longitudinal speed (m/s)
    this.lateralSpeed = 0;  // local lateral slip velocity (m/s)
    this.slipIntensity = 0; // 0..1 for tire screech & feel
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.drsActive = false;
    this.surface = 'TRACK';

    // Suspension pitch/roll state
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.trackSlopePitch = 0;
    this.prevSpeed = 0;

    // Race progress
    this.lap = 1;
    this.totalLaps = options.totalLaps || 3;
    this.lastSplineIdx = 0;
    this.splineS = 0;
    this.progress = 0;
    this.currentLapTime = 0;
    this.bestLapTime = Infinity;
    this.finished = false;
    this.finishTime = 0;
    this.passedHalfway = false;

    // Realistic F1 Physics Parameters (800 kg modern F1 car scaled for responsive keyboard play)
    this.mass = 800;
    this.wheelbase = 3.31;
    this.maxSpeed = options.maxSpeed || 89.0;     // ~320 km/h
    this.drsBonus = 10.5;                         // +38 km/h DRS boost
    this.engineForce = options.engineForce || 27500; // N (high low-end hybrid torque)
    this.brakeForce = 44000;                      // N (~5.5G F1 carbon braking with aero)
    this.perfMult = options.perfMult || 1.0;      // AI difficulty scaling (1.0 for player)
    this.maxSteer = 0.46;                         // rad (~26 deg front wheel lock)
    this.wheelRadius = 0.355;

    // Locate wheels & body
    this.wheels = { fl: null, fr: null, rl: null, rr: null };
    this.bodyMesh = null;
    this.group.traverse((child) => {
      if (child.name === 'Wheel_FL') this.wheels.fl = child;
      if (child.name === 'Wheel_FR') this.wheels.fr = child;
      if (child.name === 'Wheel_RL') this.wheels.rl = child;
      if (child.name === 'Wheel_RR') this.wheels.rr = child;
      if (child.name === 'F1_Body') this.bodyMesh = child;
    });
    for (const w of Object.values(this.wheels)) {
      if (w) w.rotation.order = 'YXZ';
    }
  }

  placeOnGrid(slotIndex) {
    const slot = this.track.getGridSlot(slotIndex);
    this.position.set(slot.x, slot.y, slot.z);
    this.heading = slot.heading;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.prevSpeed = 0;
    this.lateralSpeed = 0;
    this.yawRate = 0;
    this.slipIntensity = 0;
    this.steerAngle = 0;
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.drsActive = false;
    this.lap = 1;
    this.finished = false;
    this.finishTime = 0;
    this.currentLapTime = 0;
    this.bestLapTime = Infinity;
    this.passedHalfway = false;
    this.lastSplineIdx = Math.floor(slot.s);
    this.splineS = slot.s;
    this.progress = (slot.s - this.track.n) / this.track.n;
    this.syncMesh(0);
  }

  resetToTrack() {
    const info = this.track.findClosest(this.position.x, this.position.z, this.lastSplineIdx);
    this.position.set(info.sample.x, info.sample.y + 0.04, info.sample.z);
    this.heading = Math.atan2(-info.sample.tx, -info.sample.tz);
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.lateralSpeed = 0;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.syncMesh(0);
  }

  update(dt, input, raceStarted) {
    if (!raceStarted) {
      this.vx = 0;
      this.vz = 0;
      this.speed = 0;
      this.lateralSpeed = 0;
      this.yawRate = 0;
      this.steerAngle = 0;
      this.drsActive = false;
      this.slipIntensity = 0;
      this.syncMesh(dt);
      return this.track.findClosest(this.position.x, this.position.z, this.lastSplineIdx);
    }

    if (this.finished) {
      input = { throttle: 0, brake: 0, steer: 0, drs: false };
      this.vx *= Math.max(0, 1 - dt * 1.4);
      this.vz *= Math.max(0, 1 - dt * 1.4);
    } else {
      this.currentLapTime += dt;
    }

    const trackInfo = this.track.findClosest(this.position.x, this.position.z, this.lastSplineIdx);
    this.surface = trackInfo.surface;

    // Car local basis vectors (forward = -Z rotated by heading, right = +X rotated by heading)
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    // Decompose world velocity into local longitudinal & lateral components
    let vLong = this.vx * fx + this.vz * fz;
    let vLat = this.vx * rx + this.vz * rz;
    const speedMag = Math.hypot(vLong, vLat);

    // DRS availability (allowed on track at > 100 km/h; slightly reduces rear downforce!)
    this.drsActive = Boolean(input.drs && vLong > 28 && this.surface !== 'GRASS' && !this.finished);

    // Surface grip & rolling resistance multipliers
    let gripMult = 1.0;
    let rollDrag = 1.8;
    if (this.surface === 'CURB') {
      gripMult = 0.88;
      rollDrag = 2.6;
    } else if (this.surface === 'GRASS') {
      gripMult = 0.60;
      // Low rolling resistance at crawl speeds so car ALWAYS recovers effortlessly from grass
      rollDrag = speedMag < 10.0 ? 2.5 : 8.5;
    }

    // 1. Snappy, low-latency progressive steering
    const speedSteerCurve = 1.0 / (1.0 + 0.00026 * vLong * vLong + 0.011 * Math.abs(vLong));
    const targetSteer = input.steer * this.maxSteer * speedSteerCurve;
    const steerSpeed = Math.abs(targetSteer) > Math.abs(this.steerAngle) ? 16.0 : 22.0;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerSpeed);

    // 2. Aerodynamic Downforce & Drag (scales with v^2 — true F1 high-speed cornering grip!)
    const vSq = vLong * vLong;
    const downforceCoeff = this.drsActive ? 1.55 : 2.15;
    const aeroDownforce = downforceCoeff * vSq; // N
    const totalNormalLoad = this.mass * 9.81 + aeroDownforce; // N

    const dragCoeff = this.drsActive ? 0.82 : 1.08;
    const aeroDragAccel = (dragCoeff * vSq) / this.mass;

    // 3. Longitudinal Forces (Engine Torque Curve + Carbon Brakes + Friction Circle)
    let longAccel = 0;
    const effMaxSpeed = this.maxSpeed * this.perfMult;
    const topSpeed = (this.surface === 'GRASS' ? effMaxSpeed * 0.62 : effMaxSpeed) + (this.drsActive ? this.drsBonus * Math.max(0.6, this.perfMult) : 0);

    if (input.throttle > 0) {
      const speedRatio = Math.max(0, vLong / Math.max(1, topSpeed));
      const powerCurve = Math.max(0.28, 1.0 - 0.62 * speedRatio * speedRatio);
      const drsPower = this.drsActive ? 1.14 : 1.0;
      const throttleGrip = this.surface === 'GRASS' ? 0.78 : gripMult;
      // Slight traction reduction if steering sharply at low speed (friction circle)
      const tractionPenalty = 1.0 - Math.min(0.22, Math.abs(this.steerAngle) * 0.45);
      longAccel += (this.engineForce / this.mass) * this.perfMult * input.throttle * powerCurve * drsPower * throttleGrip * tractionPenalty;
    }

    if (input.brake > 0) {
      if (vLong > 0.6) {
        // Aero-assisted F1 carbon braking (stronger at high speed due to downforce!)
        const aeroBrakeFactor = 1.0 + Math.min(0.55, aeroDownforce / 16000);
        const brakeDecel = (this.brakeForce / this.mass) * input.brake * gripMult * aeroBrakeFactor;
        longAccel -= brakeDecel;
        if (vLong + longAccel * dt < 0) longAccel = -vLong / Math.max(dt, 0.001);
      } else {
        // Responsive reverse gear
        longAccel -= 16.5 * input.brake;
      }
    }

    // Apply aero drag, engine braking & rolling resistance
    if (Math.abs(vLong) > 0.05) {
      longAccel -= Math.sign(vLong) * (aeroDragAccel + rollDrag);
    } else if (input.throttle === 0 && input.brake === 0) {
      vLong = 0;
    }

    vLong += longAccel * dt;
    if (vLong > topSpeed) vLong -= (vLong - topSpeed) * Math.min(1, dt * 3.5);
    if (vLong < -18.0) vLong = -18.0;

    // 4. Lateral Tire Physics & Bicycle Yaw Dynamics (Realistic Cornering, Grip Limit & Slip Angle)
    // Dynamic weight transfer: braking loads front tires (sharper turn-in), throttle loads rear tires
    const weightTransferFront = input.brake > 0.1 ? 1.14 : (input.throttle > 0.5 ? 0.94 : 1.0);

    // Kinematic target yaw rate from Ackermann steering geometry
    const ackermannYaw = (vLong / this.wheelbase) * Math.tan(this.steerAngle) * 1.42;

    // Max lateral G available from mechanical + aerodynamic downforce grip
    const gripPerfScale = this.perfMult > 1.0 ? (1.0 + (this.perfMult - 1.0) * 1.4) : Math.max(0.75, this.perfMult);
    const maxLatAccel = (totalNormalLoad / this.mass) * 1.85 * gripMult * weightTransferFront * gripPerfScale;
    const requestedLatAccel = Math.abs(ackermannYaw * vLong);

    // Understeer saturation if driver enters a corner too fast (exceeds tire friction circle)
    let gripScale = 1.0;
    if (requestedLatAccel > maxLatAccel && requestedLatAccel > 1.0) {
      gripScale = Math.max(0.45, maxLatAccel / requestedLatAccel);
    }

    // Crisp F1 chassis yaw response (zero sluggish input feel)
    const targetYawRate = ackermannYaw * gripScale;
    const yawResponsiveness = 14.5 * gripMult;
    this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * yawResponsiveness);

    // Subtle lift-off / DRS oversteer character in fast corners
    if (this.drsActive && Math.abs(this.steerAngle) > 0.14 && vLong > 45) {
      this.yawRate += Math.sign(this.steerAngle) * 0.25 * dt;
    }

    this.heading += this.yawRate * dt;

    // Lateral velocity induced by cornering centripetal force vs tire cornering stiffness
    const corneringForce = -this.yawRate * vLong * 0.28;
    const tireLateralStiffness = (11.5 + (aeroDownforce / 3500)) * gripMult;
    vLat += corneringForce * dt;
    vLat *= Math.exp(-tireLateralStiffness * dt);

    // Clamp excessive lateral slide so keyboard driving remains controllable & fun
    const maxSlide = Math.max(2.0, Math.abs(vLong) * 0.24);
    vLat = Math.max(-maxSlide, Math.min(maxSlide, vLat));

    // Compute slip intensity (0..1) for tire screech audio & telemetry
    const slipRatio = speedMag > 8 ? Math.min(1.0, (Math.abs(vLat) / (speedMag * 0.14)) + Math.max(0, 1 - gripScale) * 1.3) : 0;
    this.slipIntensity += (slipRatio - this.slipIntensity) * Math.min(1, dt * 10);

    // Reconstruct world velocity from updated local components & new heading
    const nfx = -Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = -Math.sin(this.heading);

    this.vx = nfx * vLong + nrx * vLat;
    this.vz = nfz * vLong + nrz * vLat;
    this.speed = vLong;
    this.lateralSpeed = vLat;

    // Integrate world position
    this.position.x += this.vx * dt;
    this.position.z += this.vz * dt;

    // 5. Track Height, Elevation Slope & Barrier Collision
    const postInfo = this.track.findClosest(this.position.x, this.position.z, trackInfo.idx);
    this.position.y += (postInfo.sample.y + 0.02 - this.position.y) * Math.min(1, dt * 20.0);

    // Track elevation pitch angle (car nose tilts uphill/downhill naturally on Eifel slopes!)
    const forwardDotTrack = nfx * postInfo.sample.tx + nfz * postInfo.sample.tz;
    const targetSlopePitch = Math.asin(Math.max(-0.25, Math.min(0.25, postInfo.sample.ty * forwardDotTrack)));
    this.trackSlopePitch += (targetSlopePitch - this.trackSlopePitch) * Math.min(1, dt * 8.0);

    // Barrier collision clamp & smooth wall-slide deflection (exact 1:1 visual barrier match, no wall-sticking)
    this.wallHitIntensity = 0;
    const maxLat = Math.max(this.track.halfWidth + 0.6, this.track.barrierDist - 1.15);
    if (Math.abs(postInfo.lateral) > maxLat) {
      const sign = Math.sign(postInfo.lateral);
      this.position.x = postInfo.sample.x + postInfo.sample.rx * (sign * (maxLat - 0.04));
      this.position.z = postInfo.sample.z + postInfo.sample.rz * (sign * (maxLat - 0.04));

      // Cancel outward velocity component along barrier normal with smooth slide friction
      const vOut = (this.vx * postInfo.sample.rx + this.vz * postInfo.sample.rz) * sign;
      if (vOut > 0) {
        this.wallHitIntensity = Math.min(1.0, vOut / 18.0);
        this.vx -= postInfo.sample.rx * sign * vOut * 1.12;
        this.vz -= postInfo.sample.rz * sign * vOut * 1.12;
        const scrapeFriction = Math.max(0.76, 0.92 - this.wallHitIntensity * 0.14);
        this.vx *= scrapeFriction;
        this.vz *= scrapeFriction;
        this.speed = this.vx * nfx + this.vz * nfz;
        this.lateralSpeed *= 0.25;
        this.yawRate *= 0.35;
      }

      // Gently align car along wall tangent only when moving forward
      if (this.speed > 2.0) {
        const headingOutward = (nfx * postInfo.sample.rx + nfz * postInfo.sample.rz) * sign;
        if (headingOutward > 0.04) {
          const trackHeading = Math.atan2(-postInfo.sample.tx, -postInfo.sample.tz);
          let diff = trackHeading - this.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.heading += diff * 0.18;
        }
      }
    }

    // 6. Stiff F1 Carbon Suspension Pitch (subtle brake dive) & Roll (minimal <0.7 deg F1 flat cornering)
    const measuredLongAccel = (this.speed - this.prevSpeed) / Math.max(dt, 0.008);
    this.prevSpeed = this.speed;
    const targetPitch = Math.max(-0.014, Math.min(0.010, measuredLongAccel * 0.00028));
    const latG = this.yawRate * this.speed;
    const targetRoll = Math.max(-0.012, Math.min(0.012, -latG * 0.00032));
    this.pitchAngle += (targetPitch - this.pitchAngle) * Math.min(1, dt * 12);
    this.rollAngle += (targetRoll - this.rollAngle) * Math.min(1, dt * 12);

    // Lap progress & visual sync
    this.updateLapProgress(postInfo);
    this.wheelSpin -= (this.speed * dt) / this.wheelRadius;
    this.syncMesh(dt);

    return postInfo;
  }

  updateLapProgress(info) {
    const n = this.track.n;
    const prev = this.lastSplineIdx;
    const curr = info.idx;

    if (curr > n * 0.35 && curr < n * 0.75) {
      this.passedHalfway = true;
    }

    if (prev > n * 0.85 && curr < n * 0.15 && this.passedHalfway) {
      if (this.currentLapTime > 12.0) {
        if (this.currentLapTime < this.bestLapTime) {
          this.bestLapTime = this.currentLapTime;
        }
        this.currentLapTime = 0;
        this.passedHalfway = false;
        this.lap += 1;
        if (this.lap > this.totalLaps && !this.finished) {
          this.finished = true;
          this.lap = this.totalLaps;
        }
      }
    }

    this.lastSplineIdx = curr;
    this.splineS = info.s;

    const normS = info.s / n;
    const adjustedNorm = (!this.passedHalfway && normS > 0.85 && this.lap === 1) ? normS - 1.0 : normS;
    this.progress = (this.lap - 1) + adjustedNorm + (this.finished ? 1.0 : 0.0);
  }

  syncMesh(dt) {
    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.trackSlopePitch, this.heading, 0);

    // Realistic suspension dive, squat & cornering roll on F1 chassis
    if (this.bodyMesh) {
      this.bodyMesh.rotation.x = this.pitchAngle;
      this.bodyMesh.rotation.z = this.rollAngle;
    }

    if (this.wheels.fl) {
      this.wheels.fl.rotation.y = this.steerAngle * 1.2;
      this.wheels.fl.rotation.x = this.wheelSpin;
    }
    if (this.wheels.fr) {
      this.wheels.fr.rotation.y = this.steerAngle * 1.2;
      this.wheels.fr.rotation.x = this.wheelSpin;
    }
    if (this.wheels.rl) this.wheels.rl.rotation.x = this.wheelSpin;
    if (this.wheels.rr) this.wheels.rr.rotation.x = this.wheelSpin;
  }

  getTelemetry() {
    const kmh = Math.round(Math.abs(this.speed) * 3.6);
    let gear = 'N';
    let rpmRatio = 0.2;
    if (this.speed < -0.5) {
      gear = 'R';
      rpmRatio = Math.min(0.9, Math.abs(this.speed) / 16);
    } else if (kmh > 2) {
      const thresholds = [0, 62, 108, 148, 188, 226, 264, 300, 365];
      let g = 1;
      for (let i = 1; i < thresholds.length; i++) {
        if (kmh >= thresholds[i - 1]) g = i;
      }
      gear = String(Math.min(8, g));
      const lo = thresholds[g - 1] || 0;
      const hi = thresholds[g] || 365;
      rpmRatio = 0.36 + 0.64 * Math.min(1, Math.max(0, (kmh - lo) / Math.max(1, hi - lo)));
    }
    return {
      kmh,
      gear,
      rpmRatio,
      drs: this.drsActive,
      surface: this.surface,
      slip: this.slipIntensity
    };
  }
}

/**
 * 2D Oriented Bounding Box (SAT) car-to-car collision resolution using true 2D velocity vectors.
 */
export function resolveCarCollisions(cars, onCollision = null) {
  const halfW = 1.02;
  const halfL = 2.68;

  function getAxes(car) {
    const fx = -Math.sin(car.heading);
    const fz = -Math.cos(car.heading);
    const rx = Math.cos(car.heading);
    const rz = -Math.sin(car.heading);
    return { fx, fz, rx, rz };
  }

  function projectExtents(axes, ax, az) {
    return (
      Math.abs(axes.rx * ax + axes.rz * az) * halfW +
      Math.abs(axes.fx * ax + axes.fz * az) * halfL
    );
  }

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];

      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      if (dx * dx + dz * dz > 34.0) continue;

      const axA = getAxes(a);
      const axB = getAxes(b);

      const testAxes = [
        [axA.rx, axA.rz],
        [axA.fx, axA.fz],
        [axB.rx, axB.rz],
        [axB.fx, axB.fz]
      ];

      let minOverlap = Infinity;
      let bestNx = 0;
      let bestNz = 0;
      let separated = false;

      for (const [ux, uz] of testAxes) {
        const distProj = Math.abs(dx * ux + dz * uz);
        const rA = projectExtents(axA, ux, uz);
        const rB = projectExtents(axB, ux, uz);
        const overlap = rA + rB - distProj;
        if (overlap <= 0) {
          separated = true;
          break;
        }
        if (overlap < minOverlap) {
          minOverlap = overlap;
          const sign = (dx * ux + dz * uz) >= 0 ? 1 : -1;
          bestNx = ux * sign;
          bestNz = uz * sign;
        }
      }

      if (separated || minOverlap <= 0.001) continue;

      // 1. Separate positions symmetrically
      const push = minOverlap * 0.52;
      a.position.x -= bestNx * push;
      a.position.z -= bestNz * push;
      b.position.x += bestNx * push;
      b.position.z += bestNz * push;

      // 2. True 2D vector impulse exchange
      const relVn = (b.vx - a.vx) * bestNx + (b.vz - a.vz) * bestNz;
      const impactStrength = Math.min(1.0, Math.abs(relVn) / 26.0);

      if (relVn < 0) {
        const restitution = 0.35;
        const jImp = -(1 + restitution) * relVn * 0.5;
        a.vx -= bestNx * jImp;
        a.vz -= bestNz * jImp;
        b.vx += bestNx * jImp;
        b.vz += bestNz * jImp;

        a.speed = a.vx * axA.fx + a.vz * axA.fz;
        b.speed = b.vx * axB.fx + b.vz * axB.fz;

        const aSideProj = bestNx * axA.rx + bestNz * axA.rz;
        const bSideProj = bestNx * axB.rx + bestNz * axB.rz;
        a.yawRate += aSideProj * Math.min(1.8, impactStrength * 1.4);
        b.yawRate -= bSideProj * Math.min(1.8, impactStrength * 1.4);
      }

      a.group.position.copy(a.position);
      b.group.position.copy(b.position);

      if (onCollision && (impactStrength > 0.05 || minOverlap > 0.05)) {
        onCollision(Math.max(impactStrength, 0.22), a.isPlayer || b.isPlayer);
      }
    }
  }
}
