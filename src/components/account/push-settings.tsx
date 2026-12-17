"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Bell, Smartphone, Trash2 } from "lucide-react";
import { enablePushOnDevice, removePushDevice, sendTestPush, updatePushPreferences } from "@/app/app/conta/actions";
import { GlassButton } from "@/components/ui/button";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { DEFAULT_PUSH_CHOICES, PUSH_CATEGORIES, PUSH_CATEGORY_TEXTS, PUSH_NOTICE, type PushChoices } from "@/modules/communications/push/domain/categories";
import { removalNotice, type RemovalReason } from "@/modules/communications/push/domain/removal";

export type PushDeviceView = { id: string; label: string; createdAt: string; endpointHash: string };
/** Saídas recentes que a pessoa não pediu, só com o resumo do endereço. */
export type PushRemovalView = { endpointHash: string; reason: RemovalReason; createdAt: string };

type Support = "checking" | "unsupported" | "ios-install" | "denied" | "ready";

/** Chave pública VAPID (base64url) no formato que o browser pede. */
function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** O mesmo resumo que o servidor calcula, para saber se este browser está na lista sem a mandar ao cliente. */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function detectSupport(): Support {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (ios && !standalone) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ready";
}

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Luanda" });

export function PushSettings({
  publicKey,
  savedChoices,
  devices: initialDevices,
  removals = [],
}: {
  /** Nula quando as notificações estão desligadas no servidor. */
  publicKey: string | null;
  savedChoices: PushChoices | null;
  devices: PushDeviceView[];
  removals?: PushRemovalView[];
}) {
  const toast = useToast();
  const [support, setSupport] = useState<Support>("checking");
  const [devices, setDevices] = useState(initialDevices);
  const [thisDevice, setThisDevice] = useState<{ endpoint: string; hash: string } | null>(null);
  const [saved, setSaved] = useState(savedChoices);
  const [choices, setChoices] = useState(savedChoices ?? DEFAULT_PUSH_CHOICES);
  const [busy, setBusy] = useState<null | "enable" | "save" | "test" | "remove">(null);

  const active = thisDevice !== null && devices.some((d) => d.endpointHash === thisDevice.hash);
  // O browser ainda tem a subscrição, mas o servidor já não: deixou de receber sem a pessoa pedir.
  const dropped = thisDevice !== null && !active;
  const droppedRemoval = dropped ? removals.find((r) => r.endpointHash === thisDevice.hash) : undefined;
  const changed = !saved || PUSH_CATEGORIES.some((c) => choices[c] !== saved[c]);

  useEffect(() => {
    if (!publicKey) return;
    let cancelled = false;
    (async () => {
      const found = detectSupport();
      if (found === "ready" || found === "denied") {
        const registration = await navigator.serviceWorker.getRegistration("/");
        // Vai buscar o service worker mais recente (o que trata a renovação da subscrição).
        registration?.update().catch(() => undefined);
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription && !cancelled) setThisDevice({ endpoint: subscription.endpoint, hash: await sha256(subscription.endpoint) });
      }
      if (!cancelled) setSupport(found);
    })().catch(() => !cancelled && setSupport("unsupported"));
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  async function enable() {
    if (!publicKey) return;
    setBusy("enable");
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setSupport(permission === "denied" ? "denied" : "ready");
        return toast({ tone: "error", title: "Sem autorização do browser", description: "Para receber notificações, aceite o pedido do browser." });
      }
      await navigator.serviceWorker.ready;
      // Uma subscrição que o servidor já não tem pode estar morta (expirada ou com outra chave): começa-se
      // sempre com uma nova, que o serviço de push aceita de certeza.
      const existing = await registration.pushManager.getSubscription();
      if (existing) await existing.unsubscribe().catch(() => undefined);
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) });
      const result = await enablePushOnDevice(subscription.toJSON(), choices);
      if (!result.ok) {
        await subscription.unsubscribe().catch(() => undefined);
        return toast({ tone: "error", title: "Não foi possível activar", description: result.error });
      }
      const hash = await sha256(subscription.endpoint);
      setThisDevice({ endpoint: subscription.endpoint, hash });
      setDevices((list) => [
        { id: `este-${hash.slice(0, 8)}`, label: "Este dispositivo", createdAt: new Date().toISOString(), endpointHash: hash },
        ...list.filter((d) => d.endpointHash !== hash),
      ]);
      setSaved(choices);
      toast({ tone: "success", title: "Notificações activadas", description: "Pode enviar uma notificação de teste para ver como aparece." });
    } catch {
      toast({ tone: "error", title: "Não foi possível activar", description: "O browser não conseguiu ligar-se ao serviço de notificações. Tente de novo dentro de momentos." });
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    const ok = await updatePushPreferences(choices).catch(() => false);
    setBusy(null);
    if (!ok) return toast({ tone: "error", title: "Não foi possível guardar", description: "Tente de novo dentro de momentos." });
    setSaved(choices);
    toast({ tone: "success", title: "Escolhas guardadas" });
  }

  async function test() {
    setBusy("test");
    const result = await sendTestPush().catch(() => ({ ok: false as const, error: "Tente de novo dentro de momentos." }));
    setBusy(null);
    if (result.ok) toast({ tone: "success", title: "Notificação enviada", description: "Deve aparecer dentro de segundos em todos os seus dispositivos." });
    else toast({ tone: "error", title: "Não foi possível enviar", description: result.error });
  }

  async function remove(device: PushDeviceView) {
    setBusy("remove");
    const isThis = thisDevice?.hash === device.endpointHash;
    if (isThis) {
      const registration = await navigator.serviceWorker.getRegistration("/");
      await (await registration?.pushManager.getSubscription())?.unsubscribe().catch(() => undefined);
    }
    const ok = await (isThis ? removePushDevice({ endpoint: thisDevice!.endpoint }) : removePushDevice({ id: device.id })).catch(() => false);
    setBusy(null);
    if (!ok && !isThis) return toast({ tone: "error", title: "Não foi possível desligar", description: "Tente de novo dentro de momentos." });
    setDevices((list) => list.filter((d) => d.endpointHash !== device.endpointHash));
    if (isThis) setThisDevice(null);
    toast({ tone: "success", title: "Dispositivo desligado", description: "Deixa de receber notificações nele." });
  }

  return (
    <GlassCard>
      <SectionHeader
        icon={<Bell className="size-5" />}
        title="Notificações"
        description={PUSH_NOTICE}
        action={
          publicKey ? (
            <StatusBadge tone={active ? "success" : "neutral"}>{active ? "Activas neste dispositivo" : "Desligadas neste dispositivo"}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Ainda não disponíveis</StatusBadge>
          )
        }
      />

      <div className="mt-5 flex flex-col gap-3">
        {!publicKey && <p className="text-sm text-ink-muted">As notificações ainda não estão ligadas no VN INVOICE. Quando estiverem, pode activá-las aqui.</p>}

        {publicKey && support === "ios-install" && (
          <Notice>
            No iPhone e no iPad as notificações só funcionam com o VN INVOICE no ecrã principal. No Safari, carregue em Partilhar e escolha «Adicionar ao ecrã principal». Depois abra a app a partir desse ícone e volte aqui.
          </Notice>
        )}
        {publicKey && support === "unsupported" && <Notice>Este browser não recebe notificações. Experimente o Chrome, o Edge, o Firefox ou o Safari actualizados.</Notice>}
        {publicKey && support === "ready" && dropped && (
          <Notice>
            {droppedRemoval
              ? `Este dispositivo deixou de receber notificações a ${DATE.format(new Date(droppedRemoval.createdAt))}. ${removalNotice(droppedRemoval.reason)} Carregue em «Activar neste dispositivo» para voltar a receber.`
              : "Este browser ainda tem as notificações ligadas, mas o VN INVOICE já não o tem na lista. Carregue em «Activar neste dispositivo» para voltar a receber."}
          </Notice>
        )}
        {publicKey && support === "denied" && !active && (
          <Notice>
            As notificações estão bloqueadas neste browser. Para as permitir, carregue no cadeado ao lado do endereço, mude Notificações para Permitir e recarregue a página.
          </Notice>
        )}

        {publicKey && (
          <>
            {PUSH_CATEGORIES.map((category) => (
              <label key={category} className="flex items-start gap-2 text-sm text-ink-muted">
                <input
                  type="checkbox"
                  checked={choices[category]}
                  onChange={(e) => setChoices((c) => ({ ...c, [category]: e.target.checked }))}
                  className="mt-0.5 size-4 accent-blue-600"
                />
                <span>{PUSH_CATEGORY_TEXTS[category]}</span>
              </label>
            ))}

            <div className="flex flex-wrap gap-2">
              {!active && (
                <GlassButton variant="accent" onClick={enable} loading={busy === "enable"} disabled={support !== "ready" || busy !== null}>
                  Activar neste dispositivo
                </GlassButton>
              )}
              {saved && (
                <GlassButton variant={active ? "accent" : "glass"} onClick={save} loading={busy === "save"} disabled={!changed || busy !== null}>
                  Guardar escolhas
                </GlassButton>
              )}
              {devices.length > 0 && (
                <GlassButton variant="glass" onClick={test} loading={busy === "test"} disabled={busy !== null}>
                  Enviar notificação de teste
                </GlassButton>
              )}
            </div>
          </>
        )}

        {devices.length > 0 && (
          <ul className="mt-2 flex flex-col divide-y divide-white/60 rounded-control border border-white/70 bg-white/40" aria-label="Dispositivos com notificações">
            {devices.map((device) => (
              <li key={device.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="flex items-center gap-2 text-ink">
                  <Smartphone aria-hidden className="size-4 text-ink-subtle" />
                  {thisDevice?.hash === device.endpointHash ? "Este dispositivo" : device.label}
                  <span className="text-xs text-ink-subtle">desde {DATE.format(new Date(device.createdAt))}</span>
                </span>
                <GlassButton variant="danger" size="sm" onClick={() => remove(device)} disabled={busy !== null} aria-label={`Desligar ${device.label}`}>
                  <Trash2 aria-hidden className="size-3.5" />
                  Desligar
                </GlassButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GlassCard>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-1.5 rounded-control bg-warning/15 p-3 text-xs font-semibold leading-relaxed text-warning-ink">
      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {children}
    </p>
  );
}
