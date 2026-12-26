'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase, ACCOUNT_SIZES, PAIRS } from '@/lib/supabase';
import { isAdminUser } from '@/lib/admin';
import { DAY_OPTIONS, getDayFromDate, toLocalDateStr } from '@/lib/dates';
import DarkDateInput from '@/components/DarkDateInput';
import {
  Menu,
  X,
  Plus,
  LogOut,
  Shield,
  Trash2,
  Pencil,
  Download,
  Wallet,
  BarChart3,
  Layers,
  PenSquare,
  UserCircle2,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Account {
  id: string;
  user_id: string;
  account_name: string;
  account_size: number;
  created_at: string;
}

interface Trade {
  id: string;
  account_id: string;
  pair: string;
  trade_date: string;
  trade_day: string;
  side: string;
  risk_amount: number;
  rr_ratio: string;
  result: string;
  pnl_amount: number;
  notes?: string | null;
  created_at: string;
}

type MainView = 'accounts' | 'combined' | string;

/** Older rows may hold 'BUY'/'SELL' — normalise to the canonical casing used everywhere else. */
const normalizeSide = (side: string): 'Buy' | 'Sell' =>
  (side || '').trim().toLowerCase() === 'sell' ? 'Sell' : 'Buy';

export default function MainDashboard() {
  const router = useRouter();
  const [userId, setUserId] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);

  const [menuOpen, setMenuOpen] = useState(false);
  const [activeView, setActiveView] = useState<MainView>('accounts');

  const [toast, setToast] = useState<string | null>(null);

  // Profile Modal
  const [profileOpen, setProfileOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPass, setUpdatingPass] = useState(false);

  // Create Account Modal
  const [showModal, setShowModal] = useState(false);
  const [selectedPairKey, setSelectedPairKey] = useState<string>(PAIRS[0].key);
  const [accountSize, setAccountSize] = useState<number>(5000);
  const [creating, setCreating] = useState(false);

  // Edit Trade Modal
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const [savingTrade, setSavingTrade] = useState(false);

  // Full A-Z PDF Modal
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfScope, setPdfScope] = useState<'combined' | string>('combined');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const fetchDashboardRows = useCallback(async (uid: string, email: string, silent = false) => {
    if (!silent) setLoading(true);
    const [profileRes, accRes, tradeRes] = await Promise.all([
      supabase.from('profiles').select('role, full_name').eq('id', uid).maybeSingle(),
      supabase
        .from('trading_accounts')
        .select('id,user_id,account_name,account_size,created_at')
        .eq('user_id', uid)
        .order('created_at', { ascending: true }),
      supabase
        .from('trades')
        .select('id,account_id,pair,trade_date,trade_day,side,risk_amount,rr_ratio,result,pnl_amount,notes,created_at')
        .eq('user_id', uid)
        .order('trade_date', { ascending: true })
        .order('created_at', { ascending: true }),
    ]);

    if (profileRes.error) {
      console.warn('Profile load failed:', profileRes.error.message);
    }

    const fallbackName = email ? email.split('@')[0] : 'Trader';
    const resolvedName = (profileRes.data?.full_name || fallbackName).trim();

    setIsAdmin(isAdminUser(email, profileRes.data?.role));
    setFullName(resolvedName);
    setEditName(resolvedName);

    const dataError = accRes.error || tradeRes.error;
    if (dataError) {
      console.error('Dashboard data load failed:', dataError);
      alert(`Failed to load dashboard data: ${dataError.message}`);
      if (!silent) setLoading(false);
      return;
    }

    const uniqueAccounts = Array.from(
      new Map(((accRes.data as Account[]) || []).map((a) => [a.id, a])).values()
    );
    const uniqueTrades = Array.from(
      new Map(((tradeRes.data as Trade[]) || []).map((t) => [t.id, t])).values()
    );

    setAccounts(uniqueAccounts);
    setTrades(uniqueTrades);
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;

      if (!session?.user) {
        router.replace('/login');
        return;
      }

      const email = session.user.email || '';
      setUserId(session.user.id);
      setUserEmail(email);
      await fetchDashboardRows(session.user.id, email, false);
    };

    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        router.replace('/login');
        return;
      }
      if (session?.user) {
        const email = session.user.email || '';
        setUserId(session.user.id);
        setUserEmail(email);
        setIsAdmin((prev) => prev || isAdminUser(email, null));
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router, fetchDashboardRows]);

  useEffect(() => {
    accounts.forEach((acc) => {
      router.prefetch(`/account/${acc.id}`);
    });
  }, [accounts, router]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      alert('Please enter a valid name.');
      return;
    }
    setSavingName(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({ full_name: trimmed })
        .eq('id', userId)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        // update() silently succeeds on 0 rows — don't claim the name was saved
        throw new Error('Profile record not found — your name could not be saved.');
      }
      setFullName(trimmed);
      showToast('Profile name updated');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update name');
    } finally {
      setSavingName(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      alert('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      alert('Passwords do not match.');
      return;
    }
    setUpdatingPass(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated successfully');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setUpdatingPass(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setCreating(true);
    try {
      const { data, error } = await supabase
        .from('trading_accounts')
        .insert({
          user_id: userId,
          account_name: selectedPairKey,
          account_size: Number(accountSize),
        })
        .select('id,user_id,account_name,account_size,created_at')
        .single();

      if (error) throw error;
      if (data) {
        setAccounts((prev) =>
          Array.from(new Map([...prev, data as Account].map((a) => [a.id, a])).values())
        );
      }
      setShowModal(false);
      fetchDashboardRows(userId, userEmail, true);
      showToast(`${getPairLabel(selectedPairKey)} account created`);
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : err instanceof Error
            ? err.message
            : 'Failed to create account';
      alert(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteAccount = async (id: string, label: string) => {
    if (!confirm(`Delete "${label}" account and all its trades?`)) return;
    const prevAccounts = accounts;
    const prevTrades = trades;
    setAccounts((cur) => cur.filter((a) => a.id !== id));
    setTrades((cur) => cur.filter((t) => t.account_id !== id));

    const { error } = await supabase.from('trading_accounts').delete().eq('id', id);
    if (error) {
      setAccounts(prevAccounts);
      setTrades(prevTrades);
      alert(error.message);
    }
  };

  const handleDeleteTrade = async (tradeId: string) => {
    if (!confirm('Delete this trade permanently?')) return;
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

  /** Legacy rows can carry 'BUY'/'SELL' and a hand-picked day — derive both from the record. */
  const openTradeEdit = (t: Trade) =>
    setEditingTrade({
      ...t,
      side: normalizeSide(t.side),
      trade_day: getDayFromDate(t.trade_date),
    });

  /**
   * Prefill the date range when the export dialog opens.
   * Deliberately NOT a lazy useState initializer: `new Date()` must never run
   * during render or the prerenderer rejects the route (cacheComponents).
   */
  const openPdfModal = (scope: string) => {
    const past = new Date();
    past.setDate(past.getDate() - 30);
    setPdfScope(scope);
    setFromDate((cur) => cur || toLocalDateStr(past));
    setToDate((cur) => cur || toLocalDateStr());
    setPdfOpen(true);
  };

  const handleSaveTradeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrade) return;
    setSavingTrade(true);
    try {
      const risk = Number(editingTrade.risk_amount);
      const pnl = Number(editingTrade.pnl_amount);
      if (!Number.isFinite(risk) || !Number.isFinite(pnl)) {
        throw new Error('Please enter valid decimal numbers for Risk and PnL.');
      }

      // Same sign rules as the journal modal: SL negative, TP positive, CTC zero
      let finalPnl = pnl;
      if (editingTrade.result === 'SL' && finalPnl > 0) finalPnl = -finalPnl;
      if (editingTrade.result === 'TP' && finalPnl < 0) finalPnl = Math.abs(finalPnl);
      if (editingTrade.result === 'CTC') finalPnl = 0;

      const payload = {
        trade_date: editingTrade.trade_date,
        trade_day: editingTrade.trade_day || getDayFromDate(editingTrade.trade_date),
        side: normalizeSide(editingTrade.side),
        risk_amount: risk,
        rr_ratio: editingTrade.rr_ratio,
        result: editingTrade.result,
        pnl_amount: finalPnl,
        notes: editingTrade.notes || null,
      };

      const { error } = await supabase
        .from('trades')
        .update(payload)
        .eq('id', editingTrade.id);

      if (error) throw error;

      setTrades((cur) =>
        cur.map((t) => (t.id === editingTrade.id ? { ...t, ...payload } : t))
      );
      setEditingTrade(null);
      showToast('Trade updated');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update trade');
    } finally {
      setSavingTrade(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  };

  const getPairLabel = (keyOrName: string) =>
    PAIRS.find((p) => p.key === keyOrName)?.label || keyOrName;

  const getAccountStats = (acc: Account) => {
    const accTrades = trades.filter((t) => t.account_id === acc.id);
    const totalPnl = accTrades.reduce((sum, t) => sum + Number(t.pnl_amount || 0), 0);
    const totalRisk = accTrades.reduce((sum, t) => sum + Number(t.risk_amount || 0), 0);
    const tp = accTrades.filter((t) => t.result === 'TP').length;
    const sl = accTrades.filter((t) => t.result === 'SL').length;
    const ctc = accTrades.filter((t) => t.result === 'CTC').length;
    const percent = acc.account_size > 0 ? (totalPnl / acc.account_size) * 100 : 0;
    const equity = acc.account_size + totalPnl;
    return { count: accTrades.length, totalPnl, totalRisk, tp, sl, ctc, percent, equity };
  };

  const combinedStats = useMemo(() => {
    const balance = accounts.reduce((sum, a) => sum + Number(a.account_size || 0), 0);
    const netPnl = trades.reduce((sum, t) => sum + Number(t.pnl_amount || 0), 0);
    const totalRisk = trades.reduce((sum, t) => sum + Number(t.risk_amount || 0), 0);
    const tp = trades.filter((t) => t.result === 'TP').length;
    const sl = trades.filter((t) => t.result === 'SL').length;
    const ctc = trades.filter((t) => t.result === 'CTC').length;
    const equity = balance + netPnl;
    const pnlPct = balance > 0 ? (netPnl / balance) * 100 : 0;
    const winRate = trades.length > 0 ? (tp / trades.length) * 100 : 0;
    return { balance, equity, netPnl, totalRisk, pnlPct, winRate, tp, sl, ctc, totalTrades: trades.length };
  }, [accounts, trades]);

  const activePairObj = PAIRS.find((p) => p.key === activeView);

  const separatePairTrades = useMemo(() => {
    if (!activePairObj) return [];
    return trades
      .filter((t) => t.pair === activePairObj.key)
      .sort((a, b) => {
        if (b.trade_date !== a.trade_date) return b.trade_date.localeCompare(a.trade_date);
        return b.created_at.localeCompare(a.created_at);
      });
  }, [activePairObj, trades]);

  const separatePairStats = useMemo(() => {
    if (!activePairObj) return null;
    const matchingAccounts = accounts.filter((a) => a.account_name === activePairObj.key);
    const balance = matchingAccounts.reduce((sum, a) => sum + Number(a.account_size || 0), 0);
    const netPnl = separatePairTrades.reduce((sum, t) => sum + Number(t.pnl_amount || 0), 0);
    const totalRisk = separatePairTrades.reduce((sum, t) => sum + Number(t.risk_amount || 0), 0);
    const tp = separatePairTrades.filter((t) => t.result === 'TP').length;
    const sl = separatePairTrades.filter((t) => t.result === 'SL').length;
    const ctc = separatePairTrades.filter((t) => t.result === 'CTC').length;
    const equity = balance + netPnl;
    const pnlPct = balance > 0 ? (netPnl / balance) * 100 : 0;
    return { balance, equity, netPnl, totalRisk, pnlPct, tp, sl, ctc, count: separatePairTrades.length };
  }, [activePairObj, accounts, separatePairTrades]);

  const getFinalY = (doc: jsPDF, fallback: number) =>
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || fallback;

  const ensureSpace = (doc: jsPDF, needed = 28) => {
    const pageHeight = doc.internal.pageSize.getHeight();
    const y = getFinalY(doc, 30);
    if (y + needed > pageHeight - 14) {
      doc.addPage();
      return 16;
    }
    return y + 8;
  };

  const handleExportPDF = () => {
    const effectiveFrom = fromDate || '1970-01-01';
    const effectiveTo = toDate || toLocalDateStr();

    const sortAsc = (a: Trade, b: Trade) => {
      if (a.trade_date !== b.trade_date) return a.trade_date.localeCompare(b.trade_date);
      if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at);
      return a.id.localeCompare(b.id);
    };

    const allUniqueAccounts = Array.from(new Map(accounts.map((a) => [a.id, a])).values());
    const globalAccCodeMap = new Map(
      allUniqueAccounts.map((a, idx) => [a.id, `ACC ${idx + 1}`])
    );

    const uniqueScopeAccounts = Array.from(
      new Map(
        (pdfScope === 'combined'
          ? accounts
          : accounts.filter((a) => a.account_name === pdfScope)
        ).map((a) => [a.id, a])
      ).values()
    );

    const accountMap = new Map(uniqueScopeAccounts.map((a) => [a.id, a]));

    const filteredTrades = Array.from(
      new Map(
        trades
          .filter((t) => {
            const inRange = t.trade_date >= effectiveFrom && t.trade_date <= effectiveTo;
            const inScope = pdfScope === 'combined' ? true : t.pair === pdfScope;
            return inRange && inScope;
          })
          .map((t) => [t.id, t])
      ).values()
    ).sort(sortAsc);

    const balance = uniqueScopeAccounts.reduce((sum, a) => sum + Number(a.account_size || 0), 0);
    const netPnl = filteredTrades.reduce((sum, t) => sum + Number(t.pnl_amount || 0), 0);
    const totalRisk = filteredTrades.reduce((sum, t) => sum + Number(t.risk_amount || 0), 0);
    const equity = balance + netPnl;
    const pnlPct = balance > 0 ? (netPnl / balance) * 100 : 0;
    const riskPct = balance > 0 ? (totalRisk / balance) * 100 : 0;
    const total = filteredTrades.length;
    const tp = filteredTrades.filter((t) => t.result === 'TP').length;
    const sl = filteredTrades.filter((t) => t.result === 'SL').length;
    const ctc = filteredTrades.filter((t) => t.result === 'CTC').length;
    const winRate = total > 0 ? (tp / total) * 100 : 0;

    const doc = new jsPDF({ orientation: 'landscape' });
    const scopeTitle = pdfScope === 'combined' ? 'Combined (ACC 1, ACC 2...)' : getPairLabel(pdfScope);

    doc.setFontSize(16);
    doc.text(`Journal-Pro Report (${scopeTitle})`, 14, 15);
    doc.setFontSize(10);
    doc.text(
      `Trader: ${fullName} (${userEmail}) | Period: ${effectiveFrom} to ${effectiveTo} (Ascending · % on Main Balance)`,
      14,
      22
    );

    autoTable(doc, {
      startY: 27,
      head: [
        [
          'Balance',
          'Equity',
          'Net PnL',
          'PnL % (Bal)',
          'Risk $',
          'Risk % (Bal)',
          'TP / SL / CTC',
          'Win Rate',
          'Trades',
        ],
      ],
      body: [
        [
          `$${balance.toFixed(2)}`,
          `$${equity.toFixed(2)}`,
          `${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(2)}`,
          `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%`,
          `$${totalRisk.toFixed(2)}`,
          `${riskPct.toFixed(2)}%`,
          `${tp} / ${sl} / ${ctc}`,
          `${winRate.toFixed(1)}%`,
          String(total),
        ],
      ],
    });

    if (pdfScope === 'combined') {
      const y = ensureSpace(doc, 24);
      doc.setFontSize(12);
      doc.text('Account-Wise Breakdown', 14, y);

      autoTable(doc, {
        startY: y + 4,
        head: [
          [
            'Account',
            'Pair',
            'Main Balance',
            'Equity',
            'Net PnL',
            'PnL % (Bal)',
            'Risk $',
            'Risk % (Bal)',
            'TP/SL/CTC',
            'Trades',
          ],
        ],
        body: uniqueScopeAccounts.map((acc, idx) => {
          const accTrades = filteredTrades.filter((t) => t.account_id === acc.id);
          const accBal = Number(acc.account_size || 0);
          const accPnl = accTrades.reduce((s, t) => s + Number(t.pnl_amount || 0), 0);
          const accRisk = accTrades.reduce((s, t) => s + Number(t.risk_amount || 0), 0);
          const accEq = accBal + accPnl;
          const accPnlPct = accBal > 0 ? (accPnl / accBal) * 100 : 0;
          const accRiskPct = accBal > 0 ? (accRisk / accBal) * 100 : 0;
          const accTp = accTrades.filter((t) => t.result === 'TP').length;
          const accSl = accTrades.filter((t) => t.result === 'SL').length;
          const accCtc = accTrades.filter((t) => t.result === 'CTC').length;
          const accLabel = globalAccCodeMap.get(acc.id) || `ACC ${idx + 1}`;
          return [
            accLabel,
            getPairLabel(acc.account_name),
            `$${accBal.toLocaleString()}`,
            `$${accEq.toFixed(2)}`,
            `${accPnl >= 0 ? '+' : ''}$${accPnl.toFixed(2)}`,
            `${accPnlPct >= 0 ? '+' : ''}${accPnlPct.toFixed(2)}%`,
            `$${accRisk.toFixed(2)}`,
            `${accRiskPct.toFixed(2)}%`,
            `${accTp}/${accSl}/${accCtc}`,
            String(accTrades.length),
          ];
        }),
      });

      const tradesY = ensureSpace(doc, 24);
      doc.setFontSize(12);
      doc.text('All Trades (Ascending · Sr. No. 1)', 14, tradesY);

      autoTable(doc, {
        startY: tradesY + 4,
        head: [['#', 'Account', 'Date', 'Day', 'Pair', 'Side', 'Risk $', 'Risk %', 'RR', 'Result', 'PnL $', 'PnL %', 'Notes']],
        body:
          filteredTrades.length === 0
            ? [['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', 'No trades in selected date range']]
            : filteredTrades.map((t, i) => {
                const acc = accountMap.get(t.account_id);
                const accBal = Number(acc?.account_size || balance || 0);
                const r = Number(t.risk_amount || 0);
                const p = Number(t.pnl_amount || 0);
                const accCode = globalAccCodeMap.get(t.account_id) || 'ACC';
                return [
                  i + 1,
                  acc ? `${accCode} (${getPairLabel(acc.account_name)})` : accCode,
                  t.trade_date,
                  t.trade_day.slice(0, 3),
                  getPairLabel(t.pair),
                  t.side,
                  r.toFixed(2),
                  `${accBal > 0 ? ((r / accBal) * 100).toFixed(2) : '0.00'}%`,
                  t.rr_ratio,
                  t.result,
                  `${p >= 0 ? '+' : ''}${p.toFixed(2)}`,
                  `${p >= 0 ? '+' : ''}${accBal > 0 ? ((p / accBal) * 100).toFixed(2) : '0.00'}%`,
                  t.notes || '-',
                ];
              }),
      });
    } else {
      const afterSummary = getFinalY(doc, 52);
      autoTable(doc, {
        startY: afterSummary + 8,
        head: [['#', 'Date', 'Day', 'Pair', 'Side', 'Risk $', 'RR', 'Result', 'PnL $', 'Notes']],
        body: filteredTrades.map((t, i) => [
          i + 1,
          t.trade_date,
          t.trade_day.slice(0, 3),
          getPairLabel(t.pair),
          t.side,
          Number(t.risk_amount).toFixed(2),
          t.rr_ratio,
          t.result,
          `${Number(t.pnl_amount) >= 0 ? '+' : ''}${Number(t.pnl_amount).toFixed(2)}`,
          t.notes || '-',
        ]),
      });
    }

    doc.save(`Journal-Pro-${pdfScope}-${effectiveFrom}-to-${effectiveTo}-asc.pdf`);
    setPdfOpen(false);
    showToast('Journal-Pro PDF exported');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
        Loading your dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      {toast && (
        <div className="fixed top-4 right-4 z-[80] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/90 px-4 py-3 text-xs font-semibold text-emerald-300 shadow-2xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      <header className="border-b border-zinc-800 bg-[#111114] px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 sticky top-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setMenuOpen(true)}
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-200 hover:border-emerald-500/50 shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <img
            src="/logo.png?v=1"
            alt="Journal-Pro"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-cover border border-zinc-800 shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold leading-tight truncate">Journal-Pro</h1>
            <p className="text-[10px] sm:text-[11px] text-zinc-400 truncate max-w-[130px] sm:max-w-xs">{fullName}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={() => {
              setEditName(fullName);
              setProfileOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            title="Profile"
          >
            <UserCircle2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </button>
          <button
            onClick={() => openPdfModal(activePairObj ? activePairObj.key : 'combined')}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            title="Export PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PDF</span>
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 sm:px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            title="Logout"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMenuOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#111114] border-r border-zinc-800 h-full flex flex-col justify-between p-4 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/logo.png?v=1"
                    alt="Journal-Pro"
                    className="w-8 h-8 rounded-lg object-cover border border-zinc-800 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{fullName}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{userEmail}</p>
                  </div>
                </div>
                <button onClick={() => setMenuOpen(false)} className="text-zinc-400 hover:text-white shrink-0">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="space-y-1 text-xs">
                <button
                  onClick={() => {
                    setActiveView('accounts');
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left font-medium ${
                    activeView === 'accounts'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <Wallet className="w-4 h-4" />
                  Pair Accounts
                </button>

                <p className="pt-3 pb-1 px-3 text-[10px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                  <Layers className="w-3 h-3" />
                  Separate Pair Data
                </p>

                {PAIRS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => {
                      setActiveView(p.key);
                      setMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-left ${
                      activeView === p.key
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold'
                        : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <span>{p.menuLabel}</span>
                  </button>
                ))}

                <div className="pt-2 mt-2 border-t border-zinc-800 space-y-1">
                  <button
                    onClick={() => {
                      setActiveView('combined');
                      setMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left font-medium ${
                      activeView === 'combined'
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
                      onClick={() => setMenuOpen(false)}
                      className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-amber-400 bg-amber-500/10 border border-amber-500/25 hover:bg-amber-500/20 font-semibold"
                    >
                      <Shield className="w-4 h-4" />
                      Switch to Admin Panel
                    </Link>
                  )}

                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setEditName(fullName);
                      setProfileOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left font-medium text-zinc-300 hover:bg-zinc-900"
                  >
                    <UserCircle2 className="w-4 h-4" />
                    Profile & Password
                  </button>
                </div>
              </nav>
            </div>

            <button
              onClick={handleLogout}
              className="mt-4 w-full flex items-center justify-center gap-1.5 rounded-lg border border-red-500/20 bg-red-500/10 py-2 text-xs text-red-400 hover:bg-red-500/20"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </aside>
        </div>
      )}

      <main className="flex-1 w-full max-w-5xl mx-auto p-3.5 sm:p-6 space-y-5 sm:space-y-6">
        <section className="rounded-2xl border border-zinc-800 bg-gradient-to-r from-[#111114] via-[#111114] to-emerald-950/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                TRADER DASHBOARD
              </span>
              {isAdmin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-amber-400">
                  <Shield className="w-3 h-3" />
                  ADMIN
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">Welcome, {fullName}</h2>
            <p className="text-xs text-zinc-400 truncate">{userEmail}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 shrink-0">
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2">
              <p className="text-[10px] text-zinc-400">Accounts</p>
              <p className="text-sm font-bold text-white">{accounts.length}</p>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2">
              <p className="text-[10px] text-zinc-400">Total Equity</p>
              <p className="text-sm font-bold text-white truncate">${combinedStats.equity.toFixed(0)}</p>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2">
              <p className="text-[10px] text-zinc-400">Net PnL</p>
              <p className={`text-sm font-bold truncate ${combinedStats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {combinedStats.netPnl >= 0 ? '+' : ''}${combinedStats.netPnl.toFixed(0)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2">
              <p className="text-[10px] text-zinc-400">Win Rate</p>
              <p className="text-sm font-bold text-emerald-400">{combinedStats.winRate.toFixed(1)}%</p>
            </div>
          </div>
        </section>

        {activeView === 'accounts' && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-bold">Your Pair Accounts</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Each account tracks one dedicated pair. Open Menu for Separate Pair Data & Combined Status.
                </p>
              </div>
              <button
                onClick={() => {
                  setSelectedPairKey(PAIRS[0].key);
                  setAccountSize(5000);
                  setShowModal(true);
                }}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-black hover:bg-emerald-400 transition shrink-0"
              >
                <Plus className="w-4 h-4" />
                New Pair Account
              </button>
            </div>

            {accounts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111114] p-8 sm:p-10 text-center">
                <Wallet className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                <h3 className="text-base font-semibold mb-1">No Accounts Yet</h3>
                <p className="text-xs text-zinc-400 mb-4">
                  Select a pair from the dropdown and pick a USD balance ($5K, $10K, $25K, or $50K).
                </p>
                <button
                  onClick={() => setShowModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
                >
                  <Plus className="w-4 h-4" />
                  Create First Account
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                {accounts.map((acc) => {
                  const s = getAccountStats(acc);
                  const isProfit = s.totalPnl >= 0;
                  const pairLabel = getPairLabel(acc.account_name);
                  return (
                    <div
                      key={acc.id}
                      className="rounded-2xl border border-zinc-800 bg-[#111114] p-4 sm:p-5 hover:border-emerald-500/50 transition flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <div className="min-w-0">
                            <span className="inline-block rounded-md bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400 mb-1">
                              SINGLE PAIR
                            </span>
                            <h3 className="text-base font-bold text-white truncate">{pairLabel}</h3>
                            <p className="text-xs text-zinc-400">
                              Balance:{' '}
                              <span className="text-zinc-200 font-medium">
                                ${acc.account_size.toLocaleString()} USD
                              </span>
                            </p>
                          </div>
                          <button
                            onClick={() => handleDeleteAccount(acc.id, pairLabel)}
                            className="text-zinc-500 hover:text-red-400 p-1 shrink-0"
                            title="Delete Account"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-900/70 border border-zinc-800/80 p-3 mb-3.5 sm:mb-4">
                          <div className="min-w-0">
                            <p className="text-[11px] text-zinc-400">Equity</p>
                            <p className="text-sm font-bold text-white truncate">${s.equity.toFixed(2)}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] text-zinc-400">Net PnL</p>
                            <p className={`text-sm font-bold truncate ${isProfit ? 'text-emerald-400' : 'text-red-400'}`}>
                              {isProfit ? '+' : ''}${s.totalPnl.toFixed(2)} ({isProfit ? '+' : ''}
                              {s.percent.toFixed(2)}%)
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-3.5 sm:mb-4">
                          <span>
                            Trades: <strong className="text-zinc-200">{s.count}</strong>
                          </span>
                          <span>
                            <span className="text-emerald-400">{s.tp} TP</span> /{' '}
                            <span className="text-red-400">{s.sl} SL</span> /{' '}
                            <span className="text-zinc-300">{s.ctc} CTC</span>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <Link
                          href={`/account/${acc.id}?write=1`}
                          prefetch
                          className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black py-2.5 sm:py-2 text-xs font-semibold transition"
                        >
                          <PenSquare className="w-3.5 h-3.5" />
                          Write Entry
                        </Link>
                        <Link
                          href={`/account/${acc.id}`}
                          prefetch
                          className="w-full text-center rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white py-2.5 sm:py-2 text-xs font-semibold transition truncate px-2"
                        >
                          Open {pairLabel} Full Journal →
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeView === 'combined' && (
          <section className="space-y-4 sm:space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-bold">Combined Status</h2>
                <p className="text-xs text-zinc-400">
                  All {accounts.length} accounts · {combinedStats.totalTrades} total trades
                </p>
              </div>
              <button
                onClick={() => openPdfModal('combined')}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
              >
                <Download className="w-4 h-4" />
                Export Account-Wise PDF
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Total Balance</p>
                <p className="text-base sm:text-lg font-bold text-white truncate">${combinedStats.balance.toFixed(2)}</p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Live Equity</p>
                <p className="text-base sm:text-lg font-bold text-white truncate">${combinedStats.equity.toFixed(2)}</p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Net PnL (%)</p>
                <p className={`text-sm sm:text-lg font-bold truncate ${combinedStats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {combinedStats.netPnl >= 0 ? '+' : ''}${combinedStats.netPnl.toFixed(2)} ({combinedStats.pnlPct.toFixed(2)}%)
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">TP / SL / CTC</p>
                <p className="text-xs sm:text-lg font-bold">
                  <span className="text-emerald-400">{combinedStats.tp} TP</span> /{' '}
                  <span className="text-red-400">{combinedStats.sl} SL</span> /{' '}
                  <span className="text-zinc-300">{combinedStats.ctc} CTC</span>
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
              <table className="w-full text-left text-xs min-w-[540px]">
                <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                  <tr>
                    <th className="py-3 px-3">Pair</th>
                    <th className="py-3 px-3">Trades</th>
                    <th className="py-3 px-3">TP</th>
                    <th className="py-3 px-3">SL</th>
                    <th className="py-3 px-3">CTC</th>
                    <th className="py-3 px-3">Risk $</th>
                    <th className="py-3 px-3">Net PnL $</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {PAIRS.map((p) => {
                    const pt = trades.filter((t) => t.pair === p.key);
                    const pnl = pt.reduce((s, t) => s + Number(t.pnl_amount || 0), 0);
                    const risk = pt.reduce((s, t) => s + Number(t.risk_amount || 0), 0);
                    const tp = pt.filter((t) => t.result === 'TP').length;
                    const sl = pt.filter((t) => t.result === 'SL').length;
                    const ctc = pt.filter((t) => t.result === 'CTC').length;
                    return (
                      <tr key={p.key} className="hover:bg-zinc-900/40">
                        <td className="py-2.5 px-3 font-semibold text-white">{p.label}</td>
                        <td className="py-2.5 px-3">{pt.length}</td>
                        <td className="py-2.5 px-3 text-emerald-400">{tp}</td>
                        <td className="py-2.5 px-3 text-red-400">{sl}</td>
                        <td className="py-2.5 px-3 text-zinc-300">{ctc}</td>
                        <td className="py-2.5 px-3">${risk.toFixed(2)}</td>
                        <td className={`py-2.5 px-3 font-bold ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activePairObj && separatePairStats && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-bold">{activePairObj.menuLabel}</h2>
                <p className="text-xs text-zinc-400">Separate pair view · Latest first</p>
              </div>
              <button
                onClick={() => openPdfModal(activePairObj.key)}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
              >
                <Download className="w-4 h-4" />
                Export {activePairObj.label} PDF
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Balance / Equity</p>
                <p className="text-sm font-bold text-white truncate">
                  ${separatePairStats.balance.toFixed(0)} / ${separatePairStats.equity.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Net PnL (%)</p>
                <p className={`text-sm font-bold truncate ${separatePairStats.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {separatePairStats.netPnl >= 0 ? '+' : ''}${separatePairStats.netPnl.toFixed(2)} ({separatePairStats.pnlPct.toFixed(2)}%)
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">TP / SL / CTC</p>
                <p className="text-xs sm:text-sm font-bold">
                  <span className="text-emerald-400">{separatePairStats.tp} TP</span> /{' '}
                  <span className="text-red-400">{separatePairStats.sl} SL</span> /{' '}
                  <span className="text-zinc-300">{separatePairStats.ctc} CTC</span>
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3 sm:p-4">
                <p className="text-[11px] text-zinc-400">Total Risk</p>
                <p className="text-sm font-bold text-amber-400">${separatePairStats.totalRisk.toFixed(2)}</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                  <tr>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Day</th>
                    <th className="py-3 px-3">Side</th>
                    <th className="py-3 px-3">Risk $</th>
                    <th className="py-3 px-3">RR</th>
                    <th className="py-3 px-3">Result</th>
                    <th className="py-3 px-3">PnL $</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {separatePairTrades.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-zinc-500">
                        No trades logged for {activePairObj.label} yet.
                      </td>
                    </tr>
                  ) : (
                    separatePairTrades.map((t) => (
                      <tr key={t.id} className="hover:bg-zinc-900/40">
                        <td className="py-2.5 px-3">{t.trade_date}</td>
                        <td className="py-2.5 px-3 text-zinc-400">{t.trade_day.slice(0, 3)}</td>
                        <td className="py-2.5 px-3">{t.side}</td>
                        <td className="py-2.5 px-3">${Number(t.risk_amount).toFixed(2)}</td>
                        <td className="py-2.5 px-3">{t.rr_ratio}</td>
                        <td className="py-2.5 px-3 font-semibold">{t.result}</td>
                        <td className={`py-2.5 px-3 font-bold ${Number(t.pnl_amount) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {Number(t.pnl_amount) >= 0 ? '+' : ''}${Number(t.pnl_amount).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openTradeEdit(t)}
                              className="rounded-md border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-400"
                              title="Edit Trade"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteTrade(t.id)}
                              className="rounded-md border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:border-red-500/50 hover:text-red-400"
                              title="Delete Trade"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {editingTrade && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Edit Trade</h3>
              <button onClick={() => setEditingTrade(null)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTradeEdit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-zinc-400 mb-1">Date</label>
                  <DarkDateInput
                    required
                    value={editingTrade.trade_date}
                    onChange={(val) =>
                      setEditingTrade({
                        ...editingTrade,
                        trade_date: val,
                        trade_day: val ? getDayFromDate(val) : editingTrade.trade_day,
                      })
                    }
                    className="px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Day</label>
                  <select
                    value={editingTrade.trade_day}
                    onChange={(e) => setEditingTrade({ ...editingTrade, trade_day: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white [color-scheme:dark]"
                  >
                    {DAY_OPTIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-zinc-400 mb-1">Side</label>
                  <select
                    value={normalizeSide(editingTrade.side)}
                    onChange={(e) => setEditingTrade({ ...editingTrade, side: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white [color-scheme:dark]"
                  >
                    <option value="Buy">BUY</option>
                    <option value="Sell">SELL</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Result</label>
                  <select
                    value={editingTrade.result}
                    onChange={(e) => setEditingTrade({ ...editingTrade, result: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white [color-scheme:dark]"
                  >
                    <option value="TP">TP</option>
                    <option value="SL">SL</option>
                    <option value="CTC">CTC</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-zinc-400 mb-1">Risk $</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editingTrade.risk_amount}
                    onChange={(e) => setEditingTrade({ ...editingTrade, risk_amount: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-white [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">RR</label>
                  <input
                    type="text"
                    required
                    value={editingTrade.rr_ratio}
                    onChange={(e) => setEditingTrade({ ...editingTrade, rr_ratio: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-white [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">PnL $</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editingTrade.pnl_amount}
                    onChange={(e) => setEditingTrade({ ...editingTrade, pnl_amount: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-white [color-scheme:dark]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Notes</label>
                <input
                  type="text"
                  value={editingTrade.notes || ''}
                  onChange={(e) => setEditingTrade({ ...editingTrade, notes: e.target.value })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white [color-scheme:dark]"
                  placeholder="Optional trade notes"
                />
              </div>

              <button
                type="submit"
                disabled={savingTrade}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 font-semibold text-black disabled:opacity-50"
              >
                {savingTrade ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>
        </div>
      )}

      {profileOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCircle2 className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-bold">Trader Profile</h3>
              </div>
              <button onClick={() => setProfileOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveName} className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Full Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
                  placeholder="Enter your name"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Email (Read-only)</label>
                <input
                  type="email"
                  readOnly
                  value={userEmail}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-400 [color-scheme:dark]"
                />
              </div>
              <button
                type="submit"
                disabled={savingName}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2 text-xs font-semibold text-black transition disabled:opacity-50"
              >
                {savingName ? 'Saving...' : 'Save Name'}
              </button>
            </form>

            <div className="border-t border-zinc-800 pt-4">
              <p className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5 mb-3">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                Reset Password
              </p>
              <form onSubmit={handleResetPassword} className="space-y-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={updatingPass}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
                >
                  {updatingPass ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            </div>

            {isAdmin && (
              <div className="border-t border-zinc-800 pt-4">
                <Link
                  href="/admin"
                  onClick={() => setProfileOpen(false)}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-amber-500/15 border border-amber-500/30 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition"
                >
                  <Shield className="w-4 h-4" />
                  Open Admin Panel
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">Create Pair Account</h3>
              <button onClick={() => setShowModal(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAccount} className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Select Pair</label>
                <select
                  value={selectedPairKey}
                  onChange={(e) => setSelectedPairKey(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none [color-scheme:dark]"
                >
                  {PAIRS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Account Size (USD)</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {ACCOUNT_SIZES.map((size) => (
                    <button
                      type="button"
                      key={size}
                      onClick={() => setAccountSize(size)}
                      className={`rounded-xl border py-3 text-sm font-semibold transition ${
                        accountSize === size
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      ${size / 1000}K USD
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-sm font-semibold text-black transition disabled:opacity-50"
              >
                {creating ? 'Creating...' : `Create ${getPairLabel(selectedPairKey)} Account`}
              </button>
            </form>
          </div>
        </div>
      )}

      {pdfOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Export Full A–Z PDF</h3>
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
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-white [color-scheme:dark]"
                >
                  <option value="combined">Combined (ACC 1, ACC 2...)</option>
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
                Download PDF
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
