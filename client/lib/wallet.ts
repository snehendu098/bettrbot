/** Solana address: base58 (no 0, O, I, l), 32–44 chars. */
export const isSolanaAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
