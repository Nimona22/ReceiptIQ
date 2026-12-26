import type { RequestStatus, SubmissionStatus } from "@/lib/demo-store";

type Status = RequestStatus | SubmissionStatus;

const labels: Record<Status, string> = {
  created: "Awaiting payment",
  submitted: "Submitted",
  pending_review: "Pending review",
  verified: "Provider verified",
  manually_confirmed: "Manually confirmed",
  rejected: "Rejected",
  expired: "Expired",
  cancelled: "Cancelled",
};

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`status-badge status-${status}`}>{labels[status]}</span>;
}
