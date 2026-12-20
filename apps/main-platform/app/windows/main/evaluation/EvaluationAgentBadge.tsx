import { Brain } from "lucide-react";
export function EvaluationAgentBadge({
  agentId,
  compact = false,
}: {
  agentId: string | null | undefined;
  compact?: boolean;
}) {
  const meta = {
    tone: agentId ? "safe" : "warning",
    label: agentId ? "自训模型 · " + agentId.slice(0, 12) : "权重未就绪",
    shortLabel: "STG-NF",
  };
  const Icon = Brain;
  return (
    <span
      className={`evaluation-agent-badge is-${meta.tone} ${compact ? "is-compact" : ""}`}
      title={meta.label}
    >
      <Icon size={compact ? 13 : 14} aria-hidden="true" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
