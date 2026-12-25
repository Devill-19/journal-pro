'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase, ACCOUNT_SIZES } from '@/lib/supabase';
import { Plus, LogOut, Shield, Trash2, Download, TrendingUp, Wallet, X } from 'lucide-react';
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
}

export default function MainDashboard() {
  const router = useRouter();
  const [userEmail, setUserEmail] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Account Modal
  const [showModal, setShowModal] = useState(false);
  const [accountName, setAccountName] = useState('Account 1');
  const [accountSize, setAccountSize] = useState<number>(5000);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      router.push('/login');
      return;
    }

    setUserEmail(session.user.email || '');

    // Check Admin Role
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', session.user.id)
      .single();

    if (profile?.role === 'admin') {
      setIsAdmin(true);
    }

    // Fetch Accounts
    const { data: accData } = await supabase
      .from('trading_accounts')
      .select('*')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: true });

    const loadedAccounts = accData || [];
    setAccounts(loadedAccounts);
    setAccountName(`Account ${loadedAccounts.length + 1}`);

    // Fetch All User Trades for live PnL calculation
    const { data: tradeData } = await supabase
      .from('trades')
      .select('*')
      .eq('user_id', session.user.id)
      .order('trade_date', { ascending: true });

    setTrades(tradeData || []);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const finalName = accountName.trim() || `Account ${accounts.length + 1}`;
      const { error } = await supabase.from('trading_accounts').insert({
        user_id: session.user.id,
        account_name: finalName,
        account_size: accountSize,
      });

      if (error) throw error;
      setShowModal(false);
      await loadData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to create account');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteAccount = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete "${name}" and all its trades?`)) return;
    await supabase.from('trading_accounts').delete().eq('id', id);
    await loadData();
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/login');
  };

  const getAccountStats = (acc: Account) => {
    const accTrades = trades.filter((t) => t.account_id === acc.id);
    const totalPnl = accTrades.reduce((sum, t) => sum + Number(t.pnl_amount || 0), 0);
    const wins = accTrades.filter((t) => t.result === 'TP').length;
    const losses = accTrades.filter((t) => t.result === 'SL').length;
    const ctc = accTrades.filter((t) => t.result === 'CTC').length;
    const percent = acc.account_size > 0 ? (totalPnl / acc.account_size) * 100 : 0;
    const equity = acc.account_size + totalPnl;
    return { count: accTrades.length, totalPnl, wins, losses, ctc, percent, equity, accTrades };
  };

  const exportAllAccountsPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('journal-pro - All Accounts Summary', 14, 18);
    doc.setFontSize(10);
    doc.text(`User: ${userEmail} | Generated: ${new Date().toLocaleDateString()}`, 14, 25);

    const rows = accounts.map((acc, idx) => {
      const s = getAccountStats(acc);
      return [
        idx + 1,
        acc.account_name,
        `$${acc.account_size.toLocaleString()}`,
        `$${s.equity.toFixed(2)}`,
        `${s.totalPnl >= 0 ? '+' : ''}$${s.totalPnl.toFixed(2)}`,
        `${s.percent >= 0 ? '+' : ''}${s.percent.toFixed(2)}%`,
        `${s.wins}W / ${s.losses}L / ${s.ctc}C`,
      ];
    });

    autoTable(doc, {
      startY: 32,
      head: [['#', 'Account', 'Initial Size', 'Equity', 'Net PnL', 'Return %', 'W / L / CTC']],
      body: rows,
    });

    doc.save('journal-pro-all-accounts.pdf');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-white flex items-center justify-center">
        <p className="text-sm text-zinc-400">Loading your dashboard...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-zinc-800 bg-[#111114] px-4 py-3 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight">journal-pro</h1>
            <p className="text-[11px] text-zinc-400 truncate max-w-[160px] sm:max-w-xs">{userEmail}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <Link
              href="/admin"
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-400 hover:bg-amber-500/20"
            >
              <Shield className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Admin Panel</span>
            </Link>
          )}
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-xl font-bold">Trading Accounts</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Select an account to open its 7-pair journal or create a new one.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {accounts.length > 0 && (
              <button
                onClick={exportAllAccountsPDF}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <Download className="w-4 h-4" />
                Export All PDF
              </button>
            )}
            <button
              onClick={() => {
                setAccountName(`Account ${accounts.length + 1}`);
                setAccountSize(5000);
                setShowModal(true);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-black hover:bg-emerald-400 transition"
            >
              <Plus className="w-4 h-4" />
              New Account
            </button>
          </div>
        </div>

        {/* Accounts Grid */}
        {accounts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111114] p-10 text-center">
            <Wallet className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
            <h3 className="text-base font-semibold mb-1">No Accounts Yet</h3>
            <p className="text-xs text-zinc-400 mb-4">
              Click the + button to create your first USD trading account ($5K, $10K, $25K, or $50K).
            </p>
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-black hover:bg-emerald-400"
            >
              <Plus className="w-4 h-4" />
              Create Account 1
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.map((acc) => {
              const s = getAccountStats(acc);
              const isProfit = s.totalPnl >= 0;
              return (
                <div
                  key={acc.id}
                  className="group relative rounded-2xl border border-zinc-800 bg-[#111114] p-5 hover:border-emerald-500/50 transition flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div>
                        <h3 className="text-base font-bold text-white">{acc.account_name}</h3>
                        <p className="text-xs text-zinc-400">
                          Size: <span className="text-zinc-200 font-medium">${acc.account_size.toLocaleString()} USD</span>
                        </p>
                      </div>
                      <button
                        onClick={() => handleDeleteAccount(acc.id, acc.account_name)}
                        className="text-zinc-500 hover:text-red-400 p-1"
                        title="Delete Account"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-900/70 border border-zinc-800/80 p-3 mb-4">
                      <div>
                        <p className="text-[11px] text-zinc-400">Current Equity</p>
                        <p className="text-sm font-bold text-white">${s.equity.toFixed(2)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-zinc-400">Net PnL</p>
                        <p className={`text-sm font-bold ${isProfit ? 'text-emerald-400' : 'text-red-400'}`}>
                          {isProfit ? '+' : ''}${s.totalPnl.toFixed(2)} ({isProfit ? '+' : ''}{s.percent.toFixed(2)}%)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-4">
                      <span>Trades: <strong className="text-zinc-200">{s.count}</strong></span>
                      <span>
                        <span className="text-emerald-400">{s.wins}W</span> /{' '}
                        <span className="text-red-400">{s.losses}L</span> /{' '}
                        <span className="text-zinc-300">{s.ctc}C</span>
                      </span>
                    </div>
                  </div>

                  <Link
                    href={`/account/${acc.id}`}
                    className="w-full text-center rounded-lg bg-zinc-800 hover:bg-emerald-500 hover:text-black py-2 text-xs font-semibold transition"
                  >
                    Open Journal →
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Create Account Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#111114] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">Create New Account</h3>
              <button onClick={() => setShowModal(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAccount} className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Account Name</label>
                <input
                  type="text"
                  required
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="Account 1"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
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
                      ${(size / 1000)}K USD
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-sm font-semibold text-black transition disabled:opacity-50"
              >
                {creating ? 'Creating...' : 'Create Account'}
              </button>
            </form>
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
