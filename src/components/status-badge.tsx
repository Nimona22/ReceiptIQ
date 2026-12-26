import type { RequestStatus, SubmissionStatus } from "@/lib/demo-store";

type Status = RequestStatus | SubmissionStatus;

const labels: Record<Status, string> = {
  created: "Awaiting payment",
  pending_review: "Pending review",
  manually_confirmed: "Manually confirmed",
  rejected: "Rejected",
};

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`status-badge status-${status}`}>{labels[status]}</span>;
}
