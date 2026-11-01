import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { AGT_STATE_LABELS, type AgtDocumentState } from "@/modules/agt/submission/state-machine";

const TONES: Record<AgtDocumentState, StatusTone> = {
  draft: "neutral",
  issued_pending_submission: "warning",
  submitted: "info",
  pending_validation: "info",
  validated: "success",
  rejected: "danger",
  correction_required: "danger",
  cancelled: "neutral",
};

/**
 * Estado fiscal de um documento. Recebe SEMPRE o estado persistido — nunca um
 * valor calculado no cliente. "Validado pela AGT" só aparece com `validated`.
 */
export function AgtStatusBadge({ state }: { state: AgtDocumentState }) {
  return <StatusBadge tone={TONES[state]}>{AGT_STATE_LABELS[state]}</StatusBadge>;
}
