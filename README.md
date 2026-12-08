# Nürburgring GP — Red Bull F1 Racing (Blender + Three.js)

使用 **Blender 4.5** 建模與 **Three.js (Vite)** 打造的鈕柏林 GP 大獎賽道（Nürburgring GP-Strecke）紅牛 F1 競速遊戲，支援電腦鍵盤與手機陀螺儀體感操控。

## 線上試玩（支援手機 HTTPS 陀螺儀）
- **GitHub Pages**：https://spencer384.github.io/nurburgring-redbull-f1/

## 主要特色
- **Blender High Poly 紅牛 F1 模型**：保留 44,940 面高模細節，套用紅牛塗裝（消光海軍藍清漆、黃色鼻錐與進氣口、紅色雙牛與側箱拉花、Pirelli 紅圈胎壁）並分離四輪做轉向與滾動動畫。
- **鈕柏林 GP 3D 賽道**：還原 Castrol-S、Mercedes Arena、Dunlop Kehre、Schumacher-S、Veedol Chicane 等經典彎形，包含 Armco 贊助看板護欄、礫石緩衝區、起跑五紅燈龍門架、階梯看台、Pit 建築與計時塔、360° Eifel 山谷與 700 棵針葉樹。
- **擬真 F1 操控與剛體碰撞**：2D 速度向量與輪胎側滑角、速度平方空力下壓力、重煞重心轉移、2D OBB 車對車剛體碰撞物理與 4 台不同車隊 AI 對手競速。
- **Web Audio F1 高轉速引擎聲浪**：11,000–18,000 RPM 排氣共振腔合成聲浪、升檔斷油、降檔補油、路肩震動與碰撞音效。
- **F1 儀表板與手機陀螺儀**：0–18,000 RPM 弧形轉速表、15 顆換檔 LED、小地圖、4 種視角切換，以及支援 iOS/Android 的直橫屏陀螺儀轉向與多點觸控踏板。

## 操作方式
- **電腦鍵盤**：`W / ↑` 加速、`S / ↓ / Space` 煞車/倒車、`A / D` 轉向、`Shift` 或 `E` 啟動 DRS、`C` 切換視角、`R` 重置回賽道、`M` 靜音。
- **手機體感**：點擊上方 **「📱 開啟陀螺儀」** 並授權，左右傾斜手機轉向，左下/右下觸控踏板控制煞車、油門與 DRS。

## 本地開發
```bash
npm install
npm run dev
```
