/** Who bettr is for: a trading style, the command it starts from, and what bettr does for it. */
export type Story = { bg: string; band: string; who: string; role: string; stat: string; body: string };

export const STORIES: Story[] = [
  { bg: "#fcd116", band: "#a855f7", who: "Memecoin hunter", role: "Spot", stat: "s b this 0.1", body: "Buys the token named in the post it replies to, after the CoinGecko checks pass." },
  { bg: "#14bfe6", band: "#6366f1", who: "Perps trader", role: "Phoenix · Pacifica", stat: "5x", body: "Opens a long with TP, SL or a trailing stop in one post; the best venue price is picked." },
  { bg: "#ff1f5a", band: "#fb7185", who: "Patient buyer", role: "DCA · Orders", stat: "4 buys", body: "Splits a buy over time, or waits for a price or market cap before it fills." },
];
