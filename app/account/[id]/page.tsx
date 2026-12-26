'use client';

import { Suspense, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase, PAIRS, RR_OPTIONS } from '@/lib/supabase';
import { getDayFromDate, toLocalDateStr } from '@/lib/dates';
import DarkDateInput from '@/components/DarkDateInput';
import {
  ArrowLeft,
  PenSquare,
  Download,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Trash2,
  Pencil,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { addWeeks, format } from 'date-fns';

interface Account {
  id: string;
  user_id: string;
  account_name: string;
  account_size: number;
}

interface Trade {
  id: string;
  account_id: string;
  pair: string;
  trade_date: string;
  trade_day: string;
  side: 'Buy' | 'Sell';
  risk_amount: number;
  rr_ratio: string;
  result: 'TP' | 'SL' | 'CTC';
  pnl_amount: number;
  notes?: string;
  created_at: string;
}

interface DailyRow {
  date: string;
  day: string;
  count: number;
  tp: number;
  sl: number;
  ctc: number;
  risk: number;
  pnl: number;
}

function compareTradesDesc(a: Trade, b: Trade): number {
  if (b.trade_date !== a.trade_date) return b.trade_date.localeCompare(a.trade_date);
  if (b.created_at !== a.created_at) return b.created_at.localeCompare(a.created_at);
  return b.id.localeCompare(a.id);
}

function compareTradesAsc(a: Trade, b: Trade): number {
  if (a.trade_date !== b.trade_date) return a.trade_date.localeCompare(b.trade_date);
  if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at);
  return a.id.localeCompare(b.id);
}

function SinglePairAccountContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const accountId = params?.id;
  const isDailyView = searchParams?.get('view') === 'daily';
  const shouldOpenWrite = searchParams?.get('write') === '1';

/** Parse RR ratio → reward multiplier per unit risk. "-1:1" and "0:0" → 0. */
const getRrMultiplier = (rr: string): number => {
  const [riskStr, rewardStr] = rr.split(':');
  const risk = Number(riskStr);
  const reward = Number(rewardStr);
  if (!Number.isFinite(risk) || !Number.isFinite(reward)) return 0;
  if (risk <= 0) return 0;
  return reward / risk;
};

/** Auto TP value = risk × RR multiplier (e.g. risk 25.50, RR 1:8 → 204). */
const calcTpValue = (risk: string, rr: string): string => {
  const r = Number(risk);
  if (!risk.trim() || !Number.isFinite(r)) return '';
  const tp = Math.round(r * getRrMultiplier(rr) * 100) / 100;
  return String(tp);
};

/** Start (Saturday) of the week window containing `d`. Windows run Sat -> Fri. */
const getWindowStart = (d: Date): Date => {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
  return start;
};

/** Date range of the Sat–Fri week window `offset` weeks before the current window. */
const getWindowBounds = (offset: number) => {
  const base = addWeeks(getWindowStart(new Date()), -offset);
  const end = new Date(base);
  end.setDate(base.getDate() + 6);
  return {
    startStr: format(base, 'yyyy-MM-dd'),
    endStr: format(end, 'yyyy-MM-dd'),
    label: `${format(base, 'dd MMM')} - ${format(end, 'dd MMM yyyy')} (Sat-Fri)`,
  };
};

  const [userId, setUserId] = useState('');
  const [account, setAccount] = useState<Account | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [weekOffset, setWeekOffset] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Journal Modal (Create + Edit)
  const [journalOpen, setJournalOpen] = useState(false);
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [tradeDate, setTradeDate] = useState<string>('');
  const [side, setSide] = useState<'Buy' | 'Sell'>('Buy');
  const [riskAmount, setRiskAmount] = useState<string>('');
  const [rrRatio, setRrRatio] = useState<string>('1:2');
  const [result, setResult] = useState<'TP' | 'SL' | 'CTC'>('TP');
  const [pnlAmount, setPnlAmount] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // PDF Modal
  const [pdfOpen, setPdfOpen] = useState(false);
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }, []);

  /**
   * Prefill the export range when the dialog opens — `new Date()` must only run
   * inside an event handler, never during render (prerender rejects it).
   */
  const openPdfModal = useCallback(() => {
    const past = new Date();
    past.setDate(past.getDate() - 30);
    setFromDate((cur) => cur || toLocalDateStr(past));
    setToDate((cur) => cur || toLocalDateStr());
    setPdfOpen(true);
  }, []);

  const openCreateModal = useCallback(() => {
    setEditingTradeId(null);
    setTradeDate(toLocalDateStr());
    setSide('Buy');
    setRiskAmount('');
    setRrRatio('1:2');
    setResult('TP');
    setPnlAmount('');
    setNotes('');
    setJournalOpen(true);
  }, []);

  const openEditModal = useCallback((trade: Trade) => {
    setEditingTradeId(trade.id);
    setTradeDate(trade.trade_date);
    setSide(trade.side);
    setRiskAmount(String(trade.risk_amount));
    setRrRatio(trade.rr_ratio);
    setResult(trade.result);
    setPnlAmount(String(Math.abs(Number(trade.pnl_amount || 0))));
    setNotes(trade.notes || '');
    setJournalOpen(true);
  }, []);

  const closeJournalModal = useCallback(() => {
    setJournalOpen(false);
    setEditingTradeId(null);
  }, []);

  const fetchAccountRows = useCallback(
    async (id: string, silent = false): Promise<boolean> => {
      if (!silent) setLoading(true);
      const [accRes, tradeRes] = await Promise.all([
        supabase
          .from('trading_accounts')
          .select('id,user_id,account_name,account_size')
          .eq('id', id)
          .maybeSingle(),
        supabase
          .from('trades')
          .select('id,account_id,pair,trade_date,trade_day,side,risk_amount,rr_ratio,result,pnl_amount,notes,created_at')
          .eq('account_id', id),
      ]);

      if (accRes.error) {
        console.error('Account load failed:', accRes.error);
        alert(`Failed to load account: ${accRes.error.message}`);
        router.replace('/');
        return false;
      }

      if (!accRes.data) {
        router.replace('/');
        return false;
      }

      if (tradeRes.error) {
        console.error('Trades load failed:', tradeRes.error);
        alert(`Failed to load trades: ${tradeRes.error.message}`);
      }

      setAccount(accRes.data as Account);
      setTrades(((tradeRes.data as Trade[]) || []).sort(compareTradesDesc));
      if (!silent) setLoading(false);
      return true;
    },
    [router]
  );

  useEffect(() => {
    if (!accountId) return;
    let active = true;

    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;

      if (!session?.user) {
        router.replace('/login');
        return;
      }

      setUserId(session.user.id);
      const loaded = await fetchAccountRows(accountId, false);
      if (!active || !loaded) return;
      if (shouldOpenWrite) openCreateModal();
    };

    init();
    return () => {
      active = false;
    };
  }, [accountId, router, fetchAccountRows, shouldOpenWrite, openCreateModal]);

  const pairObj = useMemo(() => {
    if (!account) return PAIRS[0];
    return PAIRS.find((p) => p.key === account.account_name) || PAIRS[0];
  }, [account]);

  const dailyRows = useMemo<DailyRow[]>(() => {
    const grouped = trades.reduce<Record<string, DailyRow>>((acc, t) => {
      if (!acc[t.trade_date]) {
        acc[t.trade_date] = {
          date: t.trade_date,
          day: t.trade_day,
          count: 0,
          tp: 0,
          sl: 0,
          ctc: 0,
          risk: 0,
          pnl: 0,
        };
      }
      acc[t.trade_date].count += 1;
      if (t.result === 'TP') acc[t.trade_date].tp += 1;
      if (t.result === 'SL') acc[t.trade_date].sl += 1;
      if (t.result === 'CTC') acc[t.trade_date].ctc += 1;
      acc[t.trade_date].risk += Number(t.risk_amount || 0);
      acc[t.trade_date].pnl += Number(t.pnl_amount || 0);
      return acc;
    }, {});

    return Object.values(grouped).sort((a, b) => b.date.localeCompare(a.date));
  }, [trades]);

  const handleSaveTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !userId) return;
    setSaving(true);

    try {
      const parsedRisk = parseFloat(riskAmount);
      let parsedPnl = parseFloat(pnlAmount);

      if (Number.isNaN(parsedRisk) || Number.isNaN(parsedPnl)) {
        throw new Error('Please enter valid decimal numbers for Risk and PnL.');
      }

      if (result === 'SL' && parsedPnl > 0) parsedPnl = -parsedPnl;
      if (result === 'TP' && parsedPnl < 0) parsedPnl = Math.abs(parsedPnl);
      if (result === 'CTC') parsedPnl = 0;

      const effectiveDate = tradeDate || toLocalDateStr();
      const baseFields = {
        trade_date: effectiveDate,
        trade_day: getDayFromDate(effectiveDate),
        side,
        risk_amount: parsedRisk,
        rr_ratio: rrRatio,
        result,
        pnl_amount: parsedPnl,
        notes: notes.trim() || null,
      };

      if (editingTradeId) {
        const { data, error } = await supabase
          .from('trades')
          .update(baseFields)
          .eq('id', editingTradeId)
          .select('id,account_id,pair,trade_date,trade_day,side,risk_amount,rr_ratio,result,pnl_amount,notes,created_at')
          .single();

        if (error) throw error;

        if (data) {
          setTrades((prev) =>
            prev.map((t) => (t.id === editingTradeId ? (data as Trade) : t)).sort(compareTradesDesc)
          );
        }

        closeJournalModal();
        showToast('Entry updated successfully');
        fetchAccountRows(account.id, true);
      } else {
        const payload = {
          user_id: userId,
          account_id: account.id,
          pair: pairObj.key,
          ...baseFields,
        };

        const { data, error } = await supabase
          .from('trades')
          .insert(payload)
          .select('id,account_id,pair,trade_date,trade_day,side,risk_amount,rr_ratio,result,pnl_amount,notes,created_at')
          .single();

        if (error) throw error;

        if (data) {
          setTrades((prev) => [data as Trade, ...prev].sort(compareTradesDesc));
        }

        closeJournalModal();
        setRiskAmount('');
        setPnlAmount('');
        setNotes('');
        setWeekOffset(0);
        showToast('Your entry saved successfully');
        fetchAccountRows(account.id, true);
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to save trade');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTrade = async (tradeId: string) => {
    if (!confirm('Delete this trade entry?')) return;
    const prevTrades = trades;
    setTrades((cur) => cur.filter((t) => t.id !== tradeId));
    const { error } = await supabase.from('trades').delete().eq('id', tradeId);
    if (error) {
      setTrades(prevTrades);
      alert(error.message);
      return;
    }
    showToast('Trade deleted');
  };

  const stats = useMemo(() => {
    const mainBalance = Number(account?.account_size || 5000);
    const netPnl = trades.reduce((acc, t) => acc + Number(t.pnl_amount || 0), 0);
    const totalRisk = trades.reduce((acc, t) => acc + Number(t.risk_amount || 0), 0);
    const wins = trades.filter((t) => t.result === 'TP').length;
    const losses = trades.filter((t) => t.result === 'SL').length;
    const ctc = trades.filter((t) => t.result === 'CTC').length;
    const total = trades.length;
    const equity = mainBalance + netPnl;
    const pnlPct = mainBalance > 0 ? (netPnl / mainBalance) * 100 : 0;
    const riskPct = mainBalance > 0 ? (totalRisk / mainBalance) * 100 : 0;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const slRate = total > 0 ? (losses / total) * 100 : 0;
    const ctcRate = total > 0 ? (ctc / total) * 100 : 0;
    return {
      mainBalance,
      count: total,
      netPnl,
      totalRisk,
      wins,
      losses,
      ctc,
      equity,
      pnlPct,
      riskPct,
      winRate,
      slRate,
      ctcRate,
    };
  }, [account?.account_size, trades]);

  // Prev/Next only span the range where data exists — no extra empty weeks.
  const maxWeekOffset = useMemo(() => {
    if (trades.length === 0) return 0;
    let earliest = trades[0].trade_date;
    for (const t of trades) {
      if (t.trade_date < earliest) earliest = t.trade_date;
    }
    const earliestStart = getWindowStart(new Date(`${earliest}T00:00:00`));
    const diffMs = getWindowStart(new Date()).getTime() - earliestStart.getTime();
    return Math.max(0, Math.round(diffMs / (7 * 24 * 60 * 60 * 1000)));
  }, [trades]);

  // Clamp stale offsets automatically when the data range shifts (done during
  // render so the view never shows a week beyond the data).
  const effectiveWeekOffset = Math.min(weekOffset, maxWeekOffset);

  // Computed fresh each render: as soon as Friday closes the window (and the
  // view) rolls entirely into the next week's record.
  const currentWeekBounds = getWindowBounds(effectiveWeekOffset);

  const weeklyTrades = useMemo(() => {
    return trades
      .filter((t) => t.trade_date >= currentWeekBounds.startStr && t.trade_date <= currentWeekBounds.endStr)
      .sort(compareTradesDesc);
  }, [trades, currentWeekBounds]);

  const handleExportPDF = () => {
    if (!account) return;
    const effectiveFrom = fromDate || '1970-01-01';
    const effectiveTo = toDate || toLocalDateStr();

    const filtered = trades
      .filter((t) => t.trade_date >= effectiveFrom && t.trade_date <= effectiveTo)
      .sort(compareTradesAsc);

    const mainBalance = Number(account.account_size || 0);
    const total = filtered.length;
    const netPnl = filtered.reduce((acc, t) => acc + Number(t.pnl_amount || 0), 0);
    const totalRisk = filtered.reduce((acc, t) => acc + Number(t.risk_amount || 0), 0);
    const wins = filtered.filter((t) => t.result === 'TP').length;
    const losses = filtered.filter((t) => t.result === 'SL').length;
    const ctc = filtered.filter((t) => t.result === 'CTC').length;
    const equity = mainBalance + netPnl;
    const pnlPct = mainBalance > 0 ? (netPnl / mainBalance) * 100 : 0;
    const riskPct = mainBalance > 0 ? (totalRisk / mainBalance) * 100 : 0;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const slRate = total > 0 ? (losses / total) * 100 : 0;
    const ctcRate = total > 0 ? (ctc / total) * 100 : 0;

    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(16);
    doc.text(`journal-pro | ${pairObj.label} (Main Balance: $${mainBalance.toLocaleString()})`, 14, 16);
    doc.setFontSize(10);
    doc.text(`Range: ${effectiveFrom} to ${effectiveTo} (Ascending · % based on $${mainBalance.toLocaleString()} balance)`, 14, 23);

    autoTable(doc, {
      startY: 28,
      head: [
        [
          'Main Balance',
          'Equity',
          'Net PnL',
          'PnL % (Bal)',
          'Risk $',
          'Risk % (Bal)',
          'TP / SL / CTC',
          'Win Rate',
          'SL Rate',
          'CTC Rate',
        ],
      ],
      body: [[
        `$${mainBalance.toLocaleString()}`,
        `$${equity.toFixed(2)}`,
        `${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(2)}`,
        `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%`,
        `$${totalRisk.toFixed(2)}`,
        `${riskPct.toFixed(2)}%`,
        `${wins} / ${losses} / ${ctc}`,
        `${winRate.toFixed(1)}%`,
        `${slRate.toFixed(1)}%`,
        `${ctcRate.toFixed(1)}%`,
      ]],
    });

    const afterSummary =
      (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 52;
    autoTable(doc, {
      startY: afterSummary + 8,
      head: [['#', 'Date', 'Day', 'Side', 'Risk $', 'Risk %', 'RR', 'Result', 'PnL $', 'PnL %', 'Notes']],
      body: filtered.map((t, idx) => {
        const tRisk = Number(t.risk_amount || 0);
        const tPnl = Number(t.pnl_amount || 0);
        const tRiskPct = mainBalance > 0 ? (tRisk / mainBalance) * 100 : 0;
        const tPnlPct = mainBalance > 0 ? (tPnl / mainBalance) * 100 : 0;
        return [
          idx + 1,
          t.trade_date,
          t.trade_day.slice(0, 3),
          t.side,
          tRisk.toFixed(2),
          `${tRiskPct.toFixed(2)}%`,
          t.rr_ratio,
          t.result,
          `${tPnl >= 0 ? '+' : ''}${tPnl.toFixed(2)}`,
          `${tPnlPct >= 0 ? '+' : ''}${tPnlPct.toFixed(2)}%`,
          t.notes || '-',
        ];
      }),
    });

    doc.save(`journal-pro-${pairObj.key}-${effectiveFrom}-to-${effectiveTo}-asc.pdf`);
    setPdfOpen(false);
    showToast('Ascending PDF exported successfully');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
        Loading {pairObj.label} journal...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      {toast && (
        <div className="fixed top-4 right-4 z-[70] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/90 px-4 py-3 text-xs font-semibold text-emerald-300 shadow-2xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#111114] px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link
            href="/"
            prefetch
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-emerald-500/50 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Dashboard</span>
          </Link>

          <div className="truncate">
            <h1 className="text-sm sm:text-base font-bold truncate">
              {pairObj.label}{' '}
              <span className="text-emerald-400 font-semibold">
                (${stats.mainBalance.toLocaleString()} USD)
              </span>
            </h1>
            <p className="text-[10px] sm:text-[11px] text-zinc-400 truncate">
              Equity: <strong className="text-white">${stats.equity.toFixed(2)}</strong> · Bal PnL:{' '}
              <span className={stats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {stats.netPnl >= 0 ? '+' : ''}
                {stats.pnlPct.toFixed(2)}%
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            href={isDailyView ? `/account/${accountId}` : `/account/${accountId}?view=daily`}
            prefetch
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 sm:px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            {isDailyView ? 'Weekly' : 'Daily'}
          </Link>
          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400"
          >
            <PenSquare className="w-3.5 h-3.5" />
            Write
          </button>
          <button
            onClick={openPdfModal}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 sm:px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PDF</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto p-3.5 sm:p-6 space-y-4 sm:space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5 sm:p-4">
            <p className="text-[11px] text-zinc-400">Live Equity</p>
            <p className="text-base sm:text-lg font-bold text-white truncate">${stats.equity.toFixed(2)}</p>
            <p className="text-[10px] text-zinc-500 mt-0.5">Bal: ${stats.mainBalance.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5 sm:p-4">
            <p className="text-[11px] text-zinc-400">Net PnL (% of Bal)</p>
            <p className={`text-sm sm:text-lg font-bold truncate ${stats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {stats.netPnl >= 0 ? '+' : ''}${stats.netPnl.toFixed(2)} ({stats.pnlPct.toFixed(2)}%)
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5 sm:p-4">
            <p className="text-[11px] text-zinc-400">Total Risk (% of Bal)</p>
            <p className="text-sm sm:text-lg font-bold text-amber-400 truncate">
              ${stats.totalRisk.toFixed(2)} ({stats.riskPct.toFixed(2)}%)
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5 sm:p-4">
            <p className="text-[11px] text-zinc-400">Rates (Win / SL / CTC)</p>
            <p className="text-xs sm:text-sm font-bold">
              <span className="text-emerald-400">W {stats.winRate.toFixed(1)}%</span> ·{' '}
              <span className="text-red-400">SL {stats.slRate.toFixed(1)}%</span> ·{' '}
              <span className="text-zinc-300">CTC {stats.ctcRate.toFixed(1)}%</span>
            </p>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              {stats.wins} TP / {stats.losses} SL / {stats.ctc} CTC
            </p>
          </div>
        </div>

        {trades.length > 0 && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                LATEST ENTRY
              </span>
              <span className="font-semibold text-white">{trades[0].trade_date}</span>
              <span className="text-zinc-400">{trades[0].trade_day.slice(0, 3)}</span>
              <span className="text-zinc-300">{trades[0].side}</span>
              <span className="font-semibold">{trades[0].result}</span>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={`font-bold ${
                  Number(trades[0].pnl_amount) >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {Number(trades[0].pnl_amount) >= 0 ? '+' : ''}${Number(trades[0].pnl_amount).toFixed(2)} (
                {stats.mainBalance > 0
                  ? `${Number(trades[0].pnl_amount) >= 0 ? '+' : ''}${((Number(trades[0].pnl_amount) / stats.mainBalance) * 100).toFixed(2)}%`
                  : '0.00%'}
                )
              </span>
              <button
                onClick={() => openEditModal(trades[0])}
                className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <Pencil className="w-3 h-3" />
                Edit
              </button>
            </div>
          </div>
        )}

        {isDailyView ? (
          <section className="rounded-2xl border border-zinc-800 bg-[#111114] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">Daily Entry Data ({pairObj.label})</h2>
                <p className="text-xs text-zinc-400">Latest date on top · % based on ${stats.mainBalance.toLocaleString()} balance</p>
              </div>
              <button
                onClick={openCreateModal}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400"
              >
                <PenSquare className="w-3.5 h-3.5" />
                Write Entry
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-zinc-800">
              <table className="w-full text-left text-xs min-w-[540px]">
                <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Day</th>
                    <th className="py-2.5 px-3">Trades</th>
                    <th className="py-2.5 px-3">TP / SL / CTC</th>
                    <th className="py-2.5 px-3">Risk $ (%)</th>
                    <th className="py-2.5 px-3">Daily PnL $ (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-700">
                  {dailyRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-zinc-500">
                        No daily entries logged for {pairObj.label} yet.
                      </td>
                    </tr>
                  ) : (
                    dailyRows.map((row) => {
                      const rPct = stats.mainBalance > 0 ? (row.risk / stats.mainBalance) * 100 : 0;
                      const pPct = stats.mainBalance > 0 ? (row.pnl / stats.mainBalance) * 100 : 0;
                      return (
                        <tr key={row.date} className="hover:bg-zinc-900/40">
                          <td className="py-2.5 px-3 font-medium">{row.date}</td>
                          <td className="py-2.5 px-3 text-zinc-400">{row.day.slice(0, 3)}</td>
                          <td className="py-2.5 px-3">{row.count}</td>
                          <td className="py-2.5 px-3">
                            <span className="text-emerald-400">{row.tp}</span> /{' '}
                            <span className="text-red-400">{row.sl}</span> /{' '}
                            <span className="text-zinc-300">{row.ctc}</span>
                          </td>
                          <td className="py-2.5 px-3">${row.risk.toFixed(2)} ({rPct.toFixed(2)}%)</td>
                          <td className={`py-2.5 px-3 font-bold ${row.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                            {row.pnl >= 0 ? '+' : ''}${row.pnl.toFixed(2)} ({pPct >= 0 ? '+' : ''}{pPct.toFixed(2)}%)
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#111114] px-3 sm:px-4 py-2.5 text-xs">
              <button
                disabled={effectiveWeekOffset === 0}
                onClick={() => setWeekOffset(Math.max(0, effectiveWeekOffset - 1))}
                className="flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                Prev
              </button>
              <span className="font-semibold text-emerald-400 text-center truncate">{currentWeekBounds.label}</span>
              <button
                disabled={effectiveWeekOffset >= maxWeekOffset}
                onClick={() => setWeekOffset(Math.min(maxWeekOffset, effectiveWeekOffset + 1))}
                className="flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 shrink-0"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                  <tr>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Day</th>
                    <th className="py-3 px-3">Side</th>
                    <th className="py-3 px-3">Risk $</th>
                    <th className="py-3 px-3">Risk %</th>
                    <th className="py-3 px-3">RR</th>
                    <th className="py-3 px-3">Result</th>
                    <th className="py-3 px-3">PnL $</th>
                    <th className="py-3 px-3">PnL %</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyTrades.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-zinc-500">
                        No trades logged for {pairObj.label} in this week.
                      </td>
                    </tr>
                  ) : (
                    weeklyTrades.map((t, i) => {
                      const tRisk = Number(t.risk_amount || 0);
                      const tPnl = Number(t.pnl_amount || 0);
                      const tRiskPct = stats.mainBalance > 0 ? (tRisk / stats.mainBalance) * 100 : 0;
                      const tPnlPct = stats.mainBalance > 0 ? (tPnl / stats.mainBalance) * 100 : 0;
                      // Light line whenever a new day starts (Day 1 vs Day 2 etc.)
                      const newDay = i > 0 && t.trade_date !== weeklyTrades[i - 1].trade_date;
                      const rowBorder =
                        i === 0 ? '' : newDay ? 'border-t border-zinc-700' : 'border-t border-zinc-800/70';
                      return (
                        <tr key={t.id} className={`hover:bg-zinc-900/40 ${rowBorder}`}>
                          <td className="py-2.5 px-3 font-medium">{t.trade_date}</td>
                          <td className="py-2.5 px-3 text-zinc-400">{t.trade_day.slice(0, 3)}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                t.side.toLowerCase() === 'buy'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-rose-500/15 text-rose-400'
                              }`}
                            >
                              {t.side}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">${tRisk.toFixed(2)}</td>
                          <td className="py-2.5 px-3 text-amber-400">{tRiskPct.toFixed(2)}%</td>
                          <td className="py-2.5 px-3 text-zinc-300">{t.rr_ratio}</td>
                          <td className="py-2.5 px-3 font-semibold">{t.result}</td>
                          <td
                            className={`py-2.5 px-3 font-bold ${
                              tPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {tPnl >= 0 ? '+' : ''}${tPnl.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-semibold ${
                              tPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {tPnl >= 0 ? '+' : ''}{tPnlPct.toFixed(2)}%
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => openEditModal(t)}
                              className="text-zinc-400 hover:text-emerald-400 p-1 mr-1"
                              title="Edit Entry"
                            >
                              <Pencil className="w-3.5 h-3.5 inline" />
                            </button>
                            <button
                              onClick={() => handleDeleteTrade(t.id)}
                              className="text-zinc-500 hover:text-red-400 p-1"
                              title="Delete Entry"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>

      {journalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 sm:p-6 shadow-2xl my-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold">
                  {editingTradeId ? 'Edit Journal Entry' : 'Write a Journal'}
                </h3>
                <p className="text-xs text-emerald-400 font-semibold">
                  Pair: {pairObj.label} · Bal: ${stats.mainBalance.toLocaleString()}
                </p>
              </div>
              <button onClick={closeJournalModal} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTrade} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Trade Date</label>
                  <DarkDateInput required value={tradeDate} onChange={setTradeDate} />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Day (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={getDayFromDate(tradeDate || toLocalDateStr())}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-emerald-400 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Side</label>
                  <select
                    value={side}
                    onChange={(e) => setSide(e.target.value as 'Buy' | 'Sell')}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white [color-scheme:dark]"
                  >
                    <option value="Buy">Buy</option>
                    <option value="Sell">Sell</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Risk Amount (USD)</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={riskAmount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setRiskAmount(v);
                      setPnlAmount(calcTpValue(v, rrRatio));
                    }}
                    placeholder="e.g. 25.50"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">RR Ratio</label>
                  <select
                    value={rrRatio}
                    onChange={(e) => {
                      const v = e.target.value;
                      setRrRatio(v);
                      setPnlAmount(calcTpValue(riskAmount, v));
                      // -1:1 = guaranteed loss -> SL, 0:0 = no trade -> CTC
                      if (v === '-1:1') setResult('SL');
                      else if (v === '0:0') setResult('CTC');
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-white [color-scheme:dark]"
                  >
                    {RR_OPTIONS.map((rr) => (
                      <option key={rr} value={rr}>
                        {rr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Outcome</label>
                  <select
                    value={result}
                    onChange={(e) => setResult(e.target.value as 'TP' | 'SL' | 'CTC')}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-white [color-scheme:dark]"
                  >
                    <option value="TP">TP</option>
                    <option value="SL">SL</option>
                    <option value="CTC">CTC</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">TP Value ($)</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={pnlAmount}
                    onChange={(e) => setPnlAmount(e.target.value)}
                    placeholder="e.g. 50.25"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Setup details..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-xs font-semibold text-black disabled:opacity-50"
              >
                {saving
                  ? editingTradeId
                    ? 'Updating...'
                    : 'Saving...'
                  : editingTradeId
                    ? 'Update Journal Entry'
                    : 'Save Journal Entry'}
              </button>
            </form>
          </div>
        </div>
      )}

      {pdfOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Export {pairObj.label} PDF</h3>
              <button onClick={() => setPdfOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-zinc-400 mb-1">From Date</label>
                  <DarkDateInput value={fromDate} onChange={setFromDate} className="px-2.5 py-2" />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">To Date</label>
                  <DarkDateInput value={toDate} onChange={setToDate} className="px-2.5 py-2" />
                </div>
              </div>
              <button
                onClick={handleExportPDF}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 font-semibold text-black"
              >
                Download Ascending PDF
              </button>
            </div>
          </div>
        </div>
      )}

      <footer className="py-4 text-center text-xs font-medium tracking-wide text-zinc-200 border-t border-zinc-900">
        Created by Mahesh Dhakad
      </footer>
    </div>
  );
}

export default function SinglePairAccountPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
          Loading account journal...
        </div>
      }
    >
      <SinglePairAccountContent />
    </Suspense>
  );
}
