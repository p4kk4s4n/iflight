import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import type { CoopState } from '../types/sim';
import { copyTextSafe, MAX_PARTY_SIZE } from '../net/CoopProtocol';
import type { CoopManager } from '../net/CoopManager';

interface CoopLobbyProps {
  open: boolean;
  coopState: CoopState;
  coopManager: CoopManager | null;
  onClose: () => void;
  onUpdateCallsign: (callsign: string) => void;
  onSetAiWingmen: (count: number) => void;
}

const QrCanvas: React.FC<{ value: string; size?: number }> = ({ value, size = 210 }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !value) return;
    void QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: { dark: '#020617', light: '#f8fafc' },
    }).catch(() => undefined);
  }, [value, size]);
  return (
    <canvas
      ref={ref}
      className="rounded-xl border-4 border-white shadow-lg bg-white mx-auto block"
    />
  );
};

interface QrScannerProps {
  onDecoded: (text: string) => void;
  onClose: () => void;
}

const QrCameraScanner: React.FC<QrScannerProps> = ({ onDecoded, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera API requires HTTPS or localhost. Use Copy/Paste below.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const tick = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
              if (hit?.data) {
                onDecoded(hit.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        setCamError(err instanceof Error ? err.message : 'Unable to access camera.');
      }
    };

    void start();
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onDecoded]);

  return (
    <div className="rounded-xl bg-slate-950/90 border border-cyan-400/40 p-2 space-y-2">
      <div className="flex items-center justify-between">
        <span className="hud-mono text-[10px] text-cyan-300 uppercase">Camera QR Scanner</span>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] text-slate-300 hover:text-white px-1.5 cursor-pointer"
        >
          Close Cam
        </button>
      </div>
      {camError ? (
        <p className="text-[11px] text-amber-300 p-2">{camError}</p>
      ) : (
        <div className="relative overflow-hidden rounded-lg bg-black aspect-[4/3]">
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          <div className="pointer-events-none absolute inset-6 border-2 border-cyan-300/75 rounded-lg" />
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}
    </div>
  );
};

export const CoopLobby: React.FC<CoopLobbyProps> = ({
  open,
  coopState,
  coopManager,
  onClose,
  onUpdateCallsign,
  onSetAiWingmen,
}) => {
  const [tab, setTab] = useState<'qr' | 'lan'>(coopState.lanAvailable ? 'lan' : 'qr');
  const [joinCode, setJoinCode] = useState('');
  const [callsignDraft, setCallsignDraft] = useState(coopState.callsign);
  const [hostInvite, setHostInvite] = useState<{ slotIndex: number; token: string } | null>(null);
  const [guestReplyToken, setGuestReplyToken] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [scanMode, setScanMode] = useState<'none' | 'hostReply' | 'guestInvite'>('none');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCallsignDraft(coopState.callsign);
  }, [coopState.callsign]);

  useEffect(() => {
    if (open && coopState.lanAvailable) setTab('lan');
  }, [open, coopState.lanAvailable]);

  if (!open) return null;

  const maxAi = Math.max(0, MAX_PARTY_SIZE - Math.max(1, coopState.connectedCount));

  const saveCallsign = () => {
    const clean = callsignDraft.trim().toUpperCase().replace(/[^A-Z0-9\-_]/g, '').slice(0, 14) || 'PILOT-1';
    setCallsignDraft(clean);
    onUpdateCallsign(clean);
    setFeedback(`Callsign set to ${clean}`);
  };

  const handleHostLan = async () => {
    if (!coopManager) return;
    setBusy(true);
    setFeedback(null);
    try {
      const code = await coopManager.hostLanRoom();
      setFeedback(`Hosting LAN room ${code}`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'LAN host failed');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinLan = async () => {
    if (!coopManager || joinCode.trim().length < 4) return;
    setBusy(true);
    setFeedback(null);
    try {
      await coopManager.joinLanRoom(joinCode.trim().toUpperCase());
      setFeedback(`Joined room ${joinCode.trim().toUpperCase()}`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'LAN join failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateQrInvite = async () => {
    if (!coopManager) return;
    setBusy(true);
    setFeedback(null);
    setGuestReplyToken(null);
    try {
      const inv = await coopManager.hostQrCreateInvite();
      setHostInvite(inv);
      setFeedback(`Slot ${inv.slotIndex} invite ready — have guest scan or paste it.`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Failed to create invite QR');
    } finally {
      setBusy(false);
    }
  };

  const handleHostAcceptReply = async (token: string) => {
    if (!coopManager || !hostInvite) return;
    setScanMode('none');
    setBusy(true);
    try {
      await coopManager.hostQrAcceptReply(hostInvite.slotIndex, token.trim());
      setFeedback(`Slot ${hostInvite.slotIndex} reply accepted — pairing!`);
      setPasteText('');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Invalid reply code');
    } finally {
      setBusy(false);
    }
  };

  const handleGuestAcceptInvite = async (token: string) => {
    if (!coopManager) return;
    setScanMode('none');
    setBusy(true);
    try {
      const reply = await coopManager.guestQrCreateReply(token.trim());
      setGuestReplyToken(reply);
      setFeedback('Reply QR generated — show or send it back to Host!');
      setPasteText('');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Invalid invite code');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyTextSafe(text);
    setFeedback(ok ? `${label} copied!` : 'Select and copy the text manually.');
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="hud-glass w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl p-5 text-slate-100 shadow-2xl space-y-4 border border-cyan-400/35">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-600/40 pb-3">
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">Offline Wi-Fi Co-Op (4 Players)</h2>
            <p className="hud-mono text-[10px] text-cyan-300/90">
              {coopState.statusText} · {coopState.connectedCount}/{MAX_PARTY_SIZE} pilots
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg hover:bg-slate-700/60 text-slate-300 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Pilot Callsign & AI Wingmen */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-900/50 rounded-xl p-3 border border-slate-700/50">
          <div className="space-y-1">
            <label className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Your Callsign</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                maxLength={14}
                value={callsignDraft}
                onChange={(e) => setCallsignDraft(e.target.value.toUpperCase())}
                className="flex-1 min-w-0 rounded-lg bg-slate-950/80 border border-slate-600/70 px-2 py-1 hud-mono text-xs font-bold text-white"
              />
              <button
                type="button"
                onClick={saveCallsign}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-[11px] font-semibold cursor-pointer"
              >
                Set
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">
              AI Wingmen (Max {maxAi})
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSetAiWingmen(Math.max(0, coopState.aiWingmenCount - 1))}
                className="w-8 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-bold cursor-pointer"
              >
                −
              </button>
              <span className="hud-mono text-sm font-bold text-emerald-300 flex-1 text-center">
                {coopState.aiWingmenCount} AI
              </span>
              <button
                type="button"
                onClick={() => onSetAiWingmen(Math.min(maxAi, coopState.aiWingmenCount + 1))}
                className="w-8 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-bold cursor-pointer"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 bg-slate-950/60 p-1 rounded-xl border border-slate-700/50">
          <button
            type="button"
            onClick={() => setTab('qr')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'qr'
                ? 'bg-cyan-500/30 border border-cyan-400/60 text-cyan-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            QR Direct (No PC)
          </button>
          <button
            type="button"
            onClick={() => setTab('lan')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'lan'
                ? 'bg-emerald-500/30 border border-emerald-400/60 text-emerald-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            LAN Host {coopState.lanAvailable ? '●' : ''}
          </button>
        </div>

        {/* Mode B: Local LAN Server */}
        {tab === 'lan' && (
          <div className="space-y-3">
            {!coopState.lanAvailable ? (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-xs text-amber-100 space-y-1.5">
                <p className="font-bold">Local LAN server not detected on this URL.</p>
                <p className="text-[11px] text-amber-200/85">
                  Run <code className="px-1 py-0.5 rounded bg-slate-900">Start-WiFi-Host.bat</code> (or{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-900">npm run lan-host</code>) on a PC on your Wi-Fi,
                  then open the printed IP URL — or switch to <strong>QR Direct (No PC)</strong>.
                </p>
              </div>
            ) : (
              <>
                {coopState.roomCode && coopState.lanUrl ? (
                  <div className="rounded-xl bg-slate-900/65 border border-emerald-400/40 p-3 text-center space-y-2">
                    <div className="hud-mono text-[10px] uppercase text-emerald-300">1-Scan Join QR</div>
                    <QrCanvas value={coopState.lanUrl} size={190} />
                    <div className="hud-mono text-2xl font-black tracking-[0.25em] text-amber-300">
                      {coopState.roomCode}
                    </div>
                    <p className="hud-mono text-[10px] text-slate-300 break-all">{coopState.lanUrl}</p>
                    <button
                      type="button"
                      onClick={() => void handleCopy(coopState.lanUrl!, 'Join URL')}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                    >
                      Copy Join Link
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleHostLan()}
                    className="w-full py-2.5 rounded-xl bg-emerald-500/85 hover:bg-emerald-400 text-slate-950 font-black text-xs tracking-wide cursor-pointer"
                  >
                    Host New 4-Player LAN Room
                  </button>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={4}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="4-letter code (e.g. ABCD)"
                    className="flex-1 rounded-xl bg-slate-950/80 border border-slate-600/70 px-3 py-2 hud-mono text-sm font-bold tracking-widest uppercase text-center"
                  />
                  <button
                    type="button"
                    disabled={busy || joinCode.trim().length < 4}
                    onClick={() => void handleJoinLan()}
                    className="px-4 py-2 rounded-xl bg-cyan-500/30 hover:bg-cyan-500/45 disabled:opacity-40 border border-cyan-400/60 text-xs font-bold cursor-pointer"
                  >
                    Join
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Mode A: PC-Less Serverless Offline QR WebRTC */}
        {tab === 'qr' && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-300">
              Works 100% serverless over local Wi-Fi or a phone hotspot with <strong>zero internet</strong>. Host generates an Invite QR; Guest scans it and shows a Reply QR back.
            </p>

            {scanMode !== 'none' && (
              <QrCameraScanner
                onDecoded={(data) => {
                  if (scanMode === 'hostReply') void handleHostAcceptReply(data);
                  else void handleGuestAcceptInvite(data);
                }}
                onClose={() => setScanMode('none')}
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreateQrInvite()}
                className="py-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/60 text-xs font-bold text-emerald-100 cursor-pointer"
              >
                Host: New Invite QR
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setScanMode('guestInvite')}
                className="py-2 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/60 text-xs font-bold text-cyan-100 cursor-pointer"
              >
                Guest: Scan Invite
              </button>
            </div>

            {hostInvite && (
              <div className="rounded-xl bg-slate-900/70 border border-emerald-400/40 p-3 space-y-2.5 text-center">
                <div className="hud-mono text-[10px] uppercase text-emerald-300 font-bold">
                  Host Invite QR — Slot {hostInvite.slotIndex}
                </div>
                <QrCanvas value={hostInvite.token} size={210} />
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(hostInvite.token, 'Invite code')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                  >
                    Copy Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('hostReply')}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/30 hover:bg-amber-500/45 border border-amber-400/60 text-[11px] font-bold text-amber-100 cursor-pointer"
                  >
                    Scan Guest Reply
                  </button>
                </div>
              </div>
            )}

            {guestReplyToken && (
              <div className="rounded-xl bg-slate-900/70 border border-cyan-400/40 p-3 space-y-2 text-center">
                <div className="hud-mono text-[10px] uppercase text-cyan-300 font-bold">
                  Guest Reply QR — Show to Host
                </div>
                <QrCanvas value={guestReplyToken} size={210} />
                <button
                  type="button"
                  onClick={() => void handleCopy(guestReplyToken, 'Reply code')}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                >
                  Copy Reply Code
                </button>
              </div>
            )}

            {/* Manual Copy/Paste Fallback */}
            <div className="space-y-1.5 border-t border-slate-700/50 pt-2">
              <span className="hud-mono text-[10px] uppercase text-slate-400">
                Manual Paste Fallback (WW1: / WW0:)
              </span>
              <textarea
                rows={2}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste WW1:... invite or reply code here"
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-2 py-1.5 hud-mono text-[10px] text-slate-200"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!pasteText.trim() || !hostInvite || busy}
                  onClick={() => void handleHostAcceptReply(pasteText)}
                  className="flex-1 py-1.5 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 disabled:opacity-35 border border-amber-400/50 text-[11px] font-semibold cursor-pointer"
                >
                  Host: Accept Reply
                </button>
                <button
                  type="button"
                  disabled={!pasteText.trim() || busy}
                  onClick={() => void handleGuestAcceptInvite(pasteText)}
                  className="flex-1 py-1.5 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 disabled:opacity-35 border border-cyan-400/50 text-[11px] font-semibold cursor-pointer"
                >
                  Guest: Use Invite
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Squad Roster */}
        <div className="rounded-xl bg-slate-900/55 border border-slate-700/50 p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Active Squad</span>
            {coopState.mode !== 'solo' && (
              <button
                type="button"
                onClick={() => {
                  coopManager?.leaveRoom();
                  setHostInvite(null);
                  setGuestReplyToken(null);
                }}
                className="text-[10px] text-red-300 hover:text-red-200 hud-mono cursor-pointer"
              >
                Leave Room
              </button>
            )}
          </div>
          <div className="space-y-1 hud-mono text-[11px]">
            <div className="flex justify-between text-emerald-200">
              <span>{coopState.callsign} (YOU)</span>
              <span className="opacity-75">{coopState.role === 'host' ? 'HOST' : coopState.role === 'guest' ? 'GUEST' : 'SOLO'}</span>
            </div>
            {coopState.peers.map((p) => (
              <div key={p.id} className="flex justify-between text-cyan-200">
                <span>{p.callsign}</span>
                <span className="opacity-80">{p.aircraftId.toUpperCase()} · {p.hull}%</span>
              </div>
            ))}
            {coopState.aiWingmenCount > 0 && (
              <div className="text-slate-400 text-[10px]">
                + {coopState.aiWingmenCount} AI Wingman{coopState.aiWingmenCount > 1 ? 'en' : ''} flying formation
              </div>
            )}
          </div>
        </div>

        {(feedback || coopState.error) && (
          <p className={`hud-mono text-[11px] ${coopState.error ? 'text-red-300' : 'text-amber-200'}`}>
            {coopState.error ?? feedback}
          </p>
        )}
      </div>
    </div>
  );
};
