# 開發交接文件 (HANDOFF) — APEX FORMULA (`v2.0.0`)

> **給另一台電腦的 Antigravity**：請先閱讀此文件即可掌握專案架構、已完成進度與建置規範，無需重讀整份歷史對話。

## 1. 專案基本資訊
- **專案名稱**：APEX FORMULA — Red Bull F1 World Championship (`v2.0.0`)
- **GitHub Repo**：`https://github.com/spencer384/nurburgring-redbull-f1`
- **GitHub Pages 線上版**：`https://spencer384.github.io/nurburgring-redbull-f1/`
- **技術棧**：Vite 6 + Three.js (`^0.170.0`) + Vanilla ES Modules + Web Audio API

---

## 2. 專案檔案架構對照

| 檔案 | 職責 |
|---|---|
| `index.html` | 主畫面（含主視覺海報 `public/images/hero-f1.jpg`、賽道／模式／AI／光影／畫質選擇器、版本號 `v2.0.0`）、遊戲 HUD 與手機觸控面板（左下 `◀ ▶` 方向鍵、右下 `BRAKE / GAS / DRS`） |
| `src/main.js` | 主迴圈、場景初始化、多賽道切換（`selectCircuit`）、大廳／設定管理、鏡頭模式與直向手機 FOV 補償、彎道提示（`updateCornerAdvisory`）、各賽道最佳單圈紀錄（`localStorage`） |
| `src/circuits.js` | 4 大世界賽道目錄（`CIRCUITS`）與程序化 3D 賽道建構器（鈴鹿 8 字立交橋＋旋轉摩天輪、蒙札高速賽道＋三色路緣石、摩納哥街道賽＋海濱隧道＋港灣遊艇）；內含 1024×1024 PBR 瀝青＋BumpMap、FIA 碎石／街道緩衝區、起跑格與 1:1 精確對齊的護欄 |
| `src/track.js` | `TrackSystem` 賽道樣條插值、`findClosest()`（使用 `hintIdx` 視窗，天然相容鈴鹿 8 字立體交叉）與路面判定（`TRACK` / `CURB` / `GRASS`） |
| `src/carPhysics.js` | F1 空氣動力與輪胎側滑物理、OBB 車對車剛體碰撞、AI 難度性能縮放（`perfMult`，玩家固定 `1.0`）、平滑護欄滑行碰撞（`barrierDist - 1.15`＋`wallHitIntensity` 震動回饋） |
| `src/aiRacer.js` | 5 階 AI 車手難度（`AI_DIFFICULTIES`：`TODDLER` 幼稚園滑步車 → `AMATEUR` → `PRO` → `F1_ACE` → `VERSTAPPEN` 終極魔王維斯塔潘）與外-內-外 Apex 賽車線演算法 |
| `src/graphicsQuality.js` | 4 檔即時熱切換畫質引擎（`LOW` / `MEDIUM` / `HIGH` / `ULTRA`，`HIGH`/`ULTRA` 啟用 `EffectComposer` + `UnrealBloomPass`）與 3 種物理大氣光影（`AFTERNOON` / `SUNSET` / `OVERCAST`） |
| `src/vfx.js` | 零 GC 物件池特效（底盤鈦合金火花、輪胎白煙／草地泥塵、車尾 ERS／煞車閃爍雨燈、高速與 DRS 邊緣速度線） |
| `src/mobileControls.js` | 觸控裝置預設自動啟用陀螺儀（Android 直接開啟、iOS 13+ 首次觸控自動請求授權）、螢幕旋轉自動校正、螢幕 `◀ ▶` 方向鍵優先覆寫轉向（放開無縫回歸陀螺儀） |
| `src/hud.js` | 排行榜、圈速、弧形轉速表、15 顆 RPM LED、小地圖（`setTrack()` 支援多賽道即時重繪） |
| `src/audio.js` | Web Audio F1 高轉速引擎聲浪與碰撞／起跑燈音效 |
| `src/style.css` | AAA 雙欄式主選單樣式、手機精簡無遮擋 HUD（`@media (max-width: 920px), (max-height: 520px)` 與直向 `@media (max-width: 600px)`） |

---

## 3. 重要開發與部署規範（必讀）
1. **GitHub Pages 直接讀取 `docs/`**：`vite.config.js` 設定 `base: './'` 且 `build.outDir: 'docs'`。每次修改 `src/` 或 `index.html` 後，**必須執行 `npm run build` 更新 `docs/`**，且務必保留 `docs/.nojekyll` 檔案！
2. **曲率正負號約定**：`track_spline.json` 與 `circuits.js` 統一為 **右彎 `curv < 0`、左彎 `curv > 0`**（`aiRacer.js` 切彎 Apex 與 `main.js` 彎道提示皆依此約定）。
3. **CarPhysics 3D 物件屬性名稱**：3D 根節點屬性為 **`car.group`**（不是 `car.mesh`）。
4. **護欄碰撞對齊規則**：`splineData.barrierDist` 代表「賽道中心線到護欄的半寬距離」，3D 護欄座標與 `carPhysics.js` 碰撞判定必須保持 1:1 一致。
5. **版本號管理**：每次正式發版請同步更新 `package.json` 的 `version` 與 `index.html` 的 `#app-version` 標籤。

---

## 4. 未來可繼續擴充的方向（建議待辦）
- [ ] **新增更多世界名賽道**：如比利時斯帕（Spa-Francorchamps / Eau Rouge）、英國銀石（Silverstone）或新加坡濱海灣夜賽（Marina Bay Night Race）。
- [ ] **車隊與塗裝選擇**：允許玩家在主畫面選擇不同 F1 車隊塗裝（Red Bull / Ferrari / Mercedes / McLaren / Aston Martin）。
- [ ] **進站換胎與輪胎磨耗策略**：軟／中／硬胎（Soft / Medium / Hard）抓地力差異與 Pit Stop 機制。
- [ ] **動態天氣系統**：雨天模式（濕滑賽道抓地力下降、雨滴特效與車尾水霧）。
- [ ] **回放鏡頭 / 鬼影車（Ghost Car）**：在計時賽模式中重播最佳單圈的半透明鬼影車供玩家追逐。
