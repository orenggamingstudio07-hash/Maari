const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/** Return YYYYMMDD in IST for a timestamp (falls back to today). */
export function formatYmdIst(isoDate) {
  try {
    const d = isoDate ? new Date(isoDate) : new Date();
    if (Number.isNaN(d.getTime())) return IST_FORMATTER.format(new Date()).replace(/-/g, '');
    return IST_FORMATTER.format(d).replace(/-/g, '');
  } catch {
    return IST_FORMATTER.format(new Date()).replace(/-/g, '');
  }
}

export function padSeq(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '0001';
  return String(Math.floor(n)).padStart(4, '0');
}

export function formatRoundCode(input, fallbackDate) {
  if (input && typeof input === 'object') {
    const raw = input.roundCode || input.round_code;
    if (typeof raw === 'string' && /^RND-\d{8}-\d+$/i.test(raw.trim())) {
      return raw.trim().toUpperCase();
    }
    const num = input.roundNumber ?? input.round_number ?? input.roundId ?? input.round_id ?? input.id;
    const dt = input.startedAt ?? input.started_at ?? input.crashedAt ?? input.crashed_at ?? input.createdAt ?? input.created_at ?? fallbackDate;
    return `RND-${formatYmdIst(dt)}-${padSeq(num)}`;
  }
  if (typeof input === 'string' && /^RND-\d{8}-\d+$/i.test(input.trim())) {
    return input.trim().toUpperCase();
  }
  return `RND-${formatYmdIst(fallbackDate)}-${padSeq(input)}`;
}

export function formatBetCode(input, fallbackDate) {
  if (input && typeof input === 'object') {
    const raw = input.betCode || input.bet_code;
    if (typeof raw === 'string' && /^BET-\d{8}-\d+$/i.test(raw.trim())) {
      return raw.trim().toUpperCase();
    }
    const id = input.betId ?? input.bet_id ?? input.id;
    const dt = input.createdAt ?? input.created_at ?? fallbackDate;
    return `BET-${formatYmdIst(dt)}-${padSeq(id)}`;
  }
  if (typeof input === 'string' && /^BET-\d{8}-\d+$/i.test(input.trim())) {
    return input.trim().toUpperCase();
  }
  return `BET-${formatYmdIst(fallbackDate)}-${padSeq(input)}`;
}

export function formatInr(n) {
  if (n == null || Number.isNaN(Number(n))) return '0.00';
  return Number(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function computeProfitLoss(bet) {
  const stake = Number(bet?.betAmount ?? bet?.bet_amount ?? 0);
  const payout = Number(bet?.winAmount ?? bet?.win_amount ?? 0);
  const status = String(bet?.status || '').toLowerCase();

  if (status === 'cashed_out' || payout > 0) {
    const net = Math.round((payout - stake) * 100) / 100;
    return {
      value: net,
      tone: net >= 0 ? 'win' : 'loss',
      label: `${net >= 0 ? '+' : '-'}₹${formatInr(Math.abs(net))}`
    };
  }
  if (status === 'cancelled' || status === 'refunded') {
    return { value: 0, tone: 'neutral', label: '₹0.00' };
  }
  if (status === 'active') {
    return { value: null, tone: 'pending', label: 'Live' };
  }
  const loss = Math.round(-stake * 100) / 100;
  return {
    value: loss,
    tone: 'loss',
    label: `-₹${formatInr(Math.abs(loss))}`
  };
}

export function normalizeBetRecord(b, fallbackRound = {}) {
  const createdAt = b?.createdAt ?? b?.created_at ?? null;
  const betId = b?.betId ?? b?.bet_id ?? b?.id ?? 0;
  const roundNumber =
    b?.roundNumber ??
    b?.round_number ??
    b?.roundId ??
    b?.round_id ??
    fallbackRound?.roundNumber ??
    1;
  const hasExplicitRound =
    (b?.roundNumber ?? b?.round_number ?? b?.roundId ?? b?.round_id) != null;
  const matchesFallbackRound =
    !hasExplicitRound ||
    (fallbackRound?.roundNumber != null &&
      Number(roundNumber) === Number(fallbackRound.roundNumber));
  const roundCode =
    b?.roundCode ||
    b?.round_code ||
    (matchesFallbackRound ? fallbackRound?.roundCode : null) ||
    formatRoundCode({ roundNumber, createdAt });
  const betCode = formatBetCode({ ...b, betId, createdAt });
  const betAmount = Number(b?.betAmount ?? b?.bet_amount ?? 0);
  const winAmount = Number(b?.winAmount ?? b?.win_amount ?? 0);
  const cashoutMultiplier = b?.cashoutMultiplier ?? b?.cashout_multiplier ?? null;
  const roundCrashMultiplier = b?.roundCrashMultiplier ?? b?.round_crash_multiplier ?? null;
  const status = b?.status || 'active';
  const profitInfo = computeProfitLoss({ betAmount, winAmount, status });

  return {
    id: betId,
    betId,
    betCode,
    roundId: b?.roundId ?? b?.round_id ?? roundNumber,
    roundNumber,
    roundCode,
    betAmount,
    cashoutMultiplier,
    winAmount,
    roundCrashMultiplier,
    status,
    createdAt,
    profitLoss: profitInfo.value,
    profitInfo
  };
}

export function normalizeRoundRecord(r) {
  const roundNumber = r?.roundNumber ?? r?.round_number ?? r?.id ?? 0;
  const startedAt = r?.startedAt ?? r?.started_at ?? r?.crashedAt ?? r?.crashed_at ?? null;
  return {
    id: r?.id ?? roundNumber,
    roundNumber,
    roundCode: formatRoundCode({ ...r, roundNumber, startedAt }),
    crashMultiplier: Number(r?.crashMultiplier ?? r?.crash_multiplier ?? 1.0),
    startedAt,
    crashedAt: r?.crashedAt ?? r?.crashed_at ?? null,
    serverSeed: r?.serverSeed ?? r?.server_seed ?? null,
    clientSeed: r?.clientSeed ?? r?.client_seed ?? null,
    seedHash: r?.seedHash ?? r?.seed_hash ?? r?.publicHash ?? r?.hash ?? null
  };
}

export async function copyToClipboard(text) {
  const value = String(text ?? '');
  if (!value) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const el = document.createElement('textarea');
    el.value = value;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
