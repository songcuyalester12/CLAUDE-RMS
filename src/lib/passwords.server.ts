// No 0/o, 1/l/i: these get mixed up when a password is written on paper.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** A one-time password such as "k7mq-x3tv-9wbd-hp4n", to be replaced at first login. */
export function temporaryPassword(): string {
  const letters: string[] = [];
  while (letters.length < 16) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // Skip the uneven tail so every character is equally likely.
      if (byte < 248 && letters.length < 16) letters.push(ALPHABET[byte % ALPHABET.length] ?? "x");
    }
  }
  return (letters.join("").match(/.{4}/g) ?? []).join("-");
}
