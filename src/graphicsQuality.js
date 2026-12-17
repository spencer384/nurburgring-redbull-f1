import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * 4 檔商業級畫質設定（兼顧低階筆電／舊手機至高階獨顯桌機）
 */
export const QUALITY_PRESETS = {
  LOW: {
    id: 'LOW',
    label: '省電低畫質',
    shortLabel: 'LOW',
    maxPixelRatio: 1.0,
    shadows: false,
    shadowMapSize: 512,
    softShadows: false,
    rivalShadows: false,
    bloom: false,
    bloomStrength: 0,
    vfxScale: 0.25,
    farClip: 950,
    anisotropy: 2,
    envIntensityScale: 0.85
  },
  MEDIUM: {
    id: 'MEDIUM',
    label: '流暢平衡',
    shortLabel: 'MED',
    maxPixelRatio: 1.35,
    shadows: true,
    shadowMapSize: 1024,
    softShadows: false,
    rivalShadows: false,
    bloom: false,
    bloomStrength: 0,
    vfxScale: 0.65,
    farClip: 1350,
    anisotropy: 4,
    envIntensityScale: 1.0
  },
  HIGH: {
    id: 'HIGH',
    label: '高畫質',
    shortLabel: 'HIGH',
    maxPixelRatio: 1.75,
    shadows: true,
    shadowMapSize: 2048,
    softShadows: true,
    rivalShadows: false,
    bloom: true,
    bloomStrength: 0.26,
    vfxScale: 1.0,
    farClip: 1650,
    anisotropy: 8,
    envIntensityScale: 1.1
  },
  ULTRA: {
    id: 'ULTRA',
    label: '商業極致',
    shortLabel: 'ULTRA',
    maxPixelRatio: 2.0,
    shadows: true,
    shadowMapSize: 4096,
    softShadows: true,
    rivalShadows: true,
    bloom: true,
    bloomStrength: 0.34,
    vfxScale: 1.45,
    farClip: 2000,
    anisotropy: 16,
    envIntensityScale: 1.2
  }
};

/**
 * 3 種賽道光影氛圍（物理大氣散射 + IBL 環境反射 + 霧效色溫）
 */
export const ATMOSPHERE_PRESETS = {
  AFTERNOON: {
    id: 'AFTERNOON',
    label: '午後晴空',
    elevation: 24,
    azimuth: 132,
    turbidity: 3.2,
    rayleigh: 1.8,
    mieCoefficient: 0.003,
    mieDirectionalG: 0.8,
    sunColor: 0xffe7c2,
    sunIntensity: 2.7,
    hemiSky: 0x9ec5eb,
    hemiGround: 0x1e2618,
    hemiIntensity: 0.32,
    fogColor: 0x95b8d9,
    fogDensity: 0.00052,
    exposure: 0.68,
    envIntensity: 0.30
  },
  SUNSET: {
    id: 'SUNSET',
    label: '黃金日落',
    elevation: 7.5,
    azimuth: 118,
    turbidity: 8.5,
    rayleigh: 3.1,
    mieCoefficient: 0.007,
    mieDirectionalG: 0.88,
    sunColor: 0xff9d52,
    sunIntensity: 3.1,
    hemiSky: 0xffb380,
    hemiGround: 0x1f1924,
    hemiIntensity: 0.36,
    fogColor: 0xd18a62,
    fogDensity: 0.00068,
    exposure: 0.72,
    envIntensity: 0.36
  },
  OVERCAST: {
    id: 'OVERCAST',
    label: '歐陸陰雲',
    elevation: 38,
    azimuth: 145,
    turbidity: 10.0,
    rayleigh: 0.9,
    mieCoefficient: 0.012,
    mieDirectionalG: 0.65,
    sunColor: 0xdbe6f5,
    sunIntensity: 1.85,
    hemiSky: 0xb6c6d9,
    hemiGround: 0x262c24,
    hemiIntensity: 0.62,
    fogColor: 0x9aa9bc,
    fogDensity: 0.00088,
    exposure: 0.76,
    envIntensity: 0.42
  }
};

const STORAGE_QUALITY_KEY = 'f1_nurburgring_quality_v1';
const STORAGE_ATMO_KEY = 'f1_nurburgring_atmo_v1';

export function detectRecommendedQuality() {
  const saved = localStorage.getItem(STORAGE_QUALITY_KEY);
  if (saved && QUALITY_PRESETS[saved]) return saved;

  const isMobile =
    'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;

  if (isMobile) {
    return cores >= 6 && mem >= 6 ? 'MEDIUM' : 'LOW';
  }
  if (cores >= 8 && mem >= 8) return 'HIGH';
  if (cores <= 4 && mem <= 4) return 'MEDIUM';
  return 'HIGH';
}

export function getSavedAtmosphere() {
  const saved = localStorage.getItem(STORAGE_ATMO_KEY);
  return saved && ATMOSPHERE_PRESETS[saved] ? saved : 'AFTERNOON';
}

export class GraphicsQualityManager {
  constructor({ renderer, scene, camera, sky, sunLight, hemiLight, sunDir }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sky = sky;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.sunDir = sunDir;

    this.currentQuality = detectRecommendedQuality();
    this.currentAtmosphere = getSavedAtmosphere();
    this.rivalMeshes = [];
    this._envRT = null;

    // Post-processing pipeline (used in HIGH / ULTRA)
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.26,
      0.45,
      0.86
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.applyAtmosphere(this.currentAtmosphere, false);
    this.applyQuality(this.currentQuality, false);
  }

  registerRivalMesh(mesh) {
    this.rivalMeshes.push(mesh);
    const preset = QUALITY_PRESETS[this.currentQuality];
    this._setMeshCastShadow(mesh, preset.shadows && preset.rivalShadows);
  }

  _setMeshCastShadow(root, enabled) {
    root.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = enabled;
      }
    });
  }

  getPreset() {
    return QUALITY_PRESETS[this.currentQuality];
  }

  getAtmosphere() {
    return ATMOSPHERE_PRESETS[this.currentAtmosphere];
  }

  applyQuality(level, persist = true) {
    const preset = QUALITY_PRESETS[level] || QUALITY_PRESETS.MEDIUM;
    this.currentQuality = preset.id;
    if (persist) {
      try { localStorage.setItem(STORAGE_QUALITY_KEY, preset.id); } catch (_) {}
    }

    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    // Shadow quality
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = preset.softShadows
      ? THREE.PCFSoftShadowMap
      : THREE.PCFShadowMap;
    this.sunLight.castShadow = preset.shadows;
    if (preset.shadows) {
      this.sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
      this.sunLight.shadow.needsUpdate = true;
    }

    for (const mesh of this.rivalMeshes) {
      this._setMeshCastShadow(mesh, preset.shadows && preset.rivalShadows);
    }

    // Far clip & environment intensity
    this.camera.far = preset.farClip;
    this.camera.updateProjectionMatrix();

    const atmo = ATMOSPHERE_PRESETS[this.currentAtmosphere];
    this.scene.environmentIntensity = atmo.envIntensity * preset.envIntensityScale;

    // Post-processing bloom
    this.bloomPass.strength = preset.bloomStrength;
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    return preset;
  }

  applyAtmosphere(atmoId, persist = true) {
    const atmo = ATMOSPHERE_PRESETS[atmoId] || ATMOSPHERE_PRESETS.AFTERNOON;
    this.currentAtmosphere = atmo.id;
    if (persist) {
      try { localStorage.setItem(STORAGE_ATMO_KEY, atmo.id); } catch (_) {}
    }

    const phi = THREE.MathUtils.degToRad(90 - atmo.elevation);
    const theta = THREE.MathUtils.degToRad(atmo.azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    const uniforms = this.sky.material.uniforms;
    uniforms['turbidity'].value = atmo.turbidity;
    uniforms['rayleigh'].value = atmo.rayleigh;
    uniforms['mieCoefficient'].value = atmo.mieCoefficient;
    uniforms['mieDirectionalG'].value = atmo.mieDirectionalG;
    uniforms['sunPosition'].value.copy(this.sunDir);

    this.sunLight.color.setHex(atmo.sunColor);
    this.sunLight.intensity = atmo.sunIntensity;
    this.hemiLight.color.setHex(atmo.hemiSky);
    this.hemiLight.groundColor.setHex(atmo.hemiGround);
    this.hemiLight.intensity = atmo.hemiIntensity;

    this.scene.fog.color.setHex(atmo.fogColor);
    this.scene.fog.density = atmo.fogDensity;
    this.renderer.toneMappingExposure = atmo.exposure;

    // Rebuild PMREM IBL environment map matching the selected time-of-day
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(100);
    const eu = envSky.material.uniforms;
    eu['turbidity'].value = atmo.turbidity;
    eu['rayleigh'].value = atmo.rayleigh;
    eu['mieCoefficient'].value = atmo.mieCoefficient;
    eu['mieDirectionalG'].value = atmo.mieDirectionalG;
    eu['sunPosition'].value.copy(this.sunDir);
    envScene.add(envSky);

    const nextRT = pmremGenerator.fromScene(envScene, 0.04);
    if (this._envRT) this._envRT.dispose();
    this._envRT = nextRT;
    this.scene.environment = nextRT.texture;
    const preset = QUALITY_PRESETS[this.currentQuality] || QUALITY_PRESETS.MEDIUM;
    this.scene.environmentIntensity = atmo.envIntensity * preset.envIntensityScale;
    pmremGenerator.dispose();

    return atmo;
  }

  resize(width, height) {
    const preset = this.getPreset();
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
  }

  render() {
    const preset = this.getPreset();
    if (preset.bloom) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
