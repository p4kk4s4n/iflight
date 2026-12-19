import React from 'react';
import type { EngineState, HangarPhase, LandingScorecard, SpawnPreset } from '../types/sim';

interface LandingReportProps {
  scorecard: LandingScorecard | null;
  hangarPhase: HangarPhase;
  engineState: EngineState;
  aircraftName: string;
  onSpawn: (preset: SpawnPreset) => void;
  onStoreInHangar: () => void;
  onSkipHangar: () => void;
  onToggleEngine: () => void;
  onCycleAircraft: () => void;
  onDismiss: () => void;
}

export const LandingReport: React.FC<LandingReportProps> = ({
  scorecard,
  hangarPhase,
  engineState,
  aircraftName,
  onSpawn,
  onStoreInHangar,
  onSkipHangar,
  onToggleEngine,
  onCycleAircraft,
  onDismiss,
}) => {
  // Hangar Storage Cinematic Progress Overlay
  if (hangarPhase !== 'idle' && hangarPhase !== 'stored') {
    const label =
      hangarPhase === 'opening'
        ? 'Opening Hangar Bay Doors…'
        : hangarPhase === 'taxiing'
          ? 'Taxiing Along Apron…'
          : hangarPhase === 'parking'
            ? 'Parking Inside Illuminated Bay…'
            : 'Securing Doors & Powering Down…';
    return (
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 hud-glass rounded-xl px-4 py-2 flex items-center gap-4 hud-mono text-xs text-emerald-100 shadow-2xl">
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
        <span>{label}</span>
        <button
          type="button"
          onClick={onSkipHangar}
          className="px-2 py-0.5 rounded bg-slate-700/70 hover:bg-slate-600/80 text-[10px] text-slate-200 cursor-pointer"
        >
          Skip
        </button>
      </div>
    );
  }

  // Hangar Stored — Mission Complete Banner
  if (hangarPhase === 'stored') {
    return (
      <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-30 w-[360px] hud-glass rounded-2xl p-5 text-slate-100 shadow-2xl border border-emerald-400/50 text-center space-y-3">
        <div>
          <p className="hud-mono text-[10px] uppercase tracking-[0.22em] text-emerald-300">
            Mission Complete
          </p>
          <h3 className="text-lg font-extrabold text-white mt-0.5">Aircraft Secured in Hangar</h3>
          <p className="text-xs text-slate-300 mt-0.5">
            {aircraftName} · Engine Off · Hull Repaired 100%
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => onSpawn('runway09')}
            className="flex-1 py-2 rounded-lg bg-emerald-500/30 hover:bg-emerald-500/45 border border-emerald-400/60 text-xs font-semibold text-emerald-100 cursor-pointer"
          >
            Launch Again
          </button>
          <button
            type="button"
            onClick={onCycleAircraft}
            className="flex-1 py-2 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-xs font-semibold text-cyan-100 cursor-pointer"
          >
            Switch Aircraft
          </button>
        </div>
      </div>
    );
  }

  if (!scorecard) return null;

  const badgeStyles = scorecard.isCrash
    ? 'bg-red-500/20 border-red-400/60 text-red-200'
    : scorecard.grade === 'Butter!'
      ? 'bg-emerald-500/25 border-emerald-300/70 text-emerald-200'
      : scorecard.grade === 'Smooth' || scorecard.grade === 'Bush Landing!'
        ? 'bg-cyan-500/20 border-cyan-300/60 text-cyan-200'
        : 'bg-amber-500/20 border-amber-300/60 text-amber-200';

  return (
    <div className="fixed bottom-16 right-4 z-30 w-80 hud-glass rounded-2xl p-4 text-slate-100 shadow-2xl border border-slate-400/25">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <p className="hud-mono text-[10px] uppercase tracking-widest text-slate-400">
            {scorecard.isCrash ? 'Flight Incident Report' : 'Touchdown Scorecard'}
          </p>
          <p className="text-sm font-semibold text-slate-100">{scorecard.airfieldName}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-slate-400 hover:text-slate-100 text-xs px-1.5 py-0.5 rounded hover:bg-slate-700/50 cursor-pointer"
          aria-label="Dismiss scorecard"
        >
          ✕
        </button>
      </div>

      <div className={`mb-3 px-3 py-2 rounded-xl border text-center ${badgeStyles}`}>
        <div className="text-xl font-extrabold tracking-tight">{scorecard.grade}</div>
        <div className="hud-mono text-[11px] opacity-90">
          {scorecard.verticalSpeedFpm} fpm sink rate
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3 text-center hud-mono">
        <div className="rounded-lg bg-slate-900/60 border border-slate-700/60 py-1.5 px-1">
          <div className="text-[9px] text-slate-400 uppercase">Centerline</div>
          <div className="text-xs font-bold text-slate-100">{scorecard.centerlineOffsetM} m</div>
        </div>
        <div className="rounded-lg bg-slate-900/60 border border-slate-700/60 py-1.5 px-1">
          <div className="text-[9px] text-slate-400 uppercase">Flare</div>
          <div className="text-xs font-bold text-slate-100">{scorecard.flarePitchDeg}°</div>
        </div>
        <div className="rounded-lg bg-slate-900/60 border border-slate-700/60 py-1.5 px-1">
          <div className="text-[9px] text-slate-400 uppercase">Touchdown</div>
          <div className="text-xs font-bold text-slate-100">{scorecard.touchdownSpeedKts} kt</div>
        </div>
      </div>

      {!scorecard.isCrash && (
        <div className="flex gap-1.5 mb-2">
          <button
            type="button"
            onClick={onStoreInHangar}
            className="flex-1 px-2.5 py-2 rounded-lg bg-amber-500/30 hover:bg-amber-500/45 border border-amber-300/70 text-[11px] font-bold text-amber-100 cursor-pointer transition-colors"
          >
            Store in Hangar
          </button>
          <button
            type="button"
            onClick={onToggleEngine}
            className="px-2.5 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-700/90 border border-slate-500/50 text-[11px] font-semibold text-slate-100 cursor-pointer"
          >
            {engineState === 'off' ? 'Start Eng' : 'Shut Off (I)'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onSpawn('runway09')}
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/50 text-[11px] font-semibold text-emerald-100 cursor-pointer transition-colors"
        >
          Runway 09
        </button>
        <button
          type="button"
          onClick={() => onSpawn('finalApproach')}
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-[11px] font-semibold text-cyan-100 cursor-pointer transition-colors"
        >
          Final 2km
        </button>
        <button
          type="button"
          onClick={() => onSpawn('freeFlight')}
          className="px-2.5 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/60 border border-slate-500/40 text-[11px] font-semibold text-slate-100 cursor-pointer transition-colors"
        >
          Free Flight
        </button>
      </div>
    </div>
  );
};
