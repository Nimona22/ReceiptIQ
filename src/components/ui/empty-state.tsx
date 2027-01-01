import type { ReactNode } from "react";
import type { IconComponent } from "@/components/icons";

type EmptyStateProps = {
  icon: IconComponent;
  title: string;
  description: string;
  tone?: "brand" | "success" | "warning" | "danger" | "neutral";
  action?: ReactNode;
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  tone = "brand",
  action,
}: EmptyStateProps) {
  return (
    <div className={`empty-state empty-state-${tone}`}>
      <span className="empty-state-icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}
