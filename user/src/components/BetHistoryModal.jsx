import React, { useState, useEffect, useMemo } from 'react';
import { API_BASE } from '../config';
import {
  normalizeBetRecord,
  normalizeRoundRecord,
  formatInr,
  copyToClipboard
} from '../historyUtils';
import { IconCopy, IconCheck, IconClock } from './Icons';

export default function BetHistoryModal({
  token,
  myBets = [],
  recentHistory = [],
  currentRoundNumber,
  currentRoundCode,
  onClose
}) {
  const [tab, setTab] = useState('bets'); // 'bets' | 'rounds'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | cashed_out | lost | cancelled
  const [serverBets, setServerBets] = useState([]);
  const [serverRounds, setServerRounds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const reqs = [
        fetch(`${API_BASE}/api/game/history?limit=100`).then((r) => (r.ok ? r.json() : null))
      ];
      if (token) {
        reqs.push(
          fetch(`${API_BASE}/api/game/my-bets?limit=100`, {
            headers: { Authorization: `Bearer ${token}` }
          }).then((r) => (r.ok ? r.json() : null))
        );
      }
      const [roundsRes, betsRes] = await Promise.all(reqs);
      if (roundsRes?.history) setServerRounds(roundsRes.history);
      if (betsRes?.bets) setServerBets(betsRes.bets);
    } catch {
      /* keep cached/live lists */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCopy = async (text, key) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    }
  };

  const mergedBets = useMemo(() => {
    const map = new Map();
    const fallbackRound = { roundNumber: currentRoundNumber, roundCode: currentRoundCode };
    [...serverBets, ...myBets].forEach((b, idx) => {
      const n = normalizeBetRecord(b, fallbackRound);
      const k = String(n.betId || n.betCode || idx);
      const prev = map.get(k);
      if (!prev || prev.status === 'active') {
        map.set(k, n);
      }
    });
    return Array.from(map.values()).sort((a, b) => Number(b.betId || 0) - Number(a.betId || 0));
  }, [serverBets, myBets, currentRoundNumber, currentRoundCode]);

  const filteredBets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedBets.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.roundCode.toLowerCase().includes(q) ||
        b.betCode.toLowerCase().includes(q) ||
        String(b.roundNumber).includes(q) ||
        String(b.betId).includes(q)
      );
    });
  }, [mergedBets, search, statusFilter]);

  const mergedRounds = useMemo(() => {
    const map = new Map();
    [...(serverRounds || []), ...(recentHistory || [])].forEach((r) => {
      const n = normalizeRoundRecord(r);
      if (n.roundNumber) {
        map.set(String(n.roundNumber), n);
      }
    });
    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .sort((a, b) => Number(b.roundNumber || 0) - Number(a.roundNumber || 0))
      .filter((r) => !q || r.roundCode.toLowerCase().includes(q) || String(r.roundNumber).includes(q));
  }, [serverRounds, recentHistory, search]);

  const summary = useMemo(() => {
    let wagered = 0;
    let net = 0;
    let count = 0;
    mergedBets.forEach((b) => {
      if (b.status === 'cancelled') return;
      count += 1;
      wagered += b.betAmount;
      if (b.profitLoss != null) net += b.profitLoss;
    });
    return {
      count: mergedBets.length,
      settledCount: count,
      wagered,
      net
    };
  }, [mergedBets]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in select-none">
      <div className="bg-[#16050b] border-2 border-[#eab308]/50 rounded-2xl sm:rounded-3xl max-w-3xl w-full max-h-[88dvh] flex flex-col text-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[#eab308]/25 bg-[#24060f]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#facc15]/15 border border-[#facc15]/40 flex items-center justify-center text-[#facc15]">
              <IconClock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black tracking-wide text-[#fef08a]">
                BET &amp; ROUND HISTORY
              </h3>
              <p className="text-[11px] text-amber-100/70">
                Complete audit of Round IDs, Bet IDs, Cashouts &amp; Profit / Loss
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadHistory}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-amber-100 cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-gray-300 hover:text-white text-lg font-bold px-2 py-0.5 rounded-lg cursor-pointer"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-2 px-4 sm:px-6 py-2.5 bg-[#120409] border-b border-[#eab308]/15 text-xs">
          <div className="bg-black/35 border border-white/10 rounded-xl px-3 py-1.5">
            <div className="text-[10px] text-amber-200/70 uppercase font-bold">Total Bets</div>
            <div className="font-mono font-black text-white text-sm">{summary.count}</div>
          </div>
          <div className="bg-black/35 border border-white/10 rounded-xl px-3 py-1.5">
            <div className="text-[10px] text-amber-200/70 uppercase font-bold">Total Wagered</div>
            <div className="font-mono font-black text-amber-300 text-sm">₹{formatInr(summary.wagered)}</div>
          </div>
          <div className="bg-black/35 border border-white/10 rounded-xl px-3 py-1.5">
            <div className="text-[10px] text-amber-200/70 uppercase font-bold">Net Profit / Loss</div>
            <div
              className={`font-mono font-black text-sm ${
                summary.net >= 0 ? 'text-[#4ade80]' : 'text-[#fb7185]'
              }`}
            >
              {summary.net >= 0 ? '+' : '-'}₹{formatInr(Math.abs(summary.net))}
            </div>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 sm:px-6 py-2.5 bg-[#1a060d] border-b border-[#eab308]/15">
          <div className="flex items-center gap-1 bg-black/40 border border-[#eab308]/30 rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setTab('bets')}
              className={`px-3.5 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                tab === 'bets' ? 'bg-[#9f1239] text-white' : 'text-amber-100/75 hover:text-white'
              }`}
            >
              My Bets ({mergedBets.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('rounds')}
              className={`px-3.5 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                tab === 'rounds' ? 'bg-[#9f1239] text-white' : 'text-amber-100/75 hover:text-white'
              }`}
            >
              Rounds ({mergedRounds.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Search RND-... or BET-..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 sm:w-52 bg-black/45 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-[#facc15] font-mono"
            />
            {tab === 'bets' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-black/45 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-amber-100 outline-none"
              >
                <option value="all">All</option>
                <option value="cashed_out">Won</option>
                <option value="lost">Lost</option>
                <option value="cancelled">Refund</option>
              </select>
            )}
          </div>
        </div>

        {/* List Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-2 scrollbar-thin select-text">
          {tab === 'bets' ? (
            filteredBets.length === 0 ? (
              <div className="text-center py-12 text-xs text-amber-100/60">
                {token ? 'No bet history found' : 'Sign in or launch via lobby to view your bet history'}
              </div>
            ) : (
              filteredBets.map((b) => {
                const isWin = b.status === 'cashed_out' || b.winAmount > 0;
                const isCancelled = b.status === 'cancelled';
                const isActive = b.status === 'active';
                const cashoutLabel = isWin
                  ? `${b.cashoutMultiplier ? `${Number(b.cashoutMultiplier).toFixed(2)}x · ` : ''}₹${formatInr(b.winAmount)}`
                  : isCancelled
                    ? 'Refunded'
                    : isActive
                      ? 'Live'
                      : b.roundCrashMultiplier
                        ? `Crash @ ${Number(b.roundCrashMultiplier).toFixed(2)}x`
                        : 'Crash';
                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-3 text-xs ${
                      isWin
                        ? 'bg-[#102e1d]/80 border-emerald-500/35'
                        : isCancelled
                          ? 'bg-[#2f2612]/65 border-amber-500/25'
                          : 'bg-[#2a0913]/80 border-[#eab308]/25'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <span className="text-amber-200/70">Round ID:</span>
                        <span className="font-bold text-white">{b.roundCode}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(b.roundCode, `rnd-${b.id}`)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-[#facc15] cursor-pointer"
                          title="Copy Round ID"
                        >
                          {copiedKey === `rnd-${b.id}` ? (
                            <IconCheck className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <IconCopy className="w-3 h-3" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <span className="text-amber-200/70">Bet ID:</span>
                        <span className="font-bold text-[#facc15]">{b.betCode}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(b.betCode, `bet-${b.id}`)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-[#facc15] cursor-pointer"
                          title="Copy Bet ID"
                        >
                          {copiedKey === `bet-${b.id}` ? (
                            <IconCheck className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <IconCopy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 items-center">
                      <div>
                        <div className="text-[10px] text-amber-100/60 uppercase">Bet Amount</div>
                        <div className="font-mono font-bold text-white">₹{formatInr(b.betAmount)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-amber-100/60 uppercase">Cashout</div>
                        <div className={`font-mono font-bold ${isWin ? 'text-[#4ade80]' : 'text-amber-100/80'}`}>
                          {cashoutLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-amber-100/60 uppercase">Profit / Loss</div>
                        <div
                          className={`font-mono font-black ${
                            b.profitInfo.tone === 'win'
                              ? 'text-[#4ade80]'
                              : b.profitInfo.tone === 'loss'
                                ? 'text-[#fb7185]'
                                : 'text-amber-200/80'
                          }`}
                        >
                          {b.profitInfo.label}
                        </div>
                      </div>
                      <div className="sm:text-right">
                        <div className="text-[10px] text-amber-100/60 uppercase">Time</div>
                        <div className="font-mono text-[10px] text-gray-300">
                          {b.createdAt ? new Date(b.createdAt).toLocaleString() : 'Just now'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : mergedRounds.length === 0 ? (
            <div className="text-center py-12 text-xs text-amber-100/60">No completed rounds yet</div>
          ) : (
            <div className="space-y-1.5">
              {mergedRounds.map((r) => (
                <div
                  key={r.roundNumber}
                  className="rounded-xl border border-[#eab308]/20 bg-[#250811]/85 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-bold text-white">{r.roundCode}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(r.roundCode, `rlist-${r.roundNumber}`)}
                      className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[#facc15] cursor-pointer"
                      title="Copy Round ID"
                    >
                      {copiedKey === `rlist-${r.roundNumber}` ? (
                        <IconCheck className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <IconCopy className="w-3 h-3" />
                      )}
                    </button>
                    <span className="text-[10px] text-amber-200/60">(#{r.roundNumber})</span>
                  </div>

                  <div className="flex items-center gap-4">
                    <span
                      className={`font-mono font-black px-2 py-0.5 rounded-lg border ${
                        r.crashMultiplier >= 2
                          ? 'bg-emerald-500/15 text-[#facc15] border-emerald-500/30'
                          : 'bg-rose-500/15 text-[#fda4af] border-rose-500/30'
                      }`}
                    >
                      {r.crashMultiplier.toFixed(2)}x
                    </span>
                    <span className="font-mono text-[10px] text-gray-400">
                      {r.crashedAt ? new Date(r.crashedAt).toLocaleString() : r.startedAt ? new Date(r.startedAt).toLocaleString() : '—'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
