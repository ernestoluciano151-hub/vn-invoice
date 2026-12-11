"use client";

import { useRef, useState } from "react";
import { revokeAgtKeyAction, uploadAgtKeyAction } from "@/app/backoffice/(staff)/empresas/actions";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassTextarea } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import type { AgtKeyPanel as Panel } from "@/modules/platform-admin/agt-keys-store";
import { ReasonAction } from "./reason-action";

const MOMENT = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const moment = (iso: string) => MOMENT.format(new Date(iso));

/**
 * Chave AGT da empresa no backoffice (F6). Mostra o estado e a impressão digital curta, nunca a chave. O servidor
 * volta a verificar a permissão, o ensaio e o NIF em cada acção.
 */
export function AgtKeyPanel({ tenantId, panel }: { tenantId: string; panel: Panel }) {
  const { active, blocked } = panel;
  // Uma só mensagem, a da última acção: o botão «Retirar a chave» desaparece com a chave e levaria a sua consigo.
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3 text-xs">
      {active ? (
        <>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone="success">Em uso</StatusBadge>
            <StatusBadge tone="neutral">Ambiente de testes da AGT</StatusBadge>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-ink-subtle">NIF</dt>
            <dd className="font-semibold text-ink">{active.nif}</dd>
            <dt className="text-ink-subtle">Impressão digital</dt>
            <dd className="font-mono font-semibold text-ink">{active.fingerprint}</dd>
            <dt className="text-ink-subtle">Tamanho</dt>
            <dd className="font-semibold text-ink">{active.bits} bits</dd>
            <dt className="text-ink-subtle">Carregada</dt>
            <dd className="font-semibold text-ink">
              {moment(active.uploadedAt)} por {active.uploadedBy}
            </dd>
          </dl>
          {active.otherNif && (
            <p className="rounded-control bg-amber-50/85 px-3 py-2 font-semibold text-warning-ink">
              A chave é de outro NIF. A empresa mudou de NIF depois do carregamento, por isso nada é assinado com ela. Carregue a chave do NIF actual.
            </p>
          )}
        </>
      ) : (
        <p className="text-ink-subtle">Sem chave. A empresa não consegue assinar pedidos à AGT.</p>
      )}

      {blocked ? (
        <p className="rounded-control bg-white/60 px-3 py-2 text-ink-muted">{blocked}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <UploadKey tenantId={tenantId} replacing={Boolean(active)} onOpen={() => setNotice(null)} onDone={setNotice} />
          {active && (
            <ReasonAction
              label="Retirar a chave"
              title="Retirar a chave AGT"
              confirmLabel="Retirar"
              danger
              text="A chave é apagada do servidor e a empresa deixa de poder assinar pedidos à AGT até carregar outra. Use isto se a chave foi comprometida ou deixou de valer."
              run={(reason) => {
                setNotice(null);
                return revokeAgtKeyAction(tenantId, reason);
              }}
              onDone={setNotice}
            />
          )}
          {notice && (
            <span role="status" className="text-xs font-semibold text-success-ink">
              {notice}
            </span>
          )}
        </div>
      )}

      {panel.history.length > 0 && (
        <div>
          <p className="mb-1 font-semibold text-ink">Chaves retiradas</p>
          <ul className="flex flex-col gap-1 text-ink-muted">
            {panel.history.map((h) => (
              <li key={`${h.fingerprint}-${h.revokedAt}`}>
                <span className="font-mono">{h.fingerprint}</span> · carregada a {moment(h.uploadedAt)} · retirada a {moment(h.revokedAt)} por {h.revokedBy}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[11px] text-ink-subtle">A chave fica cifrada no servidor e nunca volta a aparecer. A senha do ficheiro serve só para o abrir e não se guarda.</p>
    </div>
  );
}

function UploadKey({ tenantId, replacing, onOpen, onDone }: { tenantId: string; replacing: boolean; onOpen: () => void; onDone: (message: string) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!form.current) return;
    setLoading(true);
    setError(null);
    const result = await uploadAgtKeyAction(tenantId, new FormData(form.current));
    setLoading(false);
    if (!result.ok) return setError(result.error);
    form.current.reset();
    setOpen(false);
    onDone(result.value ?? "Feito.");
  }

  function close() {
    form.current?.reset();
    setError(null);
    setOpen(false);
  }

  return (
    <>
      <GlassButton size="sm" variant="glass" onClick={() => { setOpen(true); onOpen(); }}>
        {replacing ? "Substituir a chave" : "Carregar a chave"}
      </GlassButton>
      <GlassModal
        open={open}
        onClose={close}
        size="sm"
        title={replacing ? "Substituir a chave AGT" : "Carregar a chave AGT"}
        footer={
          <>
            <GlassButton onClick={close}>Cancelar</GlassButton>
            <GlassButton variant="accent" loading={loading} onClick={submit}>
              Guardar a chave
            </GlassButton>
          </>
        }
      >
        <form ref={form} className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <p className="text-xs leading-relaxed text-ink-muted">
            A chave privada de testes que a AGT deu a esta empresa, em PEM. Fica ligada ao NIF da ficha.
            {replacing ? " A chave em uso é apagada do servidor no mesmo passo." : ""}
          </p>
          <Field label="Ficheiro da chave">
            {({ id }) => <GlassInput id={id} name="file" type="file" accept=".pem,.key,.txt" required />}
          </Field>
          <Field label="Senha do ficheiro" hint="Só se o ficheiro estiver protegido por senha.">
            {({ id, describedBy }) => <GlassInput id={id} name="passphrase" type="password" autoComplete="off" aria-describedby={describedBy} />}
          </Field>
          <Field label="Motivo">
            {({ id }) => <GlassTextarea id={id} name="reason" maxLength={500} placeholder="Interno. Fica no registo de auditoria." />}
          </Field>
          {error && (
            <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
              {error}
            </p>
          )}
        </form>
      </GlassModal>
    </>
  );
}
