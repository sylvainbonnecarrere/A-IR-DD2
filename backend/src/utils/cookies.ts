import type { NextFunction, Request, Response } from 'express';

/**
 * Lot L2 (chantier sécurité point 5 / 3c) : persistance des tokens JWT en
 * cookies HttpOnly — plus aucun secret dans `localStorage` côté navigateur.
 *
 * Aucun nouveau dependency (locks non touchés) : parsing minimal du header
 * `Cookie` maison, suffisant pour nos deux cookies d'auth.
 */

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

// Augmentation Express : req.cookies (readonly, peuplé par cookieParserLite).
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- augmentation standard d'Express via declare global
  namespace Express {
    interface Request {
      cookies?: Record<string, string>;
    }
  }
}

/** Parse le header Cookie en dictionnaire clé/valeur (trim, ignore les entrées malformées). */
export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) {
    return cookies;
  }
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) {
      continue;
    }
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(value);
      } catch {
        cookies[key] = value;
      }
    }
  }
  return cookies;
}

/** Middleware Express : attache `req.cookies` (compatible signature cookie-parser). */
export function cookieParserLite(req: Request, _res: Response, next: NextFunction): void {
  req.cookies = parseCookieHeader(req.headers.cookie);
  next();
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    // Dev : front (127.0.0.1:4000) et back (localhost:3001) sont sur le même
    // site en pratique via localhost ; 'lax' suffit pour les appels API top-level
    // et fetch same-site. Prod : FRONTEND_URL same-origin => 'lax' OK.
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

/** Pose les cookies HttpOnly access_token / refresh_token (refresh optionnel). */
export function setAuthCookies(res: Response, tokens: { accessToken: string; refreshToken?: string }): void {
  // Access token : durée de vie = 1h (aligné JWT expiration par défaut).
  res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    ...baseCookieOptions(),
    maxAge: 60 * 60 * 1000,
  });
  if (tokens.refreshToken) {
    // Refresh token : 7d (aligné JWT refreshExpiration par défaut).
    res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
      ...baseCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
}

/** Supprime les cookies d'auth (logout). */
export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_TOKEN_COOKIE, { ...baseCookieOptions(), maxAge: undefined });
  res.clearCookie(REFRESH_TOKEN_COOKIE, { ...baseCookieOptions(), maxAge: undefined });
}

/** Lit un cookie d'auth depuis la requête (undefined si absent). */
export function getAuthCookie(req: Request, name: string): string | undefined {
  return req.cookies?.[name];
}
