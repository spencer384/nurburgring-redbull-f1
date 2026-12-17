import * as THREE from 'three';

/**
 * 商業級賽車視覺特效系統（零 GC 物件池設計，隨畫質檔位自動調整密度）
 * - 底盤鈦合金火花（高速壓路緣石／急煞點頭）
 * - 輪胎白煙與草地泥塵（重煞／側滑／衝出草地）
 * - F1 車尾雨燈／ERS 煞車閃爍尾燈
 * - 高速速度線與 DRS 氣流邊緣特效
 */
export class RaceVFX {
  constructor(scene) {
    this.scene = scene;
    this.scale = 1.0;

    // 1. Titanium Sparks Pool (Points)
    this.maxSparks = 140;
    this.sparkPos = new Float32Array(this.maxSparks * 3);
    this.sparkVel = new Float32Array(this.maxSparks * 3);
    this.sparkLife = new Float32Array(this.maxSparks);
    this.sparkCursor = 0;

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xffc857,
      size: 0.24,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    // 2. Tire Smoke / Grass Dust Pool (Points with soft radial texture)
    this.maxSmoke = 100;
    this.smokePos = new Float32Array(this.maxSmoke * 3);
    this.smokeVel = new Float32Array(this.maxSmoke * 3);
    this.smokeCol = new Float32Array(this.maxSmoke * 3);
    this.smokeLife = new Float32Array(this.maxSmoke);
    this.smokeCursor = 0;

    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3));
    smokeGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeCol, 3));
    const smokeMat = new THREE.PointsMaterial({
      size: 1.55,
      map: this._createSoftDiscTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.smokePoints = new THREE.Points(smokeGeo, smokeMat);
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    // Park inactive particles far underground
    for (let i = 0; i < this.maxSparks; i++) this.sparkPos[i * 3 + 1] = -999;
    for (let i = 0; i < this.maxSmoke; i++) this.smokePos[i * 3 + 1] = -999;

    // 3. F1 Rear ERS / Brake Rain Light (emissive LED + subtle red glow)
    const ledGeo = new THREE.BoxGeometry(0.11, 0.16, 0.05);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff1122 });
    this.rearLed = new THREE.Mesh(ledGeo, ledMat);
    this.rearLed.visible = false;
    this.scene.add(this.rearLed);

    this.brakeGlow = new THREE.PointLight(0xff1729, 0, 5.5, 2.0);
    this.scene.add(this.brakeGlow);
    this._blinkTime = 0;

    // 4. High-Speed / DRS Edge Speed Lines Overlay
    this.speedCanvas = document.getElementById('speed-lines-canvas');
    this.speedCtx = this.speedCanvas ? this.speedCanvas.getContext('2d') : null;
    this._resizeSpeedCanvas();
    window.addEventListener('resize', () => this._resizeSpeedCanvas());
  }

  _resizeSpeedCanvas() {
    if (!this.speedCanvas) return;
    this.speedCanvas.width = window.innerWidth;
    this.speedCanvas.height = window.innerHeight;
  }

  _createSoftDiscTexture() {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(235,238,245,0.45)');
    g.addColorStop(1, 'rgba(220,225,235,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }

  setQualityScale(scale) {
    this.scale = scale;
    this.sparkPoints.visible = scale > 0.2;
    this.smokePoints.visible = scale > 0.2;
    if (this.speedCanvas) {
      this.speedCanvas.style.display = scale >= 0.6 ? 'block' : 'none';
    }
  }

  _spawnSpark(x, y, z, vx, vy, vz) {
    const i = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
    const i3 = i * 3;
    this.sparkPos[i3] = x;
    this.sparkPos[i3 + 1] = y;
    this.sparkPos[i3 + 2] = z;
    this.sparkVel[i3] = vx;
    this.sparkVel[i3 + 1] = vy;
    this.sparkVel[i3 + 2] = vz;
    this.sparkLife[i] = 0.22 + Math.random() * 0.26;
  }

  _spawnSmoke(x, y, z, vx, vy, vz, isGrass) {
    const i = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.maxSmoke;
    const i3 = i * 3;
    this.smokePos[i3] = x;
    this.smokePos[i3 + 1] = y;
    this.smokePos[i3 + 2] = z;
    this.smokeVel[i3] = vx;
    this.smokeVel[i3 + 1] = vy;
    this.smokeVel[i3 + 2] = vz;
    if (isGrass) {
      this.smokeCol[i3] = 0.45;
      this.smokeCol[i3 + 1] = 0.42;
      this.smokeCol[i3 + 2] = 0.28;
    } else {
      this.smokeCol[i3] = 0.9;
      this.smokeCol[i3 + 1] = 0.92;
      this.smokeCol[i3 + 2] = 0.96;
    }
    this.smokeLife[i] = 0.45 + Math.random() * 0.35;
  }

  update(dt, playerCar, playerInput) {
    if (!playerCar) return;
    this._blinkTime += dt;

    const speed = Math.abs(playerCar.speed);
    const speedKmh = speed * 3.6;
    const p = playerCar.position;
    const fx = -Math.sin(playerCar.heading);
    const fz = -Math.cos(playerCar.heading);
    const rx = Math.cos(playerCar.heading);
    const rz = -Math.sin(playerCar.heading);

    // Update F1 rear ERS / Brake LED
    const rearX = p.x - fx * 2.55;
    const rearY = p.y + 0.56;
    const rearZ = p.z - fz * 2.55;
    const isBraking = playerInput.brake > 0 && speedKmh > 25;
    const ersFlash = speedKmh > 250 && Math.sin(this._blinkTime * 22) > 0.3;
    const ledOn = isBraking || ersFlash;
    this.rearLed.position.set(rearX, rearY, rearZ);
    this.rearLed.rotation.y = playerCar.heading;
    this.rearLed.visible = ledOn;
    this.brakeGlow.position.set(rearX - fx * 0.35, rearY + 0.05, rearZ - fz * 0.35);
    this.brakeGlow.intensity = isBraking ? 3.2 : (ersFlash ? 1.4 : 0);

    // Emit titanium sparks when bottoming out at high speed or riding curbs
    if (this.scale > 0.2) {
      const onCurb = playerCar.surface === 'CURB';
      const highSpeedSpark = speedKmh > 235 && Math.random() < 0.32 * this.scale;
      const curbSpark = onCurb && speedKmh > 130 && Math.random() < 0.65 * this.scale;
      const hardBrakeSpark = isBraking && speedKmh > 180 && Math.random() < 0.45 * this.scale;

      if (highSpeedSpark || curbSpark || hardBrakeSpark) {
        const count = Math.max(1, Math.round((curbSpark ? 4 : 2) * this.scale));
        for (let k = 0; k < count; k++) {
          const lat = (Math.random() - 0.5) * 0.9;
          this._spawnSpark(
            p.x - fx * 1.6 + rx * lat,
            p.y + 0.12,
            p.z - fz * 1.6 + rz * lat,
            -fx * (speed * 0.35 + 4 + Math.random() * 6) + (Math.random() - 0.5) * 3.5,
            1.2 + Math.random() * 2.6,
            -fz * (speed * 0.35 + 4 + Math.random() * 6) + (Math.random() - 0.5) * 3.5
          );
        }
      }

      // Emit tire smoke (hard braking / high lateral slip) or grass dust
      const onGrass = playerCar.surface === 'GRASS';
      const slipEmit = Math.abs(playerCar.lateralVel || 0) > 6.5 && speedKmh > 70;
      const brakeSmoke = isBraking && speedKmh > 110;

      if ((onGrass && speedKmh > 35) || slipEmit || brakeSmoke) {
        if (Math.random() < 0.75 * this.scale) {
          for (const side of [-0.82, 0.82]) {
            this._spawnSmoke(
              p.x - fx * 1.55 + rx * side,
              p.y + 0.25,
              p.z - fz * 1.55 + rz * side,
              -fx * (speed * 0.12) + (Math.random() - 0.5) * 1.8,
              0.8 + Math.random() * 1.2,
              -fz * (speed * 0.12) + (Math.random() - 0.5) * 1.8,
              onGrass
            );
          }
        }
      }

      // Integrate sparks
      for (let i = 0; i < this.maxSparks; i++) {
        if (this.sparkLife[i] <= 0) continue;
        this.sparkLife[i] -= dt;
        const i3 = i * 3;
        if (this.sparkLife[i] <= 0) {
          this.sparkPos[i3 + 1] = -999;
        } else {
          this.sparkVel[i3 + 1] -= 9.8 * dt;
          this.sparkPos[i3] += this.sparkVel[i3] * dt;
          this.sparkPos[i3 + 1] = Math.max(p.y + 0.04, this.sparkPos[i3 + 1] + this.sparkVel[i3 + 1] * dt);
          this.sparkPos[i3 + 2] += this.sparkVel[i3 + 2] * dt;
        }
      }
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;

      // Integrate smoke
      for (let i = 0; i < this.maxSmoke; i++) {
        if (this.smokeLife[i] <= 0) continue;
        this.smokeLife[i] -= dt;
        const i3 = i * 3;
        if (this.smokeLife[i] <= 0) {
          this.smokePos[i3 + 1] = -999;
        } else {
          this.smokePos[i3] += this.smokeVel[i3] * dt;
          this.smokePos[i3 + 1] += this.smokeVel[i3 + 1] * dt;
          this.smokePos[i3 + 2] += this.smokeVel[i3 + 2] * dt;
        }
      }
      this.smokePoints.geometry.attributes.position.needsUpdate = true;
      this.smokePoints.geometry.attributes.color.needsUpdate = true;
    }

    // Draw subtle peripheral speed lines when above 235 km/h or DRS active
    this._drawSpeedLines(speedKmh, Boolean(playerInput.drs));
  }

  _drawSpeedLines(speedKmh, drsActive) {
    if (!this.speedCtx || !this.speedCanvas || this.scale < 0.6) return;
    const w = this.speedCanvas.width;
    const h = this.speedCanvas.height;
    this.speedCtx.clearRect(0, 0, w, h);

    const threshold = drsActive ? 190 : 235;
    if (speedKmh < threshold) return;

    const intensity = Math.min(1, (speedKmh - threshold) / 110);
    const count = Math.floor((12 + intensity * 22) * Math.min(1.2, this.scale));
    const cx = w * 0.5;
    const cy = h * 0.46;
    const minR = Math.min(w, h) * 0.42;
    const maxR = Math.hypot(cx, cy);

    this.speedCtx.save();
    this.speedCtx.strokeStyle = drsActive
      ? `rgba(0, 230, 118, ${0.14 + intensity * 0.22})`
      : `rgba(220, 236, 255, ${0.10 + intensity * 0.20})`;
    this.speedCtx.lineWidth = drsActive ? 1.8 : 1.3;

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r1 = minR + Math.random() * (maxR - minR) * 0.45;
      const r2 = r1 + 35 + intensity * 95;
      this.speedCtx.beginPath();
      this.speedCtx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      this.speedCtx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      this.speedCtx.stroke();
    }
    this.speedCtx.restore();
  }
}
