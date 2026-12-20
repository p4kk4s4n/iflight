import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { CoopState } from '../types/sim';
import { copyTextSafe, MAX_PARTY_SIZE } from '../net/CoopProtocol';
import type { CoopManager } from '../net/CoopManager';

interface CoopLobbyProps {
  open: boolean;
  coopState: CoopState;
  coopManager: CoopManager | null;
  initialJoinToken?: string | null;
  onConsumedInitialJoin?: () => void;
  onClose: () => void;
  onUpdateCallsign: (callsign: string) => void;
  onSetAiWingmen: (count: number) => void;
}

const QrCanvas: React.FC<{ value: string; size?: number }> = ({ value, size = 190 }) => {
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

async function shareOrCopy(text: string, title: string): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch {
      // User cancelled share sheet or browser blocked; fall through to copy
    }
  }
  const ok = await copyTextSafe(text);
  return ok ? 'copied' : 'failed';
}

async function readClipboardSafe(): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      const txt = await navigator.clipboard.readText();
      return txt || null;
    } catch {
      return null;
    }
  }
  return null;
}

export const CoopLobby: React.FC<CoopLobbyProps> = ({
  open,
  coopState,
  coopManager,
  initialJoinToken,
  onConsumedInitialJoin,
  onClose,
  onUpdateCallsign,
  onSetAiWingmen,
}) => {
  const [connMode, setConnMode] = useState<'direct' | 'lan'>(coopState.lanAvailable ? 'lan' : 'direct');
  const [directRole, setDirectRole] = useState<'host' | 'join'>('host');
  const [joinCode, setJoinCode] = useState('');
  const [callsignDraft, setCallsignDraft] = useState(coopState.callsign);

  const [hostInvite, setHostInvite] = useState<{ slotIndex: number; token: string } | null>(null);
  const [guestReplyToken, setGuestReplyToken] = useState<string | null>(null);
  const [replyInput, setReplyInput] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [showQr, setShowQr] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCallsignDraft(coopState.callsign);
  }, [coopState.callsign]);

  useEffect(() => {
    if (open && coopState.lanAvailable && !initialJoinToken) setConnMode('lan');
  }, [open, coopState.lanAvailable, initialJoinToken]);

  // 1-Tap Auto-Join from ?join=WW2:... share link
  useEffect(() => {
    if (!open || !initialJoinToken || !coopManager) return;
    setConnMode('direct');
    setDirectRole('join');
    setBusy(true);
    setFeedback('Auto-importing Room Key from link…');
    void coopManager
      .guestQrCreateReply(initialJoinToken)
      .then((reply) => {
        setGuestReplyToken(reply);
        setFeedback('Joined! Share or Copy your short Reply Key back to the Host.');
      })
      .catch((e) => {
        setInviteInput(initialJoinToken);
        setFeedback(e instanceof Error ? e.message : 'Could not auto-join link.');
      })
      .finally(() => {
        setBusy(false);
        onConsumedInitialJoin?.();
      });
  }, [open, initialJoinToken, coopManager, onConsumedInitialJoin]);

  const buildJoinUrl = (token: string): string => {
    if (typeof window === 'undefined') return token;
    return `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(token)}`;
  };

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
    setShowQr(false);
    try {
      const code = await coopManager.hostLanRoom();
      setFeedback(`Room ${code} ready — share the 4-letter code!`);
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
      const code = joinCode.trim().toUpperCase();
      await coopManager.joinLanRoom(code);
      setFeedback(`Joined room ${code}`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'LAN join failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoomKey = async () => {
    if (!coopManager) return;
    setBusy(true);
    setFeedback(null);
    setGuestReplyToken(null);
    setShowQr(false);
    try {
      const inv = await coopManager.hostQrCreateInvite();
      setHostInvite(inv);
      setFeedback(`Slot ${inv.slotIndex} Room Key ready — Share or Copy it to your wingman.`);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Failed to create Room Key');
    } finally {
      setBusy(false);
    }
  };

  const handleHostConnectReply = async (tokenOverride?: string) => {
    const raw = (tokenOverride ?? replyInput).trim();
    if (!coopManager || !hostInvite || !raw) return;
    setBusy(true);
    setFeedback(null);
    try {
      await coopManager.hostQrAcceptReply(hostInvite.slotIndex, raw);
      setFeedback(`Pairing Slot ${hostInvite.slotIndex} (ICE checking)…`);
      setReplyInput('');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Invalid Reply Key');
    } finally {
      setBusy(false);
    }
  };

  const handleGuestCreateReply = async () => {
    if (!coopManager || !inviteInput.trim()) return;
    setBusy(true);
    setFeedback(null);
    setShowQr(false);
    try {
      const reply = await coopManager.guestQrCreateReply(inviteInput.trim());
      setGuestReplyToken(reply);
      setFeedback('Reply Key created — Share or Copy it back to the Host.');
      setInviteInput('');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Invalid Room Key');
    } finally {
      setBusy(false);
    }
  };

  const handleShareOrCopy = async (text: string, label: string) => {
    const res = await shareOrCopy(text, `AetherWing ${label}`);
    if (res === 'shared') setFeedback(`${label} shared!`);
    else if (res === 'copied') setFeedback(`${label} copied to clipboard!`);
    else setFeedback('Select and copy the key manually.');
  };

  const handlePaste = async (setter: (v: string) => void) => {
    const txt = await readClipboardSafe();
    if (txt) {
      setter(txt.trim());
      setFeedback('Pasted from clipboard.');
    } else {
      setFeedback('Long-press or Ctrl+V inside the box to paste.');
    }
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="hud-glass w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl p-5 text-slate-100 shadow-2xl space-y-4 border border-cyan-400/35">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-600/40 pb-3">
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">Room Key Co-Op (Zero Internet)</h2>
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
            <label className="hud-mono text-[10px] uppercase tracking-wider text-slate-400">Callsign</label>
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

        {/* Connected Squad Success Banner */}
        {coopState.connectedCount > 1 && (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/70 px-3 py-2 flex items-center justify-between">
            <span className="hud-mono text-xs font-black text-emerald-200">
              ✓ Squad Connected ({coopState.connectedCount}/{MAX_PARTY_SIZE} pilots)
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/85 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer"
            >
              Fly!
            </button>
          </div>
        )}

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 bg-slate-950/60 p-1 rounded-xl border border-slate-700/50">
          <button
            type="button"
            onClick={() => { setConnMode('direct'); setShowQr(false); }}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              connMode === 'direct'
                ? 'bg-cyan-500/30 border border-cyan-400/60 text-cyan-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Room Key (No PC)
          </button>
          <button
            type="button"
            onClick={() => { setConnMode('lan'); setShowQr(false); }}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              connMode === 'lan'
                ? 'bg-emerald-500/30 border border-emerald-400/60 text-emerald-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            4-Letter LAN {coopState.lanAvailable ? '●' : ''}
          </button>
        </div>

        {/* Mode A: Phone-to-Phone Direct Room Key (Zero Camera / Zero Internet) */}
        {connMode === 'direct' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setDirectRole('host')}
                className={`py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  directRole === 'host'
                    ? 'bg-emerald-500/25 border-emerald-400/70 text-emerald-100'
                    : 'bg-slate-900/50 border-slate-700/60 text-slate-400'
                }`}
              >
                1. Host Room
              </button>
              <button
                type="button"
                onClick={() => setDirectRole('join')}
                className={`py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  directRole === 'join'
                    ? 'bg-cyan-500/25 border-cyan-400/70 text-cyan-100'
                    : 'bg-slate-900/50 border-slate-700/60 text-slate-400'
                }`}
              >
                2. Join with Key
              </button>
            </div>

            {directRole === 'host' ? (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreateRoomKey()}
                  className="w-full py-2.5 rounded-xl bg-emerald-500/85 hover:bg-emerald-400 text-slate-950 font-black text-xs tracking-wide cursor-pointer"
                >
                  {hostInvite ? `New Room Key (Slot ${Math.min(4, hostInvite.slotIndex + 1)})` : 'Create Room Key'}
                </button>

                {hostInvite && (
                  <div className="rounded-xl bg-slate-900/75 border border-emerald-400/40 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="hud-mono text-[10px] uppercase text-emerald-300 font-bold">
                        Room Key — Slot {hostInvite.slotIndex} ({hostInvite.token.length} chars)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQr((v) => !v)}
                        className="hud-mono text-[10px] text-slate-300 hover:text-white underline cursor-pointer"
                      >
                        {showQr ? 'Hide QR' : 'Show QR'}
                      </button>
                    </div>

                    <div className="rounded-lg bg-slate-950/90 border border-slate-700 px-2.5 py-1.5 hud-mono text-[10px] text-emerald-100 break-all max-h-14 overflow-y-auto select-all">
                      {hostInvite.token}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextSafe(hostInvite.token).then((ok) =>
                            setFeedback(ok ? `Short Room Key (${hostInvite.token.length} chars) copied!` : 'Select and copy the key manually.')
                          );
                        }}
                        className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold cursor-pointer"
                      >
                        Copy Key
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const url = buildJoinUrl(hostInvite.token);
                          if (canNativeShare) {
                            void navigator
                              .share({ title: 'Join AetherWing Squad', url })
                              .then(() => setFeedback('1-Tap Join Link shared!'))
                              .catch(() => void handleShareOrCopy(url, 'Join Link'));
                          } else {
                            void copyTextSafe(url).then((ok) =>
                              setFeedback(ok ? '1-Tap Join Link copied!' : 'Copy failed')
                            );
                          }
                        }}
                        className="py-1.5 rounded-lg bg-emerald-500/30 hover:bg-emerald-500/45 border border-emerald-400/60 text-[11px] font-bold text-emerald-100 cursor-pointer"
                      >
                        {canNativeShare ? 'Share Link' : 'Copy Link'}
                      </button>
                    </div>

                    {showQr && <QrCanvas value={hostInvite.token} size={190} />}

                    <div className="border-t border-slate-700/60 pt-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="hud-mono text-[10px] uppercase text-amber-200">
                          Paste Wingman Reply Key
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void readClipboardSafe().then((txt) => {
                              if (txt) {
                                const cleaned = txt.trim();
                                setReplyInput(cleaned);
                                if (/WW[012]:/.test(cleaned)) {
                                  void handleHostConnectReply(cleaned);
                                } else {
                                  setFeedback('Pasted from clipboard.');
                                }
                              } else {
                                setFeedback('Long-press or Ctrl+V inside the box to paste.');
                              }
                            });
                          }}
                          className="hud-mono text-[10px] text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                        >
                          Paste &amp; Connect
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={replyInput}
                          onChange={(e) => setReplyInput(e.target.value)}
                          placeholder="Paste WW2:... reply key"
                          className="flex-1 min-w-0 rounded-lg bg-slate-950/85 border border-slate-600 px-2.5 py-1.5 hud-mono text-[10px] text-white"
                        />
                        <button
                          type="button"
                          disabled={!replyInput.trim() || busy}
                          onClick={() => void handleHostConnectReply()}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/35 hover:bg-amber-500/50 disabled:opacity-40 border border-amber-400/70 text-[11px] font-bold text-amber-100 cursor-pointer"
                        >
                          Connect
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-900/75 border border-cyan-400/35 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="hud-mono text-[10px] uppercase text-cyan-300 font-bold">
                      Paste Host Room Key
                    </span>
                    <button
                      type="button"
                      onClick={() => void handlePaste(setInviteInput)}
                      className="hud-mono text-[10px] text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                    >
                      Paste
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={inviteInput}
                    onChange={(e) => setInviteInput(e.target.value)}
                    placeholder="Paste WW2:... Room Key or ?join=... link from Host"
                    className="w-full rounded-lg bg-slate-950/85 border border-slate-600 px-2.5 py-1.5 hud-mono text-[10px] text-white"
                  />
                  <button
                    type="button"
                    disabled={!inviteInput.trim() || busy}
                    onClick={() => void handleGuestCreateReply()}
                    className="w-full py-2 rounded-xl bg-cyan-500/35 hover:bg-cyan-500/50 disabled:opacity-40 border border-cyan-300/70 text-xs font-bold text-cyan-50 cursor-pointer"
                  >
                    Create Reply Key
                  </button>
                </div>

                {guestReplyToken && (
                  <div className="rounded-xl bg-slate-900/75 border border-emerald-400/40 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="hud-mono text-[10px] uppercase text-emerald-300 font-bold">
                        Send Reply Key to Host
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQr((v) => !v)}
                        className="hud-mono text-[10px] text-slate-300 hover:text-white underline cursor-pointer"
                      >
                        {showQr ? 'Hide QR' : 'Show QR'}
                      </button>
                    </div>
                    <div className="rounded-lg bg-slate-950/90 border border-slate-700 px-2.5 py-1.5 hud-mono text-[10px] text-emerald-100 break-all max-h-14 overflow-y-auto select-all">
                      {guestReplyToken}
                    </div>
                    <div className="flex gap-2">
                      {canNativeShare && (
                        <button
                          type="button"
                          onClick={() => void handleShareOrCopy(guestReplyToken, 'Reply Key')}
                          className="flex-1 py-1.5 rounded-lg bg-cyan-500/30 hover:bg-cyan-500/45 border border-cyan-400/60 text-[11px] font-bold text-cyan-100 cursor-pointer"
                        >
                          Share Reply
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextSafe(guestReplyToken).then((ok) =>
                            setFeedback(ok ? 'Reply Key copied!' : 'Select and copy the key manually.')
                          );
                        }}
                        className="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold cursor-pointer"
                      >
                        Copy Reply
                      </button>
                    </div>
                    {showQr && <QrCanvas value={guestReplyToken} size={190} />}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Mode B: 4-Letter LAN Host Server (Zero Internet, Optional Show QR) */}
        {connMode === 'lan' && (
          <div className="space-y-3">
            {!coopState.lanAvailable ? (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-xs text-amber-100 space-y-1.5">
                <p className="font-bold">Local LAN Host not detected on this URL.</p>
                <p className="text-[11px] text-amber-200/85">
                  Run <code className="px-1 py-0.5 rounded bg-slate-900">Start-WiFi-Host.bat</code> (or{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-900">npm run lan-host</code>) on a PC on your Wi-Fi
                  for instant 4-letter room codes — or use <strong>Room Key (No PC)</strong>.
                </p>
              </div>
            ) : (
              <>
                {coopState.roomCode && coopState.lanUrl ? (
                  <div className="rounded-xl bg-slate-900/65 border border-emerald-400/40 p-3 text-center space-y-2">
                    <div className="hud-mono text-[10px] uppercase text-emerald-300">Room Code</div>
                    <div className="hud-mono text-3xl font-black tracking-[0.3em] text-amber-300">
                      {coopState.roomCode}
                    </div>
                    <p className="hud-mono text-[10px] text-slate-300 break-all">{coopState.lanUrl}</p>
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextSafe(coopState.roomCode!).then((ok) =>
                            setFeedback(ok ? `Code ${coopState.roomCode} copied!` : 'Copy failed')
                          );
                        }}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold cursor-pointer"
                      >
                        Copy Code
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextSafe(coopState.lanUrl!).then((ok) =>
                            setFeedback(ok ? 'Join link copied!' : 'Copy failed')
                          );
                        }}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                      >
                        Copy Link
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowQr((v) => !v)}
                        className="px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-[11px] cursor-pointer"
                      >
                        {showQr ? 'Hide QR' : 'Show QR'}
                      </button>
                    </div>
                    {showQr && <QrCanvas value={coopState.lanUrl} size={180} />}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleHostLan()}
                    className="w-full py-2.5 rounded-xl bg-emerald-500/85 hover:bg-emerald-400 text-slate-950 font-black text-xs tracking-wide cursor-pointer"
                  >
                    Create 4-Letter Room
                  </button>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={4}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Enter 4-letter code"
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
                  setShowQr(false);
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
              <span className="opacity-75">
                {coopState.role === 'host' ? 'HOST' : coopState.role === 'guest' ? 'GUEST' : 'SOLO'}
              </span>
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
