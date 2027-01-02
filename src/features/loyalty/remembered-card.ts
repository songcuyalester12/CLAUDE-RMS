/** Only a convenience: the card's own address is what keeps it. */
const key = "rrms-loyalty-card";

export function rememberCard(card: string | null) {
  try {
    if (card) localStorage.setItem(key, card);
    else localStorage.removeItem(key);
  } catch {
    // Private windows refuse storage; the card still opens from its address.
  }
}

export function rememberedCard(): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
