// Injected at build time by build.ts (env: BETTR_SERVER_URL, BETTR_CLIENT_URL).
declare const __SERVER_URL__: string;
declare const __CLIENT_URL__: string;

export const SERVER_URL = __SERVER_URL__;
export const CLIENT_URL = __CLIENT_URL__;
export const CLIENT_ORIGIN = new URL(CLIENT_URL).origin;
