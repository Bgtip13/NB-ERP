import { ConvexError } from 'convex/values';
import { getAuthUserId } from '@convex-dev/auth/server';
import { QueryCtx, MutationCtx } from './_generated/server';
import { Doc } from './_generated/dataModel';
import { AccessProfile, PermissionAction, hasPermission } from './permissionCatalog';

type Ctx = QueryCtx | MutationCtx;

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Perbandingan string waktu-konstan (untuk kode setup/aktivasi). */
export function safeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function generateActivationCode(): string {
  // 12 karakter, tanpa karakter ambigu (0/O, 1/I/L); sumber acak kriptografis.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes).map(b => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export async function getActiveUserOrNull(ctx: Ctx): Promise<Doc<'users'> | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user || !user.isActive) return null;
  return user;
}

export async function requireActiveUser(ctx: Ctx): Promise<Doc<'users'>> {
  const user = await getActiveUserOrNull(ctx);
  if (!user) throw new ConvexError('Silakan login untuk melanjutkan.');
  return user;
}

export async function loadAccessProfile(ctx: Ctx, user: Doc<'users'>): Promise<AccessProfile> {
  if (user.accessType === 'administrator') return { accessType: 'administrator', modules: [], permissions: [] };
  if (!user.accessGroupId) return { accessType: 'operator', modules: [], permissions: [] };
  const group = await ctx.db.get(user.accessGroupId);
  if (!group) return { accessType: 'operator', modules: [], permissions: [] };
  return { accessType: 'operator', modules: group.modules, permissions: group.permissions };
}

/** Wajib login + izin spesifik. Mengembalikan user dan profil akses. */
export async function requirePermission(ctx: Ctx, resource: string, action: PermissionAction) {
  const user = await requireActiveUser(ctx);
  const profile = await loadAccessProfile(ctx, user);
  if (!hasPermission(profile, resource, action)) {
    throw new ConvexError('Anda tidak memiliki hak akses untuk tindakan ini.');
  }
  return { user, profile };
}

/** Wajib login + izin salah satu dari daftar (mis. log aktivitas dapat dibuka dari dua menu). */
export async function requireAnyPermission(ctx: Ctx, checks: [string, PermissionAction][]) {
  const user = await requireActiveUser(ctx);
  const profile = await loadAccessProfile(ctx, user);
  if (!checks.some(([resource, action]) => hasPermission(profile, resource, action))) {
    throw new ConvexError('Anda tidak memiliki hak akses untuk tindakan ini.');
  }
  return { user, profile };
}

/** Khusus administrator (pengelolaan pengguna, seed, dsb.). */
export async function requireAdministrator(ctx: Ctx) {
  const user = await requireActiveUser(ctx);
  if (user.accessType !== 'administrator') throw new ConvexError('Hanya administrator yang dapat melakukan tindakan ini.');
  return user;
}

export function assertSafeMinor(value: number, field: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new ConvexError(`${field} harus berupa bilangan bulat rupiah yang valid.`);
}

export function isValidISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
export function isPlausibleEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
