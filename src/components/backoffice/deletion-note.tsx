"use client";

import { addDeletionNoteAction } from "@/app/backoffice/(staff)/eliminacoes/actions";
import { NoteForm } from "./reason-action";

export function DeletionNoteForm({ requestId }: { requestId: string }) {
  return <NoteForm add={(body) => addDeletionNoteAction(requestId, body)} />;
}
