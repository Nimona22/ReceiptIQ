import type { RequestStatus, SubmissionStatus } from "@/lib/demo-store";
import {
  BanIcon,
  CalendarIcon,
  CircleDashedIcon,
  ClockIcon,
  SendIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  XCircleIcon,
  type IconComponent,
} from "@/components/icons";

type Status = RequestStatus | SubmissionStatus;

/**
 * Each status carries its own text label and icon so meaning never depends on
 * color alone. `manually_confirmed` (human review) and `verified` (provider
 * confirmation only) are intentionally distinct in label, icon, and tone.
 */
const statusConfig: Record<Status, { label: string; icon: IconComponent }> = {
  created: { label: "Awaiting payment", icon: CircleDashedIcon },
  submitted: { label: "Submitted", icon: SendIcon },
  pending_review: { label: "Pending review", icon: ClockIcon },
  verified: { label: "Provider status recorded", icon: ShieldCheckIcon },
  manually_confirmed: { label: "Manually confirmed", icon: UserCheckIcon },
  rejected: { label: "Rejected", icon: XCircleIcon },
  expired: { label: "Expired", icon: CalendarIcon },
  cancelled: { label: "Cancelled", icon: BanIcon },
};

export function StatusBadge({ status }: { status: Status }) {
  const { label, icon: Icon } = statusConfig[status];
  return (
    <span
      className={`status-badge status-${status}`}
      title={
        status === "verified"
          ? "The verified status is reserved for authorized live provider confirmation. No live provider is connected; historical records may need review."
          : undefined
      }
    >
      <Icon size={13} strokeWidth={2.1} />
      <span>{label}</span>
    </span>
  );
}

export function getStatusLabel(status: Status): string {
  return statusConfig[status].label;
}
