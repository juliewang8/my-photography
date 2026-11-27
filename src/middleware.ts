import { defineMiddleware } from 'astro:middleware';
import { COOKIE, verifySession } from './lib/auth';

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname } = ctx.url;
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAdminApi = pathname.startsWith('/api/admin/');
  if (!isAdminPage && !isAdminApi) return next();
  if (pathname === '/admin/login') return next();

  if (isAdminApi && ctx.request.method !== 'GET') {
    // Cookie is SameSite=Strict; also reject cross-origin writes outright.
    const origin = ctx.request.headers.get('origin');
    if (origin !== ctx.url.origin) return new Response('Bad origin', { status: 403 });
  }

  if (!(await verifySession(ctx.cookies.get(COOKIE)?.value))) {
    return isAdminApi ? new Response('Unauthorized', { status: 401 }) : ctx.redirect('/admin/login');
  }
  const res = await next();
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex');
  return res;
});
