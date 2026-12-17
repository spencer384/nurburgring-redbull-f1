/**
 * Mobile Gyroscope Steering & Multi-Touch Pedal Controller
 * Supports Android Chrome & iOS 13+ (DeviceOrientationEvent.requestPermission)
 * Automatically adapts to Portrait (0°), Landscape-Left (90°), and Landscape-Right (-90°/270°).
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

    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchDrs = false;
    this.touchLeft = false;
    this.touchRight = false;

    this.onSwitchCam = onSwitchCam;
    this.onReset = onReset;

    this.elControls = document.getElementById('mobile-controls');
    this.btnGyro = document.getElementById('btn-gyro');
    this.btnCal = document.getElementById('btn-calibrate');
    this.btnGas = document.getElementById('btn-gas');
    this.btnBrake = document.getElementById('btn-brake');
    this.btnDrs = document.getElementById('btn-drs-touch');
    this.btnSteerLeft = document.getElementById('btn-steer-left');
    this.btnSteerRight = document.getElementById('btn-steer-right');
    this.btnCam = document.getElementById('btn-cam-touch');
    this.btnReset = document.getElementById('btn-reset-touch');
    this.elGyroStatus = document.getElementById('gyro-status');

    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920;

    if (this.isTouchDevice && this.elControls) {
      this.elControls.classList.remove('hidden');
    }

    this.bindUI();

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
    bindHold(this.btnSteerLeft, () => { this.touchLeft = true; }, () => { this.touchLeft = false; });
    bindHold(this.btnSteerRight, () => { this.touchRight = true; }, () => { this.touchRight = false; });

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

    // 螢幕旋轉時自動重新校正陀螺儀中心點
    const onOrientationChange = () => {
      if (this.gyroEnabled) {
        this.needsCalibrate = true;
      }
    };
    window.addEventListener('orientationchange', onOrientationChange);
    window.screen?.orientation?.addEventListener?.('change', onOrientationChange);

    // Also allow desktop/tablet users to toggle mobile UI button if present
    const toggleMobileBtn = document.getElementById('btn-mobile-toggle');
    toggleMobileBtn?.addEventListener('click', () => {
      this.elControls?.classList.toggle('hidden');
    });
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
      // Landscape Left: tilting top-left/bottom-right maps to beta
      tilt = ev.beta || 0;
    } else if (angle === -90 || angle === 270) {
      // Landscape Right: invert beta
      tilt = -(ev.beta || 0);
    } else {
      // Portrait: left/right tilt is gamma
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
      // Positive tilt right -> negative steer (right turn); negative tilt left -> positive steer (left turn)
      targetSteer = -Math.sign(delta) * Math.min(1.0, norm);
    }

    // Smooth low-pass filter to eliminate hand jitter while staying crisp
    this.gyroSteer += (targetSteer - this.gyroSteer) * 0.35;
  }

  getInput() {
    // 螢幕方向鍵優先覆寫轉向（+1 左轉、-1 右轉），放開後自動回歸陀螺儀控制
    const btnSteer = (this.touchLeft ? 1 : 0) - (this.touchRight ? 1 : 0);
    const steer = btnSteer !== 0 ? btnSteer : (this.gyroEnabled ? this.gyroSteer : 0);
    return {
      throttle: this.touchThrottle,
      brake: this.touchBrake,
      steer,
      drs: this.touchDrs
    };
  }
}
