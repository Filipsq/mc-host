export const TOAST_EVENT = "ui-toast";

export type Toast = { text: string; /** Something that didn't work, in red. */ bad?: boolean };

/** A short "it's done" (or "it didn't work") note at the bottom of the screen, shown by UiFeel.tsx. */
export const toast = (text: string, bad = false) => window.dispatchEvent(new CustomEvent<Toast>(TOAST_EVENT, { detail: { text, bad } }));
