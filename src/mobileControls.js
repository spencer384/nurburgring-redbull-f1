/**
 * Mobile Gyroscope Steering, Analog Virtual Joystick & Landscape Fullscreen Controller
 * - Supports Android Chrome & iOS 13+ (DeviceOrientationEvent.requestPermission)
 * - Auto-adapts to Portrait (0°), Landscape-Left (90°), and Landscape-Right (-90°/270°)
 * - Progressive Analog Virtual Joystick (light/heavy proportional steering) coexists with default-on Gyroscope
 */
export class MobileController {
  constructor({ onSwitchCam, onReset }) {
    this.gyroEnabled = false;
    this.gyroSteer = 0;
    this.rawTilt = 0;
    this.centerOffset = 0;
    this.needsCalibrate = false;
    this._pendingAutoGyro = false;
    this._statusTimer = null;
    this._rotateDismissed = false;

    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchDrs = false;

    // Analog Virtual Joystick State
    this.joystickActive = false;
    this.joystickPointerId = null;
    this.joystickTarget = 0; // -1 (right) to +1 (left)
    this.joystickSteer = 0;

    this.onSwitchCam = onSwitchCam;
    this.onReset = onReset;

    this.elControls = document.getElementById('mobile-controls');
    this.btnGyro = document.getElementById('btn-gyro');
    this.btnCal = document.getElementById('btn-calibrate');
    this.btnGas = document.getElementById('btn-gas');
    this.btnBrake = document.getElementById('btn-brake');
    this.btnDrs = document.getElementById('btn-drs-touch');
    this.btnCam = document.getElementById('btn-cam-touch');
    this.btnFullscreen = document.getElementById('btn-fullscreen-touch');
    this.btnReset = document.getElementById('btn-reset-touch');
    this.elGyroStatus = document.getElementById('gyro-status');

    this.elJoystick = document.getElementById('steer-joystick');
    this.elJoyKnob = document.getElementById('joy-knob');

    this.elRotateHint = document.getElementById('rotate-hint');
    this.btnRotateFs = document.getElementById('btn-rotate-fs');
    this.btnRotateDismiss = document.getElementById('btn-rotate-dismiss');

    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920;

    if (this.isTouchDevice && this.elControls) {
      this.elControls.classList.remove('hidden');
    }

    this.bindUI();
    this.bindJoystick();
    this.updateRotateHint();

    // 手機／觸控裝置預設自動開啟陀螺儀控制
    if (this.isTouchDevice) {
      this.initDefaultGyro();
    }
  }

  bindUI() {
    const bindHold = (el, onDown, onUp) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        el.classList.add('pressed');
        onDown();
      });
      const release = (e) => {
        e.preventDefault();
        el.classList.remove('pressed');
        onUp();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };

    bindHold(this.btnGas, () => { this.touchThrottle = 1; }, () => { this.touchThrottle = 0; });
    bindHold(this.btnBrake, () => { this.touchBrake = 1; }, () => { this.touchBrake = 0; });
    bindHold(this.btnDrs, () => { this.touchDrs = true; }, () => { this.touchDrs = false; });

    this.btnCam?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onSwitchCam?.();
    });
    this.btnReset?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onReset?.();
    });
    this.btnCal?.addEventListener('click', (e) => {
      e.preventDefault();
      this.centerOffset = this.rawTilt;
      this.showToast('已校正中心');
    });
    this.btnGyro?.addEventListener('click', async (e) => {
      e.preventDefault();
      this._pendingAutoGyro = false;
      await this.toggleGyro();
    });
    this.btnFullscreen?.addEventListener('click', async (e) => {
      e.preventDefault();
      await this.toggleFullscreen();
    });

    this.btnRotateFs?.addEventListener('click', async (e) => {
      e.preventDefault();
      await this.enterLandscapeFullscreen();
    });
    this.btnRotateDismiss?.addEventListener('click', (e) => {
      e.preventDefault();
      this._rotateDismissed = true;
      this.elRotateHint?.classList.add('hidden');
    });

    // 螢幕旋轉／尺寸變化時：自動校正陀螺儀中心點並更新橫屏提示
    const onOrientationChange = () => {
      if (this.gyroEnabled) {
        this.needsCalibrate = true;
      }
      this.updateRotateHint();
    };
    window.addEventListener('orientationchange', onOrientationChange);
    window.addEventListener('resize', () => this.updateRotateHint());
    window.screen?.orientation?.addEventListener?.('change', onOrientationChange);
    document.addEventListener('fullscreenchange', () => {
      this.btnFullscreen?.classList.toggle('active', Boolean(document.fullscreenElement));
      this.updateRotateHint();
    });

    // 桌機／平板切換觸控面板按鈕
    const toggleMobileBtn = document.getElementById('btn-mobile-toggle');
    toggleMobileBtn?.addEventListener('click', () => {
      this.elControls?.classList.toggle('hidden');
    });
  }

  /**
   * 類比虛擬轉向搖桿：支援輕重漸進轉向（細微修正與滿舵髮夾彎皆精準流暢）
   */
  bindJoystick() {
    if (!this.elJoystick || !this.elJoyKnob) return;

    const updateFromPointer = (clientX, clientY) => {
      const rect = this.elJoystick.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxRadius = Math.max(28, rect.width * 0.38);

      const rawDx = clientX - cx;
      const rawDy = clientY - cy;
      const dist = Math.hypot(rawDx, rawDy);
      const scale = dist > maxRadius ? maxRadius / dist : 1;
      const clampedX = rawDx * scale;
      const clampedY = rawDy * scale * 0.35; // 視覺上微幅上下隨動，以左右轉向為主

      this.elJoyKnob.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0)`;

      // 歸一化水平偏移 (-1 左滿舵 .. +1 右滿舵)
      const normX = Math.max(-1, Math.min(1, rawDx / maxRadius));
      const absX = Math.abs(normX);
      const deadzone = 0.08;

      if (absX <= deadzone) {
        this.joystickTarget = 0;
      } else {
        const linear = (absX - deadzone) / (1 - deadzone);
        // 漸進非線性曲線 (pow 1.5)：輕推微調極為柔和，推到底俐落滿舵
        const curved = Math.pow(linear, 1.5);
        // 遊戲座標系：左轉 +1、右轉 -1
        this.joystickTarget = -Math.sign(normX) * Math.min(1.0, curved);
      }
    };

    const resetKnob = () => {
      this.joystickActive = false;
      this.joystickPointerId = null;
      this.joystickTarget = 0;
      this.elJoystick.classList.remove('active');
      this.elJoyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    };

    this.elJoystick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.joystickPointerId = e.pointerId;
      this.joystickActive = true;
      this.elJoystick.classList.add('active');
      this.elJoystick.setPointerCapture?.(e.pointerId);
      updateFromPointer(e.clientX, e.clientY);
    });

    this.elJoystick.addEventListener('pointermove', (e) => {
      if (!this.joystickActive || e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      updateFromPointer(e.clientX, e.clientY);
    });

    const onRelease = (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      resetKnob();
    };
    this.elJoystick.addEventListener('pointerup', onRelease);
    this.elJoystick.addEventListener('pointercancel', onRelease);
    this.elJoystick.addEventListener('lostpointercapture', onRelease);
  }

  updateRotateHint() {
    if (!this.elRotateHint) return;
    const isPortrait = window.innerHeight > window.innerWidth;
    const shouldShow = this.isTouchDevice && isPortrait && !this._rotateDismissed;
    this.elRotateHint.classList.toggle('hidden', !shouldShow);
  }

  /**
   * 嘗試進入全螢幕並鎖定橫向顯示（Android Chrome 原生支援；iOS 自動降級不報錯）
   */
  async enterLandscapeFullscreen() {
    if (!this.isTouchDevice) return;
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
      }
    } catch (_) {
      // iOS Safari 等不支援 Fullscreen API 時靜默略過
    }

    try {
      if (window.screen?.orientation?.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch (_) {
      // 未進入全螢幕或裝置不支援鎖定方向時靜默略過
    }
    this.updateRotateHint();
  }

  async toggleFullscreen() {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch (_) {}
      this.btnFullscreen?.classList.remove('active');
      return;
    }
    await this.enterLandscapeFullscreen();
    if (document.fullscreenElement) {
      this.btnFullscreen?.classList.add('active');
    } else {
      this.showToast('請橫持手機遊玩');
    }
  }

  initDefaultGyro() {
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      this.updateGyroButton('📱 無陀螺儀', false);
      return;
    }

    // iOS 13+ 必須由使用者手勢觸發 requestPermission，於首次觸控螢幕時自動啟用
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      this._pendingAutoGyro = true;
      this.updateGyroButton('📱 點擊開陀螺', false);
      const triggerOnce = async () => {
        if (!this._pendingAutoGyro || this.gyroEnabled) return;
        this._pendingAutoGyro = false;
        await this.enableGyro();
      };
      window.addEventListener('pointerdown', triggerOnce, { once: true, passive: true });
      return;
    }

    // Android Chrome 等瀏覽器直接預設啟用陀螺儀
    this.enableGyro();
  }

  updateGyroButton(label, active) {
    if (!this.btnGyro) return;
    this.btnGyro.textContent = label;
    this.btnGyro.classList.toggle('active', Boolean(active));
  }

  showToast(msg) {
    if (!this.elGyroStatus) return;
    this.elGyroStatus.textContent = msg;
    this.elGyroStatus.classList.remove('hidden');
    clearTimeout(this._statusTimer);
    this._statusTimer = setTimeout(() => {
      this.elGyroStatus?.classList.add('hidden');
    }, 2000);
  }

  disableGyro() {
    this.gyroEnabled = false;
    this.gyroSteer = 0;
    if (this._onOrientation) {
      window.removeEventListener('deviceorientation', this._onOrientation, true);
    }
    this.updateGyroButton('📱 陀螺:關', false);
  }

  async enableGyro() {
    if (this.gyroEnabled) return true;

    if (typeof window.DeviceOrientationEvent === 'undefined') {
      this.updateGyroButton('📱 無陀螺儀', false);
      this.showToast('裝置不支援陀螺儀');
      return false;
    }

    // iOS 13+ requires explicit user-gesture permission prompt
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this.updateGyroButton('📱 陀螺:關', false);
          this.showToast('未授權陀螺儀');
          return false;
        }
      } catch (err) {
        this.updateGyroButton('📱 陀螺:關', false);
        this.showToast('需要 HTTPS 才能授權');
        return false;
      }
    }

    this.needsCalibrate = true;
    this.gyroEnabled = true;
    this._onOrientation = (ev) => this.handleOrientation(ev);
    window.addEventListener('deviceorientation', this._onOrientation, true);
    this.updateGyroButton('📱 陀螺:開', true);
    return true;
  }

  async toggleGyro() {
    if (this.gyroEnabled) {
      this.disableGyro();
      return;
    }
    await this.enableGyro();
  }

  handleOrientation(ev) {
    if (ev.gamma === null && ev.beta === null) return;

    // Detect screen orientation angle (0 portrait, 90 landscape-left, 270/-90 landscape-right)
    const angle =
      (window.screen?.orientation && typeof window.screen.orientation.angle === 'number')
        ? window.screen.orientation.angle
        : (typeof window.orientation === 'number' ? window.orientation : 0);

    let tilt = 0;
    if (angle === 90) {
      tilt = ev.beta || 0;
    } else if (angle === -90 || angle === 270) {
      tilt = -(ev.beta || 0);
    } else {
      tilt = ev.gamma || 0;
    }

    this.rawTilt = tilt;
    if (this.needsCalibrate) {
      this.centerOffset = tilt;
      this.needsCalibrate = false;
    }

    const delta = tilt - this.centerOffset;
    const deadzone = 2.5; // degrees
    const maxTilt = 28.0; // degrees for full lock

    let targetSteer = 0;
    if (Math.abs(delta) > deadzone) {
      const norm = (Math.abs(delta) - deadzone) / (maxTilt - deadzone);
      targetSteer = -Math.sign(delta) * Math.min(1.0, norm);
    }

    // Smooth low-pass filter to eliminate hand jitter while staying crisp
    this.gyroSteer += (targetSteer - this.gyroSteer) * 0.35;
  }

  getInput() {
    // 類比虛擬搖桿平滑濾波：輕重轉向細膩、放開俐落回正
    const smoothRate = this.joystickActive ? 0.38 : 0.48;
    this.joystickSteer += (this.joystickTarget - this.joystickSteer) * smoothRate;
    if (!this.joystickActive && Math.abs(this.joystickSteer) < 0.008) {
      this.joystickSteer = 0;
    }

    // 使用虛擬搖桿時優先覆寫，放開後自動回歸陀螺儀控制
    const useJoy = this.joystickActive || Math.abs(this.joystickSteer) > 0.008;
    const steer = useJoy ? this.joystickSteer : (this.gyroEnabled ? this.gyroSteer : 0);

    return {
      throttle: this.touchThrottle,
      brake: this.touchBrake,
      steer,
      drs: this.touchDrs
    };
  }
}
