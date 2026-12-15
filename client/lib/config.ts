export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";
export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
export const PRIVY_SIGNER_ID = process.env.NEXT_PUBLIC_PRIVY_SIGNER_ID ?? "";
export const BOT_USERNAME = "bettrbot0";
export const accountUrl = (address: string) => `https://solscan.io/account/${address}`;
export const txUrl = (signature: string) => `https://solscan.io/tx/${signature}`;
export const postUrl = (tweetId: string) => `https://x.com/i/status/${tweetId}`;
export const EXTENSION_ID = process.env.NEXT_PUBLIC_EXTENSION_ID ?? "fegjedaehcnbpaankbikadcbjhcpnfng";
