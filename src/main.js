import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { TrackSystem } from './track.js';
import { CarPhysics, resolveCarCollisions } from './carPhysics.js';
import { AI_TEAMS, AI_DIFFICULTIES, cloneRivalCar, AIRacerController } from './aiRacer.js';
import { GameHUD, formatLapTime } from './hud.js';
import { F1AudioEngine } from './audio.js';
import { MobileController } from './mobileControls.js';
import { GraphicsQualityManager, QUALITY_PRESETS } from './graphicsQuality.js';
import { RaceVFX } from './vfx.js';
import { CIRCUITS, buildProceduralCircuit } from './circuits.js';

const audio = new F1AudioEngine();

const loadingScreen = document.getElementById('loading-screen');
const loadingStatus = document.getElementById('loading-status');
const loadingProgress = document.getElementById('loading-progress');
const hudEl = document.getElementById('hud');
const finishOverlay = document.getElementById('finish-overlay');
const finishTitle = document.getElementById('finish-title');
const finishStats = document.getElementById('finish-stats');
const restartBtn = document.getElementById('restart-btn');
const lobbyOverlay = document.getElementById('lobby-overlay');
const lobbyTitleEl = document.getElementById('lobby-title');
const lobbySubtitleEl = document.getElementById('lobby-subtitle');
const lobbyRecordEl = document.getElementById('lobby-record');
const circuitHintEl = document.getElementById('circuit-hint');
const diffHintEl = document.getElementById('diff-hint');
const qualityHintEl = document.getElementById('quality-hint');
const btnStartRace = document.getElementById('btn-start-race');
const btnResumeRace = document.getElementById('btn-resume-race');
const btnSettingsOpen = document.getElementById('btn-settings-open');
const btnSettingsMobile = document.getElementById('btn-settings-mobile');
const fpsBadgeEl = document.getElementById('fps-badge');
const cornerAdvisoryEl = document.getElementById('corner-advisory');
const purpleLapBannerEl = document.getElementById('purple-lap-banner');

// ---------------------------------------------------------
// 1. Renderer, Scene, Physical Sky & Commercial Quality Engine
// ---------------------------------------------------------
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.68;
container.appendChild(renderer.domElement);

const maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x95b8d9, 0.00052);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 1650);

const sky = new Sky();
sky.scale.setScalar(2400);
scene.add(sky);

const sunDir = new THREE.Vector3();

// High-contrast Cinematic Lighting: controlled ambient fill + warm directional sun
const hemiLight = new THREE.HemisphereLight(0x9ec5eb, 0x1e2618, 0.32);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffe7c2, 2.7);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 360;
const d = 64;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
sunLight.shadow.bias = -0.0003;
sunLight.shadow.normalBias = 0.025;
scene.add(sunLight);
scene.add(sunLight.target);

const qualityMgr = new GraphicsQualityManager({
  renderer,
  scene,
  camera,
  sky,
  sunLight,
  hemiLight,
  sunDir
});
const vfx = new RaceVFX(scene);
vfx.setQualityScale(qualityMgr.getPreset().vfxScale);

// ---------------------------------------------------------
// 2. High-Frequency Procedural Micro-Detail Textures (eliminates pixelation!)
// ---------------------------------------------------------
function createDetailGrassTextures() {
  const size = 512;
  const cColor = document.createElement('canvas');
  cColor.width = cColor.height = size;
  const ctx = cColor.getContext('2d');

  // Rich natural Eifel meadow base
  ctx.fillStyle = '#2d4c1e';
  ctx.fillRect(0, 0, size, size);

  // Layered organic grass blades & soil speckles
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const h = 3 + Math.random() * 7;
    const tone = Math.random();
    if (tone < 0.35) ctx.fillStyle = 'rgba(28, 52, 18, 0.65)';
    else if (tone < 0.75) ctx.fillStyle = 'rgba(64, 98, 34, 0.55)';
    else if (tone < 0.94) ctx.fillStyle = 'rgba(92, 118, 42, 0.45)';
    else ctx.fillStyle = 'rgba(110, 96, 52, 0.40)'; // dry straw / earth fleck
    ctx.fillRect(x, y, 1.5, h);
  }

  const tex = new THREE.CanvasTexture(cColor);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createAsphaltRoughnessMap() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = x / size;
      // Smoother (darker roughness) rubbered-in racing line for sun specular reflection!
      const rubberL = Math.exp(-Math.pow((u - 0.36) / 0.13, 2));
      const rubberR = Math.exp(-Math.pow((u - 0.64) / 0.13, 2));
      const grain = (Math.random() - 0.5) * 44;
      const v = Math.max(70, Math.min(245, 195 - (rubberL + rubberR) * 65 + grain));
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowMesh() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  const geo = new THREE.PlaneGeometry(2.6, 5.8);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 0.035;
  return m;
}

/**
 * Upgrade standard car body materials to automotive MeshPhysicalMaterial with clearcoat sheen
 */
function upgradeCarMaterials(carRoot, castShadow = true) {
  carRoot.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    child.castShadow = castShadow;
    child.receiveShadow = true;
    const old = child.material;
    if (old.map) old.map.anisotropy = maxAnisotropy;

    if (old.name === 'Body' || old.name === 'Front Wing') {
      const phys = new THREE.MeshPhysicalMaterial({
        name: old.name,
        color: old.color ? old.color.clone() : new THREE.Color(0xffffff),
        map: old.map || null,
        metalness: old.name === 'Body' ? 0.28 : 0.35,
        roughness: old.name === 'Body' ? 0.28 : 0.32,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.65
      });
      child.material = phys;
    } else if (old.name === 'Rims' || old.name === 'Exhaust' || old.name === 'Mirror') {
      old.envMapIntensity = 1.5;
    }
  });
  carRoot.add(createContactShadowMesh());
}

// ---------------------------------------------------------
// 3. Input State & Camera Modes
// ---------------------------------------------------------
const keys = {};
const CAM_MODES = ['CHASE', 'T-CAM', 'COCKPIT', 'HELI'];
let camModeIdx = 0;

const mobile = new MobileController({
  onSwitchCam: () => { camModeIdx = (camModeIdx + 1) % CAM_MODES.length; },
  onReset: () => { if (playerCar && raceStarted) playerCar.resetToTrack(); }
});

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyC') {
    camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
  }
  if (e.code === 'KeyR' && playerCar && raceStarted) {
    playerCar.resetToTrack();
  }
  if (e.code === 'KeyM') {
    audio.toggleMute();
  }
  if (e.code === 'Escape' && playerCar && !finishShown) {
    if (isLobbyOpen) closeLobby(true);
    else openLobby(true);
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

window.addEventListener('resize', () => {
  qualityMgr.resize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------
// 4. Game State, Lobby Settings & Track Records
// ---------------------------------------------------------
const RECORD_KEY_PREFIX = 'f1_best_lap_';
const CIRCUIT_KEY = 'f1_selected_circuit_v1';
const DIFF_KEY = 'f1_nurburgring_ai_diff_v1';

let track = null;
let hud = null;
let playerCar = null;
let allCars = [];
let activeCars = [];
let aiControllers = [];
let raceStarted = false;
let isLobbyOpen = true;
let hasStartedOnce = false;
let countdownTimer = 0;
let raceTotalTime = 0;
let finishShown = false;

const circuitCache = {};
let activeCircuitEntry = null;
let sharedTrackTextures = null;

const savedCircuit = localStorage.getItem(CIRCUIT_KEY);
let selectedCircuit = (savedCircuit && CIRCUITS[savedCircuit]) ? savedCircuit : 'NURBURGRING';
let selectedMode = 'GP3';      // GP3 | GP5 | TT
const savedDiff = localStorage.getItem(DIFF_KEY);
let selectedDifficulty = (savedDiff && AI_DIFFICULTIES[savedDiff]) ? savedDiff : 'PRO';
let savedBestLap = Infinity;
let lastNotifiedBest = Infinity;
let purpleBannerTimer = null;

function loadCircuitBestLap(circuitId) {
  const val = Number(localStorage.getItem(`${RECORD_KEY_PREFIX}${circuitId}`));
  return Number.isFinite(val) && val > 0 ? val : Infinity;
}

function saveCircuitBestLap(circuitId, sec) {
  try { localStorage.setItem(`${RECORD_KEY_PREFIX}${circuitId}`, String(sec)); } catch (_) {}
}

function selectCircuit(circuitId) {
  const meta = CIRCUITS[circuitId] || CIRCUITS.NURBURGRING;
  selectedCircuit = meta.id;
  try { localStorage.setItem(CIRCUIT_KEY, selectedCircuit); } catch (_) {}

  if (!circuitCache[selectedCircuit] && meta.procedural && sharedTrackTextures) {
    const built = buildProceduralCircuit(selectedCircuit, sharedTrackTextures);
    built.sceneGroup.visible = false;
    scene.add(built.sceneGroup);
    circuitCache[selectedCircuit] = {
      trackSystem: new TrackSystem(built.splineData),
      sceneGroup: built.sceneGroup,
      update: built.update
    };
  }

  const nextEntry = circuitCache[selectedCircuit];
  if (!nextEntry) return;

  if (activeCircuitEntry && activeCircuitEntry !== nextEntry) {
    activeCircuitEntry.sceneGroup.visible = false;
  }
  nextEntry.sceneGroup.visible = true;
  activeCircuitEntry = nextEntry;
  track = nextEntry.trackSystem;
  savedBestLap = loadCircuitBestLap(selectedCircuit);

  if (hud) {
    hud.setTrack(track, meta.shortName);
  }
  allCars.forEach((car) => { car.track = track; });
  aiControllers.forEach((ctrl) => { ctrl.track = track; });

  if (playerCar) {
    startRaceSequence();
  }
  syncLobbyUI();
}

// FPS tracker
let fpsFrames = 0;
let fpsAccum = 0;
let currentFps = 60;

const camPosSmooth = new THREE.Vector3();
const camLookSmooth = new THREE.Vector3();
let camHeadingSmooth = 0;
let camShake = 0;

function updateQualityHint(level) {
  const p = QUALITY_PRESETS[level];
  if (!p || !qualityHintEl) return;
  const desc = {
    LOW: '關閉即時陰影與後製 · 輕薄筆電/舊手機順跑',
    MEDIUM: '平衡陰影與粒子特效 · 一般筆電/手機推薦',
    HIGH: '柔邊陰影 + Bloom 泛光 + 完整特效',
    ULTRA: '4K 全車陰影 + 商業極致 Bloom 與高密火花'
  };
  qualityHintEl.textContent = desc[p.id] || p.label;
}

function syncLobbyUI() {
  const cMeta = CIRCUITS[selectedCircuit] || CIRCUITS.NURBURGRING;
  if (lobbyTitleEl) lobbyTitleEl.textContent = cMeta.shortName;
  if (lobbySubtitleEl) lobbySubtitleEl.textContent = `${cMeta.subtitle} · ${cMeta.lengthText}`;
  if (circuitHintEl) circuitHintEl.textContent = `${cMeta.country} · ${cMeta.lengthText}`;
  if (lobbyRecordEl) {
    lobbyRecordEl.textContent = Number.isFinite(savedBestLap) ? formatLapTime(savedBestLap) : '--:--.---';
  }
  document.querySelectorAll('#circuit-group .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.circuit === selectedCircuit);
  });
  document.querySelectorAll('#mode-group .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === selectedMode);
  });
  document.querySelectorAll('#diff-group .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.diff === selectedDifficulty);
  });
  document.querySelectorAll('#atmo-group .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.atmo === qualityMgr.currentAtmosphere);
  });
  document.querySelectorAll('#quality-group .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.quality === qualityMgr.currentQuality);
  });
  if (diffHintEl) {
    diffHintEl.textContent = AI_DIFFICULTIES[selectedDifficulty]?.desc || '';
  }
  updateQualityHint(qualityMgr.currentQuality);
}

function openLobby(canResume = false) {
  isLobbyOpen = true;
  syncLobbyUI();
  lobbyOverlay?.classList.toggle('is-main-menu', !canResume);
  btnResumeRace?.classList.toggle('hidden', !canResume);
  lobbyOverlay?.classList.remove('hidden');
}

function closeLobby(resumeOnly = false) {
  isLobbyOpen = false;
  lobbyOverlay?.classList.add('hidden');
  hudEl.classList.remove('hidden');
  if (!resumeOnly) {
    hasStartedOnce = true;
    startRaceSequence();
  }
}

document.querySelectorAll('#circuit-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectCircuit(btn.dataset.circuit);
  });
});

document.querySelectorAll('#mode-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedMode = btn.dataset.mode;
    syncLobbyUI();
  });
});

document.querySelectorAll('#diff-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedDifficulty = btn.dataset.diff;
    try { localStorage.setItem(DIFF_KEY, selectedDifficulty); } catch (_) {}
    if (playerCar) {
      playerCar.name = selectedDifficulty === 'VERSTAPPEN' ? 'CHALLENGER (YOU)' : 'VER #1 (YOU)';
    }
    aiControllers.forEach((ctrl) => ctrl.setDifficulty(selectedDifficulty));
    syncLobbyUI();
  });
});

document.querySelectorAll('#atmo-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    qualityMgr.applyAtmosphere(btn.dataset.atmo);
    syncLobbyUI();
  });
});

document.querySelectorAll('#quality-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = qualityMgr.applyQuality(btn.dataset.quality);
    vfx.setQualityScale(preset.vfxScale);
    syncLobbyUI();
  });
});

btnStartRace?.addEventListener('click', () => {
  mobile.enterLandscapeFullscreen();
  closeLobby(false);
});
btnResumeRace?.addEventListener('click', () => {
  mobile.enterLandscapeFullscreen();
  closeLobby(true);
});
btnSettingsOpen?.addEventListener('click', () => openLobby(hasStartedOnce));
btnSettingsMobile?.addEventListener('click', () => openLobby(hasStartedOnce));

function startRaceSequence() {
  finishOverlay.classList.add('hidden');
  finishShown = false;
  raceStarted = false;
  raceTotalTime = 0;
  countdownTimer = 0;
  lastNotifiedBest = Infinity;

  const isTimeTrial = selectedMode === 'TT';
  const totalLaps = selectedMode === 'GP5' ? 5 : (isTimeTrial ? 99 : 3);

  playerCar.totalLaps = totalLaps;
  playerCar.name = selectedDifficulty === 'VERSTAPPEN' ? 'CHALLENGER (YOU)' : 'VER #1 (YOU)';
  aiControllers.forEach((ctrl) => {
    ctrl.car.totalLaps = totalLaps;
    if (ctrl.car.group) ctrl.car.group.visible = !isTimeTrial;
    ctrl.setDifficulty(selectedDifficulty);
  });

  if (isTimeTrial) {
    activeCars = [playerCar];
    playerCar.placeOnGrid(0);
  } else {
    activeCars = allCars;
    const gridOrder = [allCars[1], allCars[2], allCars[0], allCars[3], allCars[4]];
    gridOrder.forEach((car, slot) => {
      car.placeOnGrid(slot);
    });
  }

  camHeadingSmooth = playerCar.heading;
  const fx = -Math.sin(camHeadingSmooth);
  const fz = -Math.cos(camHeadingSmooth);
  camPosSmooth.set(
    playerCar.position.x - fx * 6.5,
    playerCar.position.y + 2.25,
    playerCar.position.z - fz * 6.5
  );
  camLookSmooth.set(
    playerCar.position.x + fx * 14,
    playerCar.position.y + 0.95,
    playerCar.position.z + fz * 14
  );
}

restartBtn.addEventListener('click', () => {
  startRaceSequence();
});

// ---------------------------------------------------------
// 5. Load Assets
// ---------------------------------------------------------
async function init() {
  try {
    loadingStatus.textContent = '載入鈕柏林賽道數據 (track_spline.json)...';
    loadingProgress.style.width = '20%';
    const res = await fetch('./data/track_spline.json');
    if (!res.ok) throw new Error(`無法載入 track_spline.json (${res.status})`);
    const splineData = await res.json();
    track = new TrackSystem(splineData);
    hud = new GameHUD(track);

    const loader = new GLTFLoader();
    const fineGrassTex = createDetailGrassTextures();
    const asphaltRoughMap = createAsphaltRoughnessMap();
    sharedTrackTextures = { fineGrassTex, asphaltRoughMap, maxAnisotropy };

    loadingStatus.textContent = '載入世界賽道 3D 場景模型...';
    loadingProgress.style.width = '50%';
    const trackGltf = await loader.loadAsync('./models/nurburgring_gp.glb');
    trackGltf.scene.traverse((child) => {
      if (!child.isMesh) return;
      child.receiveShadow = true;
      const mat = child.material;
      if (mat) {
        if (mat.map) mat.map.anisotropy = maxAnisotropy;
        if (mat.name === 'Track_Asphalt') {
          mat.roughnessMap = asphaltRoughMap;
          mat.roughness = 0.85;
          mat.metalness = 0.08;
          mat.envMapIntensity = 1.15;
          mat.needsUpdate = true;
        } else if (mat.name === 'Track_Grass' || mat.name === 'Eifel_Hills') {
          const gTex = fineGrassTex.clone();
          gTex.needsUpdate = true;
          gTex.repeat.set(mat.name === 'Eifel_Hills' ? 42 : 4, mat.name === 'Eifel_Hills' ? 42 : 24);
          mat.map = gTex;
          mat.roughness = 0.94;
          mat.needsUpdate = true;
        } else if (mat.name === 'Armco_Sponsor_Mat') {
          mat.roughness = 0.36;
          mat.metalness = 0.42;
          mat.envMapIntensity = 1.1;
          mat.needsUpdate = true;
        } else if (mat.name === 'Pit_Glass') {
          mat.roughness = 0.06;
          mat.metalness = 0.92;
          mat.envMapIntensity = 1.6;
        }
      }
      if (
        child.name.includes('Gantry') ||
        child.name.includes('Grandstand') ||
        child.name.includes('Tower') ||
        child.name.includes('Bridge') ||
        child.name.includes('Pit')
      ) {
        child.castShadow = true;
      }
    });
    scene.add(trackGltf.scene);
    circuitCache.NURBURGRING = {
      trackSystem: track,
      sceneGroup: trackGltf.scene,
      update: null
    };
    activeCircuitEntry = circuitCache.NURBURGRING;

    loadingStatus.textContent = '載入紅牛 High Poly F1 賽車模型...';
    loadingProgress.style.width = '82%';
    const carGltf = await loader.loadAsync('./models/redbull_f1.glb');
    const rbCarMesh = carGltf.scene;
    upgradeCarMaterials(rbCarMesh);
    scene.add(rbCarMesh);

    playerCar = new CarPhysics(rbCarMesh, track, {
      name: 'VER #1 (YOU)',
      teamColor: '#1e41ff',
      isPlayer: true,
      totalLaps: 3
    });
    allCars.push(playerCar);

    AI_TEAMS.forEach((team, idx) => {
      const rivalMesh = cloneRivalCar(rbCarMesh, team);
      upgradeCarMaterials(rivalMesh, false);
      qualityMgr.registerRivalMesh(rivalMesh);
      scene.add(rivalMesh);
      const aiCar = new CarPhysics(rivalMesh, track, {
        name: team.name,
        teamColor: team.color,
        isPlayer: false,
        totalLaps: 3
      });
      allCars.push(aiCar);
      aiControllers.push(new AIRacerController(aiCar, track, team, idx === 0));
    });

    loadingProgress.style.width = '100%';

    selectCircuit(selectedCircuit);
    openLobby(false);
    loadingScreen.classList.add('hidden');

    window.__F1_GAME__ = {
      getState: () => ({
        raceStarted,
        isLobbyOpen,
        circuit: selectedCircuit,
        quality: qualityMgr.currentQuality,
        atmosphere: qualityMgr.currentAtmosphere,
        fps: currentFps,
        playerPos: playerCar.position.toArray().map((n) => Number(n.toFixed(2))),
        speedKmh: Math.round(Math.abs(playerCar.speed) * 3.6),
        lap: playerCar.lap,
        camMode: CAM_MODES[camModeIdx],
        carCount: activeCars.length,
        trackLength: track.totalLength
      }),
      setCamMode: (i) => { camModeIdx = i % CAM_MODES.length; },
      setCircuit: (id) => selectCircuit(id),
      setQuality: (lvl) => {
        const preset = qualityMgr.applyQuality(lvl);
        vfx.setQualityScale(preset.vfxScale);
        syncLobbyUI();
      },
      startRace: () => closeLobby(false)
    };

    requestAnimationFrame(animate);
  } catch (err) {
    console.error('F1 Game Init Error:', err);
    loadingScreen.classList.remove('hidden');
    loadingStatus.textContent = `載入失敗：${err.message}`;
  }
}

function updateCornerAdvisory() {
  if (!cornerAdvisoryEl || !playerCar || !track || !raceStarted) {
    cornerAdvisoryEl?.classList.add('hidden');
    return;
  }
  const speedKmh = Math.abs(playerCar.speed) * 3.6;
  if (speedKmh < 120) {
    cornerAdvisoryEl.classList.add('hidden');
    return;
  }
  const info = track.findClosest(playerCar.position.x, playerCar.position.z, playerCar.lastSplineIdx);
  const lookAhead = Math.min(20, Math.max(7, Math.round(speedKmh / 16)));
  let peakCurv = 0;
  for (let k = 4; k <= lookAhead; k += 2) {
    const pt = track.sample(info.s + k);
    if (Math.abs(pt.curv) > Math.abs(peakCurv)) peakCurv = pt.curv;
  }

  const absC = Math.abs(peakCurv);
  if (absC > 0.085) {
    const isRight = peakCurv < 0;
    const sharp = absC > 0.16;
    cornerAdvisoryEl.textContent = isRight
      ? (sharp ? '▶ 急右彎 · 減速' : '▶ 右彎')
      : (sharp ? '◀ 急左彎 · 減速' : '◀ 左彎');
    cornerAdvisoryEl.classList.remove('hidden');
  } else {
    cornerAdvisoryEl.classList.add('hidden');
  }
}

function checkBestLapRecord() {
  if (!playerCar || !Number.isFinite(playerCar.bestLapTime)) return;
  if (playerCar.bestLapTime < lastNotifiedBest) {
    lastNotifiedBest = playerCar.bestLapTime;
    const isNewTrackRecord = playerCar.bestLapTime < savedBestLap;
    if (isNewTrackRecord) {
      savedBestLap = playerCar.bestLapTime;
      saveCircuitBestLap(selectedCircuit, savedBestLap);
    }
    if (purpleLapBannerEl) {
      purpleLapBannerEl.textContent = isNewTrackRecord
        ? `🟣 PURPLE LAP · 新賽道紀錄 ${formatLapTime(savedBestLap)}`
        : `🟢 PERSONAL BEST · ${formatLapTime(playerCar.bestLapTime)}`;
      purpleLapBannerEl.classList.remove('hidden');
      clearTimeout(purpleBannerTimer);
      purpleBannerTimer = setTimeout(() => {
        purpleLapBannerEl?.classList.add('hidden');
      }, 3200);
    }
  }
}

// ---------------------------------------------------------
// 6. Main Loop
// ---------------------------------------------------------
let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Update live FPS indicator every 0.5s
  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    fpsFrames = 0;
    fpsAccum = 0;
    if (fpsBadgeEl) {
      fpsBadgeEl.textContent = `${currentFps} FPS · ${qualityMgr.getPreset().shortLabel}`;
    }
  }

  // Animate circuit landmarks (e.g. Suzuka Ferris Wheel)
  activeCircuitEntry?.update?.(dt);

  // Showroom orbit camera while Pre-Race Lobby / Settings is open
  if (isLobbyOpen) {
    if (playerCar) {
      const t = now * 0.00032;
      const p = playerCar.position;
      const radius = camera.aspect < 1 ? 8.2 : 6.6;
      camera.position.set(p.x + Math.sin(t) * radius, p.y + 2.1, p.z + Math.cos(t) * radius);
      camera.lookAt(p.x, p.y + 0.72, p.z);
      sunLight.position.set(p.x + sunDir.x * 160, p.y + sunDir.y * 160, p.z + sunDir.z * 160);
      sunLight.target.position.copy(p);
    }
    qualityMgr.render();
    return;
  }

  if (!raceStarted) {
    countdownTimer += dt;
    if (countdownTimer < 2.5) {
      const lit = Math.min(5, Math.floor(countdownTimer / 0.45) + 1);
      hud.setStartLights(lit, 'LIGHTS ON...', true);
      audio.updateStartLights(lit, false);
    } else {
      raceStarted = true;
      hud.setStartLights(0, 'LIGHTS OUT AND AWAY WE GO!', true);
      audio.updateStartLights(0, true);
      setTimeout(() => {
        if (raceStarted) hud.setStartLights(0, '', false);
      }, 1200);
    }
  } else {
    raceTotalTime += dt;
  }

  const mInput = mobile.getInput();
  const keySteer = ((keys['KeyA'] || keys['ArrowLeft']) ? 1 : 0) - ((keys['KeyD'] || keys['ArrowRight']) ? 1 : 0);
  const playerInput = {
    throttle: (keys['KeyW'] || keys['ArrowUp'] || mInput.throttle > 0) ? 1 : 0,
    brake: (keys['KeyS'] || keys['ArrowDown'] || keys['Space'] || mInput.brake > 0) ? 1 : 0,
    steer: keySteer !== 0 ? keySteer : mInput.steer,
    drs: Boolean(keys['ShiftLeft'] || keys['ShiftRight'] || keys['KeyE'] || mInput.drs)
  };

  playerCar.update(dt, playerInput, raceStarted);
  if (raceStarted && playerCar.wallHitIntensity > 0.14) {
    audio.playCollisionThud(playerCar.wallHitIntensity * 0.65);
    camShake = Math.max(camShake, Math.min(0.24, playerCar.wallHitIntensity * 0.22));
  }

  if (selectedMode !== 'TT') {
    for (const ctrl of aiControllers) {
      const aiInput = ctrl.computeInput(dt, activeCars);
      ctrl.car.update(dt, aiInput, raceStarted);
    }
  }

  // Car-to-car OBB rigid-body collision resolution (no clipping through rivals!)
  if (raceStarted && activeCars.length > 1) {
    resolveCarCollisions(activeCars, (intensity, involvesPlayer) => {
      if (involvesPlayer) {
        audio.playCollisionThud(intensity);
        camShake = Math.max(camShake, Math.min(0.32, intensity * 0.28));
      }
    });
  }

  // Tight shadow frustum following player car along sun vector
  sunLight.position.set(
    playerCar.position.x + sunDir.x * 160,
    playerCar.position.y + sunDir.y * 160,
    playerCar.position.z + sunDir.z * 160
  );
  sunLight.target.position.copy(playerCar.position);

  updateCamera(dt);
  vfx.update(dt, playerCar, playerInput);
  updateCornerAdvisory();
  checkBestLapRecord();

  // Update F1 Web Audio Engine
  audio.update(playerCar.getTelemetry(), playerInput.throttle, Math.abs(playerCar.speed));

  const playerPosRank = hud.update(playerCar, activeCars, CAM_MODES[camModeIdx]);

  if (playerCar.finished && !finishShown) {
    finishShown = true;
    finishTitle.textContent = `P${playerPosRank} FINISH!`;
    finishStats.innerHTML = `
      <div>完賽總時間：<strong>${formatLapTime(raceTotalTime)}</strong></div>
      <div>最快單圈：<strong>${formatLapTime(playerCar.bestLapTime)}</strong></div>
      <div>賽道最佳紀錄：<strong>${formatLapTime(savedBestLap)}</strong></div>
    `;
    finishOverlay.classList.remove('hidden');
  }

  qualityMgr.render();
}

function updateCamera(dt) {
  const mode = CAM_MODES[camModeIdx];
  const p = playerCar.position;
  const isPortrait = camera.aspect < 1;

  // Snappy chase heading damping for zero steering lag sensation
  let headingDiff = playerCar.heading - camHeadingSmooth;
  while (headingDiff > Math.PI) headingDiff -= Math.PI * 2;
  while (headingDiff < -Math.PI) headingDiff += Math.PI * 2;
  camHeadingSmooth += headingDiff * Math.min(1, dt * 12.0);

  const fx = -Math.sin(playerCar.heading);
  const fz = -Math.cos(playerCar.heading);
  const cfx = -Math.sin(camHeadingSmooth);
  const cfz = -Math.cos(camHeadingSmooth);

  if (mode === 'CHASE') {
    // 手機直向時略微拉高並拉遠鏡頭，大幅提升前方路面與彎道視野
    const speedStretch = Math.min(0.55, Math.abs(playerCar.speed) * 0.006);
    const dist = (isPortrait ? 7.4 : 6.3) + speedStretch;
    const camHeight = isPortrait ? 2.75 : 2.22;
    camPosSmooth.set(p.x - cfx * dist, p.y + camHeight, p.z - cfz * dist);
    camLookSmooth.set(p.x + fx * (isPortrait ? 20 : 15), p.y + 0.92, p.z + fz * (isPortrait ? 20 : 15));
  } else if (mode === 'T-CAM') {
    camPosSmooth.set(p.x - fx * 0.5, p.y + (isPortrait ? 1.65 : 1.48), p.z - fz * 0.5);
    camLookSmooth.set(p.x + fx * 26, p.y + 0.9, p.z + fz * 26);
  } else if (mode === 'COCKPIT') {
    camPosSmooth.set(p.x + fx * 0.35, p.y + 0.95, p.z + fz * 0.35);
    camLookSmooth.set(p.x + fx * 30, p.y + 0.82, p.z + fz * 30);
  } else {
    camPosSmooth.set(p.x - cfx * 16 + 10, p.y + 16, p.z - cfz * 16 + 10);
    camLookSmooth.set(p.x + fx * 6, p.y + 0.5, p.z + fz * 6);
  }

  // Dynamic FOV (直向手機自動補償 +12° 水平視野，讓左右路緣石與彎道更清晰)
  const baseFov = mode === 'T-CAM' ? 72 : (56 + Math.min(7, Math.abs(playerCar.speed) * 0.08));
  const targetFov = baseFov + (isPortrait ? 12 : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();

  camera.position.copy(camPosSmooth);
  if (camShake > 0.005) {
    camera.position.x += (Math.random() - 0.5) * camShake;
    camera.position.y += (Math.random() - 0.5) * camShake * 0.6;
    camShake *= Math.max(0, 1 - dt * 12);
  } else {
    camShake = 0;
  }
  camera.lookAt(camLookSmooth);
}

init();
