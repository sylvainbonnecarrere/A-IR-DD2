/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_BACKEND_URL: string
    /** US-J9-19 : allowlist publique (non secrète) de hostnames LLM locaux LAN. */
    readonly VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS?: string
}

interface ImportMeta {
    readonly env: ImportMetaEnv
}

/** US-J9-19 : injecté par `define` dans vite.config.ts (build Vite uniquement). */
declare const __LOCAL_ENDPOINT_ALLOWED_HOSTS__: string | undefined
