import { convexAuthNextjsMiddleware, createRouteMatcher, nextjsMiddlewareRedirect } from '@convex-dev/auth/nextjs/server';

const isLogin = createRouteMatcher(['/login']);

// (Next.js 16: berkas ini bernama proxy.ts, pengganti middleware.ts.)
// Semua halaman wajib login, kecuali /login. (Penegakan sebenarnya tetap di Convex:
// middleware hanya pengalihan UX, bukan batas keamanan.)
export default convexAuthNextjsMiddleware(async (request, { convexAuth }) => {
  const authed = await convexAuth.isAuthenticated();
  if (!isLogin(request) && !authed) return nextjsMiddlewareRedirect(request, '/login');
  if (isLogin(request) && authed) return nextjsMiddlewareRedirect(request, '/');
});

export const config = { matcher: ['/((?!.*\\..*|_next).*)', '/', '/(api|trpc)(.*)'] };
