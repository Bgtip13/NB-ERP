import { query } from './_generated/server';

/** Publik & minimal: hanya untuk layar login (nama perusahaan + apakah setup awal dibutuhkan). */
export const publicInfo = query({
  args: {},
  handler: async (ctx) => {
    const company = await ctx.db.query('companySettings').first();
    const anyUser = await ctx.db.query('users').first();
    return { companyName: company?.name ?? null, needsSetup: !anyUser };
  },
});
