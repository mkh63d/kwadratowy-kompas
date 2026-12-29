// These would queue work that nothing carries out yet. The CLI is not limited.
export function cannotTurnOn(key: string): boolean {
  return key === "ai" || key.startsWith("discord");
}
