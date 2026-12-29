/** A file's size as people read it: "480 B", "12 KB", "3,4 MB". */
export function fileSize(bytes: number, locale: string) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  const [value, unit] = kb < 1000 ? [kb, "KB"] : [kb / 1024, "MB"];
  return `${new Intl.NumberFormat(locale || "pl", { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)} ${unit}`;
}
