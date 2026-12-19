import React, { useState } from 'react';
import {
  QUALITY_CONFIGS,
  type AircraftId,
  type CameraMode,
  type QualityPreset,
  type SimSettings,
  type SpawnPreset,
  type TimeOfDayPreset,
  type UpdateInstallMode,
  type UpdateState,
  type WindLevel,
} from '../types/sim';
import { AIRCRAFT_ORDER, AIRCRAFT_PROFILES } from '../aircraft/AircraftProfiles';
import { SEED_PRESETS } from '../world/Airfields';

interface SettingsBarProps {
  settings: SimSettings;
  cameraMode: CameraMode;
  updateState: UpdateState;
  onUpdateSettings: (patch: Partial<SimSettings>) => void;
  onSpawn: (preset: SpawnPreset) => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onCycleAircraft: () => void;
  onSelectAircraft: (id: AircraftId) => void;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
  onToggleAutoUpdate: (enabled: boolean) => void;
  onSetInstallMode: (mode: UpdateInstallMode) => void;
}

const TIME_LABELS: Record<TimeOfDayPreset, string> = {
  dawn: 'Dawn',
  noon: 'Noon',
  sunset: 'Sunset',
  twilight: 'Twilight',
};

export const SettingsBar: React.FC<SettingsBarProps> = ({
  settings,
  cameraMode,
  updateState,
  onUpdateSettings,
  onSpawn,
  onCycleCamera,
  onCycleTime,
  onCycleAircraft,
  onSelectAircraft,
  onCheckUpdate,
  onInstallUpdate,
  onToggleAutoUpdate,
  onSetInstallMode,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customSeed, setCustomSeed] = useState(String(settings.seed));

  const applyCustomSeed = () => {
    const parsed = Number.parseInt(customSeed, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateSettings({ seed: parsed });
    }
  };

  return (
    <div className="fixed top-3 right-3 z-20 flex flex-col items-end gap-2">
      {/* Slim Floating Action Pill Bar */}
      <div className="hud-glass rounded-xl px-1.5 py-1 flex items-center gap-0.5 text-[10px] sm:text-[11px] hud-mono">
        <button
          type="button"
          onClick={() => onSpawn('runway09')}
          className="px-2 py-1 rounded-lg hover:bg-emerald-500/25 text-emerald-100 transition-colors cursor-pointer"
          title="Spawn on Home Valley Runway 09"
        >
          Takeoff
        </button>
        <button
          type="button"
          onClick={() => onSpawn('finalApproach')}
          className="px-2 py-1 rounded-lg hover:bg-cyan-500/25 text-cyan-100 transition-colors cursor-pointer"
          title="Spawn 2km out on Final Approach"
        >
          Approach
        </button>
        <button
          type="button"
          onClick={() => onSpawn('freeFlight')}
          className="px-2 py-1 rounded-lg hover:bg-amber-500/25 text-amber-100 transition-colors cursor-pointer"
          title="Scenic Free Flight at 2,800 ft"
        >
          Fly
        </button>

        <span className="text-slate-600 px-0.5">|</span>

        <button
          type="button"
          onClick={onCycleAircraft}
          className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
            settings.aircraftId === 'fighter'
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
              : settings.aircraftId === 'alien'
                ? 'bg-fuchsia-500/20 border-cyan-400/50 text-cyan-200'
                : 'bg-amber-500/15 border-amber-400/40 text-amber-100'
          }`}
          title="Switch Aircraft Fleet (V)"
        >
          {AIRCRAFT_PROFILES[settings.aircraftId].shortName}
        </button>

        <button
          type="button"
          onClick={onCycleCamera}
          className="px-2 py-1 rounded-lg hover:bg-slate-700/60 text-slate-100 uppercase cursor-pointer"
          title="Cycle Camera (C)"
        >
          {cameraMode}
        </button>
        <button
          type="button"
          onClick={onCycleTime}
          className="px-2 py-1 rounded-lg hover:bg-slate-700/60 text-amber-200 cursor-pointer"
          title="Cycle Time of Day (T)"
        >
          {TIME_LABELS[settings.timeOfDay]}
        </button>
        <button
          type="button"
          onClick={() => onUpdateSettings({ muted: !settings.muted })}
          className={`px-2 py-1 rounded-lg hover:bg-slate-700/60 cursor-pointer ${
            settings.muted ? 'text-red-300' : 'text-emerald-200'
          }`}
          title="Toggle Audio (M)"
        >
          {settings.muted ? 'Muted' : 'Audio'}
        </button>
        <button
          type="button"
          onClick={() => onUpdateSettings({ hudVisible: !settings.hudVisible })}
          className={`px-2 py-1 rounded-lg hover:bg-slate-700/60 cursor-pointer ${
            settings.hudVisible ? 'text-slate-100' : 'text-amber-300'
          }`}
          title="Toggle Clean Screenshot HUD (H)"
        >
          HUD
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className={`relative px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
            drawerOpen
              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100'
              : 'bg-slate-800/40 border-slate-600/40 text-slate-100 hover:bg-slate-700/60'
          }`}
        >
          Settings
          {updateState.updateAvailable && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-slate-950" />
          )}
        </button>
      </div>

      {/* Collapsible Settings Drawer */}
      {drawerOpen && (
        <div className="hud-glass w-[320px] max-h-[82vh] overflow-y-auto rounded-2xl p-4 text-xs text-slate-200 shadow-2xl space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-600/40 pb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-100 tracking-tight">AetherWing Settings</h2>
              <p className="hud-mono text-[10px] text-emerald-300/80">
                WebGL2 Procedural Sim · v{updateState.currentVersion}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="text-slate-400 hover:text-slate-100 px-1.5 py-0.5 rounded hover:bg-slate-700/50 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Aircraft Hangar Selector */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Aircraft Hangar (V)</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {AIRCRAFT_ORDER.map((id) => {
                const prof = AIRCRAFT_PROFILES[id];
                const active = settings.aircraftId === id;
                const activeCls =
                  id === 'fighter'
                    ? 'bg-emerald-500/30 border-emerald-400/80 text-emerald-100'
                    : id === 'alien'
                      ? 'bg-fuchsia-500/25 border-cyan-400/80 text-cyan-100'
                      : 'bg-amber-500/25 border-amber-400/80 text-amber-100';
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectAircraft(id)}
                    className={`p-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                      active ? activeCls : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">{prof.shortName}</div>
                    <div className="hud-mono text-[9px] opacity-80">{prof.speedTag}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Remote Airstrip Quick Spawns */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Airfields &amp; Presets</h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onSpawn('alpineLake')}
                className="px-2 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-400/35 text-[11px] text-cyan-100 cursor-pointer"
              >
                Alpine Lake 05
              </button>
              <button
                type="button"
                onClick={() => onSpawn('highlandRidge')}
                className="px-2 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/35 text-[11px] text-amber-100 cursor-pointer"
              >
                Highland Ridge 14
              </button>
            </div>
          </section>

          {/* Graphics Quality */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Graphics Quality</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {(['balanced', 'high', 'ultra'] as QualityPreset[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onUpdateSettings({ quality: q })}
                  className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                    settings.quality === q
                      ? 'bg-emerald-500/30 border-emerald-400/70 text-emerald-100'
                      : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  {QUALITY_CONFIGS[q].label}
                </button>
              ))}
            </div>
          </section>

          {/* Time of Day & Sun Cycle */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Atmosphere &amp; Time</h3>
            <div className="grid grid-cols-4 gap-1">
              {(['dawn', 'noon', 'sunset', 'twilight'] as TimeOfDayPreset[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateSettings({ timeOfDay: t, sunCycle: false })}
                  className={`py-1 rounded-lg border text-[10px] font-medium transition-colors cursor-pointer ${
                    settings.timeOfDay === t && !settings.sunCycle
                      ? 'bg-amber-500/30 border-amber-400/70 text-amber-100'
                      : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  {TIME_LABELS[t]}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <span className="text-slate-300">Slow Sun Cycle</span>
              <input
                type="checkbox"
                checked={settings.sunCycle}
                onChange={(e) => onUpdateSettings({ sunCycle: e.target.checked })}
                className="accent-amber-400 cursor-pointer"
              />
            </label>
          </section>

          {/* Wind Strength */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Wind &amp; Crosswind</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {(['calm', 'breeze', 'gusty'] as WindLevel[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onUpdateSettings({ windLevel: w })}
                  className={`py-1 rounded-lg border text-[11px] capitalize cursor-pointer ${
                    settings.windLevel === w
                      ? 'bg-cyan-500/30 border-cyan-400/70 text-cyan-100'
                      : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </section>

          {/* Flight Controls & Assists */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Flight Controls</h3>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Invert Pitch (W = Nose Up)</span>
              <input
                type="checkbox"
                checked={settings.invertPitch}
                onChange={(e) => onUpdateSettings({ invertPitch: e.target.checked })}
                className="accent-emerald-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Auto-Rudder Coordination</span>
              <input
                type="checkbox"
                checked={settings.autoRudder}
                onChange={(e) => onUpdateSettings({ autoRudder: e.target.checked })}
                className="accent-emerald-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Mouse Yoke Mode</span>
              <input
                type="checkbox"
                checked={settings.mouseYoke}
                onChange={(e) => onUpdateSettings({ mouseYoke: e.target.checked })}
                className="accent-cyan-400 cursor-pointer"
              />
            </label>
          </section>

          {/* World Seed */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Terrain World Seed</h3>
            <select
              value={settings.seed}
              onChange={(e) => {
                const s = Number.parseInt(e.target.value, 10);
                setCustomSeed(String(s));
                onUpdateSettings({ seed: s });
              }}
              className="w-full rounded-lg bg-slate-900/80 border border-slate-700/80 px-2 py-1 text-[11px] text-slate-100"
            >
              {SEED_PRESETS.map((p) => (
                <option key={p.seed} value={p.seed}>
                  {p.label}
                </option>
              ))}
              {!SEED_PRESETS.some((p) => p.seed === settings.seed) && (
                <option value={settings.seed}>Custom #{settings.seed}</option>
              )}
            </select>
            <div className="flex gap-1.5">
              <input
                type="number"
                value={customSeed}
                onChange={(e) => setCustomSeed(e.target.value)}
                className="flex-1 rounded-lg bg-slate-900/80 border border-slate-700/80 px-2 py-1 text-[11px] hud-mono text-slate-100"
                placeholder="Seed number"
              />
              <button
                type="button"
                onClick={applyCustomSeed}
                className="px-2.5 py-1 rounded-lg bg-slate-700/70 hover:bg-slate-600/80 text-[11px] text-slate-100 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </section>

          {/* Updates & Version (Required Auto-Update Settings Section) */}
          <section className="space-y-2 border-t border-slate-600/40 pt-3">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Updates &amp; Version</h3>
            <div className="flex justify-between hud-mono text-[11px]">
              <span className="text-slate-400">Installed</span>
              <span className="text-emerald-200 font-semibold">v{updateState.currentVersion}</span>
            </div>
            <div className="flex justify-between hud-mono text-[11px]">
              <span className="text-slate-400">Latest Deployed</span>
              <span className={updateState.updateAvailable ? 'text-amber-300 font-bold' : 'text-slate-200'}>
                {updateState.latestVersion ? `v${updateState.latestVersion}` : '—'}
              </span>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Auto-Update</span>
              <input
                type="checkbox"
                checked={updateState.autoUpdateEnabled}
                onChange={(e) => onToggleAutoUpdate(e.target.checked)}
                className="accent-emerald-400 cursor-pointer"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 text-[11px]">Install Policy</span>
              <select
                value={updateState.installMode}
                onChange={(e) => onSetInstallMode(e.target.value as UpdateInstallMode)}
                className="rounded-md bg-slate-900/80 border border-slate-700/80 px-1.5 py-0.5 text-[10px] text-slate-100"
              >
                <option value="idle">When idle</option>
                <option value="next-load">Next load</option>
              </select>
            </div>

            {updateState.deferredReason && (
              <p className="text-[10px] text-amber-300/90">{updateState.deferredReason}</p>
            )}
            {updateState.error && (
              <p className="text-[10px] text-red-300/90">Check failed: {updateState.error}</p>
            )}

            <div className="flex gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onCheckUpdate}
                disabled={updateState.checking}
                className="flex-1 py-1.5 rounded-lg bg-slate-700/70 hover:bg-slate-600/80 disabled:opacity-50 text-[11px] font-medium text-slate-100 cursor-pointer"
              >
                {updateState.checking ? 'Checking…' : 'Check for Updates'}
              </button>
              {updateState.updateAvailable && (
                <button
                  type="button"
                  onClick={onInstallUpdate}
                  className="flex-1 py-1.5 rounded-lg bg-amber-500/30 hover:bg-amber-500/45 border border-amber-400/70 text-[11px] font-semibold text-amber-100 cursor-pointer"
                >
                  Install Now
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
