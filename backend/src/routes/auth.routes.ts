import { logger } from '../services/logger';
import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.model';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { setAuthCookies, clearAuthCookies, ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../utils/cookies';
import { requireAuth, requireConsistentCredentials, extractBearerToken } from '../middleware/auth.middleware';
import { authMeRateLimiter, authLogoutRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validation.middleware';
import { WorkflowSelfHealingService } from '../services/workflowSelfHealing.service';

const router = Router();

// ===== SCHÉMAS VALIDATION ZOD =====

const registerSchema = z.object({
  email: z.string().email('Email invalide'),
  password: z
    .string()
    .min(8, 'Minimum 8 caractères')
    .regex(/[A-Z]/, 'Au moins 1 majuscule requise')
    .regex(/[a-z]/, 'Au moins 1 minuscule requise')
    .regex(/[0-9]/, 'Au moins 1 chiffre requis'),
});

const loginSchema = z.object({
  email: z.string().email('Email invalide'),
  password: z.string().min(1, 'Mot de passe requis'),
});

// Lot L2 : le refresh token peut arriver par le body (clients API historiques)
// OU par le cookie HttpOnly `refresh_token` (navigateur). Champ optionnel SANS
// défaut zod (contrat additif, hash de schéma stable).
const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token requis').optional(),
});

// ===== ROUTES AUTHENTIFICATION =====

/**
 * POST /api/auth/register
 * Inscription d'un nouvel utilisateur
 */
router.post('/register', validateRequest(registerSchema), async (req, res) => {
  try {
    const { email, password } = req.body;

    // Vérifier email unique
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({
        error: 'Email déjà utilisé',
        code: 'EMAIL_EXISTS',
      });
    }

    // Créer utilisateur (password haché automatiquement par pre-save hook)
    const user = new User({
      email: email.toLowerCase(),
      password,
      role: 'user', // CORRECTION: Valeur par défaut explicite
      isActive: true, // CORRECTION: Valeur par défaut explicite
    });
    await user.save();

    // ⭐ SELF-HEALING: Créer le workflow par défaut pour le nouvel utilisateur
    const defaultWorkflow = await WorkflowSelfHealingService.createDefaultWorkflowForNewUser(user.id);
    logger.debug(`✅ [Auth] Default workflow created for user ${user.email}:`, defaultWorkflow.id);

    // Générer tokens JWT
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    // Lot L2 : les tokens partent AUSSI en cookies HttpOnly (persistance
    // zero-secret côté navigateur — aucun token en localStorage).
    setAuthCookies(res, { accessToken, refreshToken });

    logger.debug(`✅ [Auth] User registered: ${user.email}`);

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
      },
      accessToken,
      refreshToken,
    });
  } catch (error) {
    logger.error('[Auth] Register error:', error);
    res.status(500).json({
      error: "Erreur lors de l'inscription",
      code: 'REGISTER_ERROR',
    });
  }
});

/**
 * POST /api/auth/login
 * Connexion utilisateur existant
 */
router.post('/login', validateRequest(loginSchema), async (req, res) => {
  try {
    const { email, password } = req.body;

    // Rechercher utilisateur
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'Email ou mot de passe invalide',
        code: 'INVALID_CREDENTIALS',
      });
    }

    // Vérifier mot de passe
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        error: 'Email ou mot de passe invalide',
        code: 'INVALID_CREDENTIALS',
      });
    }

    // Mettre à jour lastLogin
    user.lastLogin = new Date();
    await user.save();

    // Générer tokens JWT
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    // Lot L2 : cookies HttpOnly en plus du body (contrat body inchangé, additif).
    setAuthCookies(res, { accessToken, refreshToken });

    logger.debug(`✅ [Auth] User logged in: ${user.email}`);

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        lastLogin: user.lastLogin,
      },
      accessToken,
      refreshToken,
    });
  } catch (error) {
    logger.error('[Auth] Login error:', error);
    res.status(500).json({
      error: 'Erreur lors de la connexion',
      code: 'LOGIN_ERROR',
    });
  }
});

/**
 * POST /api/auth/refresh
 * Renouveler l'access token avec un refresh token valide
 */
router.post('/refresh', validateRequest(refreshSchema), async (req, res) => {
  try {
    // Lot L2 : refresh token depuis le body (clients API) OU le cookie HttpOnly.
    const refreshToken: string | undefined = req.body.refreshToken ?? req.cookies?.[REFRESH_TOKEN_COOKIE];
    if (!refreshToken) {
      return res.status(401).json({
        error: 'Refresh token invalide ou expiré',
        code: 'INVALID_REFRESH_TOKEN',
      });
    }

    // Vérifier refresh token
    const payload = verifyRefreshToken(refreshToken);

    // Vérifier que l'utilisateur existe toujours
    const user = await User.findById(payload.sub);
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'Utilisateur invalide ou inactif',
        code: 'INVALID_USER',
      });
    }

    // Générer nouveau access token
    const newAccessToken = generateAccessToken({
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
    });

    // Lot L2 : le nouvel access token est aussi posé en cookie HttpOnly.
    setAuthCookies(res, { accessToken: newAccessToken });

    logger.debug(`🔄 [Auth] Token refreshed for: ${user.email}`);

    res.json({ accessToken: newAccessToken });
  } catch (error) {
    logger.error('[Auth] Refresh error:', error);
    res.status(401).json({
      error: 'Refresh token invalide ou expiré',
      code: 'INVALID_REFRESH_TOKEN',
    });
  }
});

/**
 * GET /api/auth/me
 * Lot L2 : restaure la session navigateur depuis le cookie HttpOnly
 * `access_token` (aucun token lu côté client). Retourne le profil user et un
 * access token frais pour les appels API en Bearer (mémoire uniquement côté
 * front — jamais persisté dans un stockage navigateur).
 */
// Lot R1 (point 5-bis) : le limiteur passe AVANT requireAuth — les 401 anonymes
// sur /me sont aussi comptabilisés (CodeQL missing-rate-limiting + anti-énumération).
router.get('/me', authMeRateLimiter, requireAuth, requireConsistentCredentials, (req, res) => {
  const user = req.user as InstanceType<typeof User>;
  // Lot R1 : le accessToken renvoyé est TOUJOURS celui de la credential qui a
  // authentifié la requête (Bearer prioritaire — s'il est présent et valide,
  // c'est lui qui a passé requireAuth ; sinon c'est le cookie). Jamais de mélange
  // user(Bearer A) + accessToken(cookie B) : requireConsistentCredentials a déjà
  // répondu 401 AUTH_CREDENTIAL_MISMATCH sinon.
  const bearerToken = extractBearerToken(req);
  const cookieToken = req.cookies?.[ACCESS_TOKEN_COOKIE];
  const accessToken =
    bearerToken ??
    (cookieToken && cookieToken.length > 0 ? cookieToken : generateAccessToken({ sub: user.id, email: user.email, role: user.role }));

  res.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
    },
    accessToken,
  });
});

/**
 * POST /api/auth/logout
 * Déconnexion : le serveur supprime les cookies HttpOnly (lot L2) ; le client
 * n'a plus aucun token à supprimer côté stockage navigateur.
 */
router.post('/logout', authLogoutRateLimiter, (req, res) => {
  // lot L2 : rate-limited (CodeQL missing-rate-limiting)
  clearAuthCookies(res);
  logger.debug('👋 [Auth] User logged out');
  res.json({ message: 'Déconnexion réussie' });
});

export default router;
