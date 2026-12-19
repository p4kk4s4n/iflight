import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine } from './core/Engine';
import { UpdateManager } from './core/UpdateManager';
import { FlightHUD, applyHorizonFrame, type HorizonDomRefs } from './hud/FlightHUD';
import { LandingReport } from './hud/LandingReport';
import { SettingsBar } from './hud/SettingsBar';
import { AIRCRAFT_ORDER, AIRCRAFT_PROFILES } from './aircraft/AircraftProfiles';
import { DEFAULT_SEED } from './world/Airfields';
import type {
  AircraftId,
  FlightTelemetry,
  SimSettings,
  SpawnPreset,
  UpdateInstallMode,
  UpdateState,
} from './types/sim';

const INITIAL_SETTINGS: SimSettings = {
  aircraftId: 'bush',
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

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const updaterRef = useRef<UpdateManager | null>(null);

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

  const [settings, setSettings] = useState<SimSettings>(INITIAL_SETTINGS);
  const [telemetry, setTelemetry] = useState<FlightTelemetry | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState>({
    currentVersion: '1.1.0',
    latestVersion: '1.1.0',
    updateAvailable: false,
    checking: false,
    lastCheckedAt: null,
    error: null,
    autoUpdateEnabled: true,
    installMode: 'idle',
    deferredReason: null,
    waitingWorker: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: Engine;
    try {
      engine = new Engine(canvas, INITIAL_SETTINGS, {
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

    const updater = new UpdateManager(() => {
      const hasActiveInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLSelectElement;
      return Boolean(engine.isActiveFlight() || hasActiveInput);
    });
    updaterRef.current = updater;
    const unsub = updater.subscribe(setUpdateState);

    return () => {
      unsub();
      updater.dispose();
      updaterRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<SimSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const handleSelectAircraft = useCallback((id: AircraftId) => {
    setSettings((prev) => ({ ...prev, aircraftId: id }));
    engineRef.current?.setAircraft(id);
  }, []);

  const handleCycleAircraft = useCallback(() => {
    setSettings((prev) => {
      const idx = (AIRCRAFT_ORDER.indexOf(prev.aircraftId) + 1) % AIRCRAFT_ORDER.length;
      const nextId = AIRCRAFT_ORDER[idx];
      engineRef.current?.setAircraft(nextId);
      return { ...prev, aircraftId: nextId };
    });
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

  const handleToggleAutoUpdate = useCallback((enabled: boolean) => {
    updaterRef.current?.setAutoUpdateEnabled(enabled);
  }, []);

  const handleSetInstallMode = useCallback((mode: UpdateInstallMode) => {
    updaterRef.current?.setInstallMode(mode);
  }, []);

  const activeProfile = AIRCRAFT_PROFILES[settings.aircraftId];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950">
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
            onUpdateSettings={updateSettings}
            onSpawn={handleSpawn}
            onCycleCamera={handleCycleCamera}
            onCycleTime={handleCycleTime}
            onCycleAircraft={handleCycleAircraft}
            onSelectAircraft={handleSelectAircraft}
            onCheckUpdate={handleCheckUpdate}
            onInstallUpdate={handleInstallUpdate}
            onToggleAutoUpdate={handleToggleAutoUpdate}
            onSetInstallMode={handleSetInstallMode}
          />
        </>
      )}
    </div>
  );
}

export default App;
