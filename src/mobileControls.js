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

    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchDrs = false;
    this.touchSteerBtn = 0; // Optional fallback if device lacks gyro

    this.onSwitchCam = onSwitchCam;
    this.onReset = onReset;

    this.elControls = document.getElementById('mobile-controls');
    this.btnGyro = document.getElementById('btn-gyro');
    this.btnCal = document.getElementById('btn-calibrate');
    this.btnGas = document.getElementById('btn-gas');
    this.btnBrake = document.getElementById('btn-brake');
    this.btnDrs = document.getElementById('btn-drs-touch');
    this.btnCam = document.getElementById('btn-cam-touch');
    this.btnReset = document.getElementById('btn-reset-touch');
    this.elGyroStatus = document.getElementById('gyro-status');

    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920;

    if (this.isTouchDevice && this.elControls) {
      this.elControls.classList.remove('hidden');
    }

    this.bindUI();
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
      this.setStatus('已校正中心');
    });
    this.btnGyro?.addEventListener('click', async (e) => {
      e.preventDefault();
      await this.toggleGyro();
    });

    // Also allow desktop/tablet users to toggle mobile UI button if present
    const toggleMobileBtn = document.getElementById('btn-mobile-toggle');
    toggleMobileBtn?.addEventListener('click', () => {
      this.elControls?.classList.toggle('hidden');
    });
  }

  setStatus(msg) {
    if (this.elGyroStatus) this.elGyroStatus.textContent = msg;
  }

  async toggleGyro() {
    if (this.gyroEnabled) {
      this.gyroEnabled = false;
      this.gyroSteer = 0;
      window.removeEventListener('deviceorientation', this._onOrientation);
      this.btnGyro?.classList.remove('active');
      this.setStatus('陀螺儀: 關');
      return;
    }

    if (typeof window.DeviceOrientationEvent === 'undefined') {
      this.setStatus('裝置不支援陀螺儀');
      return;
    }

    // iOS 13+ requires explicit user-gesture permission prompt
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this.setStatus('未授權陀螺儀');
          return;
        }
      } catch (err) {
        this.setStatus('需要 HTTPS 才能授權');
        return;
      }
    }

    this.needsCalibrate = true;
    this.gyroEnabled = true;
    this._onOrientation = (ev) => this.handleOrientation(ev);
    window.addEventListener('deviceorientation', this._onOrientation, true);
    this.btnGyro?.classList.add('active');
    this.setStatus('陀螺儀: 開');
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
    return {
      throttle: this.touchThrottle,
      brake: this.touchBrake,
      steer: this.gyroEnabled ? this.gyroSteer : this.touchSteerBtn,
      drs: this.touchDrs
    };
  }
}
