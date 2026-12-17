export function formatLapTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--.---';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export class GameHUD {
  constructor(track) {
    this.track = track;
    this.elStandings = document.getElementById('standings-list');
    this.elTrackTitle = document.getElementById('hud-track-title');
    this.elLapCounter = document.getElementById('lap-counter');
    this.elTimeCurrent = document.getElementById('time-current');
    this.elTimeBest = document.getElementById('time-best');
    this.elSector = document.getElementById('sector-label');
    this.elCam = document.getElementById('cam-label');
    this.elSpeed = document.getElementById('speed-val');
    this.elRpmNum = document.getElementById('rpm-num');
    this.elGear = document.getElementById('gear-val');
    this.elDrs = document.getElementById('drs-pill');
    this.elSurface = document.getElementById('surface-pill');
    this.elRpmBar = document.getElementById('rpm-bar');
    this.elLights = document.getElementById('start-lights');
    this.elLightsText = document.getElementById('lights-text');
    this.lightCols = Array.from(document.querySelectorAll('#start-lights .light-col'));

    // F1 RPM Tachometer Canvas (pre-render static dial ticks once for max FPS)
    this.tachoCanvas = document.getElementById('tacho-canvas');
    this.tachoCtx = this.tachoCanvas.getContext('2d');
    this.tachoBg = document.createElement('canvas');
    this.tachoBg.width = this.tachoCanvas.width;
    this.tachoBg.height = this.tachoCanvas.height;
    this.prerenderTachoDial();
    this._smoothRpm = 4500;

    // Build 15 F1 RPM LEDs (5 green, 5 red, 5 blue)
    this.rpmLeds = [];
    this.elRpmBar.innerHTML = '';
    for (let i = 0; i < 15; i++) {
      const led = document.createElement('div');
      led.className = 'rpm-led';
      this.elRpmBar.appendChild(led);
      this.rpmLeds.push(led);
    }

    // Minimap setup (pre-render static track outline onto offscreen canvas once!)
    this.minimapCanvas = document.getElementById('minimap');
    this.ctx = this.minimapCanvas.getContext('2d');
    this.computeMinimapBounds();
    this.minimapBg = document.createElement('canvas');
    this.minimapBg.width = this.minimapCanvas.width;
    this.minimapBg.height = this.minimapCanvas.height;
    this.prerenderMinimapTrack();

    // Dirty-checking caches to avoid per-frame DOM thrashing
    this._lastStandingsKey = '';
    this._lastSpeed = -1;
    this._lastGear = '';
    this._lastLitLeds = -1;
    this._lastDrs = null;
    this._lastSurface = '';
    this._lastCam = '';
    this._frameCount = 0;
  }

  setTrack(newTrack, shortName) {
    this.track = newTrack;
    this.computeMinimapBounds();
    this.prerenderMinimapTrack();
    if (this.elTrackTitle && shortName) {
      this.elTrackTitle.textContent = shortName;
    }
    this._lastStandingsKey = '';
  }

  prerenderTachoDial() {
    const ctx = this.tachoBg.getContext('2d');
    const w = this.tachoBg.width;
    const h = this.tachoBg.height;
    const cx = w * 0.5;
    const cy = h - 14;
    const r = 104;
    const startAng = Math.PI * 1.05;
    const endAng = Math.PI * 1.95;

    ctx.clearRect(0, 0, w, h);

    // Background arc track
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, endAng);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Redline zone (15,000 - 18,000 RPM)
    const redStart = startAng + (15 / 18) * (endAng - startAng);
    ctx.beginPath();
    ctx.arc(cx, cy, r, redStart, endAng);
    ctx.strokeStyle = 'rgba(255, 23, 68, 0.45)';
    ctx.lineWidth = 12;
    ctx.stroke();

    // Tick marks & numbers (0 to 18 x1000 RPM)
    ctx.font = '700 10px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 18; k++) {
      const frac = k / 18;
      const ang = startAng + frac * (endAng - startAng);
      const isMajor = k % 2 === 0;
      const rIn = isMajor ? r - 15 : r - 10;
      const rOut = r - 4;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.strokeStyle = k >= 15 ? '#ff1744' : (isMajor ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)');
      ctx.lineWidth = isMajor ? 2 : 1;
      ctx.stroke();

      if (isMajor) {
        const rTxt = r - 26;
        ctx.fillStyle = k >= 15 ? '#ff4d6d' : '#a9b8d8';
        ctx.fillText(String(k), cx + Math.cos(ang) * rTxt, cy + Math.sin(ang) * rTxt);
      }
    }

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '700 9px Segoe UI, sans-serif';
    ctx.fillText('RPM × 1000', cx, cy - 28);
  }

  drawTachometer(rpmVal) {
    const ctx = this.tachoCtx;
    const w = this.tachoCanvas.width;
    const h = this.tachoCanvas.height;
    const cx = w * 0.5;
    const cy = h - 14;
    const r = 104;
    const startAng = Math.PI * 1.05;
    const endAng = Math.PI * 1.95;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.tachoBg, 0, 0);

    const frac = Math.max(0, Math.min(1, rpmVal / 18000));
    const curAng = startAng + frac * (endAng - startAng);

    // Dynamic glowing RPM arc
    const grad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
    grad.addColorStop(0.0, '#00e676');
    grad.addColorStop(0.62, '#ffd100');
    grad.addColorStop(0.84, '#ff1744');
    grad.addColorStop(1.0, '#2979ff');

    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, curAng);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Crisp racing needle
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(curAng) * (r - 12), cy + Math.sin(curAng) * (r - 12));
    ctx.strokeStyle = '#ff1e2d';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Center hub cap
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd100';
    ctx.fill();
  }

  prerenderMinimapTrack() {
    const ctx = this.minimapBg.getContext('2d');
    ctx.clearRect(0, 0, this.minimapBg.width, this.minimapBg.height);
    ctx.beginPath();
    for (let i = 0; i < this.track.n; i += 2) {
      const p = this.track.points[i];
      const [mx, my] = this.worldToMap(p.x, p.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    const p0 = this.track.points[0];
    const [sx, sy] = this.worldToMap(p0.x, p0.z);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 3, sy - 3, 6, 6);
  }

  computeMinimapBounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.track.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const pad = 18;
    const w = this.minimapCanvas.width - pad * 2;
    const h = this.minimapCanvas.height - pad * 2;
    const scale = Math.min(w / Math.max(1, maxX - minX), h / Math.max(1, maxZ - minZ));
    this.mapBounds = {
      minX, minZ, scale,
      offX: (this.minimapCanvas.width - (maxX - minX) * scale) * 0.5,
      offZ: (this.minimapCanvas.height - (maxZ - minZ) * scale) * 0.5
    };
  }

  worldToMap(x, z) {
    const b = this.mapBounds;
    return [
      b.offX + (x - b.minX) * b.scale,
      b.offZ + (z - b.minZ) * b.scale
    ];
  }

  setStartLights(litCount, text, visible) {
    this.elLights.classList.toggle('hidden', !visible);
    this.lightCols.forEach((col, i) => {
      col.classList.toggle('lit', i < litCount);
    });
    this.elLightsText.textContent = text;
  }

  update(playerCar, allCars, camName) {
    this._frameCount++;
    const tel = playerCar.getTelemetry();

    if (tel.kmh !== this._lastSpeed) {
      this.elSpeed.textContent = String(tel.kmh);
      this._lastSpeed = tel.kmh;
    }
    if (tel.gear !== this._lastGear) {
      this.elGear.textContent = tel.gear;
      this._lastGear = tel.gear;
    }
    if (camName !== this._lastCam) {
      this.elCam.textContent = camName;
      this._lastCam = camName;
    }
    if (tel.drs !== this._lastDrs) {
      this.elDrs.classList.toggle('active', tel.drs);
      this._lastDrs = tel.drs;
    }
    if (tel.surface !== this._lastSurface) {
      this.elSurface.textContent = tel.surface;
      this.elSurface.classList.toggle('offtrack', tel.surface === 'GRASS');
      this._lastSurface = tel.surface;
    }

    // Smooth F1 RPM (4,500 idle -> 18,000 redline) & Tachometer gauge draw
    const targetRpm = tel.gear === 'N' && tel.kmh < 2 ? 4500 : (5500 + tel.rpmRatio * 12500);
    this._smoothRpm += (targetRpm - this._smoothRpm) * 0.35;
    this.drawTachometer(this._smoothRpm);

    // RPM LEDs (only touch DOM when lit count changes)
    const litLeds = Math.round(tel.rpmRatio * 15);
    if (litLeds !== this._lastLitLeds) {
      this._lastLitLeds = litLeds;
      for (let i = 0; i < 15; i++) {
        this.rpmLeds[i].style.background =
          i < litLeds ? (i < 5 ? '#00e676' : i < 10 ? '#ff1744' : '#2979ff') : 'rgba(255,255,255,0.12)';
      }
    }

    // Lap timer, RPM readout & minimap updated at ~20 Hz (every 3 frames) for zero DOM stutter
    const sorted = [...allCars].sort((a, b) => b.progress - a.progress);
    if (this._frameCount % 3 === 0) {
      if (this.elRpmNum) this.elRpmNum.textContent = Math.round(this._smoothRpm).toLocaleString();
      this.elLapCounter.textContent = `LAP ${Math.min(playerCar.lap, playerCar.totalLaps)}/${playerCar.totalLaps}`;
      this.elTimeCurrent.textContent = formatLapTime(playerCar.currentLapTime);
      this.elTimeBest.textContent = formatLapTime(playerCar.bestLapTime);

      const frac = playerCar.splineS / this.track.n;
      this.elSector.textContent = frac < 0.333 ? 'S1' : frac < 0.666 ? 'S2' : 'S3';

      // Only rebuild standings DOM when order or lap actually changes!
      const key = sorted.map((c) => `${c.name}:${c.lap}`).join('|');
      if (key !== this._lastStandingsKey) {
        this._lastStandingsKey = key;
        let html = '';
        sorted.forEach((car, idx) => {
          const cls = car.isPlayer ? 'standing-row is-player' : 'standing-row';
          html += `<div class="${cls}">
            <div class="standing-left">
              <span>P${idx + 1}</span>
              <span class="team-dot" style="background:${car.teamColor}"></span>
              <span>${car.name}</span>
            </div>
            <span>L${Math.min(car.lap, car.totalLaps)}</span>
          </div>`;
        });
        this.elStandings.innerHTML = html;
      }

      this.drawMinimap(allCars);
    }

    return sorted.findIndex((c) => c.isPlayer) + 1;
  }

  drawMinimap(allCars) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.minimapCanvas.width, this.minimapCanvas.height);
    // Blit cached track outline in 1 fast GPU copy
    ctx.drawImage(this.minimapBg, 0, 0);

    // Draw AI cars first, player on top
    for (const car of allCars) {
      if (car.isPlayer) continue;
      const [cx, cy] = this.worldToMap(car.position.x, car.position.z);
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = car.teamColor;
      ctx.fill();
    }

    const player = allCars.find((c) => c.isPlayer);
    if (player) {
      const [px, py] = this.worldToMap(player.position.x, player.position.z);
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd100';
      ctx.fill();
      ctx.strokeStyle = '#dc0028';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}
