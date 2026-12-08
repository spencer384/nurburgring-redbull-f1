import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { TrackSystem } from './track.js';
import { CarPhysics, resolveCarCollisions } from './carPhysics.js';
import { AI_TEAMS, cloneRivalCar, AIRacerController } from './aiRacer.js';
import { GameHUD, formatLapTime } from './hud.js';
import { F1AudioEngine } from './audio.js';
import { MobileController } from './mobileControls.js';

const audio = new F1AudioEngine();

const loadingScreen = document.getElementById('loading-screen');
const loadingStatus = document.getElementById('loading-status');
const loadingProgress = document.getElementById('loading-progress');
const hudEl = document.getElementById('hud');
const finishOverlay = document.getElementById('finish-overlay');
const finishTitle = document.getElementById('finish-title');
const finishStats = document.getElementById('finish-stats');
const restartBtn = document.getElementById('restart-btn');

// ---------------------------------------------------------
// 1. Renderer, Scene, Physical Sky & Cinematic Lighting
// ---------------------------------------------------------
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.65;
container.appendChild(renderer.domElement);

const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x95b8d9, 0.00055);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 1600);

// Crisp Late-Afternoon German Sun (24° elevation = deep rich contrast & long shadows without whiteout)
const sky = new Sky();
sky.scale.setScalar(2400);
scene.add(sky);

const skyUniforms = sky.material.uniforms;
skyUniforms['turbidity'].value = 3.2;
skyUniforms['rayleigh'].value = 1.8;
skyUniforms['mieCoefficient'].value = 0.003;
skyUniforms['mieDirectionalG'].value = 0.80;

const sunDir = new THREE.Vector3();
const sunPhi = THREE.MathUtils.degToRad(90 - 24);
const sunTheta = THREE.MathUtils.degToRad(132);
sunDir.setFromSphericalCoords(1, sunPhi, sunTheta);
skyUniforms['sunPosition'].value.copy(sunDir);

// Generate PMREM IBL environment map from physical sky (calibrated intensity so dark navy stays rich)
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(100);
envSky.material.uniforms['turbidity'].value = 3.2;
envSky.material.uniforms['rayleigh'].value = 1.8;
envSky.material.uniforms['mieCoefficient'].value = 0.003;
envSky.material.uniforms['mieDirectionalG'].value = 0.80;
envSky.material.uniforms['sunPosition'].value.copy(sunDir);
envScene.add(envSky);
scene.environment = pmremGenerator.fromScene(envScene, 0.04).texture;
scene.environmentIntensity = 0.26;
pmremGenerator.dispose();

// High-contrast Cinematic Lighting: controlled ambient fill + warm directional sun
const hemiLight = new THREE.HemisphereLight(0x9ec5eb, 0x1e2618, 0.30);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffe7c2, 2.7);
sunLight.position.copy(sunDir).multiplyScalar(180);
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
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------
// 4. Game State
// ---------------------------------------------------------
let track = null;
let hud = null;
let playerCar = null;
let allCars = [];
let aiControllers = [];
let raceStarted = false;
let countdownTimer = 0;
let raceTotalTime = 0;
let finishShown = false;

const camPosSmooth = new THREE.Vector3();
const camLookSmooth = new THREE.Vector3();
let camHeadingSmooth = 0;
let camShake = 0;

function startRaceSequence() {
  finishOverlay.classList.add('hidden');
  finishShown = false;
  raceStarted = false;
  raceTotalTime = 0;
  countdownTimer = 0;

  const gridOrder = [allCars[1], allCars[2], allCars[0], allCars[3], allCars[4]];
  gridOrder.forEach((car, slot) => {
    car.placeOnGrid(slot);
  });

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

    loadingStatus.textContent = '載入鈕柏林 GP 3D 賽道模型...';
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

    for (const team of AI_TEAMS) {
      const rivalMesh = cloneRivalCar(rbCarMesh, team);
      upgradeCarMaterials(rivalMesh, false); // AI cars use fast contact shadows for 5x faster shadow pass
      scene.add(rivalMesh);
      const aiCar = new CarPhysics(rivalMesh, track, {
        name: team.name,
        teamColor: team.color,
        isPlayer: false,
        totalLaps: 3
      });
      allCars.push(aiCar);
      aiControllers.push(new AIRacerController(aiCar, track, team));
    }

    loadingProgress.style.width = '100%';
    loadingScreen.classList.add('hidden');
    hudEl.classList.remove('hidden');

    startRaceSequence();

    window.__F1_GAME__ = {
      getState: () => ({
        raceStarted,
        playerPos: playerCar.position.toArray().map((n) => Number(n.toFixed(2))),
        speedKmh: Math.round(Math.abs(playerCar.speed) * 3.6),
        lap: playerCar.lap,
        camMode: CAM_MODES[camModeIdx],
        carCount: allCars.length,
        trackLength: track.totalLength
      }),
      setCamMode: (i) => { camModeIdx = i % CAM_MODES.length; }
    };

    requestAnimationFrame(animate);
  } catch (err) {
    console.error('F1 Game Init Error:', err);
    loadingStatus.textContent = `載入失敗：${err.message}`;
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

  for (const ctrl of aiControllers) {
    const aiInput = ctrl.computeInput(dt, allCars);
    ctrl.car.update(dt, aiInput, raceStarted);
  }

  // Car-to-car OBB rigid-body collision resolution (no clipping through rivals!)
  if (raceStarted) {
    resolveCarCollisions(allCars, (intensity, involvesPlayer) => {
      if (involvesPlayer) {
        audio.playCollisionThud(intensity);
        camShake = Math.max(camShake, Math.min(0.32, intensity * 0.28));
      }
    });
  }

  // Tight 4K shadow frustum following player car along golden-hour sun vector
  sunLight.position.set(
    playerCar.position.x + sunDir.x * 160,
    playerCar.position.y + sunDir.y * 160,
    playerCar.position.z + sunDir.z * 160
  );
  sunLight.target.position.copy(playerCar.position);

  updateCamera(dt);

  // Update F1 Web Audio Engine
  audio.update(playerCar.getTelemetry(), playerInput.throttle, Math.abs(playerCar.speed));

  const playerPosRank = hud.update(playerCar, allCars, CAM_MODES[camModeIdx]);

  if (playerCar.finished && !finishShown) {
    finishShown = true;
    finishTitle.textContent = `P${playerPosRank} FINISH!`;
    finishStats.innerHTML = `
      <div>完賽總時間：<strong>${formatLapTime(raceTotalTime)}</strong></div>
      <div>最快單圈：<strong>${formatLapTime(playerCar.bestLapTime)}</strong></div>
    `;
    finishOverlay.classList.remove('hidden');
  }

  renderer.render(scene, camera);
}

function updateCamera(dt) {
  const mode = CAM_MODES[camModeIdx];
  const p = playerCar.position;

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
    // Tight, locked distance (6.3m -> 6.8m max) so the Red Bull F1 stays large & prominent at 250+ km/h
    const speedStretch = Math.min(0.55, Math.abs(playerCar.speed) * 0.006);
    const dist = 6.3 + speedStretch;
    camPosSmooth.set(p.x - cfx * dist, p.y + 2.22, p.z - cfz * dist);
    camLookSmooth.set(p.x + fx * 15, p.y + 0.92, p.z + fz * 15);
  } else if (mode === 'T-CAM') {
    camPosSmooth.set(p.x - fx * 0.5, p.y + 1.48, p.z - fz * 0.5);
    camLookSmooth.set(p.x + fx * 26, p.y + 0.9, p.z + fz * 26);
  } else if (mode === 'COCKPIT') {
    camPosSmooth.set(p.x + fx * 0.35, p.y + 0.95, p.z + fz * 0.35);
    camLookSmooth.set(p.x + fx * 30, p.y + 0.82, p.z + fz * 30);
  } else {
    camPosSmooth.set(p.x - cfx * 16 + 10, p.y + 16, p.z - cfz * 16 + 10);
    camLookSmooth.set(p.x + fx * 6, p.y + 0.5, p.z + fz * 6);
  }

  // Subtle dynamic FOV (56 -> 63 deg) for speed feel without shrinking the car
  const targetFov = mode === 'T-CAM' ? 72 : (56 + Math.min(7, Math.abs(playerCar.speed) * 0.08));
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
