import type { ControlInput } from '../types/sim';

export interface InputCallbacks {
  onFirstGesture: () => void;
  onFlapsCycle: () => void;
  onCameraCycle: () => void;
  onTimeOfDayCycle: () => void;
  onMuteToggle: () => void;
  onHudToggle: () => void;
  onQuickRespawn: () => void;
  onEngineToggle: () => void;
  onGearToggle: () => void;
  onAircraftCycle: () => void;
  onThrottleAttemptWhileOff: () => void;
  onPrimaryFire: () => void;
  onSecondaryFire: () => void;
  onTargetLockCycle: () => void;
  onSwapSecondaryWeapon: () => void;
  onSquadPing: () => void;
  onOrbitDrag: (dx: number, dy: number) => void;
  onOrbitZoom: (deltaY: number) => void;
  isOrbitMode: () => boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function applyDeadzone(val: number, dz = 0.08): number {
  if (Math.abs(val) < dz) return 0;
  return (Math.sign(val) * (Math.abs(val) - dz)) / (1 - dz);
}

function shapeTouchAxis(val: number): number {
  const c = clamp(val, -1, 1);
  const a = Math.abs(c);
  if (a < 0.03) return 0;
  return Math.sign(c) * (0.45 * a + 0.55 * Math.pow(a, 1.65));
}

export class InputManager {
  public throttle = 0.0;
  public mouseYokeX = 0; // -1..1
  public mouseYokeY = 0; // -1..1

  private keys = new Set<string>();
  private smoothPitch = 0;
  private smoothRoll = 0;
  private smoothRudder = 0;
  private touchPitch = 0;
  private touchPitchShift = 0;
  private touchRoll = 0;
  private touchRudder = 0;
  private touchActive = false;
  private touchFirePrimary = false;
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private prevGamepadFlap = false;
  private prevGamepadCam = false;

  private readonly callbacks: InputCallbacks;
  private readonly domElement: HTMLElement;

  constructor(domElement: HTMLElement, callbacks: InputCallbacks) {
    this.domElement = domElement;
    this.callbacks = callbacks;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    domElement.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private isTypingInForm(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  public setTouchInput(patch: {
    pitch?: number;
    pitchShift?: number;
    roll?: number;
    rudder?: number;
    throttle?: number;
    firingPrimary?: boolean;
    active?: boolean;
  }): void {
    if (patch.active !== undefined) this.touchActive = patch.active;
    if (patch.pitch !== undefined) this.touchPitch = clamp(patch.pitch, -1, 1);
    if (patch.pitchShift !== undefined) this.touchPitchShift = clamp(patch.pitchShift, -1, 1);
    if (patch.roll !== undefined) this.touchRoll = clamp(patch.roll, -1, 1);
    if (patch.rudder !== undefined) this.touchRudder = clamp(patch.rudder, -1, 1);
    if (patch.throttle !== undefined) {
      this.throttle = clamp(patch.throttle, 0, 1);
      if (this.throttle > 0.05) this.callbacks.onThrottleAttemptWhileOff();
    }
    if (patch.firingPrimary !== undefined) this.touchFirePrimary = patch.firingPrimary;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.callbacks.onFirstGesture();
    if (this.isTypingInForm(e.target)) return;

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'Tab'
    ) {
      e.preventDefault();
    }

    const isRepeat = e.repeat;
    this.keys.add(code);

    if (!isRepeat) {
      if (code === 'KeyF') this.callbacks.onFlapsCycle();
      else if (code === 'KeyC') this.callbacks.onCameraCycle();
      else if (code === 'KeyT') this.callbacks.onTimeOfDayCycle();
      else if (code === 'KeyM') this.callbacks.onMuteToggle();
      else if (code === 'KeyH') this.callbacks.onHudToggle();
      else if (code === 'KeyR') this.callbacks.onQuickRespawn();
      else if (code === 'KeyI') this.callbacks.onEngineToggle();
      else if (code === 'KeyG') this.callbacks.onGearToggle();
      else if (code === 'KeyV') this.callbacks.onAircraftCycle();
      else if (code === 'KeyX') this.callbacks.onSecondaryFire();
      else if (code === 'Tab') this.callbacks.onTargetLockCycle();
      else if (code === 'Digit1' || code === 'Digit2') this.callbacks.onSwapSecondaryWeapon();
      else if (code === 'KeyP') this.callbacks.onSquadPing();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.callbacks.onFirstGesture();
    this.dragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.mouseYokeX = clamp((e.clientX / w - 0.5) * 2.15, -1, 1);
    this.mouseYokeY = clamp((e.clientY / h - 0.5) * 2.15, -1, 1);

    if (this.dragging && this.callbacks.isOrbitMode()) {
      this.callbacks.onOrbitDrag(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY);
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handlePointerUp = (): void => {
    this.dragging = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    this.callbacks.onFirstGesture();
    e.preventDefault();
    if (this.callbacks.isOrbitMode()) {
      this.callbacks.onOrbitZoom(e.deltaY);
    } else {
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      this.throttle = clamp(this.throttle + step, 0, 1);
      if (step > 0) this.callbacks.onThrottleAttemptWhileOff();
    }
  };

  public sample(dt: number, invertPitch: boolean, mouseYokeEnabled: boolean): ControlInput {
    // Flight-sim default: W / ArrowUp = Nose Down (-1), S / ArrowDown = Nose Up (+1)
    let rawPitch = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) rawPitch -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) rawPitch += 1;
    if (invertPitch) rawPitch = -rawPitch;

    let rawRoll = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rawRoll -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rawRoll += 1;

    let rawRudder = 0;
    if (this.keys.has('KeyQ')) rawRudder -= 1;
    if (this.keys.has('KeyE')) rawRudder += 1;

    // Throttle keyboard adjustments
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) {
      this.throttle = clamp(this.throttle + dt * 0.55, 0, 1);
      this.callbacks.onThrottleAttemptWhileOff();
    }
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight')) {
      this.throttle = clamp(this.throttle - dt * 0.55, 0, 1);
    }

    let brakes = this.keys.has('KeyB') ? 1.0 : 0.0;

    // Continuous primary fire trigger (Space or Mobile FIRE button)
    if (this.keys.has('Space') || this.touchFirePrimary) {
      this.callbacks.onPrimaryFire();
    }

    // Merge virtual touch / gyro inputs with precision curve
    if (this.touchActive && rawPitch === 0 && rawRoll === 0) {
      rawPitch = clamp(shapeTouchAxis(this.touchPitch) + this.touchPitchShift * 0.92, -1, 1);
      rawRoll = shapeTouchAxis(this.touchRoll);
    }
    if (rawRudder === 0 && Math.abs(this.touchRudder) > 0.01) {
      rawRudder = shapeTouchAxis(this.touchRudder);
    }

    // Optional Mouse Yoke Mode
    if (mouseYokeEnabled && rawPitch === 0 && rawRoll === 0 && !this.callbacks.isOrbitMode()) {
      rawRoll = applyDeadzone(this.mouseYokeX, 0.06);
      // Mouse up = nose down (flight-sim standard), flipped if invertPitch
      let mPitch = applyDeadzone(this.mouseYokeY, 0.06);
      if (invertPitch) mPitch = -mPitch;
      rawPitch = mPitch;
    }

    // Gamepad API Support
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      const pad = pads.find((p) => p !== null && p.connected);
      if (pad) {
        const gpRoll = applyDeadzone(pad.axes[0] ?? 0, 0.09);
        let gpPitch = applyDeadzone(pad.axes[1] ?? 0, 0.09);
        if (invertPitch) gpPitch = -gpPitch;
        const gpRudder = applyDeadzone(pad.axes[2] ?? 0, 0.1);

        if (Math.abs(gpRoll) > 0) rawRoll = gpRoll;
        if (Math.abs(gpPitch) > 0) rawPitch = gpPitch;
        if (Math.abs(gpRudder) > 0) rawRudder = gpRudder;

        // Axis 3 or bumpers/triggers for throttle & brakes
        const rt = pad.buttons[7]?.value ?? 0;
        const lt = pad.buttons[6]?.value ?? 0;
        if (rt > 0.05) this.throttle = clamp(this.throttle + rt * dt * 0.5, 0, 1);
        if (lt > 0.05) brakes = Math.max(brakes, lt);

        const btnFlap = Boolean(pad.buttons[0]?.pressed);
        if (btnFlap && !this.prevGamepadFlap) this.callbacks.onFlapsCycle();
        this.prevGamepadFlap = btnFlap;

        const btnCam = Boolean(pad.buttons[3]?.pressed);
        if (btnCam && !this.prevGamepadCam) this.callbacks.onCameraCycle();
        this.prevGamepadCam = btnCam;
      }
    }

    // Tighter touch response vs. gentle spring-return keyboard feel
    const rateIn = this.touchActive ? 18.0 : 10.5;
    const rateReturn = this.touchActive ? 14.0 : 8.5;
    this.smoothPitch += (rawPitch - this.smoothPitch) * Math.min(1, dt * (rawPitch !== 0 ? rateIn : rateReturn));
    this.smoothRoll += (rawRoll - this.smoothRoll) * Math.min(1, dt * (rawRoll !== 0 ? rateIn : rateReturn));
    this.smoothRudder += (rawRudder - this.smoothRudder) * Math.min(1, dt * (rawRudder !== 0 ? rateIn : rateReturn));

    return {
      pitch: this.smoothPitch,
      roll: this.smoothRoll,
      rudder: this.smoothRudder,
      throttle: this.throttle,
      brakes,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
  }
}
