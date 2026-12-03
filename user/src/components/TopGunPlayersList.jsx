import React, { useEffect, useRef, useState } from 'react';
import { normalizeBetRecord, copyToClipboard } from '../historyUtils';
import { IconCopy, IconCheck } from './Icons';

const STATUS_RANK = { active: 0, cashed_out: 2, lost: 2, cancelled: 2, refunded: 2 };

function mergeRawBet(prev, next) {
  if (!prev) return next;
  const prevRank = STATUS_RANK[String(prev.status || 'active').toLowerCase()] ?? 1;
  const nextRank = STATUS_RANK[String(next.status || 'active').toLowerCase()] ?? 1;
  const winner = nextRank > prevRank ? next : prev;
  const loser = nextRank > prevRank ? prev : next;
  return {
    ...loser,
    ...winner,
    createdAt: prev.createdAt || prev.created_at || next.createdAt || next.created_at || null,
    roundCrashMultiplier:
      prev.roundCrashMultiplier ?? prev.round_crash_multiplier ?? next.roundCrashMultiplier ?? next.round_crash_multiplier ?? null
  };
}

export default function TopGunPlayersList({
  allBets,
  myBets = [],
  currentUserId,
  currentRoundNumber,
  currentRoundCode
}) {
  const [tab, setTab] = useState('all'); // all | my | top
  const [copiedKey, setCopiedKey] = useState(null);
  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const handleCopy = async (text, key) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1400);
    }
  };

  const defaultPlayers = [
    { id: 1, name: '6***2', bet: 20.00, mult: null, win: null, avatar: 1 },
    { id: 2, name: 'v***7', bet: 320.00, mult: null, win: null, avatar: 2 },
    { id: 3, name: 'A***g', bet: 100.00, mult: null, win: null, avatar: 3 },
    { id: 4, name: 'R***t', bet: 50.00, mult: 1.76, win: 88.00, avatar: 4 },
    { id: 5, name: 'S***g', bet: 250.00, mult: null, win: null, avatar: 5 },
    { id: 6, name: 'P***p', bet: 500.00, mult: null, win: null, avatar: 1 },
    { id: 7, name: 'M***k', bet: 75.00, mult: 2.10, win: 157.50, avatar: 2 },
    { id: 8, name: 'K***a', bet: 1000.00, mult: null, win: null, avatar: 3 },
    { id: 9, name: 'L***e', bet: 40.00, mult: null, win: null, avatar: 4 },
    { id: 10, name: 'J***n', bet: 20.00, mult: null, win: null, avatar: 5 }
  ];

  const mapped = (allBets && allBets.length > 0)
    ? allBets.map((b, idx) => ({
      id: b.id || idx,
      userId: b.userId,
      name: b.username && b.username.length > 3
        ? `${b.username[0]}***${b.username.slice(-1)}`
        : (b.username || 'P***p'),
      bet: b.betAmount,
      mult: b.cashoutMultiplier,
      win: b.winAmount,
      avatar: (idx % 5) + 1
    }))
    : defaultPlayers;

  let displayList = mapped;
  if (tab === 'my') {
    const mergedRaw = new Map();
    const fallbackRound = { roundNumber: currentRoundNumber, roundCode: currentRoundCode };
    const upsertRaw = (b, fallbackKey) => {
      const idVal = b?.betId ?? b?.bet_id ?? b?.id;
      const key = idVal != null ? `id-${idVal}` : fallbackKey;
      mergedRaw.set(key, mergeRawBet(mergedRaw.get(key), b));
    };

    (myBets || []).forEach((b, idx) => upsertRaw(b, `hist-${idx}`));
    if (currentUserId != null && Array.isArray(allBets)) {
      allBets
        .filter((b) => !b.isBot && b.userId != null && String(b.userId) === String(currentUserId))
        .forEach((b, idx) => upsertRaw(b, `live-${idx}`));
    }

    displayList = Array.from(mergedRaw.entries())
      .map(([rowKey, raw]) => ({ ...normalizeBetRecord(raw, fallbackRound), rowKey }))
      .sort((a, b) => {
        const aId = Number(a.betId);
        const bId = Number(b.betId);
        if (Number.isFinite(aId) && Number.isFinite(bId) && aId !== bId) return bId - aId;
        const aTs = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bTs = b.createdAt ? Date.parse(b.createdAt) : 0;
        return (Number.isFinite(bTs) ? bTs : 0) - (Number.isFinite(aTs) ? aTs : 0);
      });
  } else if (tab === 'top') {
    displayList = [...mapped]
      .filter((p) => p.win)
      .sort((a, b) => (b.win || 0) - (a.win || 0));
    if (displayList.length === 0) {
      displayList = [...mapped].sort((a, b) => (b.bet || 0) - (a.bet || 0));
    }
  }

  const allCount = allBets && allBets.length > 0 ? allBets.length : 928;
  const totalCount = tab === 'all' ? allCount : displayList.length;

  const avatarColors = [
    'bg-[#3b4a6b]',
    'bg-[#5b3b6b]',
    'bg-[#3b6b4a]',
    'bg-[#6b4a3b]',
    'bg-[#3b5b6b]'
  ];

  const formatAmt = (n) =>
    n == null
      ? ''
      : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="w-full h-full flex flex-col overflow-hidden select-none">
      {/* Compact mode tabs */}
      <div className="flex items-center justify-between gap-1 px-1 pb-1 shrink-0">
        <div className="flex items-center gap-1 bg-[#24060e]/90 border border-[#eab308]/40 rounded-full p-0.5 w-full">
          {[
            { id: 'all', label: `All (${allCount})` },
            { id: 'my', label: 'My Bets' },
            { id: 'top', label: 'Top' }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 py-0.5 rounded-full text-[10px] font-bold tracking-wide transition-all cursor-pointer ${tab === t.id
                ? 'bg-[#9f1239] text-white shadow'
                : 'text-amber-100/70 hover:text-white'
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Column headers */}
      <div className="px-2 py-1 text-[10px] font-bold text-amber-200/90 uppercase tracking-wider shrink-0">
        {tab === 'my' ? (
          <div className="grid grid-cols-12 w-full gap-1">
            <span className="col-span-3 text-left">Bet Amt</span>
            <span className="col-span-5 text-center">Cashout</span>
            <span className="col-span-4 text-right">Profit / Loss</span>
          </div>
        ) : (
          <div className="grid grid-cols-12 w-full">
            <span className="col-span-4 text-left">Users ({totalCount})</span>
            <span className="col-span-3 text-center">Bet</span>
            <span className="col-span-3 text-center">Payout</span>
            <span className="col-span-2 text-right">X</span>
          </div>
        )}
      </div>

      {/* Gold-bordered maroon table */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain rounded-xl border-2 border-[#eab308]/75 bg-[#2a0711]/90 divide-y divide-[#eab308]/20 scrollbar-thin">
        {displayList.length === 0 ? (
          <div className="text-center text-amber-100/60 text-xs py-6">No bets yet</div>
        ) : tab === 'my' ? (
          displayList.map((p) => {
            const status = String(p.status || '').toLowerCase();
            const isWin = status === 'cashed_out' || p.winAmount > 0;
            const isCancelled = status === 'cancelled' || status === 'refunded';
            const isActive = status === 'active';
            const cashoutText = isWin
              ? `${p.cashoutMultiplier ? `${Number(p.cashoutMultiplier).toFixed(2)}x · ` : ''}₹${formatAmt(p.winAmount)}`
              : isCancelled
                ? 'Refund'
                : isActive
                  ? 'Live'
                  : 'Crash';
            return (
              <div
                key={p.rowKey}
                className={`px-2 py-1.5 text-[11px] font-bold space-y-1 ${isWin
                  ? 'bg-[#143a24]/70'
                  : isCancelled
                    ? 'bg-[#3b2f15]/45'
                    : 'bg-[#4f1020]/55'
                  }`}
              >
                {/* Line 1: Round ID then Bet ID with copy buttons */}
                <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono border-b border-white/10 pb-0.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(p.roundCode, `sr-${p.rowKey}`)}
                    title={`Copy Round ID: ${p.roundCode}`}
                    className="min-w-0 inline-flex items-center gap-1 text-white/90 hover:text-[#facc15] cursor-pointer"
                  >
                    <span className="truncate">{p.roundCode}</span>
                    {copiedKey === `sr-${p.rowKey}` ? (
                      <IconCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <IconCopy className="w-3 h-3 text-amber-200/75 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopy(p.betCode, `sb-${p.rowKey}`)}
                    title={`Copy Bet ID: ${p.betCode}`}
                    className="min-w-0 inline-flex items-center gap-1 text-[#facc15] hover:text-white cursor-pointer"
                  >
                    <span className="truncate">{p.betCode}</span>
                    {copiedKey === `sb-${p.rowKey}` ? (
                      <IconCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <IconCopy className="w-3 h-3 text-[#facc15]/80 shrink-0" />
                    )}
                  </button>
                </div>

                {/* Line 2: Bet Amount | Cashout | Profit/Loss */}
                <div className="grid grid-cols-12 items-center gap-1 tabular-nums">
                  <div className="col-span-3 text-left text-white/95 truncate">
                    ₹{formatAmt(p.betAmount)}
                  </div>
                  <div className={`col-span-5 text-center truncate ${isWin ? 'text-[#4ade80]' : 'text-amber-100/75'}`}>
                    {cashoutText}
                  </div>
                  <div
                    className={`col-span-4 text-right truncate ${
                      p.profitInfo.tone === 'win'
                        ? 'text-[#4ade80]'
                        : p.profitInfo.tone === 'loss'
                          ? 'text-[#fb7185]'
                          : 'text-amber-200/75'
                    }`}
                  >
                    {p.profitInfo.label}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          displayList.map((p) => {
            const isWin = !!p.win && p.win > 0;
            return (
              <div
                key={p.id}
                className={`grid grid-cols-12 items-center px-2 py-1.5 text-[11px] font-bold ${isWin ? 'bg-[#143a24]/70' : 'bg-[#4f1020]/55'
                  }`}
              >
                <div className="col-span-4 flex items-center gap-1.5 truncate">
                  <div
                    className={`w-5 h-5 rounded-full ${avatarColors[(p.avatar || 1) - 1]} border border-white/25 flex items-center justify-center shrink-0 text-[9px] font-bold text-white`}
                  >
                    {p.name?.[0] || '?'}
                  </div>
                  <span className="truncate text-white/95">{p.name}</span>
                </div>

                <div className="col-span-3 text-center text-white/95 tabular-nums">
                  {formatAmt(p.bet)}
                </div>

                <div className="col-span-3 text-center tabular-nums">
                  {isWin ? (
                    <span className="text-[#4ade80]">{formatAmt(p.win)}</span>
                  ) : (
                    <span className="text-purple-200/60">0</span>
                  )}
                </div>

                <div className="col-span-2 text-right tabular-nums">
                  {p.mult ? (
                    <span className="text-[#facc15]">{Number(p.mult).toFixed(2)}x</span>
                  ) : (
                    <span className="text-purple-200/50">—</span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
