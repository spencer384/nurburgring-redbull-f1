import * as THREE from 'three';

export const AI_TEAMS = [
  { name: 'LEC #16', team: 'Ferrari',      color: '#dc0000', accent: '#ffd100', lane: 2.2,  pace: 0.99 },
  { name: 'HAM #44', team: 'Mercedes',     color: '#00d2be', accent: '#1a1d24', lane: -2.0, pace: 0.97 },
  { name: 'NOR #4',  team: 'McLaren',      color: '#ff8000', accent: '#111622', lane: 1.4,  pace: 0.95 },
  { name: 'ALO #14', team: 'Aston Martin', color: '#006f62', accent: '#cedc00', lane: -1.6, pace: 0.93 }
];

/**
 * 5 階 AI 車手能力設定：從「幼稚園小朋友滑步車」到「終極魔王：馬克斯·維斯塔潘」
 */
export const AI_DIFFICULTIES = {
  TODDLER: {
    id: 'TODDLER',
    label: '🚲 幼稚園滑步車',
    desc: '小朋友滑步車散步等級 · 時速 ~90 km/h、左右蛇行、超早煞車',
    speedScale: 0.30,
    perfMult: 0.50,
    cornerGain: 6.2,
    cornerBias: 0.16,
    brakeWindow: 20,
    brakeMargin: 2.5,
    wander: 4.0,
    apexWeight: 0.0,
    steerGain: 1.4,
    useDrs: false,
    drsCurvLimit: 0.0
  },
  AMATEUR: {
    id: 'AMATEUR',
    label: '🚗 駕訓班新手',
    desc: '剛上賽道的新手 · 直線保守、進彎偏早煞車、不開 DRS',
    speedScale: 0.72,
    perfMult: 0.84,
    cornerGain: 13.8,
    cornerBias: 0.14,
    brakeWindow: 16,
    brakeMargin: 4.5,
    wander: 2.1,
    apexWeight: 0.20,
    steerGain: 2.0,
    useDrs: false,
    drsCurvLimit: 0.0
  },
  PRO: {
    id: 'PRO',
    label: '🏁 F2 職業車手',
    desc: '標準競技節奏 · 會切彎內線與直線開啟 DRS 加速',
    speedScale: 0.96,
    perfMult: 1.00,
    cornerGain: 20.0,
    cornerBias: 0.125,
    brakeWindow: 14,
    brakeMargin: 5.5,
    wander: 1.0,
    apexWeight: 0.55,
    steerGain: 2.5,
    useDrs: true,
    drsCurvLimit: 0.055
  },
  F1_ACE: {
    id: 'F1_ACE',
    label: '🏆 F1 現役名將',
    desc: '高強度正賽節奏 · 精準晚煞車、外內外賽車線、極速 335+ km/h',
    speedScale: 1.05,
    perfMult: 1.07,
    cornerGain: 25.5,
    cornerBias: 0.115,
    brakeWindow: 12,
    brakeMargin: 6.5,
    wander: 0.35,
    apexWeight: 0.85,
    steerGain: 2.85,
    useDrs: true,
    drsCurvLimit: 0.072
  },
  VERSTAPPEN: {
    id: 'VERSTAPPEN',
    label: '👑 魔王：維斯塔潘',
    desc: '終極魔王 Max Verstappen！極限晚煞、完美 Apex 賽車線與神級出彎彈射，失誤即被海放！',
    speedScale: 1.13,
    perfMult: 1.15,
    cornerGain: 32.0,
    cornerBias: 0.105,
    brakeWindow: 10,
    brakeMargin: 8.0,
    wander: 0.08,
    apexWeight: 1.0,
    steerGain: 3.1,
    useDrs: true,
    drsCurvLimit: 0.09
  }
};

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
  constructor(car, track, teamSpec, isLeadRival = false) {
    this.car = car;
    this.track = track;
    this.teamSpec = teamSpec;
    this.isLeadRival = isLeadRival;
    this.baseLane = teamSpec.lane;
    this.basePace = teamSpec.pace;
    this.targetLane = teamSpec.lane;
    this.laneTimer = 0;
    this.wobblePhase = Math.random() * Math.PI * 2;
    this.difficulty = AI_DIFFICULTIES.PRO;
    this.setDifficulty('PRO');
  }

  setDifficulty(diffId = 'PRO') {
    const spec = AI_DIFFICULTIES[diffId] || AI_DIFFICULTIES.PRO;
    this.difficulty = spec;

    // 終極魔王模式下，頭號對手直接化身滿血 Max Verstappen (VER #1 BOSS)
    const isBoss = spec.id === 'VERSTAPPEN' && this.isLeadRival;
    const bossBonus = isBoss ? 1.03 : 1.0;

    this.car.perfMult = spec.perfMult * bossBonus;
    this.car.name = isBoss ? '👑 VER #1 (MAX)' : this.teamSpec.name;
    this.car.teamColor = isBoss ? '#ffd100' : this.teamSpec.color;
  }

  computeInput(dt, allCars) {
    const spec = this.difficulty;
    const info = this.track.findClosest(this.car.position.x, this.car.position.z, this.car.lastSplineIdx);

    // 速度越快、前瞻距離越遠，但過彎時縮短以精準貼 Apex
    const lookAheadSteps = Math.max(4, Math.min(13, Math.round(this.car.speed * 0.145)));
    const targetSample = this.track.sample(info.s + lookAheadSteps);

    // 1. 隨機漂移（幼稚園滑步車大幅蛇行，維斯塔潘幾近零誤差）
    this.laneTimer -= dt;
    this.wobblePhase += dt * (spec.id === 'TODDLER' ? 2.6 : 1.2);
    if (this.laneTimer <= 0) {
      this.laneTimer = 1.6 + Math.random() * 2.2;
      this.targetLane = this.baseLane * (1 - spec.apexWeight * 0.75) + (Math.random() - 0.5) * spec.wander;
    }

    let desiredBaseLane = this.targetLane;
    if (spec.id === 'TODDLER') {
      desiredBaseLane += Math.sin(this.wobblePhase) * 2.3;
    }

    // 2. 最佳賽車線（Apex Racing Line）：依彎道曲率自動切內側路緣石，出彎自然外拋
    let apexOffset = 0;
    if (spec.apexWeight > 0) {
      const midPt = this.track.sample(info.s + Math.round(lookAheadSteps * 0.85));
      const farPt = this.track.sample(info.s + Math.round(lookAheadSteps * 1.7));
      if (Math.abs(midPt.curv) > 0.03) {
        // 彎中貼近內側 Apex（負曲率右彎靠 +right，正曲率左彎靠 -right）
        apexOffset = -Math.sign(midPt.curv) * Math.min(4.8, Math.abs(midPt.curv) * 42) * spec.apexWeight;
      } else if (Math.abs(farPt.curv) > 0.05) {
        // 進彎前先微靠外側準備切入（外-內-外）
        apexOffset = Math.sign(farPt.curv) * Math.min(3.6, Math.abs(farPt.curv) * 28) * spec.apexWeight;
      }
    }

    // 3. 動態避讓與侵略性超車
    let avoidOffset = 0;
    for (const other of allCars) {
      if (other === this.car) continue;
      const dx = other.position.x - this.car.position.x;
      const dz = other.position.z - this.car.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 11.5 && dist > 0.1) {
        const rightProj = dx * info.sample.rx + dz * info.sample.rz;
        const overtakePush = spec.id === 'VERSTAPPEN' ? 3.2 : 2.7;
        avoidOffset += rightProj >= 0 ? -overtakePush : overtakePush;
      }
    }

    const laneLimit = this.track.halfWidth - 1.1;
    const desiredLat = Math.max(-laneLimit, Math.min(laneLimit, desiredBaseLane + apexOffset + avoidOffset));
    const tx = targetSample.x + targetSample.rx * desiredLat;
    const tz = targetSample.z + targetSample.rz * desiredLat;

    // 4. 轉向控制
    const desiredHeading = Math.atan2(-(tx - this.car.position.x), -(tz - this.car.position.z));
    let angleErr = desiredHeading - this.car.heading;
    while (angleErr > Math.PI) angleErr -= Math.PI * 2;
    while (angleErr < -Math.PI) angleErr += Math.PI * 2;

    const steer = Math.max(-1, Math.min(1, angleErr * spec.steerGain));

    // 5. 前瞻彎道曲率與晚煞車計算
    let maxCurv = 0;
    const stepMax = spec.brakeWindow;
    for (let k = 2; k <= stepMax; k += 2) {
      const sPt = this.track.sample(info.s + k);
      const c = Math.abs(sPt.curv);
      if (c > maxCurv) maxCurv = c;
    }

    const paceFactor = (spec.id === 'VERSTAPPEN' && this.isLeadRival) ? 1.02 : this.basePace;
    const targetTopSpeed = this.car.maxSpeed * spec.speedScale * paceFactor;
    const minCorner = spec.id === 'TODDLER' ? 12 : (spec.id === 'VERSTAPPEN' ? 34 : 24);
    const cornerSpeed = Math.max(
      minCorner,
      Math.min(targetTopSpeed, spec.cornerGain / (maxCurv + spec.cornerBias))
    );

    let throttle = 0;
    let brake = 0;
    if (this.car.speed < cornerSpeed) {
      throttle = spec.id === 'TODDLER' ? 0.55 : 1.0;
    } else if (this.car.speed > cornerSpeed + spec.brakeMargin) {
      brake = Math.min(1.0, (this.car.speed - cornerSpeed) / 14.0);
    }

    // 6. DRS 控制（高階車手與維斯塔潘積極開啟 DRS）
    const drs = Boolean(
      spec.useDrs &&
      maxCurv < spec.drsCurvLimit &&
      Math.abs(angleErr) < 0.11 &&
      this.car.speed > 32
    );

    return { throttle, brake, steer, drs };
  }
}
