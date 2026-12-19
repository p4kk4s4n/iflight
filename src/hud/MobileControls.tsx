import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MobileControlsMode } from '../types/sim';

interface TouchPatch {
  pitch?: number;
  roll?: number;
  rudder?: number;
  throttle?: number;
  firingPrimary?: boolean;
  active?: boolean;
}

interface MobileControlsProps {
  mode: MobileControlsMode;
  tiltSteer: boolean;
  throttlePct: number;
  hasRetractableGear: boolean;
  gearTarget: 0 | 1;
  secondaryCooldownPct: number;
  onTouchInput: (patch: TouchPatch) => void;
  onFireSecondary: () => void;
  onCycleLock: () => void;
  onPingSquad: () => void;
  onCycleFlaps: () => void;
  onToggleGear: () => void;
  onToggleEngine: () => void;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    navigator.maxTouchPoints > 0 ||
    'ontouchstart' in window ||
    window.matchMedia?.('(pointer: coarse)').matches
  );
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  mode,
  tiltSteer,
  throttlePct,
  hasRetractableGear,
  gearTarget,
  secondaryCooldownPct,
  onTouchInput,
  onFireSecondary,
  onCycleLock,
  onPingSquad,
  onCycleFlaps,
  onToggleGear,
  onToggleEngine,
}) => {
  const [isTouch, setIsTouch] = useState(detectTouchDevice);
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);
  const [rudderVal, setRudderVal] = useState(0);
  const [firing, setFiring] = useState(false);
  const [localThrottle, setLocalThrottle] = useState(throttlePct);
  const [throttleDragging, setThrottleDragging] = useState(false);
  const [gyroReady, setGyroReady] = useState(false);
  const [gyroNeedsPrompt, setGyroNeedsPrompt] = useState(false);

  const stickRef = useRef<HTMLDivElement | null>(null);
  const throttleRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const throttlePointerId = useRef<number | null>(null);

  useEffect(() => {
    setIsTouch(detectTouchDevice());
  }, []);

  useEffect(() => {
    if (!throttleDragging) {
      setLocalThrottle(throttlePct);
    }
  }, [throttlePct, throttleDragging]);

  const visible = mode === 'on' || (mode === 'auto' && isTouch);

  // Sync active flag to InputManager
  useEffect(() => {
    if (!visible) {
      onTouchInput({ active: false, pitch: 0, roll: 0, rudder: 0, firingPrimary: false });
    }
  }, [visible, onTouchInput]);

  // Optional DeviceOrientationEvent tilt-to-steer
  useEffect(() => {
    if (!visible || !tiltSteer) {
      setGyroReady(false);
      setGyroNeedsPrompt(false);
      return;
    }

    const DevOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof DevOrient?.requestPermission === 'function' && !gyroReady) {
      setGyroNeedsPrompt(true);
      return;
    }

    const onOrient = (ev: DeviceOrientationEvent) => {
      if (stickActive) return;
      // Landscape-friendly gentle tilt mapping
      const beta = ev.beta ?? 0;   // tilt left/right in landscape or front/back in portrait
      const gamma = ev.gamma ?? 0;
      const isLandscape = window.innerWidth >= window.innerHeight;
      const rawRoll = isLandscape ? beta : gamma;
      const rawPitch = isLandscape ? (gamma > 0 ? gamma - 45 : gamma + 45) : beta - 45;
      const roll = Math.max(-1, Math.min(1, rawRoll / 30));
      const pitch = Math.max(-1, Math.min(1, rawPitch / 28));
      onTouchInput({
        active: true,
        roll: Math.abs(roll) < 0.08 ? 0 : roll,
        pitch: Math.abs(pitch) < 0.08 ? 0 : pitch,
      });
    };

    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [visible, tiltSteer, gyroReady, stickActive, onTouchInput]);

  const handleEnableGyro = async () => {
    const DevOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DevOrient?.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res === 'granted') {
          setGyroReady(true);
          setGyroNeedsPrompt(false);
        }
      } catch {
        // user dismissed
      }
    }
  };

  // Virtual Flight Stick handlers
  const updateStickFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = stickRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.38;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      setStickOffset({ x: dx, y: dy });
      onTouchInput({
        active: true,
        roll: Math.max(-1, Math.min(1, dx / maxR)),
        pitch: Math.max(-1, Math.min(1, -dy / maxR)),
      });
    },
    [onTouchInput]
  );

  const onStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    stickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setStickActive(true);
    updateStickFromClient(e.clientX, e.clientY);
  };

  const onStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.preventDefault();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const onStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    stickPointerId.current = null;
    setStickActive(false);
    setStickOffset({ x: 0, y: 0 });
    onTouchInput({ active: true, roll: 0, pitch: 0 });
  };

  // Vertical Throttle Slider handlers
  const updateThrottleFromClient = useCallback(
    (clientY: number) => {
      const el = throttleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const frac = 1 - (clientY - rect.top) / rect.height;
      const clamped = Math.max(0, Math.min(1, frac));
      setLocalThrottle(Math.round(clamped * 100));
      onTouchInput({ active: true, throttle: clamped });
    },
    [onTouchInput]
  );

  const onThrottleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    throttlePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setThrottleDragging(true);
    updateThrottleFromClient(e.clientY);
  };

  const onThrottleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (throttlePointerId.current !== e.pointerId) return;
    e.preventDefault();
    updateThrottleFromClient(e.clientY);
  };

  const onThrottleUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (throttlePointerId.current !== e.pointerId) return;
    throttlePointerId.current = null;
    setThrottleDragging(false);
  };

  const setRudder = (val: number) => {
    setRudderVal(val);
    onTouchInput({ active: true, rudder: val });
  };

  const setPrimaryFire = (down: boolean) => {
    setFiring(down);
    onTouchInput({ active: true, firingPrimary: down });
  };

  if (!visible) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none touch-none">
      {/* iOS Tilt-to-Steer permission prompt */}
      {tiltSteer && gyroNeedsPrompt && (
        <button
          type="button"
          onClick={() => void handleEnableGyro()}
          className="pointer-events-auto fixed top-20 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-xl bg-cyan-500/30 border border-cyan-300/70 text-cyan-100 hud-mono text-[11px] font-bold shadow-lg"
        >
          Tap to Enable Tilt-to-Steer Gyro
        </button>
      )}

      {/* Left Side: Rudder Buttons + Virtual Flight Stick */}
      <div className="pointer-events-auto fixed bottom-16 left-4 flex flex-col items-center gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => { e.preventDefault(); setRudder(-1); }}
            onPointerUp={() => setRudder(0)}
            onPointerCancel={() => setRudder(0)}
            onPointerLeave={() => { if (rudderVal === -1) setRudder(0); }}
            className={`px-3 py-1.5 rounded-lg border hud-mono text-[11px] font-bold backdrop-blur-md transition-colors ${
              rudderVal === -1
                ? 'bg-emerald-500/45 border-emerald-300 text-white'
                : 'bg-slate-950/45 border-slate-400/35 text-slate-200'
            }`}
          >
            &lt; Q
          </button>
          <button
            type="button"
            onPointerDown={(e) => { e.preventDefault(); setRudder(1); }}
            onPointerUp={() => setRudder(0)}
            onPointerCancel={() => setRudder(0)}
            onPointerLeave={() => { if (rudderVal === 1) setRudder(0); }}
            className={`px-3 py-1.5 rounded-lg border hud-mono text-[11px] font-bold backdrop-blur-md transition-colors ${
              rudderVal === 1
                ? 'bg-emerald-500/45 border-emerald-300 text-white'
                : 'bg-slate-950/45 border-slate-400/35 text-slate-200'
            }`}
          >
            E &gt;
          </button>
        </div>

        <div
          ref={stickRef}
          onPointerDown={onStickDown}
          onPointerMove={onStickMove}
          onPointerUp={onStickUp}
          onPointerCancel={onStickUp}
          className={`relative w-32 h-32 rounded-full border-2 backdrop-blur-md touch-none flex items-center justify-center transition-colors ${
            stickActive
              ? 'bg-slate-900/55 border-cyan-300/75'
              : 'bg-slate-950/35 border-slate-300/35'
          }`}
        >
          {/* Crosshair ticks */}
          <div className="absolute w-full h-px bg-white/15" />
          <div className="absolute h-full w-px bg-white/15" />
          <span className="absolute top-1.5 text-[9px] hud-mono text-white/45">UP</span>
          <span className="absolute bottom-1.5 text-[9px] hud-mono text-white/45">DN</span>
          {/* Thumb knob */}
          <div
            className={`w-12 h-12 rounded-full border-2 shadow-xl transition-colors ${
              stickActive
                ? 'bg-cyan-400/50 border-cyan-200'
                : 'bg-slate-200/25 border-white/60'
            }`}
            style={{
              transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
            }}
          />
        </div>
      </div>

      {/* Right Side: Action Buttons + Vertical Throttle Slider */}
      <div className="pointer-events-auto fixed bottom-16 right-4 flex items-end gap-3">
        {/* Combat & Flight Action Grid */}
        <div className="flex flex-col items-end gap-2">
          {/* Small utility pills */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCycleFlaps}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-slate-400/35 text-slate-100 hud-mono text-[10px] font-bold backdrop-blur-md active:bg-amber-500/40"
            >
              FLAP
            </button>
            {hasRetractableGear && (
              <button
                type="button"
                onClick={onToggleGear}
                className={`px-2.5 py-1.5 rounded-lg border hud-mono text-[10px] font-bold backdrop-blur-md ${
                  gearTarget === 1
                    ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100'
                    : 'bg-slate-950/50 border-slate-400/35 text-slate-200'
                }`}
              >
                GEAR
              </button>
            )}
            <button
              type="button"
              onClick={onToggleEngine}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-amber-400/45 text-amber-200 hud-mono text-[10px] font-bold backdrop-blur-md active:bg-amber-500/35"
            >
              ENG
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPingSquad}
              className="w-11 h-11 rounded-full bg-cyan-950/55 border border-cyan-300/45 text-cyan-200 hud-mono text-[9px] font-bold backdrop-blur-md active:bg-cyan-500/45"
            >
              PING
            </button>
            <button
              type="button"
              onClick={onCycleLock}
              className="w-12 h-12 rounded-full bg-amber-950/55 border border-amber-300/55 text-amber-200 hud-mono text-[10px] font-bold backdrop-blur-md active:bg-amber-500/45"
            >
              LOCK
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onFireSecondary}
              disabled={secondaryCooldownPct > 0}
              className={`relative w-14 h-14 rounded-full border-2 hud-mono text-[10px] font-black backdrop-blur-md overflow-hidden ${
                secondaryCooldownPct > 0
                  ? 'bg-slate-950/50 border-slate-500/40 text-slate-400'
                  : 'bg-orange-600/45 border-orange-300 text-orange-50 active:bg-orange-500/70'
              }`}
            >
              {secondaryCooldownPct > 0 && (
                <div
                  className="absolute inset-x-0 bottom-0 bg-orange-400/25"
                  style={{ height: `${100 - secondaryCooldownPct}%` }}
                />
              )}
              <span className="relative z-10">SEC</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => { e.preventDefault(); setPrimaryFire(true); }}
              onPointerUp={() => setPrimaryFire(false)}
              onPointerCancel={() => setPrimaryFire(false)}
              onPointerLeave={() => { if (firing) setPrimaryFire(false); }}
              className={`w-16 h-16 rounded-full border-2 hud-mono text-xs font-black backdrop-blur-md shadow-xl transition-transform ${
                firing
                  ? 'bg-red-500/75 border-red-200 text-white scale-95'
                  : 'bg-red-600/40 border-red-300/80 text-red-50'
              }`}
            >
              FIRE
            </button>
          </div>
        </div>

        {/* Vertical Throttle Slider */}
        <div className="flex flex-col items-center gap-1">
          <span className="hud-mono text-[10px] font-bold text-amber-200 drop-shadow">
            {localThrottle > 80 ? 'AB' : `${localThrottle}%`}
          </span>
          <div
            ref={throttleRef}
            onPointerDown={onThrottleDown}
            onPointerMove={onThrottleMove}
            onPointerUp={onThrottleUp}
            onPointerCancel={onThrottleUp}
            className="relative w-11 h-40 rounded-2xl bg-slate-950/45 border border-slate-300/40 backdrop-blur-md overflow-hidden touch-none"
          >
            {/* AB Zone marker */}
            <div className="absolute inset-x-0 top-0 h-[20%] bg-amber-500/18 border-b border-amber-300/45" />
            {/* Fill bar */}
            <div
              className={`absolute inset-x-0 bottom-0 transition-none ${
                localThrottle > 80
                  ? 'bg-gradient-to-t from-emerald-500/65 via-amber-400/70 to-orange-500/80'
                  : 'bg-gradient-to-t from-emerald-600/55 to-cyan-400/65'
              }`}
              style={{ height: `${localThrottle}%` }}
            />
            {/* Handle */}
            <div
              className="absolute inset-x-1 h-2.5 rounded-full bg-white/85 shadow-md -translate-y-1/2"
              style={{ bottom: `${Math.max(4, Math.min(96, localThrottle))}%` }}
            />
          </div>
          <span className="hud-mono text-[9px] text-slate-300/75">THR</span>
        </div>
      </div>
    </div>
  );
};
