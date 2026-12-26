'use client';

import { Fragment, useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase, PAIRS } from '@/lib/supabase';
import { isAdminUser } from '@/lib/admin';
import {
  ArrowLeft,
  Shield,
  Users,
  Wallet,
  BarChart3,
  Download,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface ProfileRow {
  id: string;
  email?: string | null;
  full_name?: string | null;
  role?: string | null;
  created_at?: string | null;
}

interface AccountRow {
  id: string;
  user_id: string;
  account_name: string;
  account_size: number;
  created_at: string;
}

interface TradeRow {
  id: string;
  user_id: string;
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

type AdminTab = 'users' | 'accounts' | 'trades';

export default function AdminDashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [adminEmail, setAdminEmail] = useState('');
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [trades, setTrades] = useState<TradeRow[]>([]);

  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [pairFilter, setPairFilter] = useState<string>('ALL');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  const getPairLabel = (keyOrName: string) =>
    PAIRS.find((p) => p.key === keyOrName)?.label || keyOrName;

  const loadAllAdminData = useCallback(
    async (silent = false) => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!silent) setLoading(true);
        else setRefreshing(true);
        setErrorMsg(null);

        if (!session?.user) {
          router.replace('/login');
          return;
        }

        const email = session.user.email || '';
        setAdminEmail(email);

        const { data: myProfile, error: myProfileErr } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', session.user.id)
          .maybeSingle();

        if (myProfileErr) {
          throw new Error(myProfileErr.message);
        }

        if (!isAdminUser(email, myProfile?.role)) {
          setAccessDenied(true);
          return;
        }

        setAccessDenied(false);

        const [profilesRes, accountsRes, tradesRes] = await Promise.all([
          supabase.from('profiles').select('*').order('created_at', { ascending: false }),
          supabase.from('trading_accounts').select('*').order('created_at', { ascending: false }),
          supabase
            .from('trades')
            .select('*')
            .order('trade_date', { ascending: false })
            .order('created_at', { ascending: false }),
        ]);

        if (profilesRes.error) throw new Error(profilesRes.error.message);
        if (accountsRes.error) throw new Error(accountsRes.error.message);
        if (tradesRes.error) throw new Error(tradesRes.error.message);

        const loadedProfiles = (profilesRes.data as ProfileRow[]) || [];
        const loadedAccounts = (accountsRes.data as AccountRow[]) || [];
        const loadedTrades = (tradesRes.data as TradeRow[]) || [];

        const knownIds = new Set(loadedProfiles.map((p) => p.id));
        const extraIds = new Set<string>();
        loadedAccounts.forEach((a) => {
          if (!knownIds.has(a.user_id)) extraIds.add(a.user_id);
        });
        loadedTrades.forEach((t) => {
          if (!knownIds.has(t.user_id)) extraIds.add(t.user_id);
        });

        const mergedProfiles: ProfileRow[] = [
          ...loadedProfiles,
          ...Array.from(extraIds).map((id) => ({
            id,
            full_name: `User (${id.slice(0, 8)})`,
            email: null,
            role: 'user',
          })),
        ];

        setProfiles(mergedProfiles);
        setAccounts(loadedAccounts);
        setTrades(loadedTrades);
      } catch (err: unknown) {
        console.error('Admin load error:', err);
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const bootstrap = async () => {
      await loadAllAdminData(false);
    };
    bootstrap();
  }, [loadAllAdminData]);

  const userSummaries = useMemo(() => {
    return profiles.map((p) => {
      const uAccounts = accounts.filter((a) => a.user_id === p.id);
      const uTrades = trades.filter((t) => t.user_id === p.id);
      const balance = uAccounts.reduce((s, a) => s + Number(a.account_size || 0), 0);
      const netPnl = uTrades.reduce((s, t) => s + Number(t.pnl_amount || 0), 0);
      const totalRisk = uTrades.reduce((s, t) => s + Number(t.risk_amount || 0), 0);
      const tp = uTrades.filter((t) => t.result === 'TP').length;
      const sl = uTrades.filter((t) => t.result === 'SL').length;
      const ctc = uTrades.filter((t) => t.result === 'CTC').length;
      const equity = balance + netPnl;
      const pnlPct = balance > 0 ? (netPnl / balance) * 100 : 0;
      const riskPct = balance > 0 ? (totalRisk / balance) * 100 : 0;
      const winRate = uTrades.length > 0 ? (tp / uTrades.length) * 100 : 0;

      return {
        profile: p,
        accountsCount: uAccounts.length,
        tradesCount: uTrades.length,
        balance,
        equity,
        netPnl,
        totalRisk,
        pnlPct,
        riskPct,
        winRate,
        tp,
        sl,
        ctc,
        userAccounts: uAccounts,
        userTrades: uTrades,
      };
    });
  }, [profiles, accounts, trades]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return userSummaries;
    return userSummaries.filter((u) => {
      const name = (u.profile.full_name || '').toLowerCase();
      const email = (u.profile.email || '').toLowerCase();
      const id = u.profile.id.toLowerCase();
      return name.includes(q) || email.includes(q) || id.includes(q);
    });
  }, [userSummaries, searchQuery]);

  const filteredTrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    return trades.filter((t) => {
      if (pairFilter !== 'ALL' && t.pair !== pairFilter) return false;
      if (!q) return true;
      const p = profileMap.get(t.user_id);
      const userText = `${p?.full_name || ''} ${p?.email || ''} ${t.pair} ${t.result}`.toLowerCase();
      return userText.includes(q);
    });
  }, [trades, profiles, pairFilter, searchQuery]);

  const globalStats = useMemo(() => {
    const totalBalance = accounts.reduce((s, a) => s + Number(a.account_size || 0), 0);
    const totalPnl = trades.reduce((s, t) => s + Number(t.pnl_amount || 0), 0);
    const totalRisk = trades.reduce((s, t) => s + Number(t.risk_amount || 0), 0);
    const tp = trades.filter((t) => t.result === 'TP').length;
    const sl = trades.filter((t) => t.result === 'SL').length;
    const ctc = trades.filter((t) => t.result === 'CTC').length;
    return {
      usersCount: profiles.length,
      accountsCount: accounts.length,
      tradesCount: trades.length,
      totalBalance,
      totalEquity: totalBalance + totalPnl,
      totalPnl,
      totalRisk,
      tp,
      sl,
      ctc,
    };
  }, [profiles, accounts, trades]);

  const handleExportAdminPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(15);
    doc.text('Journal-Pro Admin Report — All Users Summary', 14, 15);
    doc.setFontSize(9);
    doc.text(
      `Exported by: ${adminEmail} | Total Users: ${globalStats.usersCount} | Total Trades: ${globalStats.tradesCount}`,
      14,
      21
    );

    autoTable(doc, {
      startY: 26,
      head: [
        [
          'User',
          'Email',
          'Role',
          'Accounts',
          'Trades',
          'Balance',
          'Equity',
          'Net PnL',
          'PnL % (Bal)',
          'TP/SL/CTC',
        ],
      ],
      body: filteredUsers.map((u) => [
        u.profile.full_name || '-',
        u.profile.email || u.profile.id.slice(0, 8),
        u.profile.role || 'user',
        String(u.accountsCount),
        String(u.tradesCount),
        `$${u.balance.toFixed(2)}`,
        `$${u.equity.toFixed(2)}`,
        `${u.netPnl >= 0 ? '+' : ''}$${u.netPnl.toFixed(2)}`,
        `${u.pnlPct >= 0 ? '+' : ''}${u.pnlPct.toFixed(2)}%`,
        `${u.tp}/${u.sl}/${u.ctc}`,
      ]),
    });

    doc.save(`journal-pro-admin-all-users-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
        Loading all users data...
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-amber-500/30 bg-[#111114] p-6 text-center space-y-3">
          <Shield className="w-10 h-10 text-amber-400 mx-auto" />
          <h1 className="text-lg font-bold">Admin Access Required</h1>
          <p className="text-xs text-zinc-400">
            Logged-in account ({adminEmail}) is not in the authorized admin list.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const profileLookup = new Map(profiles.map((p) => [p.id, p]));

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#111114] px-3 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-emerald-500/50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold flex items-center gap-1.5 truncate">
              <Shield className="w-4 h-4 text-amber-400 shrink-0" />
              Admin Panel — All Users Data
            </h1>
            <p className="text-[11px] text-zinc-400 truncate">{adminEmail}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => loadAllAdminData(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleExportAdminPDF}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400"
          >
            <Download className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto p-3.5 sm:p-6 space-y-5">
        {errorMsg && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              onClick={() => loadAllAdminData(true)}
              className="rounded-md border border-red-500/40 px-2.5 py-1 text-[11px] font-semibold hover:bg-red-500/20 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <section className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <p className="text-[11px] text-zinc-400">Total Users</p>
            <p className="text-lg font-bold text-white">{globalStats.usersCount}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <p className="text-[11px] text-zinc-400">Total Accounts</p>
            <p className="text-lg font-bold text-white">{globalStats.accountsCount}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <p className="text-[11px] text-zinc-400">Total Trades</p>
            <p className="text-lg font-bold text-white">{globalStats.tradesCount}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <p className="text-[11px] text-zinc-400">Combined Balance</p>
            <p className="text-lg font-bold text-emerald-400">${globalStats.totalBalance.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-zinc-400">Combined Net PnL</p>
            <p className={`text-lg font-bold ${globalStats.totalPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {globalStats.totalPnl >= 0 ? '+' : ''}${globalStats.totalPnl.toFixed(2)}
            </p>
          </div>
        </section>

        <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#111114] p-1 w-fit">
            <button
              onClick={() => setActiveTab('users')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === 'users' ? 'bg-emerald-500 text-black' : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Users ({filteredUsers.length})
            </button>
            <button
              onClick={() => setActiveTab('accounts')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === 'accounts' ? 'bg-emerald-500 text-black' : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Accounts ({accounts.length})
            </button>
            <button
              onClick={() => setActiveTab('trades')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === 'trades' ? 'bg-emerald-500 text-black' : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Trades ({filteredTrades.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search user, email, pair..."
                className="w-full rounded-lg border border-zinc-800 bg-[#111114] pl-8 pr-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {activeTab === 'trades' && (
              <select
                value={pairFilter}
                onChange={(e) => setPairFilter(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-xs text-white [color-scheme:dark]"
              >
                <option value="ALL">All Pairs</option>
                {PAIRS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </section>

        {activeTab === 'users' && (
          <section className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <tr>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-3">Email</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Accounts</th>
                  <th className="py-3 px-3">Trades</th>
                  <th className="py-3 px-3">Balance</th>
                  <th className="py-3 px-3">Equity</th>
                  <th className="py-3 px-3">Net PnL (Bal %)</th>
                  <th className="py-3 px-3">TP/SL/CTC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-zinc-500">
                      No users found.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isExpanded = expandedUserId === u.profile.id;
                    return (
                      <Fragment key={u.profile.id}>
                        <tr
                          onClick={() => setExpandedUserId(isExpanded ? null : u.profile.id)}
                          className="hover:bg-zinc-900/50 cursor-pointer"
                        >
                          <td className="py-2.5 px-3 font-semibold text-white">
                            <span className="inline-flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              )}
                              <span>{u.profile.full_name || 'Trader'}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-zinc-300">
                            {u.profile.email || u.profile.id.slice(0, 10)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                u.profile.role === 'admin'
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-zinc-800 text-zinc-300'
                              }`}
                            >
                              {u.profile.role || 'user'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">{u.accountsCount}</td>
                          <td className="py-2.5 px-3">{u.tradesCount}</td>
                          <td className="py-2.5 px-3">${u.balance.toLocaleString()}</td>
                          <td className="py-2.5 px-3">${u.equity.toFixed(2)}</td>
                          <td
                            className={`py-2.5 px-3 font-bold ${
                              u.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {u.netPnl >= 0 ? '+' : ''}${u.netPnl.toFixed(2)} ({u.pnlPct >= 0 ? '+' : ''}
                            {u.pnlPct.toFixed(2)}%)
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-emerald-400">{u.tp}</span> /{' '}
                            <span className="text-red-400">{u.sl}</span> /{' '}
                            <span className="text-zinc-300">{u.ctc}</span>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-zinc-950/70">
                            <td colSpan={9} className="p-3.5 space-y-2">
                              <p className="text-[11px] font-semibold text-emerald-400">
                                Accounts ({u.userAccounts.length}) · Total Trades ({u.userTrades.length})
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {u.userAccounts.map((a) => (
                                  <span
                                    key={a.id}
                                    className="rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1 text-[11px]"
                                  >
                                    {getPairLabel(a.account_name)} — ${Number(a.account_size).toLocaleString()}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>
        )}

        {activeTab === 'accounts' && (
          <section className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs min-w-[640px]">
              <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <tr>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-3">Pair Account</th>
                  <th className="py-3 px-3">Balance (USD)</th>
                  <th className="py-3 px-3">Trades</th>
                  <th className="py-3 px-3">Net PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {accounts.map((acc) => {
                  const p = profileLookup.get(acc.user_id);
                  const accTrades = trades.filter((t) => t.account_id === acc.id);
                  const pnl = accTrades.reduce((s, t) => s + Number(t.pnl_amount || 0), 0);
                  return (
                    <tr key={acc.id} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 px-3 font-medium text-white">
                        {p?.full_name || p?.email || acc.user_id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-3">{getPairLabel(acc.account_name)}</td>
                      <td className="py-2.5 px-3">${Number(acc.account_size).toLocaleString()}</td>
                      <td className="py-2.5 px-3">{accTrades.length}</td>
                      <td className={`py-2.5 px-3 font-bold ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {activeTab === 'trades' && (
          <section className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <tr>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Pair</th>
                  <th className="py-3 px-3">Side</th>
                  <th className="py-3 px-3">Risk $</th>
                  <th className="py-3 px-3">RR</th>
                  <th className="py-3 px-3">Result</th>
                  <th className="py-3 px-3">PnL $</th>
                  <th className="py-3 px-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredTrades.map((t) => {
                  const p = profileLookup.get(t.user_id);
                  const pnl = Number(t.pnl_amount || 0);
                  return (
                    <tr key={t.id} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 px-3 font-medium text-white">
                        {p?.full_name || p?.email || t.user_id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-3">{t.trade_date}</td>
                      <td className="py-2.5 px-3">{getPairLabel(t.pair)}</td>
                      <td className="py-2.5 px-3">{t.side}</td>
                      <td className="py-2.5 px-3">${Number(t.risk_amount || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3">{t.rr_ratio}</td>
                      <td className="py-2.5 px-3 font-semibold">{t.result}</td>
                      <td className={`py-2.5 px-3 font-bold ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-400 max-w-[180px] truncate">{t.notes || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </div>
  );
}
