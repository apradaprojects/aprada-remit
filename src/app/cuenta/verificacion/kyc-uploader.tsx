"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, FileUp, Loader2, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/components/form/action-state";
import { KYC_FILE_KINDS, KYC_FILE_LABELS, MAX_UPLOAD_BYTES, type KycFileKind } from "@/modules/kyc/files";
import { submitVerificationAction } from "./actions";

type Slot = { status: "idle" | "uploading" | "done" | "error"; path?: string; name?: string; error?: string };

export function KycUploader() {
  const [slots, setSlots] = useState<Record<KycFileKind, Slot>>({
    document_front: { status: "idle" },
    document_back: { status: "idle" },
    selfie: { status: "idle" },
  });
  const [state, action, pending] = useActionState<ActionState, FormData>(submitVerificationAction, {});

  async function upload(kind: KycFileKind, file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setSlots((s) => ({ ...s, [kind]: { status: "error", error: "Máximo 10 MB." } }));
      return;
    }
    setSlots((s) => ({ ...s, [kind]: { status: "uploading", name: file.name } }));
    const body = new FormData();
    body.set("kind", kind);
    body.set("file", file);
    try {
      const res = await fetch("/api/kyc/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Error al subir el fichero.");
      setSlots((s) => ({ ...s, [kind]: { status: "done", path: json.path, name: file.name } }));
    } catch (e) {
      setSlots((s) => ({ ...s, [kind]: { status: "error", error: (e as Error).message } }));
    }
  }

  const files = KYC_FILE_KINDS.filter((k) => slots[k].status === "done").map((k) => ({ kind: k, path: slots[k].path! }));
  const ready = slots.document_front.status === "done" && slots.selfie.status === "done";

  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;

  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <div className="grid gap-4 md:grid-cols-3">
        {KYC_FILE_KINDS.map((kind) => {
          const slot = slots[kind];
          return (
            <div key={kind} className="rounded-lg border bg-white p-4">
              <Label htmlFor={`file-${kind}`} className="mb-2 block">
                {KYC_FILE_LABELS[kind]} {kind === "document_back" && <span className="text-muted-foreground">(si aplica)</span>}
              </Label>
              <input
                id={`file-${kind}`}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                capture={kind === "selfie" ? "user" : undefined}
                onChange={(e) => upload(kind, e.target.files?.[0])}
                className="block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-2 file:text-sm file:font-medium"
              />
              <p className="mt-2 flex items-center gap-1.5 text-xs" aria-live="polite">
                {slot.status === "uploading" && <><Loader2 className="size-3.5 animate-spin" />Subiendo…</>}
                {slot.status === "done" && <><CheckCircle2 className="size-3.5 text-success" />Subido</>}
                {slot.status === "error" && <span className="text-destructive">{slot.error}</span>}
                {slot.status === "idle" && <span className="text-muted-foreground"><FileUp className="mr-1 inline size-3.5" />JPG, PNG, WEBP o PDF · máx. 10 MB</span>}
              </p>
            </div>
          );
        })}
      </div>
      <input type="hidden" name="files" value={JSON.stringify(files)} />
      <Button type="submit" disabled={!ready || pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />}
        Enviar para revisión
      </Button>
    </form>
  );
}
