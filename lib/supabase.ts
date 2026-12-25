import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export const PAIRS = [
  { key: 'UK100_5M', label: 'UK 100 5m', menuLabel: 'UK 100 5m Data' },
  { key: 'US100_5M', label: 'US 100 5m', menuLabel: 'US 100 5m Data' },
  { key: 'UK100_30M', label: 'UK 100 30m', menuLabel: 'UK 100 30m Data' },
  { key: 'US100_30M', label: 'US 100 30m', menuLabel: 'US 100 30m Data' },
  { key: 'ETH', label: 'Ethereum', menuLabel: 'Ethereum Data' },
  { key: 'US30', label: 'US 30', menuLabel: 'US 30 Data' },
  { key: 'GER40', label: 'GER 40', menuLabel: 'GER 40 Data' },
  { key: 'GOLD', label: 'Gold', menuLabel: 'Gold Data' },
  { key: 'BTC', label: 'BTC', menuLabel: 'BTC Data' },
] as const;

export const RR_OPTIONS = [
  '-1:1', '0:0', '1:1', '1:2', '1:3', '1:5', '1:8', '1:9', '1:10'
] as const;

export const ACCOUNT_SIZES = [5000, 10000, 25000, 50000] as const;
