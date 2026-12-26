const ADMIN_EMAILS = [
  'maheshtrader5453@gmail.com',
  'tradershahab5453@gmail.com',
];

export function isAdminUser(email?: string | null, role?: string | null): boolean {
  if (role === 'admin') return true;
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}
