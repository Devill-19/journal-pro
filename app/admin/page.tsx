'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { ArrowLeft, Shield, Users, Wallet, BarChart3, RefreshCw, LogOut } from 'lucide-react';

interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  created_at: string;
}

interface Account {
  id: string;
  user_id: string;
  account_name: string;
  account_size: number;
  created_at: string;
}

interface Trade {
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
  created_at: string;
}

export default function AdminPanelPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [adminEmail, setAdminEmail] = useState('');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [search, setSearch] = useState('');

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      router.push('/login');
      return;
    }

    const { data: myProfile } = await supabase
      .from('profiles')
      .select('role, email')
      .eq('id', session.user.id)
      .single();

    if (myProfile?.role !== 'admin') {
      router.push('/');
      return;
    }

    setAdminEmail(myProfile.email || session.user.email || '');

    const [{ data: pData }, { data: aData }, { data: tData }] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('trading_accounts').select('*').order('created_at', { ascending: false }),
      supabase.from('trades').select('*').order('created_at', { ascending: false }),
    ]);

    setProfiles(pData || []);
    setAccounts(aData || []);
    setTrades(tData || []);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/login');
  };

  const filteredProfiles = profiles.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.email.toLowerCase().includes(q) ||
      (p.full_name || '').toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center text-sm text-zinc-400">
        Loading Admin Panel...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-zinc-800 bg-[#111114] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-300 hover:border-amber-500/40"
            title="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-amber-400" />
            <div>
              <h1 className="text-sm sm:text-base font-bold leading-tight">journal-pro Admin Panel</h1>
              <p className="text-[11px] text-zinc-400 truncate max-w-[180px] sm:max-w-xs">{adminEmail}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadAdminData}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/20"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Top Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
              <Users className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">Total Users</p>
              <p className="text-xl font-bold">{profiles.length}</p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">Total Trading Accounts</p>
              <p className="text-xl font-bold">{accounts.length}</p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center">
              <BarChart3 className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">Total Journal Entries</p>
              <p className="text-xl font-bold">{trades.length}</p>
            </div>
          </div>
        </div>

        {/* Users Table */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Registered Users</h2>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user by name or email..."
              className="w-full sm:w-64 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <tr>
                  <th className="py-3 px-3">Name</th>
                  <th className="py-3 px-3">Email</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Accounts</th>
                  <th className="py-3 px-3">Trades</th>
                  <th className="py-3 px-3">Pairs Used</th>
                  <th className="py-3 px-3">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredProfiles.map((p) => {
                  const userAccs = accounts.filter((a) => a.user_id === p.id);
                  const userTrades = trades.filter((t) => t.user_id === p.id);
                  const pairsUsed = Array.from(new Set(userTrades.map((t) => t.pair)));

                  return (
                    <tr key={p.id} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 px-3 font-medium text-white">
                        {p.full_name || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-300">{p.email}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            p.role === 'admin'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {p.role}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{userAccs.length}</td>
                      <td className="py-2.5 px-3 font-semibold text-emerald-400">
                        {userTrades.length}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-400">
                        {pairsUsed.length > 0 ? pairsUsed.join(', ') : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-400">
                        {new Date(p.created_at).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Trades Across All Users */}
        <section className="space-y-3">
          <h2 className="text-lg font-bold">All Recent Journal Entries</h2>
          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <tr>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-3">Account</th>
                  <th className="py-3 px-3">Pair</th>
                  <th className="py-3 px-3">Side</th>
                  <th className="py-3 px-3">Risk $</th>
                  <th className="py-3 px-3">RR</th>
                  <th className="py-3 px-3">Result</th>
                  <th className="py-3 px-3">PnL $</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {trades.slice(0, 50).map((t) => {
                  const u = profiles.find((p) => p.id === t.user_id);
                  const a = accounts.find((acc) => acc.id === t.account_id);
                  return (
                    <tr key={t.id} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 px-3">{t.trade_date}</td>
                      <td className="py-2.5 px-3 text-zinc-300">{u?.email || 'Unknown'}</td>
                      <td className="py-2.5 px-3 text-zinc-400">{a?.account_name || '—'}</td>
                      <td className="py-2.5 px-3 font-medium">{t.pair}</td>
                      <td className="py-2.5 px-3">{t.side}</td>
                      <td className="py-2.5 px-3">${Number(t.risk_amount).toFixed(2)}</td>
                      <td className="py-2.5 px-3">{t.rr_ratio}</td>
                      <td className="py-2.5 px-3 font-semibold">{t.result}</td>
                      <td
                        className={`py-2.5 px-3 font-bold ${
                          Number(t.pnl_amount) >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {Number(t.pnl_amount) >= 0 ? '+' : ''}${Number(t.pnl_amount).toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
                {trades.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-zinc-500">
                      No journal entries logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="py-4 text-center text-xs font-medium tracking-wide text-zinc-200 border-t border-zinc-900">
        Created by Mahesh Dhakad
      </footer>
    </div>
  );
}
