// Many chats end with the user's "dzięki" after the admin's answer. Such a message needs no
// answer, so it doesn't put the chat back on the waiting list (src/lib/support.ts). Only
// thanks count: a bare "ok" may answer the admin's question, and then there's work to do.

const THANKS = new Set(["dzieki", "dzieks", "dzienki", "dziekuje", "thx", "thanks", "thank"]);
const AROUND = new Set([
  ...["ok", "oki", "okej", "super", "git", "bardzo", "wielkie", "slicznie", "jeszcze", "raz", "za", "pomoc", "odpowiedz", "szybka", "juz", "dziala", "wszystko"],
  ...["you", "so", "very", "much", "a", "lot", "for", "the", "your", "help", "it", "works", "now", "great"],
]);

/** Whether a message only says thanks (or is only a thumbs-up or a heart). */
export function onlyThanks(text: string) {
  if (text.includes("?")) return false;
  const words = text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/gu);
  if (!words) return /[👍🙏❤♥💚😊😁🫡]/u.test(text);
  return words.some((w) => THANKS.has(w)) && words.every((w) => THANKS.has(w) || AROUND.has(w));
}
