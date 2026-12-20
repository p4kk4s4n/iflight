import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine } from './core/Engine';
import { ProgressionManager } from './core/ProgressionManager';
import { APP_VERSION, UpdateManager } from './core/UpdateManager';
import { FlightHUD, applyHorizonFrame, type HorizonDomRefs } from './hud/FlightHUD';
import { LandingReport } from './hud/LandingReport';
import { SettingsBar } from './hud/SettingsBar';
import { MobileControls } from './hud/MobileControls';
import { PilotLoginModal } from './hud/PilotLoginModal';
import { CoopLobby } from './hud/CoopLobby';
import { AIRCRAFT_ORDER, AIRCRAFT_PROFILES } from './aircraft/AircraftProfiles';
import { MAX_PARTY_SIZE } from './net/CoopProtocol';
import { DEFAULT_SEED } from './world/Airfields';
import type {
  AircraftId,
  CoopState,
  FlightTelemetry,
  ProgressionState,
  SimSettings,
  SkinId,
  SpawnPreset,
  UpdateInstallMode,
  UpdateState,
} from './types/sim';

const CALLSIGN_STORAGE_KEY = 'aetherwing.callsign';

function loadSavedCallsign(): { callsign: string; needsPrompt: boolean } {
  try {
    const saved = localStorage.getItem(CALLSIGN_STORAGE_KEY);
    if (saved && saved.trim().length > 0) {
      return { callsign: saved.trim().toUpperCase().slice(0, 14), needsPrompt: false };
    }
  } catch {
    // ignore storage failures
  }
  return { callsign: 'PILOT-1', needsPrompt: true };
}

function createInitialSettings(callsign: string): SimSettings {
  return {
    aircraftId: 'bush',
    skinId: 'standard',
    gameMode: 'free',
    courseCircuit: 'valley',
    difficulty: 'veteran',
    aiWingmenCount: 0,
    selectedSecondaryWeapon: {
      bush: 'bush_rockets',
      seaplane: 'seaplane_torpedo',
      heli: 'heli_hydra',
      fighter: 'fighter_aim9',
      bomber: 'bomber_carpet',
      alien: 'alien_beam',
    },
    mobileControls: 'auto',
    tiltSteer: false,
    callsign,
    quality: 'high',
    timeOfDay: 'dawn',
    sunCycle: false,
    windLevel: 'breeze',
    seed: DEFAULT_SEED,
    invertPitch: false,
    autoRudder: true,
    mouseYoke: false,
    muted: false,
    hudVisible: true,
  };
}

export function App() {
  const initialIdentity = useRef(loadSavedCallsign());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const updaterRef = useRef<UpdateManager | null>(null);
  const progressionRef = useRef<ProgressionManager>(new ProgressionManager(true));

  const ladderGroupRef = useRef<SVGGElement | null>(null);
  const rollRingGroupRef = useRef<SVGGElement | null>(null);
  const fpmGroupRef = useRef<SVGGElement | null>(null);
  const mouseReticleRef = useRef<HTMLDivElement | null>(null);
  const cloudMistVeilRef = useRef<HTMLDivElement | null>(null);
  const horizonRefsRef = useRef<HorizonDomRefs>({
    ladderGroup: ladderGroupRef,
    rollRingGroup: rollRingGroupRef,
    fpmGroup: fpmGroupRef,
    mouseReticle: mouseReticleRef,
    cloudMistVeil: cloudMistVeilRef,
  });

  const [settings, setSettings] = useState<SimSettings>(() =>
    createInitialSettings(initialIdentity.current.callsign)
  );
  const [loginOpen, setLoginOpen] = useState<boolean>(initialIdentity.current.needsPrompt);
  const [coopOpen, setCoopOpen] = useState<boolean>(false);
  const [initialJoinToken, setInitialJoinToken] = useState<string | null>(null);

  // Detect 1-tap ?join=WW2:... share link on boot and clean URL bar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const join = params.get('join');
    if (join && /^WW[012]:/.test(join)) {
      setInitialJoinToken(join);
      setCoopOpen(true);
      params.delete('join');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);
  const [telemetry, setTelemetry] = useState<FlightTelemetry | null>(null);
  const [progression, setProgression] = useState<ProgressionState>(() =>
    progressionRef.current.getState()
  );
  const [coopState, setCoopState] = useState<CoopState>({
    mode: 'solo',
    role: 'none',
    lanAvailable: false,
    roomCode: null,
    lanUrl: null,
    connectedCount: 1,
    maxPartySize: MAX_PARTY_SIZE,
    aiWingmenCount: 0,
    callsign: initialIdentity.current.callsign,
    peers: [],
    statusText: 'Solo flight',
    error: null,
  });
  const [webglError, setWebglError] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState>({
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    releaseNotesUrl: 'https://github.com/p4kk4s4n/iflight/releases',
    updateAvailable: false,
    checking: false,
    lastCheckedAt: null,
    error: null,
    autoUpdateEnabled: true,
    installMode: 'idle',
    deferredReason: null,
    waitingWorker: false,
    canInstallPwa: false,
    isStandalonePwa: false,
  });

  useEffect(() => {
    const unsubProg = progressionRef.current.subscribe(setProgression);
    return () => unsubProg();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initial = createInitialSettings(initialIdentity.current.callsign);
    let engine: Engine;
    try {
      engine = new Engine(canvas, initial, progressionRef.current, {
        onTelemetry: (t) => setTelemetry(t),
        onHorizonFrame: (f) => applyHorizonFrame(horizonRefsRef.current, f),
        onSettingsChange: (patch) => {
          setSettings((prev) => ({ ...prev, ...patch }));
        },
      });
      engineRef.current = engine;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL2 renderer.');
      return;
    }

    const unsubCoop = engine.coopManager.subscribe(setCoopState);

    const updater = new UpdateManager(() => {
      const hasActiveInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLSelectElement ||
        document.activeElement instanceof HTMLTextAreaElement;
      return Boolean(engine.isActiveFlight() || hasActiveInput);
    });
    updaterRef.current = updater;
    const unsubUpdate = updater.subscribe(setUpdateState);

    return () => {
      unsubCoop();
      unsubUpdate();
      updater.dispose();
      updaterRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<SimSettings>) => {
    if (patch.callsign !== undefined) {
      try {
        localStorage.setItem(CALLSIGN_STORAGE_KEY, patch.callsign);
      } catch {
        // ignore
      }
    }
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const handleConfirmCallsign = useCallback(
    (callsign: string) => {
      try {
        localStorage.setItem(CALLSIGN_STORAGE_KEY, callsign);
      } catch {
        // ignore
      }
      setLoginOpen(false);
      updateSettings({ callsign });
    },
    [updateSettings]
  );

  const handleSelectAircraft = useCallback((id: AircraftId) => {
    setSettings((prev) => ({ ...prev, aircraftId: id }));
    engineRef.current?.setAircraft(id);
  }, []);

  const handleCycleAircraft = useCallback(() => {
    const pool = AIRCRAFT_ORDER.filter((id) => progressionRef.current.isAircraftUnlocked(id));
    const usable = pool.length > 0 ? pool : ['bush' as AircraftId];
    setSettings((prev) => {
      const idx = (usable.indexOf(prev.aircraftId) + 1) % usable.length;
      const nextId = usable[idx];
      engineRef.current?.setAircraft(nextId);
      return { ...prev, aircraftId: nextId };
    });
  }, []);

  const handleUnlockAircraft = useCallback((id: AircraftId) => {
    progressionRef.current.unlockAircraft(id);
  }, []);

  const handleUnlockSkin = useCallback((id: SkinId) => {
    progressionRef.current.unlockSkin(id);
  }, []);

  const handleUnlockWeapon = useCallback((id: string) => {
    progressionRef.current.unlockWeapon(id);
  }, []);

  const handleToggleSandbox = useCallback((enabled: boolean) => {
    progressionRef.current.setSandboxUnlockAll(enabled);
  }, []);

  const handleSpawn = useCallback((preset: SpawnPreset) => {
    engineRef.current?.spawnAtPreset(preset);
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleCycleTime = useCallback(() => {
    const next = engineRef.current?.cycleTimeOfDay();
    if (next) {
      setSettings((prev) => ({ ...prev, timeOfDay: next, sunCycle: false }));
    }
  }, []);

  const handleToggleEngine = useCallback(() => {
    engineRef.current?.toggleEngine();
  }, []);

  const handleToggleGear = useCallback(() => {
    engineRef.current?.toggleGear();
  }, []);

  const handleCycleFlaps = useCallback(() => {
    engineRef.current?.cycleFlaps();
  }, []);

  const handleTouchInput = useCallback(
    (patch: {
      pitch?: number;
      pitchShift?: number;
      roll?: number;
      rudder?: number;
      throttle?: number;
      firingPrimary?: boolean;
      active?: boolean;
    }) => {
      engineRef.current?.setTouchInput(patch);
    },
    []
  );

  const handleFireSecondary = useCallback(() => {
    engineRef.current?.fireSecondary();
  }, []);

  const handleCycleLock = useCallback(() => {
    engineRef.current?.cycleTargetLock();
  }, []);

  const handlePingSquad = useCallback(() => {
    engineRef.current?.pingSquad();
  }, []);

  const handleSetAiWingmen = useCallback(
    (count: number) => {
      updateSettings({ aiWingmenCount: count });
    },
    [updateSettings]
  );

  const handleStoreInHangar = useCallback(() => {
    engineRef.current?.startHangarStorage();
  }, []);

  const handleSkipHangar = useCallback(() => {
    engineRef.current?.skipHangarStorage();
  }, []);

  const handleDismissScorecard = useCallback(() => {
    engineRef.current?.dismissScorecard();
  }, []);

  const handleCheckUpdate = useCallback(() => {
    void updaterRef.current?.checkNow();
  }, []);

  const handleInstallUpdate = useCallback(() => {
    updaterRef.current?.installNow();
  }, []);

  const handleInstallPwa = useCallback(() => {
    void updaterRef.current?.promptInstallPwa();
  }, []);

  const handleToggleAutoUpdate = useCallback((enabled: boolean) => {
    updaterRef.current?.setAutoUpdateEnabled(enabled);
  }, []);

  const handleSetInstallMode = useCallback((mode: UpdateInstallMode) => {
    updaterRef.current?.setInstallMode(mode);
  }, []);

  const activeProfile = AIRCRAFT_PROFILES[settings.aircraftId];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 touch-none">
      <canvas ref={canvasRef} className="block w-full h-full cursor-crosshair" />

      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6">
          <div className="max-w-md rounded-2xl border border-red-400/50 bg-slate-900 p-6 text-slate-100 shadow-2xl">
            <h1 className="text-lg font-bold text-red-300 mb-2">WebGL2 Unavailable</h1>
            <p className="text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {!webglError && (
        <>
          {settings.hudVisible && (
            <div className="pointer-events-none fixed top-3 left-3 z-10 hud-glass rounded-xl px-3 py-1.5 flex items-center gap-2">
              <div
                className={`w-2 h-2 rounded-full ${
                  settings.aircraftId === 'alien'
                    ? 'bg-cyan-300 shadow-[0_0_8px_#22d3ee]'
                    : settings.aircraftId === 'fighter'
                      ? 'bg-[#34f57a] shadow-[0_0_8px_#34f57a]'
                      : 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                }`}
              />
              <span className="text-xs font-bold tracking-wider uppercase text-slate-100">
                AetherWing
              </span>
              <span className="hud-mono text-[10px] text-emerald-300/85">
                {activeProfile.callsign}
              </span>
            </div>
          )}

          <FlightHUD
            telemetry={telemetry}
            visible={settings.hudVisible}
            horizonRefs={horizonRefsRef.current}
            onToggleEngine={handleToggleEngine}
            onToggleGear={handleToggleGear}
          />

          <MobileControls
            mode={settings.mobileControls}
            tiltSteer={settings.tiltSteer}
            throttlePct={telemetry?.throttlePct ?? 0}
            isHelicopter={telemetry?.isHelicopter ?? false}
            autoHover={telemetry?.autoHover ?? true}
            hasRetractableGear={telemetry?.hasRetractableGear ?? false}
            gearTarget={telemetry?.gearTarget ?? 1}
            secondaryCooldownPct={telemetry?.secondaryCooldownPct ?? 0}
            onTouchInput={handleTouchInput}
            onFireSecondary={handleFireSecondary}
            onCycleLock={handleCycleLock}
            onPingSquad={handlePingSquad}
            onCycleFlaps={handleCycleFlaps}
            onToggleGear={handleToggleGear}
            onToggleEngine={handleToggleEngine}
          />

          <LandingReport
            scorecard={telemetry?.scorecard ?? null}
            hangarPhase={telemetry?.hangarPhase ?? 'idle'}
            engineState={telemetry?.engineState ?? 'off'}
            aircraftName={activeProfile.name}
            onSpawn={handleSpawn}
            onStoreInHangar={handleStoreInHangar}
            onSkipHangar={handleSkipHangar}
            onToggleEngine={handleToggleEngine}
            onCycleAircraft={handleCycleAircraft}
            onDismiss={handleDismissScorecard}
          />

          <SettingsBar
            settings={settings}
            cameraMode={telemetry?.cameraMode ?? 'chase'}
            updateState={updateState}
            progression={progression}
            coopState={coopState}
            onUpdateSettings={updateSettings}
            onSpawn={handleSpawn}
            onCycleCamera={handleCycleCamera}
            onCycleTime={handleCycleTime}
            onCycleAircraft={handleCycleAircraft}
            onSelectAircraft={handleSelectAircraft}
            onUnlockAircraft={handleUnlockAircraft}
            onUnlockSkin={handleUnlockSkin}
            onUnlockWeapon={handleUnlockWeapon}
            onToggleSandbox={handleToggleSandbox}
            onOpenCoop={() => setCoopOpen(true)}
            onCheckUpdate={handleCheckUpdate}
            onInstallUpdate={handleInstallUpdate}
            onInstallPwa={handleInstallPwa}
            onToggleAutoUpdate={handleToggleAutoUpdate}
            onSetInstallMode={handleSetInstallMode}
          />

          <PilotLoginModal
            open={loginOpen}
            initialCallsign={settings.callsign}
            onConfirm={handleConfirmCallsign}
          />

          <CoopLobby
            open={coopOpen}
            coopState={coopState}
            coopManager={engineRef.current?.coopManager ?? null}
            initialJoinToken={initialJoinToken}
            onConsumedInitialJoin={() => setInitialJoinToken(null)}
            onClose={() => setCoopOpen(false)}
            onUpdateCallsign={(cs) => updateSettings({ callsign: cs })}
            onSetAiWingmen={handleSetAiWingmen}
          />
        </>
      )}
    </div>
  );
}

export default App;
