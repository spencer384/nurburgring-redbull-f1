import * as THREE from 'three';

/**
 * 世界知名 F1 賽道目錄
 */
export const CIRCUITS = {
  NURBURGRING: {
    id: 'NURBURGRING',
    name: 'Nürburgring GP',
    shortName: 'NÜRBURGRING GP',
    label: '🇩🇪 德國 鈕柏林 GP',
    country: 'GERMANY',
    lengthText: '5.148 KM',
    subtitle: '德國艾菲爾山經典大獎賽賽道 · 3D 高精細場景',
    procedural: false
  },
  SUZUKA: {
    id: 'SUZUKA',
    name: 'Suzuka Circuit',
    shortName: 'SUZUKA GP',
    label: '🇯🇵 日本 鈴鹿賽道',
    country: 'JAPAN',
    lengthText: '5.807 KM',
    subtitle: '傳奇 8 字形立交橋 · 連續 S 彎、130R 與地標摩天輪',
    procedural: true
  },
  MONZA: {
    id: 'MONZA',
    name: 'Autodromo Nazionale Monza',
    shortName: 'MONZA GP',
    label: '🇮🇹 義大利 蒙札賽道',
    country: 'ITALY',
    lengthText: '5.793 KM',
    subtitle: '速度聖殿 · 超長全油門直線、Ascari 與 Parabolica',
    procedural: true
  },
  MONACO: {
    id: 'MONACO',
    name: 'Circuit de Monaco',
    shortName: 'MONACO GP',
    label: '🇲🇨 摩納哥 街道賽',
    country: 'MONACO',
    lengthText: '3.337 KM',
    subtitle: '地中海港灣狹窄街道 · 經典髮夾彎、海濱隧道與游泳池 S 彎',
    procedural: true
  }
};

/**
 * 依據控制點產生與 TrackSystem 完全相容的高精度閉合賽道 Spline 數據
 */
function buildSplineData(name, controlPoints, options = {}) {
  const {
    sampleCount = 460,
    trackWidth = 14.5,
    curbWidth = 1.6,
    barrierDist = 18.0
  } = options;

  const vecs = controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs, true, 'centripetal', 0.5);
  const spaced = curve.getSpacedPoints(sampleCount);
  // getSpacedPoints(N) returns N+1 points with last === first; drop duplicate end
  spaced.pop();

  const n = spaced.length;
  const rawPts = [];
  let totalLength = 0;

  for (let i = 0; i < n; i++) {
    const pPrev = spaced[(i - 1 + n) % n];
    const pCur = spaced[i];
    const pNext = spaced[(i + 1) % n];

    const segLen = pCur.distanceTo(pNext);
    totalLength += segLen;

    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const dz = pNext.z - pPrev.z;
    const len2d = Math.hypot(dx, dz) || 1;
    const tx = dx / len2d;
    const tz = dz / len2d;
    const ty = dy / Math.max(1, Math.hypot(dx, dy, dz));
    const rx = -tz;
    const rz = tx;

    rawPts.push({ x: pCur.x, y: pCur.y, z: pCur.z, tx, ty, tz, rx, rz, curv: 0 });
  }

  // Compute signed curvature (smoothed over ±2 samples to match track_spline.json scale)
  const segLenAvg = totalLength / n;
  for (let i = 0; i < n; i++) {
    const pA = rawPts[(i - 2 + n) % n];
    const pB = rawPts[(i + 2) % n];
    const pC = rawPts[i];
    const dtx = pB.tx - pA.tx;
    const dtz = pB.tz - pA.tz;
    const signedDot = dtx * pC.rx + dtz * pC.rz;
    const rawCurv = -(signedDot / Math.max(1, 4 * segLenAvg)) * 18.0;
    rawPts[i].curv = Number(Math.max(-0.95, Math.min(0.95, rawCurv)).toFixed(4));
  }

  return {
    name,
    totalLength: Number(totalLength.toFixed(2)),
    trackWidth,
    curbWidth,
    barrierDist,
    sampleCount: n,
    sectors: [0, Math.floor(n / 3), Math.floor((2 * n) / 3)],
    points: rawPts
  };
}

/**
 * 鈴鹿賽道控制點（真實 8 字形立體交叉：起點直線 → 1/2 號右彎 → S 彎 → Dunlop → Degner → 下穿立交橋 → 髮夾彎 → 湯匙彎 → 後直線立交橋上跨 → 130R → 減速彎）
 */
function getSuzukaControlPoints() {
  return [
    [0, 0, 0],           // Start/Finish Straight (heading -Z)
    [0, 0, -140],        // End of Main Straight
    [25, 0, -230],       // Turn 1 (Fast Right)
    [88, 1.0, -250],     // Turn 2
    [138, 2.2, -210],    // S-Curves Entry (Left-Right-Left)
    [120, 3.0, -145],    // Esses 1
    [175, 3.8, -105],    // Esses 2
    [160, 4.2, -40],     // Esses 3
    [225, 4.8, 15],      // Dunlop Curve (Sweeping Left/Right)
    [250, 3.0, 95],      // Degner 1
    [205, 1.5, 145],     // Degner 2
    [140, 0.0, 150],     // Approach Underpass (y = 0)
    [60, 0.0, 150],      // Underpass Crossing (x=60, z=150, y=0)
    [-25, 0.0, 155],     // Hairpin Approach
    [-95, 0.5, 195],     // Suzuka Hairpin Entry
    [-125, 0.5, 155],    // Hairpin Apex
    [-75, 1.0, 110],     // Hairpin Exit -> 200R
    [-150, 1.5, 45],     // Fast Sweeper toward Spoon
    [-245, 2.0, -15],    // Spoon Curve Entry
    [-280, 2.5, 55],     // Spoon Curve Apex 1
    [-230, 3.5, 115],    // Spoon Curve Exit
    [-130, 5.5, 190],    // Back Straight climbing to Overpass
    [10, 8.2, 175],      // Overpass Ramp Up
    [60, 9.2, 150],      // OVERPASS BRIDGE CROSSING (x=60, z=150, y=9.2m!)
    [105, 7.6, 110],     // Overpass Ramp Down toward 130R
    [130, 4.0, 25],      // 130R Fast Sweeping Left!
    [95, 1.5, 95],       // Approach Casio Triangle
    [52, 0.4, 108],      // Casio Chicane Left
    [22, 0.1, 88],       // Casio Chicane Right
    [0, 0, 75]           // Final Straight back to Start/Finish
  ];
}

/**
 * 義大利蒙札賽道（速度聖殿：超長大直線 → Retifilo 減速彎 → Curva Grande → Roggia → Lesmo 1/2 → Serraglio → Ascari S 彎 → Parabolica）
 */
function getMonzaControlPoints() {
  return [
    [0, 0, 0],           // Main Straight (heading -Z)
    [0, 0, -210],        // Full Throttle 350+ km/h!
    [0, 0, -350],        // Retifilo Chicane Braking
    [22, 0, -372],       // Retifilo Chicane
    [52, 0, -352],       // Curva Grande Entry
    [135, 0.5, -310],    // Curva Grande Sweeping Right
    [195, 1.0, -225],    // Approach Variante della Roggia
    [212, 1.0, -145],    // Roggia Chicane Left-Right
    [245, 1.2, -125],    // Exit Roggia
    [290, 1.5, -60],     // Lesmo 1
    [285, 1.5, 25],      // Lesmo 2
    [220, 1.0, 95],      // Serraglio Straight
    [155, 0.5, 185],     // Approach Ascari
    [125, 0.5, 245],     // Ascari Entry Left
    [155, 0.5, 285],     // Ascari Middle Right
    [110, 0.4, 325],     // Ascari Exit Left
    [20, 0.2, 345],      // Back Straight toward Parabolica
    [-85, 0.0, 345],     // Parabolica Braking Zone
    [-145, 0.0, 295],    // Parabolica Apex
    [-130, 0.0, 210],    // Parabolica Exit (flat out!)
    [-60, 0.0, 130],     // Return to Main Straight
    [0, 0, 90]
  ];
}

/**
 * 摩納哥蒙地卡羅街道賽道（起點 → 聖德沃特 → 賭場爬坡 → 髮夾彎 → 海濱隧道 → 港口減速彎 → 游泳池 S 彎 → Rascasse）
 */
function getMonacoControlPoints() {
  return [
    [0, 0, 0],           // Start/Finish Straight
    [0, 0, -110],        // Sainte Devote Braking
    [35, 2.5, -155],     // Sainte Devote Right + Beau Rivage Uphill
    [72, 7.5, -225],     // Massenet Left
    [125, 10.5, -245],   // Casino Square Right
    [175, 9.0, -205],    // Mirabeau Haute
    [165, 6.0, -155],    // Approach Fairmont Hairpin
    [205, 4.2, -138],    // Fairmont Hairpin Apex (tightest turn in F1!)
    [170, 2.8, -112],    // Mirabeau Bas
    [220, 1.4, -78],     // Portier Right into Tunnel
    [240, 1.0, 20],      // Seafront Tunnel Straight (fast!)
    [210, 0.8, 125],     // Tunnel Exit -> Nouvelle Chicane
    [165, 0.6, 145],     // Nouvelle Chicane
    [110, 0.5, 175],     // Tabac Corner (fast left)
    [60, 0.4, 155],      // Swimming Pool Entry
    [40, 0.4, 195],      // Swimming Pool Chicane
    [-15, 0.3, 185],     // La Rascasse Entry
    [-48, 0.2, 145],     // La Rascasse Hairpin
    [-22, 0.1, 95],      // Anthony Noghes
    [0, 0, 60]
  ];
}

function createRoadTexture(isStreet = false) {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Rich dark F1 asphalt base
  ctx.fillStyle = isStreet ? '#2b2f38' : '#262930';
  ctx.fillRect(0, 0, w, h);

  // Fine asphalt grain
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const v = 30 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Rubbered-in darker racing groove
  const groove = ctx.createLinearGradient(0, 0, w, 0);
  groove.addColorStop(0.0, 'rgba(0,0,0,0)');
  groove.addColorStop(0.28, 'rgba(10,12,16,0.32)');
  groove.addColorStop(0.5, 'rgba(10,12,16,0.12)');
  groove.addColorStop(0.72, 'rgba(10,12,16,0.32)');
  groove.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, w, h);

  // Crisp FIA white track limit lines
  ctx.fillStyle = '#eef2f8';
  ctx.fillRect(10, 0, 12, h);
  ctx.fillRect(w - 22, 0, 12, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCurbTexture(colors) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  const stripeH = 256 / colors.length;
  colors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(0, i * stripeH, 64, stripeH);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSponsorBarrierTexture(circuitId) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#121a2d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#dc0028';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillStyle = '#ffd100';
  ctx.fillRect(0, 110, 512, 18);

  ctx.font = '900 34px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  const label = circuitId === 'SUZUKA'
    ? 'SUZUKA · ORACLE RED BULL'
    : circuitId === 'MONZA'
      ? 'MONZA · PIRELLI F1'
      : 'MONACO · TAG HEUER F1';
  ctx.fillText(label, 256, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function buildRibbonGeometry(points, offsetLeft, offsetRight, yOffset, uvLengthScale) {
  const n = points.length;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  let distAcc = 0;
  for (let i = 0; i <= n; i++) {
    const p = points[i % n];
    if (i > 0) {
      const prev = points[(i - 1) % n];
      distAcc += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    }

    const lx = p.x + p.rx * offsetLeft;
    const lz = p.z + p.rz * offsetLeft;
    const rx = p.x + p.rx * offsetRight;
    const rz = p.z + p.rz * offsetRight;
    const y = p.y + yOffset;

    positions.push(lx, y, lz, rx, y, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    const v = distAcc * uvLengthScale;
    uvs.push(0, v, 1, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildWallGeometry(points, lateralOffset, height, yBaseOffset = 0) {
  const n = points.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  let distAcc = 0;
  for (let i = 0; i <= n; i++) {
    const p = points[i % n];
    if (i > 0) {
      const prev = points[(i - 1) % n];
      distAcc += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    }
    const x = p.x + p.rx * lateralOffset;
    const z = p.z + p.rz * lateralOffset;
    const y0 = p.y + yBaseOffset;
    const y1 = y0 + height;

    positions.push(x, y0, z, x, y1, z);
    const u = distAcc * 0.06;
    uvs.push(u, 0, u, 1);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 建構鈴鹿賽道地標：動態旋轉巨型摩天輪
 */
function createSuzukaFerrisWheel() {
  const group = new THREE.Group();
  const radius = 34;

  // Support A-frame legs
  const legMat = new THREE.MeshStandardMaterial({ color: 0xe6edf8, metalness: 0.4, roughness: 0.4 });
  const legGeo = new THREE.CylinderGeometry(0.9, 1.3, 46, 8);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(s * 12, 21, 0);
    leg.rotation.z = s * 0.28;
    group.add(leg);
  }

  // Rotating wheel rim + spokes + gondolas
  const wheel = new THREE.Group();
  wheel.position.set(0, 42, 0);
  const rimGeo = new THREE.TorusGeometry(radius, 0.9, 10, 48);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x3366ff,
    emissiveIntensity: 0.45,
    metalness: 0.5,
    roughness: 0.3
  });
  wheel.add(new THREE.Mesh(rimGeo, rimMat));

  const spokeGeo = new THREE.CylinderGeometry(0.22, 0.22, radius * 2, 6);
  const spokeMat = new THREE.MeshStandardMaterial({ color: 0xdce4f0, metalness: 0.5, roughness: 0.4 });
  const cabGeo = new THREE.BoxGeometry(2.8, 3.2, 2.4);
  const cabColors = [0xff1744, 0xffd100, 0x00e5ff, 0x76ff03, 0xff6d00, 0xe040fb];

  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    if (i < 8) {
      const spoke = new THREE.Mesh(spokeGeo, spokeMat);
      spoke.rotation.z = ang;
      wheel.add(spoke);
    }
    const cab = new THREE.Mesh(
      cabGeo,
      new THREE.MeshStandardMaterial({
        color: cabColors[i % cabColors.length],
        emissive: cabColors[i % cabColors.length],
        emissiveIntensity: 0.25,
        roughness: 0.35
      })
    );
    cab.position.set(Math.cos(ang) * radius, Math.sin(ang) * radius, 0);
    wheel.add(cab);
  }

  group.add(wheel);
  group.userData.rotatingWheel = wheel;
  return group;
}

/**
 * 產生指定世界賽道的 Spline 數據與商業級 3D 場景物件
 */
export function buildProceduralCircuit(circuitId, { fineGrassTex, asphaltRoughMap, maxAnisotropy }) {
  let splineData;
  let curbColors = ['#dc0028', '#f5f7fa'];
  let isStreet = false;

  if (circuitId === 'SUZUKA') {
    splineData = buildSplineData('Suzuka Circuit', getSuzukaControlPoints(), {
      sampleCount: 480,
      trackWidth: 14.5,
      curbWidth: 1.65,
      barrierDist: 17.5
    });
    curbColors = ['#dc0028', '#ffffff'];
  } else if (circuitId === 'MONZA') {
    splineData = buildSplineData('Autodromo Nazionale Monza', getMonzaControlPoints(), {
      sampleCount: 460,
      trackWidth: 15.2,
      curbWidth: 1.7,
      barrierDist: 19.0
    });
    curbColors = ['#009246', '#ffffff', '#ce2b37']; // 義大利三色路緣石
  } else {
    isStreet = true;
    splineData = buildSplineData('Circuit de Monaco', getMonacoControlPoints(), {
      sampleCount: 440,
      trackWidth: 12.6,
      curbWidth: 1.25,
      barrierDist: 14.6
    });
    curbColors = ['#e51c23', '#ffffff'];
  }

  const root = new THREE.Group();
  root.name = `Circuit_${circuitId}`;
  const pts = splineData.points;
  const hw = splineData.trackWidth * 0.5;
  const cw = splineData.curbWidth;
  const bd = splineData.barrierDist * 0.5;

  // 1. Ground / Sea Base
  if (isStreet) {
    // 地中海湛藍港灣水面
    const seaGeo = new THREE.PlaneGeometry(2400, 2400);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.MeshStandardMaterial({
      color: 0x0b5d99,
      roughness: 0.14,
      metalness: 0.55,
      envMapIntensity: 1.4
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.position.y = -1.6;
    sea.receiveShadow = true;
    root.add(sea);

    // 街道混凝土平台
    const deckGeo = buildRibbonGeometry(pts, -(bd + 9), bd + 9, -0.18, 0.02);
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x525866, roughness: 0.9 });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.receiveShadow = true;
    root.add(deck);
  } else {
    const gTex = fineGrassTex.clone();
    gTex.needsUpdate = true;
    gTex.repeat.set(48, 48);
    const groundGeo = new THREE.PlaneGeometry(2600, 2600);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: gTex,
      roughness: 0.95,
      metalness: 0.0
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -0.35;
    ground.receiveShadow = true;
    root.add(ground);
  }

  // 2. Asphalt Road Surface Ribbon
  const roadTex = createRoadTexture(isStreet);
  roadTex.anisotropy = maxAnisotropy;
  const roadGeo = buildRibbonGeometry(pts, -hw, hw, 0.02, 0.055);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughnessMap: asphaltRoughMap,
    roughness: 0.82,
    metalness: 0.08,
    envMapIntensity: 1.15
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // Under-deck bridge structure for Suzuka Overpass & elevated sections
  const undersideGeo = buildRibbonGeometry(pts, -(hw + cw + 0.6), hw + cw + 0.6, -0.32, 0.03);
  const undersideMat = new THREE.MeshStandardMaterial({ color: 0x3b404a, roughness: 0.85, side: THREE.DoubleSide });
  root.add(new THREE.Mesh(undersideGeo, undersideMat));

  // 3. Left & Right FIA Curbs
  const curbTex = createCurbTexture(curbColors);
  curbTex.anisotropy = maxAnisotropy;
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.72, metalness: 0.05 });
  const leftCurb = new THREE.Mesh(buildRibbonGeometry(pts, -(hw + cw), -hw, 0.045, 0.14), curbMat);
  const rightCurb = new THREE.Mesh(buildRibbonGeometry(pts, hw, hw + cw, 0.045, 0.14), curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  root.add(leftCurb, rightCurb);

  // 4. Armco Sponsor Barriers
  const barrierTex = createSponsorBarrierTexture(circuitId);
  barrierTex.anisotropy = maxAnisotropy;
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierTex,
    roughness: 0.38,
    metalness: 0.35,
    side: THREE.DoubleSide
  });
  const barrierOffset = isStreet ? (hw + cw + 0.6) : bd;
  const leftWall = new THREE.Mesh(buildWallGeometry(pts, -barrierOffset, 1.35, -0.05), barrierMat);
  const rightWall = new THREE.Mesh(buildWallGeometry(pts, barrierOffset, 1.35, -0.05), barrierMat);
  root.add(leftWall, rightWall);

  // 5. Start/Finish Checkered Line & F1 Gantry
  const p0 = pts[0];
  const startHeading = Math.atan2(-p0.tx, -p0.tz);
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(p0.x, p0.y, p0.z);
  gantryGroup.rotation.y = startHeading;

  // Checkered line strip
  const chkCanvas = document.createElement('canvas');
  chkCanvas.width = 256;
  chkCanvas.height = 64;
  const chkCtx = chkCanvas.getContext('2d');
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 16; col++) {
      chkCtx.fillStyle = (r + col) % 2 === 0 ? '#ffffff' : '#111111';
      chkCtx.fillRect(col * 16, r * 32, 16, 32);
    }
  }
  const chkTex = new THREE.CanvasTexture(chkCanvas);
  chkTex.colorSpace = THREE.SRGBColorSpace;
  const chkLine = new THREE.Mesh(
    new THREE.PlaneGeometry(splineData.trackWidth, 2.2),
    new THREE.MeshBasicMaterial({ map: chkTex })
  );
  chkLine.rotation.x = -Math.PI / 2;
  chkLine.position.y = 0.05;
  gantryGroup.add(chkLine);

  // Gantry arch
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x10182a, metalness: 0.6, roughness: 0.3 });
  const pillarGeo = new THREE.BoxGeometry(1.1, 8.2, 1.1);
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(-(hw + 1.8), 4.1, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(hw + 1.8, 4.1, 0);
  rightPillar.castShadow = true;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(splineData.trackWidth + 5.2, 2.0, 1.4), gantryMat);
  beam.position.set(0, 7.6, 0);
  beam.castShadow = true;
  const redAccent = new THREE.Mesh(
    new THREE.BoxGeometry(splineData.trackWidth + 5.3, 0.35, 1.48),
    new THREE.MeshBasicMaterial({ color: 0xdc0028 })
  );
  redAccent.position.set(0, 6.75, 0);
  gantryGroup.add(leftPillar, rightPillar, beam, redAccent);

  // Pit Building & Main Grandstand along Start/Finish Straight
  const pitMat = new THREE.MeshStandardMaterial({ color: 0xdce3ee, roughness: 0.45, metalness: 0.2 });
  const pitGlass = new THREE.MeshStandardMaterial({ color: 0x162b4d, roughness: 0.1, metalness: 0.9 });
  const pitBuilding = new THREE.Mesh(new THREE.BoxGeometry(12, 9.5, 95), pitMat);
  pitBuilding.position.set(hw + 14, 4.75, -30);
  pitBuilding.castShadow = true;
  pitBuilding.receiveShadow = true;
  const pitWin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.2, 88), pitGlass);
  pitWin.position.set(hw + 7.9, 6.2, -30);
  gantryGroup.add(pitBuilding, pitWin);

  const standMat = new THREE.MeshStandardMaterial({ color: 0x1b2640, roughness: 0.6 });
  const grandstand = new THREE.Mesh(new THREE.BoxGeometry(14, 11, 105), standMat);
  grandstand.position.set(-(hw + 17), 5.5, -25);
  grandstand.castShadow = true;
  gantryGroup.add(grandstand);

  root.add(gantryGroup);

  // 6. Circuit-Specific Iconic Landmarks & Trees / Buildings
  let animatedObject = null;

  if (circuitId === 'SUZUKA') {
    // 鈴鹿地標巨型摩天輪（位於起點主看台外側）
    const ferris = createSuzukaFerrisWheel();
    ferris.position.set(-82, 0, -45);
    ferris.rotation.y = 0.35;
    root.add(ferris);
    animatedObject = ferris.userData.rotatingWheel;

    // 鈴鹿立交橋橋墩支撐
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8c939e, roughness: 0.85 });
    for (let i = 0; i < pts.length; i += 6) {
      if (pts[i].y > 4.5) {
        const h = pts[i].y;
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, h, 8), pierMat);
        pier.position.set(pts[i].x, h * 0.5 - 0.3, pts[i].z);
        root.add(pier);
      }
    }
  }

  if (circuitId === 'MONACO') {
    // 摩納哥海濱隧道頂蓋（涵蓋高 Z 海濱直線段）
    const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.75, side: THREE.DoubleSide });
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      if (p.x > 190 && p.z > -45 && p.z < 95) {
        const seg = new THREE.Group();
        seg.position.set(p.x, p.y, p.z);
        seg.rotation.y = Math.atan2(-p.tx, -p.tz);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(splineData.trackWidth + 5.5, 0.8, 6.2), tunnelMat);
        roof.position.y = 6.2;
        const lightStrip = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 0.12, 2.2),
          new THREE.MeshBasicMaterial({ color: 0xfff0c2 })
        );
        lightStrip.position.y = 5.75;
        seg.add(roof, lightStrip);
        root.add(seg);
      }
    }

    // 摩納哥港灣高樓與地中海豪華遊艇
    const bldgColors = [0xe8d9c5, 0xd8c3a5, 0xf2e9dc, 0xc9d6df, 0xded4c8];
    const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < pts.length; i += 9) {
      const p = pts[i];
      const side = i % 18 === 0 ? -1 : 1;
      const dist = barrierOffset + 16 + (i % 5) * 4;
      const bx = p.x + p.rx * side * dist;
      const bz = p.z + p.rz * side * dist;
      const bh = 14 + (i * 7) % 28;
      const bw = 10 + (i * 3) % 10;
      const bMesh = new THREE.Mesh(
        bldgGeo,
        new THREE.MeshStandardMaterial({ color: bldgColors[i % bldgColors.length], roughness: 0.65 })
      );
      bMesh.scale.set(bw, bh, bw);
      bMesh.position.set(bx, p.y + bh * 0.5 - 1.5, bz);
      root.add(bMesh);
    }

    // 豪華遊艇（停泊於港灣水面）
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.1 });
    const deckWood = new THREE.MeshStandardMaterial({ color: 0x1c283d, roughness: 0.2, metalness: 0.7 });
    const yachtCoords = [[95, 225], [140, 235], [185, 210], [50, 240], [115, 260]];
    for (const [yx, yz] of yachtCoords) {
      const yGroup = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 20), hullMat);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.5, 10), deckWood);
      cabin.position.set(0, 2.2, -1);
      yGroup.add(hull, cabin);
      yGroup.position.set(yx, -0.6, yz);
      yGroup.rotation.y = 0.6;
      root.add(yGroup);
    }
  } else {
    // 鈴鹿 & 蒙札：高效率 InstancedMesh 賽道周邊樹林（零卡頓！）
    const treeCount = 160;
    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.7, 5.2, 6);
    const crownGeo = new THREE.ConeGeometry(3.8, 10.5, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.95 });
    const crownMat = new THREE.MeshStandardMaterial({
      color: circuitId === 'SUZUKA' ? 0x265928 : 0x1e4d24,
      roughness: 0.88
    });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    const dummy = new THREE.Object3D();

    let placed = 0;
    for (let i = 0; i < pts.length && placed < treeCount; i += 3) {
      const p = pts[i];
      if (p.y > 4.0) continue; // 避開立交橋
      const side = placed % 2 === 0 ? 1 : -1;
      const dist = bd + 10 + (placed * 13 % 28);
      const tx = p.x + p.rx * side * dist;
      const tz = p.z + p.rz * side * dist;
      const sc = 0.85 + (placed % 5) * 0.16;

      dummy.position.set(tx, 2.2 * sc, tz);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx, 8.0 * sc, tz);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    trunks.count = placed;
    crowns.count = placed;
    root.add(trunks, crowns);
  }

  return {
    splineData,
    sceneGroup: root,
    update(dt) {
      if (animatedObject) {
        animatedObject.rotation.z += dt * 0.16;
      }
    }
  };
}
