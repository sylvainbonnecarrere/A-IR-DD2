import DOMPurify, { type Config } from 'dompurify';

// US-SEC-07 (J8-SEC) : wrapper DOMPurify partagé — point d'entrée UNIQUE pour
// tout rendu de HTML/URL généré par LLM. Aucun composant ne doit appeler
// DOMPurify directement ni utiliser `dangerouslySetInnerHTML` hors de ce wrapper
// (garde-fou CI : scripts/ci/guard-sanitized-render.mjs).

const STRICT_CONFIG: Config = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true },
  FORBID_TAGS: [
    'script',
    'style',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'applet',
    'link',
    'meta',
    'base',
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'option',
    'audio',
    'video',
    'source',
    'track',
    'foreignObject',
  ],
  FORBID_ATTR: ['style'],
  ALLOW_DATA_ATTR: false,
  SANITIZE_DOM: true,
  WHOLE_DOCUMENT: false,
  RETURN_DOM: false,
};

let hookRegistered = false;

function ensureLinkHook(): void {
  if (hookRegistered) {
    return;
  }
  hookRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

/**
 * Sanitize une chaîne HTML (ex. rendu Markdown -> HTML d'un contenu LLM).
 * Config stricte : pas de `on*` (DOMPurify par défaut), pas de `javascript:`
 * (regexp d'URI par défaut), SVG sanitizé via le profile `svg`, pas d'attribut
 * `style`, pas de `data-*`. Toute balise hors profils html/svg est retirée.
 */
export function sanitizeHtml(dirty: string | null | undefined): string {
  if (typeof dirty !== 'string' || dirty.length === 0) {
    return '';
  }
  ensureLinkHook();
  return DOMPurify.sanitize(dirty, STRICT_CONFIG);
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:', 'blob:']);
const DATA_IMAGE_RE = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i;

/**
 * Sanitize une URL issue d'un contenu LLM (grounding web/maps, vidéo générée,
 * média) destinée à un `href`/`src`. Retourne '' si le protocole est interdit
 * (`javascript:`, `data:text/html`, `vbscript:`, `file:`... y compris obfusqué
 * par espaces/contrôle — le parseur URL les normalise avant le test).
 * Autorisés : http(s), mailto, tel, blob: (object URLs locaux), les URLs
 * relatives (sans schéma, hors `//host` protocol-relative), et `data:image/*;base64,`
 * (seul data: autorisé, uniquement pour des images).
 */
export function sanitizeUrl(value: string | null | undefined): string {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('//')) {
    return '';
  }
  if (DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  // Les navigateurs ignorent \t \n \r dans les URL avant de parser le schéma :
  // on teste le schéma sur la valeur débarrassée de ces caractères (anti-obfuscation).
  const noTabs = trimmed.replace(/[\t\n\r]/g, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(noTabs)) {
    let protocol: string;
    try {
      protocol = new URL(noTabs).protocol.toLowerCase();
    } catch {
      return '';
    }
    return ALLOWED_PROTOCOLS.has(protocol) ? trimmed : '';
  }
  // Sans schéma : URL relative autorisée, sauf si un ':' apparaît avant le premier
  // '/', '?' ou '#' (schéma obfusqué refusé par sécurité).
  if (/^[^/?#]*:/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

const IMAGE_MIME_RE = /^image\/[a-z0-9.+-]+$/i;

/**
 * Construit une URL `data:` image à partir d'un mimeType + base64 fournis par un
 * LLM/service. Retourne '' si le mimeType n'est pas une image (un `data:` non-image
 * ne doit jamais atteindre un attribut `src`).
 */
export function sanitizeDataImageUrl(mimeType: string | null | undefined, base64Data: string | null | undefined): string {
  if (typeof mimeType !== 'string' || !IMAGE_MIME_RE.test(mimeType.trim())) {
    return '';
  }
  if (typeof base64Data !== 'string' || base64Data.length === 0) {
    return '';
  }
  return `data:${mimeType.trim().toLowerCase()};base64,${base64Data}`;
}
