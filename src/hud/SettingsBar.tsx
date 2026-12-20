import React, { useEffect, useState } from 'react';
import {
  QUALITY_CONFIGS,
  type AircraftId,
  type CameraMode,
  type CoopState,
  type CourseCircuitId,
  type Difficulty,
  type GameMode,
  type MobileControlsMode,
  type ProgressionState,
  type QualityPreset,
  type SimSettings,
  type SkinId,
  type SpawnPreset,
  type TimeOfDayPreset,
  type UpdateInstallMode,
  type UpdateState,
  type WindLevel,
} from '../types/sim';
import { AIRCRAFT_ORDER, AIRCRAFT_PROFILES } from '../aircraft/AircraftProfiles';
import { SKIN_LIST } from '../aircraft/Skins';
import { SECONDARY_WEAPONS } from '../combat/Weapons';
import { AIRCRAFT_COSTS, SKIN_COSTS, WEAPON_COSTS } from '../core/ProgressionManager';
import { MAX_PARTY_SIZE } from '../net/CoopProtocol';
import { COURSE_CIRCUITS } from '../world/ObstacleCourse';
import { SEED_PRESETS } from '../world/Airfields';

interface SettingsBarProps {
  settings: SimSettings;
  cameraMode: CameraMode;
  updateState: UpdateState;
  progression: ProgressionState;
  coopState: CoopState;
  onUpdateSettings: (patch: Partial<SimSettings>) => void;
  onSpawn: (preset: SpawnPreset) => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onCycleAircraft: () => void;
  onSelectAircraft: (id: AircraftId) => void;
  onUnlockAircraft: (id: AircraftId) => void;
  onUnlockSkin: (id: SkinId) => void;
  onUnlockWeapon: (weaponId: string) => void;
  onToggleSandbox: (enabled: boolean) => void;
  onOpenCoop: () => void;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
  onInstallPwa: () => void;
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
  progression,
  coopState,
  onUpdateSettings,
  onSpawn,
  onCycleCamera,
  onCycleTime,
  onCycleAircraft,
  onSelectAircraft,
  onUnlockAircraft,
  onUnlockSkin,
  onUnlockWeapon,
  onToggleSandbox,
  onOpenCoop,
  onCheckUpdate,
  onInstallUpdate,
  onInstallPwa,
  onToggleAutoUpdate,
  onSetInstallMode,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customSeed, setCustomSeed] = useState(String(settings.seed));
  const [callsignDraft, setCallsignDraft] = useState(settings.callsign);

  useEffect(() => {
    setCallsignDraft(settings.callsign);
  }, [settings.callsign]);

  const isAircraftUnlocked = (id: AircraftId) =>
    progression.sandboxUnlockAll || progression.unlockedAircraft.includes(id);
  const isSkinUnlocked = (id: SkinId) =>
    progression.sandboxUnlockAll || progression.unlockedSkins.includes(id);
  const isWeaponUnlocked = (id: string) =>
    progression.sandboxUnlockAll || progression.unlockedWeapons.includes(id);

  const maxAi = Math.max(0, MAX_PARTY_SIZE - Math.max(1, coopState.connectedCount));

  const applyCustomSeed = () => {
    const parsed = Number.parseInt(customSeed, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateSettings({ seed: parsed });
    }
  };

  const applyCallsign = () => {
    const clean = callsignDraft.trim().toUpperCase().replace(/[^A-Z0-9\-_]/g, '').slice(0, 14) || 'PILOT-1';
    setCallsignDraft(clean);
    onUpdateSettings({ callsign: clean });
  };

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !updateState.isStandalonePwa;

  return (
    <div className="fixed top-3 right-3 z-20 flex flex-col items-end gap-2">
      {/* Slim Floating Action Pill Bar */}
      <div className="hud-glass rounded-xl px-1.5 py-1 flex flex-wrap items-center justify-end gap-0.5 text-[10px] sm:text-[11px] hud-mono max-w-[92vw]">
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
          className="px-2 py-1 rounded-lg hover:bg-cyan-500/25 text-cyan-100 transition-colors cursor-pointer hidden sm:inline-block"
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
          onClick={() => {
            const next: GameMode =
              settings.gameMode === 'free'
                ? 'survivor'
                : settings.gameMode === 'survivor'
                  ? 'course'
                  : 'free';
            onUpdateSettings({ gameMode: next });
          }}
          className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
            settings.gameMode === 'survivor'
              ? 'bg-red-500/30 border-red-400/70 text-red-100'
              : settings.gameMode === 'course'
                ? 'bg-emerald-500/35 border-emerald-300/80 text-emerald-50'
                : 'bg-slate-800/45 border-slate-600/40 text-emerald-200 hover:bg-slate-700/60'
          }`}
          title="Cycle Free Flight / Survivor / Ring Race Course"
        >
          {settings.gameMode === 'survivor' ? 'SURV' : settings.gameMode === 'course' ? 'RACE' : 'FREE'}
        </button>

        <button
          type="button"
          onClick={onOpenCoop}
          className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-100 text-[10px] font-bold cursor-pointer"
          title="Offline Wi-Fi Co-Op Lobby (Up to 4 devices)"
        >
          Co-Op{coopState.connectedCount > 1 ? ` ${coopState.connectedCount}/4` : ''}
        </button>

        <button
          type="button"
          onClick={onCycleAircraft}
          className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors hidden md:inline-block ${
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
          className="px-2 py-1 rounded-lg hover:bg-slate-700/60 text-slate-100 uppercase cursor-pointer hidden sm:inline-block"
          title="Cycle Camera (C)"
        >
          {cameraMode}
        </button>
        <button
          type="button"
          onClick={onCycleTime}
          className="px-2 py-1 rounded-lg hover:bg-slate-700/60 text-amber-200 cursor-pointer hidden lg:inline-block"
          title="Cycle Time of Day (T)"
        >
          {TIME_LABELS[settings.timeOfDay]}
        </button>
        <button
          type="button"
          onClick={() => onUpdateSettings({ muted: !settings.muted })}
          className={`px-2 py-1 rounded-lg hover:bg-slate-700/60 cursor-pointer hidden sm:inline-block ${
            settings.muted ? 'text-red-300' : 'text-emerald-200'
          }`}
          title="Toggle Audio (M)"
        >
          {settings.muted ? 'Muted' : 'Audio'}
        </button>
        <button
          type="button"
          onClick={() => onUpdateSettings({ hudVisible: !settings.hudVisible })}
          className={`px-2 py-1 rounded-lg hover:bg-slate-700/60 cursor-pointer hidden md:inline-block ${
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
        <div className="hud-glass w-[340px] max-w-[94vw] max-h-[82vh] overflow-y-auto rounded-2xl p-4 text-xs text-slate-200 shadow-2xl space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-600/40 pb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-100 tracking-tight">AetherWing Settings</h2>
              <p className="hud-mono text-[10px] text-emerald-300/80">
                WebGL2 Sim · v{updateState.currentVersion}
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

          {/* Progression Balance & Sandbox Toggle */}
          <section className="rounded-xl bg-slate-900/60 border border-amber-400/30 p-2.5 space-y-2">
            <div className="flex items-center justify-between hud-mono text-[11px]">
              <span className="text-slate-400">Pilot Points</span>
              <span className="text-amber-300 font-black text-sm">
                {progression.points.toLocaleString()} PTS
              </span>
            </div>
            <div className="flex justify-between hud-mono text-[9px] text-slate-400">
              <span>Best Wave: {progression.bestSurvivorWave}</span>
              <span>
                Best Race:{' '}
                {progression.bestCourseTimeSec !== null ? `${progression.bestCourseTimeSec.toFixed(1)}s` : '—'}
              </span>
            </div>
            <label className="flex items-center justify-between cursor-pointer pt-1 border-t border-slate-700/50">
              <span className="text-[11px] text-amber-100 font-medium">Sandbox Unlock All</span>
              <input
                type="checkbox"
                checked={progression.sandboxUnlockAll}
                onChange={(e) => onToggleSandbox(e.target.checked)}
                className="accent-amber-400 cursor-pointer"
              />
            </label>
          </section>

          {/* Aircraft Hangar Selector */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Aircraft Hangar (V)</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {AIRCRAFT_ORDER.map((id) => {
                const prof = AIRCRAFT_PROFILES[id];
                const unlocked = isAircraftUnlocked(id);
                const active = settings.aircraftId === id;
                const cost = AIRCRAFT_COSTS[id];
                const canAfford = progression.points >= cost;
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
                    onClick={() => {
                      if (unlocked) onSelectAircraft(id);
                      else if (canAfford) {
                        onUnlockAircraft(id);
                        onSelectAircraft(id);
                      }
                    }}
                    disabled={!unlocked && !canAfford}
                    className={`p-1.5 rounded-lg border text-center transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                      active ? activeCls : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">{prof.shortName}</div>
                    <div className="hud-mono text-[9px] opacity-85">
                      {unlocked ? prof.speedTag : `🔒 ${cost}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Plane Skins (8 Procedural Flag & Livery Designs) */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Plane Skins &amp; Flags</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {SKIN_LIST.map((skin) => {
                const unlocked = isSkinUnlocked(skin.id);
                const active = settings.skinId === skin.id;
                const cost = SKIN_COSTS[skin.id];
                const canAfford = progression.points >= cost;
                return (
                  <button
                    key={skin.id}
                    type="button"
                    disabled={!unlocked && !canAfford}
                    onClick={() => {
                      if (unlocked) onUpdateSettings({ skinId: skin.id });
                      else if (canAfford) {
                        onUnlockSkin(skin.id);
                        onUpdateSettings({ skinId: skin.id });
                      }
                    }}
                    className={`p-1 rounded-lg border text-center transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-cyan-500/25 border-cyan-300 text-white'
                        : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                    }`}
                    title={unlocked ? skin.label : `Unlock ${skin.label} (${cost} PTS)`}
                  >
                    <div
                      className="w-full h-4 rounded mb-1 border border-white/25"
                      style={{ background: skin.swatchCss }}
                    />
                    <div className="hud-mono text-[8px] leading-tight truncate">
                      {unlocked ? skin.label : `🔒${cost}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Secondary Weapons Loadout */}
          <section className="space-y-1.5">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">
              Secondary Weapon ({AIRCRAFT_PROFILES[settings.aircraftId].shortName})
            </h3>
            <div className="space-y-1">
              {SECONDARY_WEAPONS[settings.aircraftId].map((w) => {
                const unlocked = isWeaponUnlocked(w.id);
                const selected = settings.selectedSecondaryWeapon[settings.aircraftId] === w.id;
                const cost = WEAPON_COSTS[w.id] ?? w.cost;
                const canAfford = progression.points >= cost;
                return (
                  <button
                    key={w.id}
                    type="button"
                    disabled={!unlocked && !canAfford}
                    onClick={() => {
                      if (unlocked) {
                        onUpdateSettings({
                          selectedSecondaryWeapon: {
                            ...settings.selectedSecondaryWeapon,
                            [settings.aircraftId]: w.id,
                          },
                        });
                      } else if (canAfford) {
                        onUnlockWeapon(w.id);
                        onUpdateSettings({
                          selectedSecondaryWeapon: {
                            ...settings.selectedSecondaryWeapon,
                            [settings.aircraftId]: w.id,
                          },
                        });
                      }
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-orange-500/25 border-orange-400/75 text-orange-100 font-bold'
                        : 'bg-slate-900/50 border-slate-700/60 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <span>{w.name}</span>
                    <span className="hud-mono text-[10px]">
                      {unlocked ? (selected ? 'EQUIPPED' : 'EQUIP') : `🔒 ${cost}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Combat Mode, Ring Race Course, Difficulty & AI Wingmen */}
          <section className="space-y-2 border-t border-slate-600/40 pt-3">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Mode, Course &amp; Squad</h3>
            <div className="grid grid-cols-3 gap-1">
              {(['free', 'survivor', 'course'] as GameMode[]).map((gm) => (
                <button
                  key={gm}
                  type="button"
                  onClick={() => onUpdateSettings({ gameMode: gm })}
                  className={`py-1.5 rounded-lg border text-[10px] font-bold cursor-pointer ${
                    settings.gameMode === gm
                      ? gm === 'survivor'
                        ? 'bg-red-500/30 border-red-400/75 text-red-100'
                        : gm === 'course'
                          ? 'bg-emerald-500/35 border-emerald-300/80 text-emerald-50'
                          : 'bg-cyan-500/25 border-cyan-400/70 text-cyan-100'
                      : 'bg-slate-900/50 border-slate-700/60 text-slate-300'
                  }`}
                >
                  {gm === 'free' ? 'Free Flight' : gm === 'survivor' ? 'Survivor' : 'Ring Race'}
                </button>
              ))}
            </div>
            {settings.gameMode === 'course' && (
              <div className="grid grid-cols-3 gap-1">
                {COURSE_CIRCUITS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdateSettings({ courseCircuit: c.id as CourseCircuitId })}
                    className={`py-1 px-1 rounded-lg border text-[9px] font-bold cursor-pointer ${
                      settings.courseCircuit === c.id
                        ? 'bg-emerald-500/30 border-emerald-300 text-emerald-50'
                        : 'bg-slate-900/50 border-slate-700/60 text-slate-300'
                    }`}
                    title={c.desc}
                  >
                    {c.name.split(' ')[0]} ({c.ringCount})
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {(['rookie', 'veteran', 'ace'] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdateSettings({ difficulty: d })}
                  className={`py-1 rounded-lg border text-[10px] capitalize cursor-pointer ${
                    settings.difficulty === d
                      ? 'bg-amber-500/30 border-amber-400/70 text-amber-100 font-bold'
                      : 'bg-slate-900/50 border-slate-700/60 text-slate-300'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">AI Wingmen (Max {maxAi})</span>
              <div className="flex items-center gap-1.5 hud-mono">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ aiWingmenCount: Math.max(0, settings.aiWingmenCount - 1) })}
                  className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  −
                </button>
                <span className="w-5 text-center font-bold text-emerald-300">{settings.aiWingmenCount}</span>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ aiWingmenCount: Math.min(maxAi, settings.aiWingmenCount + 1) })}
                  className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          </section>

          {/* Mobile Controls & Pilot Callsign */}
          <section className="space-y-2 border-t border-slate-600/40 pt-3">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Mobile &amp; Pilot ID</h3>
            <div className="flex gap-1.5">
              <input
                type="text"
                maxLength={14}
                value={callsignDraft}
                onChange={(e) => setCallsignDraft(e.target.value.toUpperCase())}
                className="flex-1 rounded-lg bg-slate-900/80 border border-slate-700/80 px-2 py-1 hud-mono text-[11px] text-white"
                placeholder="Pilot callsign"
              />
              <button
                type="button"
                onClick={applyCallsign}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 text-[11px] cursor-pointer"
              >
                Save
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Touch Controls</span>
              <div className="flex gap-1">
                {(['auto', 'on', 'off'] as MobileControlsMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onUpdateSettings({ mobileControls: m })}
                    className={`px-2 py-0.5 rounded border text-[10px] uppercase cursor-pointer ${
                      settings.mobileControls === m
                        ? 'bg-cyan-500/30 border-cyan-400/70 text-cyan-100'
                        : 'bg-slate-900/50 border-slate-700/60 text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Tilt-to-Steer (Gyro)</span>
              <input
                type="checkbox"
                checked={settings.tiltSteer}
                onChange={(e) => onUpdateSettings({ tiltSteer: e.target.checked })}
                className="accent-cyan-400 cursor-pointer"
              />
            </label>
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
              <button
                type="button"
                onClick={() => onSpawn('emeraldWater')}
                className="col-span-2 px-2 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-300/45 text-[11px] font-semibold text-sky-100 cursor-pointer"
              >
                🌊 Emerald Fjord Waterway (Seaplane)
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

          {/* Updates, GitHub Releases & Install App */}
          <section className="space-y-2 border-t border-slate-600/40 pt-3">
            <h3 className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">
              Updates, GitHub &amp; Install App
            </h3>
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

            {updateState.isStandalonePwa ? (
              <div className="text-[10px] hud-mono text-emerald-300/90 bg-emerald-500/10 border border-emerald-400/30 rounded-lg px-2.5 py-1.5 text-center">
                ✓ Installed as Standalone App
              </div>
            ) : updateState.canInstallPwa ? (
              <button
                type="button"
                onClick={onInstallPwa}
                className="w-full py-2 rounded-lg bg-cyan-500/30 hover:bg-cyan-500/45 border border-cyan-300/75 text-cyan-50 font-bold text-[11px] cursor-pointer"
              >
                ⬇ Install AetherWing App
              </button>
            ) : isIosSafari ? (
              <p className="text-[10px] text-cyan-200/85 bg-cyan-500/10 border border-cyan-400/25 rounded-lg px-2.5 py-1.5">
                On iOS Safari: tap <strong>Share → Add to Home Screen</strong> to install offline.
              </p>
            ) : (
              <p className="text-[10px] text-slate-400">
                Use your browser menu to install AetherWing for offline play.
              </p>
            )}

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
                {updateState.checking ? 'Checking…' : 'Check Updates'}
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

            {updateState.releaseNotesUrl && (
              <a
                href={updateState.releaseNotesUrl}
                target="_blank"
                rel="noreferrer"
                className="block text-center hud-mono text-[10px] text-cyan-300 hover:text-cyan-200 underline pt-0.5"
              >
                View GitHub Releases →
              </a>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
