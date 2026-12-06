import { ConvexError } from 'convex/values';
import { convexAuth } from '@convex-dev/auth/server';
import { Password } from '@convex-dev/auth/providers/Password';
import type { MutationCtx } from './_generated/server';
import { isPlausibleEmail, normalizeEmail, safeEqual, sha256Hex } from './lib';

/**
 * Autentikasi NB ERP (satu deployment = satu perusahaan).
 *
 * Model akses TERTUTUP — tidak ada pendaftaran bebas:
 *  1. Pengguna PERTAMA di deployment kosong menjadi Administrator, hanya dengan
 *     kode setup (env Convex `SETUP_CODE`) milik pemilik deployment.
 *  2. Pengguna berikutnya didaftarkan Administrator (Pengaturan → Pengguna),
 *     lalu mengaktifkan akun sendiri dengan email tsb + kode aktivasi sekali pakai.
 */
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      profile(params) {
        const email = normalizeEmail(String(params.email ?? ''));
        if (!isPlausibleEmail(email)) throw new ConvexError('Format email tidak valid.');
        return {
          email,
          name: params.name ? String(params.name).trim().slice(0, 120) : undefined,
          // Field di bawah hanya dibaca createOrUpdateUser, tidak disimpan ke users.
          setupCode: params.setupCode ? String(params.setupCode) : undefined,
          activationCode: params.activationCode ? String(params.activationCode).trim().toUpperCase() : undefined,
          companyName: params.companyName ? String(params.companyName).trim().slice(0, 160) : undefined,
        } as any;
      },
      validatePasswordRequirements(password: string) {
        if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          throw new ConvexError('Kata sandi minimal 10 karakter dan harus mengandung huruf serta angka.');
        }
      },
    }),
  ],
  callbacks: {
    async createOrUpdateUser(rawCtx, args) {
      // Callback bertipe AnyDataModel; sempitkan ke skema NB ERP agar pemeriksaan tipe berlaku.
      const db = (rawCtx as unknown as MutationCtx).db;
      // Login ke akun yang sudah ada: pastikan masih aktif.
      if (args.existingUserId) {
        const user = await db.get(args.existingUserId);
        if (!user || !(user as any).isActive) throw new ConvexError('Akun dinonaktifkan. Hubungi administrator.');
        return args.existingUserId;
      }

      const profile = args.profile as { email: string; name?: string; setupCode?: string; activationCode?: string; companyName?: string };
      const email = profile.email;
      const now = Date.now();
      const anyUser = await db.query('users').first();

      // --- Bootstrap: administrator pertama ---
      if (!anyUser) {
        const expected = process.env.SETUP_CODE;
        if (!expected || expected.length < 12) {
          throw new ConvexError('Instalasi belum dikonfigurasi: set variabel lingkungan SETUP_CODE (min. 12 karakter) pada deployment Convex ini.');
        }
        if (!profile.setupCode || !safeEqual(profile.setupCode, expected)) throw new ConvexError('Kode setup tidak valid.');
        const id = await db.insert('users', {
          name: profile.name || 'Administrator', email, accessType: 'administrator',
          isActive: true, activatedAt: now, createdAt: now,
        });
        const settings = await db.query('companySettings').first();
        if (!settings) {
          await db.insert('companySettings', {
            name: profile.companyName || process.env.COMPANY_NAME || 'Perusahaan Baru',
            currency: 'IDR', timezone: process.env.COMPANY_TIMEZONE || 'Asia/Jakarta',
            fiscalYearStartMonth: 1, updatedAt: now,
          });
        }
        await db.insert('auditLogs', { actorId: id, action: 'bootstrap', entityType: 'user', entityId: id, afterJson: JSON.stringify({ email, accessType: 'administrator' }), createdAt: now });
        return id;
      }

      // --- Aktivasi pengguna yang didaftarkan administrator ---
      const invited = await db.query('users').withIndex('email', q => q.eq('email', email)).unique();
      // Pesan sengaja seragam agar email terdaftar tidak bisa ditebak.
      const deny = () => new ConvexError('Email atau kode aktivasi tidak valid, atau sudah kedaluwarsa. Hubungi administrator.');
      if (!invited || !invited.isActive || invited.activatedAt || !invited.activationHash || !profile.activationCode) throw deny();
      if (invited.activationExpiresAt && invited.activationExpiresAt < now) throw deny();
      const given = await sha256Hex(profile.activationCode);
      if (!safeEqual(given, invited.activationHash)) throw deny();

      await db.patch(invited._id, {
        activatedAt: now, activationHash: undefined, activationExpiresAt: undefined,
        name: invited.name || profile.name || email,
      });
      await db.insert('auditLogs', { actorId: invited._id, action: 'activate', entityType: 'user', entityId: invited._id, createdAt: now });
      return invited._id;
    },
  },
});
