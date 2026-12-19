import React, { useState } from 'react';

interface PilotLoginModalProps {
  initialCallsign: string;
  open: boolean;
  onConfirm: (callsign: string) => void;
}

const PRESET_CALLSIGNS = ['FALCON-1', 'VANGUARD', 'NOMAD', 'VIPER', 'STRIDER', 'APEX'];

export const PilotLoginModal: React.FC<PilotLoginModalProps> = ({
  initialCallsign,
  open,
  onConfirm,
}) => {
  const [value, setValue] = useState(initialCallsign || 'PILOT-1');

  if (!open) return null;

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = value.trim().toUpperCase().replace(/[^A-Z0-9\-_]/g, '').slice(0, 14) || 'PILOT-1';
    onConfirm(cleaned);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <form
        onSubmit={submit}
        className="hud-glass w-full max-w-sm rounded-2xl p-6 text-slate-100 shadow-2xl space-y-5 border border-cyan-400/35"
      >
        <div className="space-y-1 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 hud-mono text-[10px] tracking-widest text-emerald-300 uppercase">
            AetherWing v2.0
          </div>
          <h1 className="text-xl font-black tracking-tight text-white">Pilot Sign-In</h1>
          <p className="text-xs text-slate-300">
            Choose your callsign for squad callouts and offline Wi-Fi co-op. You can change it anytime in Settings.
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="pilot-callsign" className="block hud-mono text-[10px] uppercase tracking-wider text-slate-400">
            Pilot Callsign
          </label>
          <input
            id="pilot-callsign"
            type="text"
            maxLength={14}
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value.toUpperCase())}
            placeholder="e.g. MAVERICK-1"
            className="w-full rounded-xl bg-slate-900/90 border border-cyan-400/45 focus:border-cyan-300 focus:outline-none px-4 py-2.5 hud-mono text-base font-bold tracking-widest text-center text-white"
          />
          <div className="flex flex-wrap justify-center gap-1.5 pt-1">
            {PRESET_CALLSIGNS.map((cs) => (
              <button
                key={cs}
                type="button"
                onClick={() => setValue(cs)}
                className="px-2 py-0.5 rounded-md bg-slate-800/70 hover:bg-slate-700 border border-slate-600/50 hud-mono text-[10px] text-slate-200 cursor-pointer"
              >
                {cs}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-2.5 rounded-xl bg-emerald-500/85 hover:bg-emerald-400 text-slate-950 font-black text-sm tracking-wide shadow-lg cursor-pointer transition-colors"
        >
          Enter Cockpit
        </button>
      </form>
    </div>
  );
};
