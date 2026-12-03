import React, { useState, useEffect, useMemo } from 'react';
import {
  History,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  UserRound,
  RefreshCw
} from 'lucide-react';

function padSeq(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '0001';
  return String(Math.floor(n)).padStart(4, '0');
}

function formatYmdIst(isoDate) {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const d = isoDate ? new Date(isoDate) : new Date();
    return fmt.format(Number.isNaN(d.getTime()) ? new Date() : d).replace(/-/g, '');
  } catch {
    return new Date().toISOString().slice(0, 10).replace(/-/g, '');
  }
}

function resolveRoundCode(obj) {
  const raw = obj?.roundCode || obj?.round_code;
  if (raw && /^RND-\d{8}-\d+/i.test(String(raw))) return String(raw).toUpperCase();
  return `RND-${formatYmdIst(obj?.startedAt || obj?.createdAt || obj?.created_at)}-${padSeq(obj?.roundNumber ?? obj?.round_number ?? obj?.roundId ?? obj?.id)}`;
}

function resolveBetCode(obj) {
  const raw = obj?.betCode || obj?.bet_code;
  if (raw && /^BET-\d{8}-\d+/i.test(String(raw))) return String(raw).toUpperCase();
  return `BET-${formatYmdIst(obj?.createdAt || obj?.created_at)}-${padSeq(obj?.betId ?? obj?.bet_id ?? obj?.id)}`;
}

function formatInr(n) {
  if (n == null || Number.isNaN(Number(n))) return '0.00';
  return Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function computeProfitLoss(bet) {
  if (bet?.profitLoss != null && !Number.isNaN(Number(bet.profitLoss))) {
    return Number(bet.profitLoss);
  }
  const stake = Number(bet?.betAmount ?? bet?.bet_amount ?? 0);
  const win = Number(bet?.winAmount ?? bet?.win_amount ?? 0);
  if (bet?.status === 'cashed_out' || win > 0) return Math.round((win - stake) * 100) / 100;
  if (bet?.status === 'cancelled') return 0;
  if (bet?.status === 'active') return null;
  return Math.round(-stake * 100) / 100;
}

export default function HistoryTab({ token, apiBase }) {
  const [subTab, setSubTab] = useState('players'); // 'players' | 'rounds'
  const [selectedUserId, setSelectedUserId] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [players, setPlayers] = useState([]);
  const [playerBets, setPlayerBets] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [expandedRoundId, setExpandedRoundId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  const loadData = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const uidQuery = selectedUserId !== 'all' ? `&userId=${encodeURIComponent(selectedUserId)}` : '';
      const [pRes, rRes] = await Promise.all([
        fetch(`${apiBase}/admin/history/players?limit=150${uidQuery}`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        fetch(`${apiBase}/admin/history/rounds?limit=100`, {
          headers: { Authorization: `Bearer ${token}` }
        })
      ]);
      const pData = await pRes.json();
      const rData = await rRes.json();
      if (!pRes.ok || pData.success === false) throw new Error(pData.error || 'Failed to load player history');
      if (!rRes.ok || rData.success === false) throw new Error(rData.error || 'Failed to load round history');
      setPlayers(pData.players || []);
      setPlayerBets(pData.bets || []);
      setRounds(rData.rounds || []);
    } catch (e) {
      setError(e?.message || 'Failed to fetch history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedUserId]);

  const handleCopy = async (value, key) => {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      /* ignore */
    }
  };

  const filteredPlayerBets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return playerBets.filter((b) => {
      if (!q) return true;
      const rCode = resolveRoundCode(b).toLowerCase();
      const bCode = resolveBetCode(b).toLowerCase();
      const uname = String(b.username || '').toLowerCase();
      return (
        rCode.includes(q) ||
        bCode.includes(q) ||
        uname.includes(q) ||
        String(b.roundNumber || '').includes(q) ||
        String(b.betId || b.id || '').includes(q)
      );
    });
  }, [playerBets, searchTerm]);

  const filteredRounds = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rounds.filter((r) => {
      if (!q) return true;
      const rCode = resolveRoundCode(r).toLowerCase();
      if (rCode.includes(q) || String(r.roundNumber || '').includes(q)) return true;
      return (r.bets || []).some(
        (b) =>
          resolveBetCode(b).toLowerCase().includes(q) ||
          String(b.username || '').toLowerCase().includes(q)
      );
    });
  }, [rounds, searchTerm]);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-[#121622] border border-white/10 rounded-2xl p-5 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400">
              <History size={18} strokeWidth={2.25} />
            </div>
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Player-Wise &amp; Round-Wise History
              </h3>
              <p className="text-xs text-gray-400">
                Audit ledger with <span className="font-mono text-gray-300">RND-YYYYMMDD-count</span> &amp;{' '}
                <span className="font-mono text-gray-300">BET-YYYYMMDD-count</span> IDs
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-black/45 border border-white/10 rounded-xl p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSubTab('players')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  subTab === 'players' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Player-wise History
              </button>
              <button
                type="button"
                onClick={() => setSubTab('rounds')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  subTab === 'rounds' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Round-wise History
              </button>
            </div>

            <input
              type="text"
              placeholder="Search RND-, BET- or pilot..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-black/40 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-red-500 w-52 font-mono"
            />

            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-200 font-semibold transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs">
            {error}
          </div>
        )}

        {subTab === 'players' && (
          <div className="space-y-5">
            {/* Player Summary */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                  Player Summary ({players.length})
                </h4>
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="bg-black/40 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-gray-200 outline-none"
                >
                  <option value="all">All Players</option>
                  {players.map((p) => (
                    <option key={p.userId} value={String(p.userId)}>
                      {p.username} (#{p.userId}) — {p.totalBets} bets
                    </option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto border border-white/10 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-black/40 text-gray-400 uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Player</th>
                      <th className="p-2.5 text-right">Bets</th>
                      <th className="p-2.5 text-right">Wins / Losses</th>
                      <th className="p-2.5 text-right">Wagered</th>
                      <th className="p-2.5 text-right">Cashout Payout</th>
                      <th className="p-2.5 text-right">Player Profit / Loss</th>
                      <th className="p-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                    {players.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="text-center p-6 text-gray-500 font-sans">
                          No players recorded yet
                        </td>
                      </tr>
                    ) : (
                      players.map((p) => {
                        const isSelected = String(selectedUserId) === String(p.userId);
                        const pl = Number(p.netProfitLoss || 0);
                        return (
                          <tr
                            key={p.userId}
                            onClick={() => setSelectedUserId(isSelected ? 'all' : String(p.userId))}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-red-500/15' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="p-2.5 font-sans font-bold text-white flex items-center gap-2">
                              <UserRound size={13} className="text-gray-400 shrink-0" />
                              <span>{p.username}</span>
                              <span className="text-[10px] font-mono text-gray-500">#{p.userId}</span>
                            </td>
                            <td className="p-2.5 text-right text-gray-200">{p.totalBets}</td>
                            <td className="p-2.5 text-right">
                              <span className="text-emerald-400">{p.wins}</span>
                              <span className="text-gray-500"> / </span>
                              <span className="text-rose-400">{p.losses}</span>
                            </td>
                            <td className="p-2.5 text-right text-gray-200">₹{formatInr(p.totalWagered)}</td>
                            <td className="p-2.5 text-right text-amber-300">₹{formatInr(p.totalPayout)}</td>
                            <td className={`p-2.5 text-right font-bold ${pl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {pl >= 0 ? '+' : '-'}₹{formatInr(Math.abs(pl))}
                            </td>
                            <td className="p-2.5 text-right text-emerald-300">₹{formatInr(p.balance)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Detailed Player Bet History */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                  Player Bet Ledger ({filteredPlayerBets.length})
                </h4>
                {selectedUserId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedUserId('all')}
                    className="text-[11px] text-red-400 hover:text-red-300 font-semibold cursor-pointer"
                  >
                    Clear player filter
                  </button>
                )}
              </div>

              <div className="overflow-x-auto border border-white/10 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-black/40 text-gray-400 uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Round ID</th>
                      <th className="p-2.5">Bet ID</th>
                      <th className="p-2.5">Pilot</th>
                      <th className="p-2.5 text-right">Bet Amount</th>
                      <th className="p-2.5 text-right">Cashout</th>
                      <th className="p-2.5 text-right">Profit / Loss</th>
                      <th className="p-2.5 text-center">Status</th>
                      <th className="p-2.5 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                    {filteredPlayerBets.length === 0 ? (
                      <tr>
                        <td colSpan="8" className="text-center p-6 text-gray-500 font-sans">
                          No matching player bets found
                        </td>
                      </tr>
                    ) : (
                      filteredPlayerBets.map((b) => {
                        const rCode = resolveRoundCode(b);
                        const bCode = resolveBetCode(b);
                        const pl = computeProfitLoss(b);
                        const isWin = b.status === 'cashed_out';
                        return (
                          <tr key={b.id} className="hover:bg-white/[0.02]">
                            <td className="p-2.5 text-gray-200 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span>{rCode}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(rCode, `apr-${b.id}`)}
                                  className="text-gray-400 hover:text-amber-300 cursor-pointer"
                                  title="Copy Round ID"
                                >
                                  {copiedKey === `apr-${b.id}` ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                </button>
                              </div>
                            </td>
                            <td className="p-2.5 text-amber-300 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span>{bCode}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(bCode, `apb-${b.id}`)}
                                  className="text-gray-400 hover:text-amber-300 cursor-pointer"
                                  title="Copy Bet ID"
                                >
                                  {copiedKey === `apb-${b.id}` ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                </button>
                              </div>
                            </td>
                            <td className="p-2.5 font-sans font-bold text-white">{b.username}</td>
                            <td className="p-2.5 text-right text-gray-200">₹{formatInr(b.betAmount)}</td>
                            <td className="p-2.5 text-right">
                              {isWin ? (
                                <span className="text-emerald-400 font-bold">
                                  {b.cashoutMultiplier ? `${Number(b.cashoutMultiplier).toFixed(2)}x · ` : ''}₹{formatInr(b.winAmount)}
                                </span>
                              ) : b.status === 'cancelled' ? (
                                <span className="text-amber-300/80">Refund</span>
                              ) : b.status === 'active' ? (
                                <span className="text-sky-300">Live</span>
                              ) : (
                                <span className="text-gray-500">Crash ({Number(b.roundCrashMultiplier || 1).toFixed(2)}x)</span>
                              )}
                            </td>
                            <td className="p-2.5 text-right font-bold">
                              {pl == null ? (
                                <span className="text-gray-400">—</span>
                              ) : (
                                <span className={pl > 0 ? 'text-emerald-400' : pl < 0 ? 'text-rose-400' : 'text-gray-300'}>
                                  {pl > 0 ? '+' : pl < 0 ? '-' : ''}₹{formatInr(Math.abs(pl))}
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-center font-sans">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                                  isWin
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : b.status === 'cancelled'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : b.status === 'active'
                                        ? 'bg-sky-500/20 text-sky-300'
                                        : 'bg-rose-500/20 text-rose-400'
                                }`}
                              >
                                {b.status}
                              </span>
                            </td>
                            <td className="p-2.5 text-right text-gray-400 text-[10px] whitespace-nowrap">
                              {b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {subTab === 'rounds' && (
          <div className="overflow-x-auto border border-white/10 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/40 text-gray-400 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">Round ID</th>
                  <th className="p-2.5 text-right">Crash</th>
                  <th className="p-2.5 text-right">Player Bets</th>
                  <th className="p-2.5 text-right">Wagered</th>
                  <th className="p-2.5 text-right">Payout</th>
                  <th className="p-2.5 text-right">House P/L</th>
                  <th className="p-2.5 text-center">Status</th>
                  <th className="p-2.5 text-right">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                {filteredRounds.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="text-center p-6 text-gray-500 font-sans">
                      No matching rounds found
                    </td>
                  </tr>
                ) : (
                  filteredRounds.map((r) => {
                    const rCode = resolveRoundCode(r);
                    const expanded = expandedRoundId === r.id;
                    const housePl = Number(r.houseProfitLoss || 0);
                    return (
                      <React.Fragment key={r.id}>
                        <tr
                          onClick={() => setExpandedRoundId(expanded ? null : r.id)}
                          className="hover:bg-white/[0.03] cursor-pointer"
                        >
                          <td className="p-2.5 text-white whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {expanded ? <ChevronUp size={13} className="text-amber-400" /> : <ChevronDown size={13} className="text-gray-400" />}
                              <span className="font-bold">{rCode}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopy(rCode, `arnd-${r.id}`);
                                }}
                                className="text-gray-400 hover:text-amber-300 cursor-pointer"
                                title="Copy Round ID"
                              >
                                {copiedKey === `arnd-${r.id}` ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                              </button>
                              <span className="text-[10px] text-gray-500">(#{r.roundNumber})</span>
                            </div>
                          </td>
                          <td className="p-2.5 text-right font-black text-amber-400">
                            {Number(r.crashMultiplier || 1).toFixed(2)}x
                          </td>
                          <td className="p-2.5 text-right text-gray-200">{r.totalBets || 0}</td>
                          <td className="p-2.5 text-right text-gray-200">₹{formatInr(r.totalWagered)}</td>
                          <td className="p-2.5 text-right text-amber-300">₹{formatInr(r.totalPayout)}</td>
                          <td className={`p-2.5 text-right font-bold ${housePl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {housePl >= 0 ? '+' : '-'}₹{formatInr(Math.abs(housePl))}
                          </td>
                          <td className="p-2.5 text-center font-sans">
                            <span className="px-2 py-0.5 rounded bg-white/10 text-gray-200 text-[10px] uppercase font-bold">
                              {r.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-right text-gray-400 text-[10px] whitespace-nowrap">
                            {r.startedAt ? new Date(r.startedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-black/35">
                            <td colSpan="8" className="p-3">
                              {(r.bets || []).length === 0 ? (
                                <div className="text-center text-gray-500 font-sans text-xs py-2">
                                  No real player bets in this round
                                </div>
                              ) : (
                                <div className="overflow-x-auto border border-white/10 rounded-lg">
                                  <table className="w-full text-left text-[11px]">
                                    <thead className="bg-black/50 text-gray-400 uppercase text-[9px]">
                                      <tr>
                                        <th className="p-2">Bet ID</th>
                                        <th className="p-2">Pilot</th>
                                        <th className="p-2 text-right">Bet Amount</th>
                                        <th className="p-2 text-right">Cashout</th>
                                        <th className="p-2 text-right">Player P/L</th>
                                        <th className="p-2 text-center">Status</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {r.bets.map((b) => {
                                        const bCode = resolveBetCode(b);
                                        const pl = computeProfitLoss(b);
                                        const isWin = b.status === 'cashed_out';
                                        return (
                                          <tr key={b.id}>
                                            <td className="p-2 text-amber-300">
                                              <div className="inline-flex items-center gap-1.5">
                                                <span>{bCode}</span>
                                                <button
                                                  type="button"
                                                  onClick={() => handleCopy(bCode, `rb-${b.id}`)}
                                                  className="text-gray-400 hover:text-amber-300 cursor-pointer"
                                                >
                                                  {copiedKey === `rb-${b.id}` ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                                                </button>
                                              </div>
                                            </td>
                                            <td className="p-2 font-sans font-semibold text-white">{b.username}</td>
                                            <td className="p-2 text-right text-gray-200">₹{formatInr(b.betAmount)}</td>
                                            <td className="p-2 text-right">
                                              {isWin ? (
                                                <span className="text-emerald-400">
                                                  {b.cashoutMultiplier ? `${Number(b.cashoutMultiplier).toFixed(2)}x · ` : ''}₹{formatInr(b.winAmount)}
                                                </span>
                                              ) : b.status === 'cancelled' ? (
                                                <span className="text-amber-300">Refund</span>
                                              ) : (
                                                <span className="text-gray-500">Crash</span>
                                              )}
                                            </td>
                                            <td className="p-2 text-right font-bold">
                                              {pl == null ? (
                                                <span className="text-gray-400">—</span>
                                              ) : (
                                                <span className={pl > 0 ? 'text-emerald-400' : pl < 0 ? 'text-rose-400' : 'text-gray-300'}>
                                                  {pl > 0 ? '+' : pl < 0 ? '-' : ''}₹{formatInr(Math.abs(pl))}
                                                </span>
                                              )}
                                            </td>
                                            <td className="p-2 text-center font-sans">{b.status}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
