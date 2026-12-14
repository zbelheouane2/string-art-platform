import { RISK_FR, type Risk } from "@/lib/admin/risk";

/** Pastille verte, orange ou rouge, avec la raison principale (survol et lecteurs d'écran). */
export function RiskBadge({ risk }: { risk: Risk }) {
  const main = risk.reasons.filter((r) => !r.startsWith("+")).slice(0, 2).join(" · ");
  return (
    <span className={`a-risk a-risk-${risk.level}`} title={risk.reasons.join("\n") || undefined}>
      {RISK_FR[risk.level]}
      {main && <span className="a-risk-why"> · {main}</span>}
    </span>
  );
}
