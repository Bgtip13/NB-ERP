import { action, internalQuery } from './_generated/server';
import { internal } from './_generated/api';
import { v, ConvexError } from 'convex/values';
import { getAuthUserId, getAuthSessionId, retrieveAccount, modifyAccountCredentials, invalidateSessions } from '@convex-dev/auth/server';

export const emailOf = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, args) => (await ctx.db.get(args.userId))?.email ?? null,
});

/** Ganti kata sandi sendiri; sesi lain dicabut, sesi ini tetap. */
export const changePassword = action({
  args: { currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const sessionId = await getAuthSessionId(ctx);
    if (!userId || !sessionId) throw new ConvexError('Silakan login untuk melanjutkan.');
    const pw = args.newPassword;
    if (pw.length < 10 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw))
      throw new ConvexError('Kata sandi baru minimal 10 karakter dan harus mengandung huruf serta angka.');
    if (pw === args.currentPassword) throw new ConvexError('Kata sandi baru harus berbeda dari yang lama.');
    const email = await ctx.runQuery(internal.account.emailOf, { userId });
    if (!email) throw new ConvexError('Akun tidak ditemukan.');
    try {
      await retrieveAccount(ctx, { provider: 'password', account: { id: email, secret: args.currentPassword } });
    } catch {
      throw new ConvexError('Kata sandi saat ini salah.');
    }
    await modifyAccountCredentials(ctx, { provider: 'password', account: { id: email, secret: pw } });
    await invalidateSessions(ctx, { userId, except: [sessionId] });
  },
});
