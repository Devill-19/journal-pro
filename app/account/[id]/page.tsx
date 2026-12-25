'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase, PAIRS, RR_OPTIONS } from '@/lib/supabase';
import {
  Menu,
  X,
  ArrowLeft,
  PenSquare,
  Download,
  BarChart3,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Shield,
  LogOut,
  Trash2,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { startOfWeek, endOfWeek, addWeeks, format, parseISO } from 'date-fns';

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

type ActiveTab = 'dashboard' | 'combined' | string; // string = pair key

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getDayFromDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 'Monday';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return DAYS[dt.getUTCDay()] || 'Monday';
}

export default function AccountJournalPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const accountId = params?.id;

  const [userEmail, setUserEmail] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);

  // Navigation & Mobile Drawer
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  // Weekly Pagination (0 = current/latest week, 1 = 1 week older, etc.)
  const [weekOffset, setWeekOffset] = useState(0);

  // Toast Popup
  const [toast, setToast] = useState<string | null>(null);

  // Write Journal Modal
  const [journalOpen, setJournalOpen] = useState(false);
  const [selectedPair, setSelectedPair] = useState<string>('UK100_5M');
  const [tradeDate, setTradeDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [side, setSide] = useState<'Buy' | 'Sell'>('Buy');
  const [riskAmount, setRiskAmount] = useState<string>('25');
  const [rrRatio, setRrRatio] = useState<string>('1:2');
  const [result, setResult] = useState<'TP' | 'SL' | 'CTC'>('TP');
  const [pnlAmount, setPnlAmount] = useState<string>('50');
  const [notes, setNotes] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // PDF Date Range Modal
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfScope, setPdfScope] = useState<'combined' | string>('combined');
  const [fromDate, setFromDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const loadAccountData = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      router.push('/login');
      return;
    }
    setUserEmail(session.user.email || '');

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', session.user.id)
      .single();
    if (profile?.role === 'admin') setIsAdmin(true);

    const { data: accData, error: accErr } = await supabase
      .from('trading_accounts')
      .select('*')
      .eq('id', accountId)
      .single();

    if (accErr || !accData) {
      router.push('/');
      return;
    }
    setAccount(accData);

    const { data: tradeData } = await supabase
      .from('trades')
      .select('*')
      .eq('account_id', accountId)
      .order('trade_date', { ascending: false })
      .order('created_at', { ascending: false });

    setTrades((tradeData as Trade[]) || []);
    setLoading(false);
  }, [accountId, router]);

  useEffect(() => {
    loadAccountData();
  }, [loadAccountData]);

  const openJournalModal = (pairKey: string) => {
    setSelectedPair(pairKey);
    const today = new Date().toISOString().slice(0, 10);
    setTradeDate(today);
    setSide('Buy');
    setRiskAmount('');
    setRrRatio('1:2');
    setResult('TP');
    setPnlAmount('');
    setNotes('');
    setJournalOpen(true);
  };

  const handleSaveTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    setSaving(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const parsedRisk = parseFloat(riskAmount);
      let parsedPnl = parseFloat(pnlAmount);

      if (Number.isNaN(parsedRisk) || Number.isNaN(parsedPnl)) {
        throw new Error('Please enter valid decimal numbers for Risk and PnL.');
      }

      // Normalize sign if user entered positive SL or negative TP
      if (result === 'SL' && parsedPnl > 0) parsedPnl = -parsedPnl;
      if (result === 'TP' && parsedPnl < 0) parsedPnl = Math.abs(parsedPnl);
      if (result === 'CTC') parsedPnl = 0;

      const computedDay = getDayFromDate(tradeDate);

      const { error } = await supabase.from('trades').insert({
        user_id: session.user.id,
        account_id: account.id,
        pair: selectedPair,
        trade_date: tradeDate,
        trade_day: computedDay,
        side,
        risk_amount: parsedRisk,
        rr_ratio: rrRatio,
        result,
        pnl_amount: parsedPnl,
        notes: notes.trim() || null,
      });

      if (error) throw error;

      setJournalOpen(false);
      showToast('Your entry saved successfully');
      await loadAccountData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to save trade');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTrade = async (tradeId: string) => {
    if (!confirm('Delete this trade entry?')) return;
    await supabase.from('trades').delete().eq('id', tradeId);
    showToast('Trade deleted');
    await loadAccountData();
  };

  // Stats Calculations
  const calcStats = useCallback(
    (list: Trade[]) => {
      const size = account?.account_size || 5000;
      const netPnl = list.reduce((acc, t) => acc + Number(t.pnl_amount || 0), 0);
      const totalRisk = list.reduce((acc, t) => acc + Number(t.risk_amount || 0), 0);
      const wins = list.filter((t) => t.result === 'TP').length;
      const losses = list.filter((t) => t.result === 'SL').length;
      const ctc = list.filter((t) => t.result === 'CTC').length;
      const equity = size + netPnl;
      const pnlPct = size > 0 ? (netPnl / size) * 100 : 0;
      const riskPct = size > 0 ? (totalRisk / size) * 100 : 0;
      const winRate = wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0;

      return { count: list.length, netPnl, totalRisk, wins, losses, ctc, equity, pnlPct, riskPct, winRate };
    },
    [account?.account_size]
  );

  const combinedStats = useMemo(() => calcStats(trades), [calcStats, trades]);

  // Weekly range (Monday to Friday)
  const currentWeekBounds = useMemo(() => {
    const base = addWeeks(new Date(), -weekOffset);
    const mon = startOfWeek(base, { weekStartsOn: 1 });
    const fri = endOfWeek(base, { weekStartsOn: 1 });
    fri.setDate(mon.getDate() + 4);
    return {
      startStr: format(mon, 'yyyy-MM-dd'),
      endStr: format(fri, 'yyyy-MM-dd'),
      label: `${format(mon, 'dd MMM')} - ${format(fri, 'dd MMM yyyy')} (Mon-Fri)`,
    };
  }, [weekOffset]);

  const activePairObj = PAIRS.find((p) => p.key === activeTab);

  // Pair trades in Descending order for UI, filtered by Mon-Fri week
  const weeklyPairTrades = useMemo(() => {
    if (!activePairObj) return [];
    return trades
      .filter(
        (t) =>
          t.pair === activePairObj.key &&
          t.trade_date >= currentWeekBounds.startStr &&
          t.trade_date <= currentWeekBounds.endStr
      )
      .sort((a, b) => {
        if (b.trade_date !== a.trade_date) return b.trade_date.localeCompare(a.trade_date);
        return b.created_at.localeCompare(a.created_at);
      });
  }, [activePairObj, trades, currentWeekBounds]);

  // PDF Export (Summary Top + Ascending Table Below)
  const handleExportPDF = () => {
    if (!account) return;
    const filtered = trades
      .filter((t) => {
        const inDate = t.trade_date >= fromDate && t.trade_date <= toDate;
        const inScope = pdfScope === 'combined' ? true : t.pair === pdfScope;
        return inDate && inScope;
      })
      .sort((a, b) => {
        if (a.trade_date !== b.trade_date) return a.trade_date.localeCompare(b.trade_date);
        return a.created_at.localeCompare(b.created_at);
      });

    const stats = calcStats(filtered);
    const doc = new jsPDF();
    const scopeLabel =
      pdfScope === 'combined'
        ? 'Combined (All 7 Pairs)'
        : PAIRS.find((p) => p.key === pdfScope)?.label || pdfScope;

    doc.setFontSize(16);
    doc.text(`journal-pro | ${account.account_name}`, 14, 16);
    doc.setFontSize(10);
    doc.text(`Scope: ${scopeLabel} | Range: ${fromDate} to ${toDate}`, 14, 23);

    // Summary Section
    autoTable(doc, {
      startY: 28,
      head: [['Initial Size', 'Equity', 'Net PnL', 'Return %', 'Total Risk', 'Win / Loss / CTC', 'Win Rate']],
      body: [[
        `$${account.account_size.toLocaleString()}`,
        `$${stats.equity.toFixed(2)}`,
        `${stats.netPnl >= 0 ? '+' : ''}$${stats.netPnl.toFixed(2)}`,
        `${stats.pnlPct >= 0 ? '+' : ''}${stats.pnlPct.toFixed(2)}%`,
        `$${stats.totalRisk.toFixed(2)}`,
        `${stats.wins}W / ${stats.losses}L / ${stats.ctc}C`,
        `${stats.winRate.toFixed(1)}%`,
      ]],
    });

    // Trades Table (Ascending Order)
    const afterSummary = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 50;
    autoTable(doc, {
      startY: afterSummary + 8,
      head: [['#', 'Date', 'Day', 'Pair', 'Side', 'Risk $', 'RR', 'Result', 'PnL $']],
      body: filtered.map((t, idx) => [
        idx + 1,
        t.trade_date,
        t.trade_day.slice(0, 3),
        t.pair,
        t.side,
        Number(t.risk_amount).toFixed(2),
        t.rr_ratio,
        t.result,
        `${Number(t.pnl_amount) >= 0 ? '+' : ''}${Number(t.pnl_amount).toFixed(2)}`,
      ]),
    });

    doc.save(`journal-pro-${account.account_name.replace(/\s+/g, '-')}-${pdfScope}.pdf`);
    setPdfOpen(false);
    showToast('PDF exported successfully');
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/login');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
        Loading account workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      {/* Toast Popup */}
      {toast && (
        <div className="fixed top-4 right-4 z-[70] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/90 px-4 py-3 text-xs font-semibold text-emerald-300 shadow-2xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      {/* Top Header with Mobile Menu Button */}
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#111114] px-3 sm:px-5 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setMenuOpen(true)}
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-200 hover:border-emerald-500/50"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <Link href="/" className="text-zinc-400 hover:text-white p-1" title="All Accounts">
            <ArrowLeft className="w-4 h-4" />
          </Link>

          <div className="truncate">
            <h1 className="text-sm sm:text-base font-bold truncate">
              {account?.account_name}{' '}
              <span className="text-emerald-400 font-semibold">
                (${account?.account_size.toLocaleString()} USD)
              </span>
            </h1>
            <p className="text-[11px] text-zinc-400 truncate">
              Equity: <strong className="text-white">${combinedStats.equity.toFixed(2)}</strong> ·{' '}
              <span className={combinedStats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {combinedStats.netPnl >= 0 ? '+' : ''}
                {combinedStats.pnlPct.toFixed(2)}%
              </span>
            </p>
          </div>
        </div>

        <button
          onClick={() => {
            setPdfScope(activePairObj ? activePairObj.key : 'combined');
            setPdfOpen(true);
          }}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400 shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          PDF
        </button>
      </header>

      {/* Slide-out Mobile/Desktop Menu Drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMenuOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#111114] border-r border-zinc-800 h-full flex flex-col justify-between p-4 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-800">
                <div>
                  <p className="text-sm font-bold text-white">journal-pro Menu</p>
                  <p className="text-[11px] text-zinc-400 truncate">{userEmail}</p>
                </div>
                <button onClick={() => setMenuOpen(false)} className="text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="space-y-1 text-xs">
                <button
                  onClick={() => {
                    setActiveTab('dashboard');
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left font-medium ${
                    activeTab === 'dashboard'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                  Dashboard (All 7 Pairs)
                </button>

                <p className="pt-3 pb-1 px-3 text-[10px] uppercase tracking-wider text-zinc-500">
                  Separate Pair Data
                </p>

                {PAIRS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => {
                      setActiveTab(p.key);
                      setWeekOffset(0);
                      setMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-left ${
                      activeTab === p.key
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold'
                        : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <span>{p.menuLabel}</span>
                  </button>
                ))}

                <p className="pt-3 pb-1 px-3 text-[10px] uppercase tracking-wider text-zinc-500">
                  Analytics & Admin
                </p>

                <button
                  onClick={() => {
                    setActiveTab('combined');
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left font-medium ${
                    activeTab === 'combined'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <BarChart3 className="w-4 h-4" />
                  Combined Status
                </button>

                {isAdmin && (
                  <Link
                    href="/admin"
                    className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-amber-400 hover:bg-amber-500/10 border border-amber-500/20 mt-2"
                  >
                    <Shield className="w-4 h-4" />
                    Admin Panel
                  </Link>
                )}
              </nav>
            </div>

            <div className="pt-4 border-t border-zinc-800 space-y-2">
              <Link
                href="/"
                className="block w-full text-center rounded-lg bg-zinc-900 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Switch Account
              </Link>
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-red-500/20 bg-red-500/10 py-2 text-xs text-red-400 hover:bg-red-500/20"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6">
        {activeTab === 'dashboard' && (
          <>
            <div className="mb-5">
              <h2 className="text-xl font-bold">7-Pair Journal Dashboard</h2>
              <p className="text-xs text-zinc-400">
                Click “Write a Journal” on any pair to log a trade directly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {PAIRS.map((pair) => {
                const pairTrades = trades.filter((t) => t.pair === pair.key);
                const s = calcStats(pairTrades);
                return (
                  <div
                    key={pair.key}
                    className="rounded-2xl border border-zinc-800 bg-[#111114] p-4 flex flex-col justify-between hover:border-zinc-700"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-base font-bold text-white">{pair.label}</h3>
                        <span className="text-[11px] text-zinc-400">{pairTrades.length} trades</span>
                      </div>
                      <p className={`text-sm font-bold mb-3 ${s.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {s.netPnl >= 0 ? '+' : ''}${s.netPnl.toFixed(2)} ({s.pnlPct >= 0 ? '+' : ''}
                        {s.pnlPct.toFixed(2)}%)
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openJournalModal(pair.key)}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
                      >
                        <PenSquare className="w-3.5 h-3.5" />
                        Write a Journal
                      </button>
                      <button
                        onClick={() => {
                          setActiveTab(pair.key);
                          setWeekOffset(0);
                        }}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        Data
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'combined' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold">Combined Status</h2>
                <p className="text-xs text-zinc-400">Real-time performance across all 7 pairs.</p>
              </div>
              <button
                onClick={() => {
                  setPdfScope('combined');
                  setPdfOpen(true);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
              >
                <Download className="w-4 h-4" />
                Export Combined PDF
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-[11px] text-zinc-400">Live Equity</p>
                <p className="text-lg font-bold text-white">${combinedStats.equity.toFixed(2)}</p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-[11px] text-zinc-400">Net PnL (%)</p>
                <p className={`text-lg font-bold ${combinedStats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {combinedStats.netPnl >= 0 ? '+' : ''}${combinedStats.netPnl.toFixed(2)} ({combinedStats.pnlPct.toFixed(2)}%)
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-[11px] text-zinc-400">Total Risk</p>
                <p className="text-lg font-bold text-amber-400">
                  ${combinedStats.totalRisk.toFixed(2)} ({combinedStats.riskPct.toFixed(2)}%)
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-[11px] text-zinc-400">Win / Loss / CTC</p>
                <p className="text-lg font-bold">
                  <span className="text-emerald-400">{combinedStats.wins}W</span> /{' '}
                  <span className="text-red-400">{combinedStats.losses}L</span> /{' '}
                  <span className="text-zinc-300">{combinedStats.ctc}C</span>
                </p>
              </div>
            </div>
          </div>
        )}

        {activePairObj && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">{activePairObj.menuLabel}</h2>
                <p className="text-xs text-zinc-400">
                  Latest trades first (Descending) · Weekly Mon–Fri pages
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openJournalModal(activePairObj.key)}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
                >
                  <PenSquare className="w-4 h-4" />
                  Write a Journal
                </button>
                <button
                  onClick={() => {
                    setPdfScope(activePairObj.key);
                    setPdfOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  <Download className="w-4 h-4" />
                  Pair PDF
                </button>
              </div>
            </div>

            {/* Weekly Pagination Bar */}
            <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#111114] px-4 py-2.5 text-xs">
              <button
                onClick={() => setWeekOffset((w) => w + 1)}
                className="flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800"
              >
                <ChevronLeft className="w-4 h-4" />
                Next (Older Week)
              </button>
              <span className="font-semibold text-emerald-400">{currentWeekBounds.label}</span>
              <button
                disabled={weekOffset === 0}
                onClick={() => setWeekOffset((w) => Math.max(0, w - 1))}
                className="flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                Prev (Newer Week)
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Trades Table */}
            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                  <tr>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Day</th>
                    <th className="py-3 px-3">Side</th>
                    <th className="py-3 px-3">Risk $</th>
                    <th className="py-3 px-3">RR</th>
                    <th className="py-3 px-3">Result</th>
                    <th className="py-3 px-3">PnL $</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {weeklyPairTrades.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-zinc-500">
                        No trades logged for {activePairObj.label} in this Mon–Fri week.
                      </td>
                    </tr>
                  ) : (
                    weeklyPairTrades.map((t) => (
                      <tr key={t.id} className="hover:bg-zinc-900/40">
                        <td className="py-2.5 px-3 font-medium">{t.trade_date}</td>
                        <td className="py-2.5 px-3 text-zinc-400">{t.trade_day.slice(0, 3)}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              t.side === 'Buy'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {t.side}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">${Number(t.risk_amount).toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-zinc-300">{t.rr_ratio}</td>
                        <td className="py-2.5 px-3 font-semibold">{t.result}</td>
                        <td
                          className={`py-2.5 px-3 font-bold ${
                            Number(t.pnl_amount) >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {Number(t.pnl_amount) >= 0 ? '+' : ''}${Number(t.pnl_amount).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => handleDeleteTrade(t.id)}
                            className="text-zinc-500 hover:text-red-400 p-1"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Write Journal Modal */}
      {journalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#111114] p-5 sm:p-6 shadow-2xl my-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold">Write a Journal</h3>
                <p className="text-xs text-emerald-400 font-semibold">
                  Pair: {PAIRS.find((p) => p.key === selectedPair)?.label || selectedPair}
                </p>
              </div>
              <button onClick={() => setJournalOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTrade} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Trade Date</label>
                  <input
                    type="date"
                    required
                    value={tradeDate}
                    onChange={(e) => setTradeDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Day (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={getDayFromDate(tradeDate)}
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
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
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
                    onChange={(e) => setRiskAmount(e.target.value)}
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
                    onChange={(e) => setRrRatio(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-white"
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
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-white"
                  >
                    <option value="TP">TP</option>
                    <option value="SL">SL</option>
                    <option value="CTC">CTC</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">TP/SL Value ($)</label>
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
                  placeholder="London open breakout, clean retest..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-xs font-semibold text-black disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Journal Entry'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PDF Export Modal */}
      {pdfOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Export PDF Report</h3>
              <button onClick={() => setPdfOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Scope</label>
                <select
                  value={pdfScope}
                  onChange={(e) => setPdfScope(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white"
                >
                  <option value="combined">Combined (All 7 Pairs)</option>
                  {PAIRS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.menuLabel}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-zinc-400 mb-1">From Date</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">To Date</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-white"
                  />
                </div>
              </div>
              <button
                onClick={handleExportPDF}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 font-semibold text-black"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="py-4 text-center text-xs font-medium tracking-wide text-zinc-200 border-t border-zinc-900">
        Created by Mahesh Dhakad
      </footer>
    </div>
  );
}
