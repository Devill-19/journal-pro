import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

let clientInstance: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient {
  if (clientInstance) return clientInstance;

  if (!supabaseUrl || !supabaseAnonKey) {
    // Build-time fallback so static prerendering doesn't throw before env vars are read
    return createClient('https://placeholder.supabase.co', 'placeholder-anon-key', {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'journal-pro-auth',
    },
  });

  return clientInstance;
}

export const supabase: SupabaseClient = getSupabaseClient();

export const ACCOUNT_SIZES = [5000, 10000, 25000, 50000] as const;

export const RR_OPTIONS = [
  '1:0.5',
  '1:1',
  '1:1.5',
  '1:2',
  '1:2.5',
  '1:3',
  '1:4',
  '1:5',
] as const;

export const PAIRS = [
  { key: 'UK100_5M', label: 'UK 100 5m', menuLabel: 'UK 100 (5m)' },
  { key: 'US100_5M', label: 'US 100 5m', menuLabel: 'US 100 (5m)' },
  { key: 'UK100_30M', label: 'UK 100 30m', menuLabel: 'UK 100 (30m)' },
  { key: 'US100_30M', label: 'US 100 30m', menuLabel: 'US 100 (30m)' },
  { key: 'ETH', label: 'ETH', menuLabel: 'ETH' },
  { key: 'US30', label: 'US30', menuLabel: 'US30' },
  { key: 'GER40', label: 'GER40', menuLabel: 'GER40' },
  { key: 'GOLD', label: 'GOLD', menuLabel: 'GOLD' },
  { key: 'BTC', label: 'BTC', menuLabel: 'BTC' },
] as const;
