export function formatDecisionTime(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return "<1 min";
  if (seconds < 3600) return Math.round(seconds / 60) + " min";
  return Math.round(seconds / 360) / 10 + " h";
}
