export const ADMIN_EMAILS = [
  'maheshtrader5453@gmail.com',
  'tradershahab5453@gmail.com',
] as const;

export function isAdminUser(email?: string | null, profileRole?: string | null): boolean {
  const normalizedEmail = (email || '').trim().toLowerCase();
  if (normalizedEmail && ADMIN_EMAILS.some((e) => e.toLowerCase() === normalizedEmail)) {
    return true;
  }
  return profileRole === 'admin';
}
