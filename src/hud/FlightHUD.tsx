import React, { useState } from 'react';
import type { FlightTelemetry, HorizonFrame } from '../types/sim';

export interface HorizonDomRefs {
  ladderGroup: React.RefObject<SVGGElement | null>;
  rollRingGroup: React.RefObject<SVGGElement | null>;
  fpmGroup: React.RefObject<SVGGElement | null>;
  mouseReticle: React.RefObject<HTMLDivElement | null>;
  cloudMistVeil: React.RefObject<HTMLDivElement | null>;
}

interface FlightHUDProps {
  telemetry: FlightTelemetry | null;
  visible: boolean;
  horizonRefs: HorizonDomRefs;
  onToggleEngine: () => void;
  onToggleGear: () => void;
}

const PITCH_MARKS = [-30, -25, -20, -15, -10, -5, 5, 10, 15, 20, 25, 30];

function wrapAngleDiff(targetDeg: number, headingDeg: number): number {
  let d = targetDeg - headingDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export function applyHorizonFrame(refs: HorizonDomRefs, frame: HorizonFrame): void {
  const ladder = refs.ladderGroup.current;
  if (ladder) {
    const pitchOffset = frame.pitchDeg * 4.0;
    ladder.setAttribute(
      'transform',
      `translate(160 160) rotate(${-frame.rollDeg.toFixed(2)}) translate(0 ${pitchOffset.toFixed(2)})`
    );
  }

  const ring = refs.rollRingGroup.current;
  if (ring) {
    ring.setAttribute('transform', `translate(160 160) rotate(${-frame.rollDeg.toFixed(2)})`);
  }

  const fpm = refs.fpmGroup.current;
  if (fpm) {
    const fx = Math.max(-72, Math.min(72, frame.flightPathXDeg * 3.8));
    const fy = Math.max(-72, Math.min(72, -frame.flightPathYDeg * 3.8));
    fpm.setAttribute('transform', `translate(${(160 + fx).toFixed(1)} ${(160 + fy).toFixed(1)})`);
  }

  const reticle = refs.mouseReticle.current;
  if (reticle) {
    if (frame.mouseYokeActive) {
      reticle.style.opacity = '1';
      reticle.style.transform = `translate(${frame.mouseYokeX * 64}px, ${frame.mouseYokeY * 64}px)`;
    } else {
      reticle.style.opacity = '0';
    }
  }

  // Sunlit cloud-immersion mist veil tinted by live atmosphere
  const mist = refs.cloudMistVeil.current;
  if (mist) {
    const d = frame.inCloudDensity;
    if (d > 0.02) {
      const [r, g, b] = frame.cloudMistRgb;
      mist.style.opacity = String(Math.min(0.82, d * 0.85));
      mist.style.background = `radial-gradient(circle at 50% 45%, rgba(${r},${g},${b},0.65) 0%, rgba(${r},${g},${b},0.92) 72%)`;
    } else {
      mist.style.opacity = '0';
    }
  }
}

export const FlightHUD: React.FC<FlightHUDProps> = ({
  telemetry,
  visible,
  horizonRefs,
  onToggleEngine,
  onToggleGear,
}) => {
  const [controlsOpen, setControlsOpen] = useState(false);

  if (!telemetry) return null;

  const isFighter = telemetry.aircraftId === 'fighter';
  const isAlien = telemetry.aircraftId === 'alien';
  const isSeaplane = telemetry.aircraftId === 'seaplane';
  const isHeli = telemetry.aircraftId === 'heli';
  const isBomber = telemetry.aircraftId === 'bomber';

  // Unique theme palette per aircraft (all 6!)
  const theme = isFighter
    ? {
        text: 'text-[#6dff9b]',
        accent: '#34f57a',
        secondary: '#a3e635',
        border: 'border-[#34f57a]/45',
        glass: 'bg-[#031208]/68 backdrop-blur-md border border-[#34f57a]/35 shadow-[0_0_24px_rgba(34,197,94,0.14)]',
        bar: 'bg-gradient-to-r from-emerald-500 via-lime-400 to-amber-400',
        markerCol: 'bg-[#34f57a] shadow-[0_0_8px_#34f57a]',
      }
    : isAlien
      ? {
          text: 'text-cyan-200',
          accent: '#22d3ee',
          secondary: '#c084fc',
          border: 'border-cyan-300/45',
          glass: 'bg-[#06061a]/65 backdrop-blur-md border border-cyan-400/35 shadow-[0_0_28px_rgba(168,85,247,0.18)]',
          bar: 'bg-gradient-to-r from-cyan-400 via-sky-400 to-fuchsia-400',
          markerCol: 'bg-fuchsia-400 shadow-[0_0_10px_#e879f9]',
        }
      : isSeaplane
        ? {
            text: 'text-sky-100',
            accent: '#38bdf8',
            secondary: '#fbbf24',
            border: 'border-sky-300/45',
            glass: 'bg-[#041824]/68 backdrop-blur-md border border-sky-400/35 shadow-[0_0_24px_rgba(14,165,233,0.16)]',
            bar: 'bg-gradient-to-r from-cyan-400 to-sky-300',
            markerCol: 'bg-sky-300 shadow-[0_0_8px_#38bdf8]',
          }
        : isHeli
          ? {
              text: 'text-lime-100',
              accent: '#a3e635',
              secondary: '#f59e0b',
              border: 'border-lime-400/45',
              glass: 'bg-[#0d1709]/68 backdrop-blur-md border border-lime-400/35 shadow-[0_0_24px_rgba(132,204,22,0.14)]',
              bar: 'bg-gradient-to-r from-lime-400 to-emerald-400',
              markerCol: 'bg-lime-400 shadow-[0_0_8px_#a3e635]',
            }
          : isBomber
            ? {
                text: 'text-amber-100',
                accent: '#f59e0b',
                secondary: '#fb923c',
                border: 'border-amber-400/45',
                glass: 'bg-[#1a1206]/68 backdrop-blur-md border border-amber-400/35 shadow-[0_0_24px_rgba(245,158,11,0.14)]',
                bar: 'bg-gradient-to-r from-amber-500 to-orange-400',
                markerCol: 'bg-amber-400 shadow-[0_0_8px_#f59e0b]',
              }
            : {
                text: 'text-emerald-200',
                accent: '#6ee7b7',
                secondary: '#fbbf24',
                border: 'border-emerald-400/45',
                glass: 'hud-glass',
                bar: 'bg-gradient-to-r from-emerald-400 to-amber-400',
                markerCol: 'bg-amber-400 shadow-[0_0_8px_#fbbf24]',
              };

  const ias = telemetry.airspeedKts;
  const alt = telemetry.altitudeMslFt;
  const agl = telemetry.altitudeAglFt;
  const vsi = telemetry.vsiFpm;
  const hdg = telemetry.headingDeg;

  // Adaptive airspeed tape scale for slow bush plane vs supersonic jet/alien
  const iasStep = ias >= 500 ? 50 : ias >= 220 ? 25 : 10;
  const iasPxPerKt = ias >= 500 ? 0.55 : ias >= 220 ? 1.0 : 2.2;
  const iasTicks: number[] = [];
  const baseIas = Math.floor(ias / iasStep) * iasStep;
  for (let k = baseIas - iasStep * 5; k <= baseIas + iasStep * 5; k += iasStep) {
    if (k >= 0) iasTicks.push(k);
  }

  const altStep = alt >= 6000 ? 500 : 100;
  const altPxPerFt = alt >= 6000 ? 0.04 : 0.14;
  const altTicks: number[] = [];
  const baseAlt = Math.floor(alt / altStep) * altStep;
  for (let f = baseAlt - altStep * 5; f <= baseAlt + altStep * 5; f += altStep) {
    if (f >= 0) altTicks.push(f);
  }

  const hdgTicks: number[] = [];
  const baseHdg = Math.floor(hdg / 5) * 5;
  for (let d = baseHdg - 55; d <= baseHdg + 55; d += 5) {
    hdgTicks.push(d);
  }

  const compassLabel = (deg: number): string => {
    const n = ((deg % 360) + 360) % 360;
    if (n === 0) return 'N';
    if (n === 90) return 'E';
    if (n === 180) return 'S';
    if (n === 270) return 'W';
    if (n % 30 === 0) return String(n / 10).padStart(2, '0');
    return '';
  };

  const vsiFrac = Math.max(-1, Math.min(1, vsi / (isFighter || isAlien ? 12000 : 1800)));
  const stallSpeed = isAlien ? 24 : isFighter ? 112 : telemetry.flapsStage === 2 ? 39 : telemetry.flapsStage === 1 ? 42 : 46;
  const gearLabel =
    telemetry.gearDeploy > 0.96
      ? isAlien ? 'PADS DN' : 'GEAR DN'
      : telemetry.gearDeploy < 0.04
        ? isAlien ? 'PADS UP' : 'GEAR UP'
        : 'TRANSIT';

  return (
    <>
      {/* 60 Hz Sunlit Cloud-Immersion Mist Veil (always renders even during screenshots) */}
      <div
        ref={horizonRefs.cloudMistVeil}
        className="pointer-events-none fixed inset-0 z-[5] transition-opacity duration-100"
        style={{ opacity: 0 }}
      />

      {!visible || telemetry.hangarPhase !== 'idle' ? null : (
        <div className={`pointer-events-none fixed inset-0 z-10 overflow-hidden ${theme.text}`}>
          {/* Discreet Landing-Strip Orientation Markers (projected in world-space) */}
          {telemetry.runwayMarkers.map((m) => {
            if (m.opacity <= 0.03) return null;
            return m.onScreen ? (
              <div
                key={m.id}
                className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 transition-opacity duration-150"
                style={{ left: `${m.xPct}%`, top: `${m.yPct}%`, opacity: m.opacity }}
              >
                <div
                  className={`w-2.5 h-2.5 rotate-45 border ${
                    m.isNearest ? 'border-amber-300 bg-amber-300/20' : 'border-cyan-200/80 bg-cyan-200/10'
                  }`}
                />
                <span className="hud-mono text-[9px] tracking-wider text-white/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] whitespace-nowrap">
                  {m.shortName} · {m.distanceKm.toFixed(1)}k
                </span>
              </div>
            ) : m.isNearest ? (
              <div
                key={m.id}
                className="fixed -translate-x-1/2 -translate-y-1/2 flex items-center gap-1"
                style={{ left: `${m.xPct}%`, top: `${m.yPct}%`, opacity: Math.min(0.65, m.opacity) }}
              >
                <div
                  className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[9px] border-l-amber-300/85"
                  style={{ transform: `rotate(${m.edgeAngleDeg}deg)` }}
                />
                <span className="hud-mono text-[9px] text-amber-100/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] whitespace-nowrap">
                  {m.shortName} {m.distanceKm.toFixed(1)}k
                </span>
              </div>
            ) : null;
          })}

          {/* World-Projected Squad Member Callouts (Co-Op & AI Wingmen) */}
          {telemetry.squadMarkers.map((s) => (
            <div
              key={s.id}
              className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5"
              style={{ left: `${s.xPct}%`, top: `${s.yPct}%`, opacity: s.onScreen ? 0.88 : 0.65 }}
            >
              {s.pingText && (
                <div className="px-1.5 py-0.5 rounded bg-cyan-500/80 text-slate-950 hud-mono text-[9px] font-black whitespace-nowrap shadow">
                  {s.pingText}
                </div>
              )}
              <div className="flex items-center gap-1">
                {!s.onScreen && (
                  <div
                    className="w-0 h-0 border-y-[4px] border-y-transparent border-l-[7px] border-l-cyan-300"
                    style={{ transform: `rotate(${s.edgeAngleDeg}deg)` }}
                  />
                )}
                <div className={`px-1.5 py-0.5 rounded hud-mono text-[9px] whitespace-nowrap border backdrop-blur-sm ${
                  s.isAi
                    ? 'bg-emerald-950/55 border-emerald-400/50 text-emerald-100'
                    : 'bg-cyan-950/60 border-cyan-300/65 text-cyan-100 font-bold'
                }`}>
                  {s.callsign} · {s.distanceKm.toFixed(1)}k · {Math.round(s.hpPct)}%
                </div>
              </div>
            </div>
          ))}

          {/* World-Projected Combat Target Markers (Enemies & Destructible Buildings) */}
          {telemetry.targetMarkers.map((t) => {
            const isEnemy = t.kind === 'enemy';
            const showOffscreen = !t.onScreen && (t.locked || (isEnemy && t.distanceKm < 6));
            if (!t.onScreen && !showOffscreen) return null;
            return (
              <div
                key={t.id}
                className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5"
                style={{ left: `${t.xPct}%`, top: `${t.yPct}%`, opacity: t.locked ? 0.98 : isEnemy ? 0.85 : 0.7 }}
              >
                {t.onScreen ? (
                  <>
                    <div
                      className={`relative flex items-center justify-center ${
                        t.locked ? 'w-7 h-7' : 'w-3.5 h-3.5'
                      }`}
                    >
                      <div
                        className={`rotate-45 border-2 transition-all ${
                          t.locked
                            ? 'w-5 h-5 border-red-400 bg-red-500/20 shadow-[0_0_12px_rgba(248,113,113,0.9)]'
                            : isEnemy
                              ? 'w-2.5 h-2.5 border-red-400/90 bg-red-500/15'
                              : 'w-2.5 h-2.5 border-amber-400/85 bg-amber-500/10'
                        }`}
                      />
                    </div>
                    <div className="w-10 h-1 rounded-full bg-slate-950/80 overflow-hidden border border-white/20">
                      <div
                        className={`h-full ${isEnemy ? 'bg-red-400' : 'bg-amber-400'}`}
                        style={{ width: `${Math.max(0, Math.min(100, t.hpPct))}%` }}
                      />
                    </div>
                    <span className={`hud-mono text-[8px] whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] ${
                      t.locked ? 'text-red-200 font-bold' : isEnemy ? 'text-red-200/85' : 'text-amber-100/85'
                    }`}>
                      {t.locked ? `[LOCK] ${t.label}` : t.label} · {t.distanceKm.toFixed(1)}k
                    </span>
                  </>
                ) : (
                  <div className="flex items-center gap-1">
                    <div
                      className={`w-0 h-0 border-y-[4px] border-y-transparent border-l-[8px] ${
                        isEnemy ? 'border-l-red-400' : 'border-l-amber-400'
                      }`}
                      style={{ transform: `rotate(${t.edgeAngleDeg}deg)` }}
                    />
                    <span className="hud-mono text-[8px] text-red-200 whitespace-nowrap drop-shadow">
                      {t.label} {t.distanceKm.toFixed(1)}k
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {/* Obstacle Course Next-Ring World Guide Marker */}
          {telemetry.courseNextRingMarker && (
            <div
              className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 z-10"
              style={{
                left: `${telemetry.courseNextRingMarker.xPct}%`,
                top: `${telemetry.courseNextRingMarker.yPct}%`,
              }}
            >
              {telemetry.courseNextRingMarker.onScreen ? (
                <>
                  <div
                    className={`w-6 h-6 rounded-full border-2 ${
                      telemetry.courseNextRingMarker.isFinish
                        ? 'border-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.9)]'
                        : 'border-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.9)]'
                    }`}
                  />
                  <span className="hud-mono text-[9px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] whitespace-nowrap">
                    {telemetry.courseNextRingMarker.isFinish ? 'FINISH' : `RING ${telemetry.courseNextRingMarker.index}`} · {telemetry.courseNextRingMarker.distanceKm.toFixed(2)}k
                  </span>
                </>
              ) : (
                <div className="flex items-center gap-1">
                  <div
                    className={`w-0 h-0 border-y-[5px] border-y-transparent border-l-[10px] ${
                      telemetry.courseNextRingMarker.isFinish ? 'border-l-amber-300' : 'border-l-emerald-300'
                    }`}
                    style={{ transform: `rotate(${telemetry.courseNextRingMarker.edgeAngleDeg}deg)` }}
                  />
                  <span className="hud-mono text-[9px] font-bold text-emerald-100 drop-shadow whitespace-nowrap">
                    R{telemetry.courseNextRingMarker.index} {telemetry.courseNextRingMarker.distanceKm.toFixed(1)}k
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Top-Left Compact Mode / Survivor / Course / Points Chip */}
          <div className="absolute top-12 left-3 flex flex-wrap items-center gap-1.5 hud-mono text-[10px]">
            <div className={`${theme.glass} px-2 py-0.5 rounded-lg flex items-center gap-1.5`}>
              <span className="text-amber-300 font-bold">{telemetry.points.toLocaleString()} PTS</span>
            </div>
            {telemetry.onWater && (
              <div className="px-2 py-0.5 rounded-lg bg-sky-900/75 border border-sky-300/60 text-sky-100 font-bold">
                WATER
              </div>
            )}
            {telemetry.isHelicopter && (
              <div className={`px-2 py-0.5 rounded-lg border font-bold ${
                telemetry.autoHover
                  ? 'bg-emerald-900/75 border-emerald-300/60 text-emerald-100'
                  : 'bg-slate-900/70 border-slate-500/50 text-slate-300'
              }`}>
                {telemetry.autoHover ? 'HVR ON' : 'HVR OFF'}
              </div>
            )}
            {telemetry.gameMode === 'survivor' && (
              <div className="px-2 py-0.5 rounded-lg bg-red-950/75 border border-red-400/55 text-red-100 flex items-center gap-2 font-bold">
                <span>W{telemetry.wave}</span>
                <span className="opacity-60">·</span>
                <span>{telemetry.waveEnemiesLeft} HOSTILES</span>
                <span className="opacity-60">·</span>
                <span className="text-amber-300">{telemetry.score}</span>
              </div>
            )}
            {telemetry.courseActive && (
              <div className="px-2 py-0.5 rounded-lg bg-emerald-950/80 border border-emerald-400/60 text-emerald-100 flex items-center gap-2 font-bold">
                <span>
                  RING {Math.min(telemetry.courseRingIndex + 1, telemetry.courseRingTotal)}/{telemetry.courseRingTotal}
                </span>
                <span className="opacity-60">·</span>
                <span>{telemetry.courseElapsedSec.toFixed(1)}s</span>
                {telemetry.courseCombo > 1 && (
                  <>
                    <span className="opacity-60">·</span>
                    <span className="text-amber-300">{telemetry.courseCombo}x</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Top Compass Heading Tape + Airfield Distance Badges */}
          <div className="absolute top-14 2xl:top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
            <div className={`${theme.glass} relative h-12 w-[320px] sm:w-[380px] rounded-xl overflow-hidden`}>
              <div
                className="absolute left-1/2 -translate-x-1/2 top-0 w-0.5 h-3.5 z-20"
                style={{ backgroundColor: theme.secondary }}
              />
              <div
                className={`hud-mono absolute left-1/2 -translate-x-1/2 bottom-0.5 px-1.5 rounded bg-slate-950/90 border ${theme.border} text-[11px] font-bold z-20`}
                style={{ color: theme.secondary }}
              >
                {String(hdg).padStart(3, '0')}°
              </div>

              <div className="relative h-full w-full">
                {hdgTicks.map((d) => {
                  const diff = d - hdg;
                  const xPct = 50 + (diff / 55) * 48;
                  if (xPct < 0 || xPct > 100) return null;
                  const n = ((d % 360) + 360) % 360;
                  const major = n % 10 === 0;
                  const label = compassLabel(d);
                  return (
                    <div
                      key={d}
                      className="absolute top-1.5 flex flex-col items-center -translate-x-1/2"
                      style={{ left: `${xPct}%` }}
                    >
                      <div
                        className={`w-px ${major ? 'h-2.5 opacity-90' : 'h-1.5 opacity-45'}`}
                        style={{ backgroundColor: theme.accent }}
                      />
                      {label && (
                        <span className="hud-mono text-[10px] font-semibold leading-tight mt-0.5 opacity-90">
                          {label}
                        </span>
                      )}
                    </div>
                  );
                })}

                {telemetry.navBeacons.map((b) => {
                  const diff = wrapAngleDiff(b.bearingDeg, hdg);
                  if (Math.abs(diff) > 54) return null;
                  const xPct = 50 + (diff / 55) * 48;
                  return (
                    <div
                      key={b.id}
                      className="absolute bottom-4 -translate-x-1/2"
                      style={{ left: `${xPct}%` }}
                    >
                      <div
                        className={`w-2 h-2 rotate-45 ${
                          b.id === 'KAEW' ? theme.markerCol : 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {telemetry.navBeacons.map((b) => (
                <div
                  key={b.id}
                  className={`${theme.glass} hud-mono px-2 py-0.5 rounded-md text-[10px] flex items-center gap-1.5`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${b.id === 'KAEW' ? 'bg-amber-400' : 'bg-cyan-400'}`} />
                  <span className="font-semibold text-slate-100">{b.shortName}</span>
                  <span className="opacity-90">{b.distanceKm.toFixed(1)} km</span>
                </div>
              ))}
            </div>
          </div>

          {/* Left Airspeed Tape (+ Mach & G-Load for Fighter / Alien) */}
          <div className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 flex flex-col items-start gap-1">
            <span className="hud-mono text-[10px] uppercase tracking-widest opacity-80 pl-1">
              {isFighter ? 'CAS KTS' : isAlien ? 'VEL KTS' : 'IAS KTS'}
            </span>
            <div className={`${theme.glass} relative h-56 w-20 ${isFighter ? 'rounded-none' : isAlien ? 'rounded-2xl' : 'rounded-xl'} overflow-hidden`}>
              {!isAlien && ias - stallSpeed < 30 && (
                <div
                  className="absolute left-0 w-1.5 bg-red-500/85"
                  style={{ top: `${Math.max(0, 50 + (ias - stallSpeed) * iasPxPerKt)}%`, bottom: 0 }}
                />
              )}

              {iasTicks.map((k) => {
                const yPct = 50 - (k - ias) * iasPxPerKt;
                if (yPct < -5 || yPct > 105) return null;
                return (
                  <div
                    key={k}
                    className="absolute right-1.5 flex items-center gap-1.5 -translate-y-1/2"
                    style={{ top: `${yPct}%` }}
                  >
                    <span className={`hud-mono text-[10px] ${!isAlien && k <= stallSpeed ? 'text-red-300' : 'opacity-85'}`}>
                      {k}
                    </span>
                    <div className="h-px w-2.5 opacity-80" style={{ backgroundColor: !isAlien && k <= stallSpeed ? '#f87171' : theme.accent }} />
                  </div>
                );
              })}

              <div className={`absolute inset-x-1 top-1/2 -translate-y-1/2 h-8 rounded-md bg-slate-950/92 border ${theme.border} flex items-center justify-center shadow-lg`}>
                <span className={`hud-mono text-base font-bold ${ias <= stallSpeed && !isAlien && !telemetry.onGround ? 'text-red-400' : ''}`}>
                  {ias}
                </span>
              </div>
            </div>

            <div className="hud-mono text-[10px] pl-1 flex flex-col gap-0.5">
              {(isFighter || isAlien || telemetry.mach >= 0.4) && (
                <span className={telemetry.mach >= 1.0 ? 'text-amber-300 font-bold' : 'text-slate-100'}>
                  M {telemetry.mach.toFixed(2)}
                </span>
              )}
              {isFighter && (
                <span className={telemetry.gLoad > 6 ? 'text-red-300 font-bold' : 'opacity-90'}>
                  G {telemetry.gLoad.toFixed(1)} · α {telemetry.aoaDeg.toFixed(1)}°
                </span>
              )}
              {isAlien && (
                <span className="text-fuchsia-300">
                  HULL {telemetry.hullIntegrity}%
                </span>
              )}
              {!isFighter && !isAlien && (
                <span className="text-slate-300/90">GS {telemetry.groundspeedKts} kt</span>
              )}
            </div>
          </div>

          {/* Right Altitude Tape (MSL + AGL) & Vertical Speed */}
          <div className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 flex flex-col items-end gap-1">
            <span className="hud-mono text-[10px] uppercase tracking-widest opacity-80 pr-1">ALT MSL FT</span>
            <div className="flex items-center gap-1.5">
              <div className={`${theme.glass} relative h-56 w-24 ${isFighter ? 'rounded-none' : isAlien ? 'rounded-2xl' : 'rounded-xl'} overflow-hidden`}>
                {altTicks.map((f) => {
                  const yPct = 50 - (f - alt) * altPxPerFt;
                  if (yPct < -5 || yPct > 105) return null;
                  return (
                    <div
                      key={f}
                      className="absolute left-1.5 flex items-center gap-1.5 -translate-y-1/2"
                      style={{ top: `${yPct}%` }}
                    >
                      <div className="h-px w-2.5 opacity-80" style={{ backgroundColor: theme.accent }} />
                      <span className="hud-mono text-[10px] opacity-85">{f}</span>
                    </div>
                  );
                })}

                <div className={`absolute inset-x-1 top-1/2 -translate-y-1/2 h-8 rounded-md bg-slate-950/92 border ${theme.border} flex items-center justify-center shadow-lg`}>
                  <span className="hud-mono text-base font-bold">{alt}</span>
                </div>
              </div>

              <div className={`${theme.glass} relative h-48 w-3.5 rounded-full overflow-hidden flex flex-col items-center`}>
                <div className="absolute inset-x-0 top-1/2 h-px bg-slate-300/60" />
                <div
                  className="absolute inset-x-0.5 rounded-full transition-all duration-75"
                  style={{
                    backgroundColor: vsi < -900 ? '#f59e0b' : theme.accent,
                    ...(vsiFrac >= 0
                      ? { bottom: '50%', height: `${vsiFrac * 48}%` }
                      : { top: '50%', height: `${-vsiFrac * 48}%` }),
                  }}
                />
              </div>
            </div>
            <div className="hud-mono text-[10px] text-slate-200/90 pr-1 flex items-center gap-2">
              <span>AGL <strong style={{ color: theme.accent }}>{agl}</strong></span>
              <span>VS <strong>{vsi > 0 ? `+${vsi}` : vsi}</strong></span>
            </div>
          </div>

          {/* Center 60 Hz Artificial Horizon — Unique per Aircraft! */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] flex items-center justify-center">
            <svg viewBox="0 0 320 320" className="w-full h-full overflow-visible opacity-90">
              <defs>
                <clipPath id="hudHorizonClip">
                  <circle cx="160" cy="160" r="108" />
                </clipPath>
              </defs>

              {/* Fighter Corner Brackets */}
              {isFighter && (
                <g stroke={theme.accent} strokeWidth="1.6" fill="none" opacity="0.65">
                  <path d="M 38 68 L 38 42 L 64 42" />
                  <path d="M 282 68 L 282 42 L 256 42" />
                  <path d="M 38 252 L 38 278 L 64 278" />
                  <path d="M 282 252 L 282 278 L 256 278" />
                </g>
              )}

              {/* Alien Concentric Holographic Plasma Ring */}
              {isAlien && (
                <g fill="none">
                  <circle cx="160" cy="160" r="118" stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="10 8" opacity="0.55" />
                  <circle cx="160" cy="160" r="102" stroke="#c084fc" strokeWidth="1.0" strokeDasharray="3 7" opacity="0.45" />
                </g>
              )}

              <g ref={horizonRefs.rollRingGroup} transform="translate(160 160)">
                {[-45, -30, -20, -10, 0, 10, 20, 30, 45].map((ang) => (
                  <line
                    key={ang}
                    x1="0"
                    y1="-112"
                    x2="0"
                    y2={ang === 0 ? '-122' : ang % 30 === 0 ? '-120' : '-117'}
                    stroke={ang === 0 ? theme.secondary : theme.accent}
                    strokeWidth={ang === 0 ? '2.2' : '1.4'}
                    transform={`rotate(${ang})`}
                    opacity={ang === 0 ? 1 : 0.72}
                  />
                ))}
              </g>
              <polygon points="160,48 156,41 164,41" fill={theme.secondary} />

              <g clipPath="url(#hudHorizonClip)">
                <g ref={horizonRefs.ladderGroup} transform="translate(160 160)">
                  <line x1="-150" y1="0" x2="-34" y2="0" stroke={theme.accent} strokeWidth="1.6" opacity="0.82" />
                  <line x1="34" y1="0" x2="150" y2="0" stroke={theme.accent} strokeWidth="1.6" opacity="0.82" />
                  {PITCH_MARKS.map((deg) => {
                    const y = -deg * 4.0;
                    const isMajor = deg % 10 === 0;
                    const span = isMajor ? 46 : 28;
                    return (
                      <g key={deg} opacity={isMajor ? 0.88 : 0.55}>
                        <line x1={-span} y1={y} x2={-16} y2={y} stroke={theme.accent} strokeWidth="1.35" strokeDasharray={deg < 0 ? '5 4' : undefined} />
                        <line x1={16} y1={y} x2={span} y2={y} stroke={theme.accent} strokeWidth="1.35" strokeDasharray={deg < 0 ? '5 4' : undefined} />
                        {isMajor && (
                          <>
                            <text x={-span - 6} y={y + 3.5} textAnchor="end" fill={theme.accent} fontSize="9.5" className="hud-mono">{deg}</text>
                            <text x={span + 6} y={y + 3.5} textAnchor="start" fill={theme.accent} fontSize="9.5" className="hud-mono">{deg}</text>
                          </>
                        )}
                      </g>
                    );
                  })}
                </g>
              </g>

              {/* Fighter / Alien Live Flight Path Marker (Velocity Vector) */}
              {(isFighter || isAlien) && (
                <g ref={horizonRefs.fpmGroup} transform="translate(160 160)" stroke={theme.accent} strokeWidth="1.7" fill="none">
                  <circle cx="0" cy="0" r="6" />
                  <line x1="-14" y1="0" x2="-6" y2="0" />
                  <line x1="6" y1="0" x2="14" y2="0" />
                  <line x1="0" y1="-6" x2="0" y2="-11" />
                </g>
              )}

              {/* Fixed Aircraft Reference Symbol */}
              {isAlien ? (
                <polygon points="160,152 170,160 160,168 150,160" fill="none" stroke={theme.secondary} strokeWidth="2.0" />
              ) : (
                <path
                  d="M 122 160 L 146 160 L 152 167 L 160 160 L 168 167 L 174 160 L 198 160"
                  fill="none"
                  stroke={theme.secondary}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <circle cx="160" cy="160" r="2.2" fill={theme.secondary} />
            </svg>

            <div
              ref={horizonRefs.mouseReticle}
              className="absolute w-5 h-5 rounded-full border-2 border-cyan-300/90 bg-cyan-400/15 transition-opacity duration-150"
              style={{ opacity: 0 }}
            />
          </div>

          {/* Alerts Stack */}
          <div className="absolute top-32 2xl:top-24 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
            {telemetry.incomingWarning && (
              <div className="hud-alert-pulse px-4 py-1 rounded-lg bg-red-600/95 border border-red-200 text-white hud-mono text-xs font-black tracking-[0.2em] shadow-xl">
                INCOMING FIRE
              </div>
            )}
            {telemetry.combatBanner && (
              <div className="px-3.5 py-1 rounded-lg bg-slate-950/85 border border-amber-300/70 text-amber-200 hud-mono text-xs font-bold tracking-wider shadow-lg">
                {telemetry.combatBanner}
              </div>
            )}
            {telemetry.birdStrikeBanner && (
              <div className="hud-alert-pulse px-4 py-1 rounded-lg bg-orange-600/92 border border-orange-200 text-white hud-mono text-xs font-black tracking-widest shadow-xl">
                {telemetry.birdStrikeBanner}
              </div>
            )}
            {telemetry.isStalling && (
              <div className="hud-alert-pulse px-5 py-1.5 rounded-lg bg-red-600/90 border border-red-300 text-white hud-mono text-sm font-black tracking-[0.22em]">
                STALL — NOSE DOWN
              </div>
            )}
            {telemetry.gearWarning && (
              <div className="hud-alert-pulse px-4 py-1 rounded-lg bg-amber-500/92 border border-amber-200 text-slate-950 hud-mono text-xs font-black tracking-widest">
                DEPLOY GEAR (G)
              </div>
            )}
            {telemetry.terrainWarning && (
              <div className="hud-alert-pulse px-5 py-1.5 rounded-lg bg-amber-500/90 border border-amber-200 text-slate-950 hud-mono text-sm font-black tracking-[0.2em]">
                PULL UP — TERRAIN
              </div>
            )}
            {telemetry.cloudTurbulence > 0.25 && !telemetry.crashed && (
              <div className="px-3 py-0.5 rounded-md bg-slate-900/75 border border-sky-300/45 text-sky-200 hud-mono text-[10px] tracking-widest">
                CLOUD TURBULENCE
              </div>
            )}
          </div>

          {/* Interactive Cold-Start Prompt above bottom bar when Engine is OFF on ground */}
          {telemetry.engineState === 'off' && telemetry.onGround && !telemetry.crashed && (
            <button
              type="button"
              onClick={onToggleEngine}
              className="pointer-events-auto hud-alert-pulse absolute bottom-14 left-1/2 -translate-x-1/2 px-5 py-2 rounded-xl bg-emerald-500/30 hover:bg-emerald-500/50 border border-emerald-300/80 text-emerald-100 hud-mono text-xs font-bold tracking-widest shadow-2xl cursor-pointer transition-colors"
            >
              ⚡ START ENGINE (I)
            </button>
          )}
          {telemetry.engineState === 'starting' && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 hud-glass px-4 py-1.5 rounded-xl flex items-center gap-3 hud-mono text-xs">
              <span className="text-amber-300 font-semibold">STARTING</span>
              <div className="w-28 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div className={`h-full ${theme.bar}`} style={{ width: `${telemetry.engineSpoolPct}%` }} />
              </div>
              <span>{telemetry.engineSpoolPct}%</span>
            </div>
          )}

          {/* Bottom Weapon Readout Strip (above main systems bar) */}
          <div className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 hidden sm:flex items-center gap-2 hud-mono text-[10px]">
            <div className={`${theme.glass} px-2.5 py-0.5 rounded-lg flex items-center gap-1.5`}>
              <span className="text-slate-400">PRI</span>
              <span className="font-bold text-slate-100">{telemetry.primaryWeaponName}</span>
              <span className="text-[9px] text-amber-300/90">[SPC]</span>
            </div>
            <div className={`${theme.glass} relative overflow-hidden px-2.5 py-0.5 rounded-lg flex items-center gap-1.5`}>
              {telemetry.secondaryCooldownPct > 0 && (
                <div
                  className="absolute inset-y-0 left-0 bg-amber-400/20"
                  style={{ width: `${100 - telemetry.secondaryCooldownPct}%` }}
                />
              )}
              <span className="relative text-slate-400">SEC</span>
              <span className="relative font-bold text-orange-200">{telemetry.secondaryWeaponName}</span>
              <span className="relative text-[9px] text-amber-300/90">[X]</span>
            </div>
            <div className={`${theme.glass} px-2.5 py-0.5 rounded-lg flex items-center gap-1.5`}>
              <span className="text-slate-400">LOCK</span>
              <span className={telemetry.lockedTargetName ? 'text-red-300 font-bold' : 'text-slate-300'}>
                {telemetry.lockedTargetName ?? 'NONE'}
              </span>
              <span className="text-[9px] text-cyan-300/90">[TAB]</span>
            </div>
          </div>

          {/* Bottom Systems Strip (Interactive Engine / Gear / Hull / Throttle / Flaps) */}
          <div className={`pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 ${theme.glass} rounded-xl px-3.5 py-1.5 flex items-center gap-3 text-[11px] hud-mono`}>
            <button
              type="button"
              onClick={onToggleEngine}
              className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer transition-colors ${
                telemetry.engineState === 'running'
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : telemetry.engineState === 'starting'
                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                    : 'bg-red-500/25 border-red-400/60 text-red-200'
              }`}
              title="Start / Shut Off Engine (I)"
            >
              ENG {telemetry.engineState === 'running' ? 'ON' : telemetry.engineState === 'starting' ? 'STRT' : telemetry.engineState === 'shutting_down' ? 'STOP' : 'OFF'}
            </button>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">{isHeli ? 'COLL' : 'THR'}</span>
              <div className="w-14 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div className={`h-full ${theme.bar}`} style={{ width: `${telemetry.throttlePct}%` }} />
              </div>
              <span className="font-bold w-8">
                {telemetry.afterburnerActive ? (isAlien ? 'OVR' : 'AB') : `${telemetry.throttlePct}%`}
              </span>
            </div>

            <span className="text-slate-600">|</span>
            <div>
              <span className="text-slate-400">{isFighter ? 'N1 ' : isAlien ? 'FLUX ' : 'RPM '}</span>
              <span className="text-slate-100 font-semibold">
                {telemetry.rpm}{isFighter || isAlien ? '%' : ''}
              </span>
            </div>

            {telemetry.hasRetractableGear && (
              <>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={onToggleGear}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                    telemetry.gearDeploy > 0.96
                      ? 'border-emerald-400/60 text-emerald-200'
                      : telemetry.gearDeploy < 0.04
                        ? 'border-slate-500/50 text-slate-300'
                        : 'border-amber-400/60 text-amber-200'
                  }`}
                  title="Retract / Deploy Landing Gear (G)"
                >
                  {gearLabel}
                </button>
              </>
            )}

            <span className="text-slate-600 hidden sm:inline">|</span>
            <div className="hidden sm:block">
              <span className="text-slate-400">{isHeli ? 'HVR ' : 'FLAPS '}</span>
              <span className={isHeli ? (telemetry.autoHover ? 'text-emerald-300 font-bold' : 'text-slate-400') : (telemetry.flapsDeg > 0 ? 'text-amber-300 font-bold' : '')}>
                {isHeli ? (telemetry.autoHover ? 'ON' : 'OFF') : `${telemetry.flapsDeg}°`}
              </span>
            </div>

            {telemetry.hullIntegrity < 100 && (
              <>
                <span className="text-slate-600">|</span>
                <span className={telemetry.hullIntegrity < 50 ? 'text-red-300 font-bold' : 'text-amber-300 font-bold'}>
                  HULL {telemetry.hullIntegrity}%
                </span>
              </>
            )}

            {telemetry.braking && (
              <>
                <span className="text-slate-600">|</span>
                <span className="px-1.5 py-0.5 rounded bg-red-500/30 border border-red-400/60 text-red-200 font-bold">
                  BRK
                </span>
              </>
            )}

            <span className="text-slate-600 hidden lg:inline">|</span>
            <div className="hidden lg:block text-slate-300">
              <span className="font-semibold" style={{ color: theme.accent }}>{telemetry.fps}</span> FPS
            </div>
          </div>

          {/* Collapsible Controls Cheat-Sheet (bottom-left) */}
          <div className="pointer-events-auto absolute bottom-3 left-3 flex flex-col items-start gap-1.5">
            {controlsOpen && (
              <div className={`${theme.glass} rounded-xl p-3 text-[11px] text-slate-200 w-68 shadow-xl`}>
                <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-slate-600/40">
                  <span className="font-semibold tracking-wider uppercase text-[10px]" style={{ color: theme.accent }}>
                    Controls ({telemetry.aircraftCallsign})
                  </span>
                  <span className="text-slate-400 text-[10px]">Gamepad OK</span>
                </div>
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 hud-mono">
                  <span className="text-amber-300">I</span><span>Start / Shut Off Engine</span>
                  <span className="text-amber-300">G</span><span>Landing Gear (Jet/Alien)</span>
                  <span className="text-amber-300">V</span><span>Switch Aircraft Fleet</span>
                  <span className="text-amber-300">W/S · ↑/↓</span><span>Pitch (nose down/up)</span>
                  <span className="text-amber-300">A/D · ←/→</span><span>Roll / Bank</span>
                  <span className="text-amber-300">Q / E</span><span>Rudder / Steer</span>
                  <span className="text-amber-300">Shift/Ctrl</span><span>Throttle (AB &gt; 80%)</span>
                  <span className="text-amber-300">F / B</span><span>Flaps / Wheel Brakes</span>
                  <span className="text-amber-300">Space / X</span><span>Primary / Secondary Weapon</span>
                  <span className="text-amber-300">Tab / 1-2</span><span>Target Lock / Swap Alt Weapon</span>
                  <span className="text-amber-300">P</span><span>Ping Squad Target</span>
                  <span className="text-amber-300">C / T / M</span><span>Camera / Time / Mute</span>
                  <span className="text-amber-300">H / R</span><span>Hide HUD / Respawn</span>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className={`${theme.glass} px-2.5 py-1 rounded-lg text-[10px] hud-mono uppercase tracking-wider hover:bg-emerald-500/20 transition-colors cursor-pointer`}
            >
              {controlsOpen ? 'Hide Controls' : 'Controls ?'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
