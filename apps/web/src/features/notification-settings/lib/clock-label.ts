/** "08:00" → "8:00" */
export function clockLabel(time: string): string {
  return time.replace(/^0/, "");
}
