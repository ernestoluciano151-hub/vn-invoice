"use client";

import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  Building2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  ImageUp,
  Landmark,
  Mail,
  Percent,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { GlassCard, GlassPanel, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect, GlassTextarea } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { cn } from "@/lib/cn";
import { toCsv } from "@/lib/csv";
import { ANGOLA_PROVINCES } from "@/modules/customers/types";
import { PAYMENT_METHODS, PAYMENT_TERMS } from "@/modules/invoicing/config/commercial-terms";
import { itemTaxOptions } from "@/modules/products/domain/item-form";
import { BANK_ACCOUNT_KINDS, MAX_BANK_ACCOUNTS, VAT_REGIMES, type BankAccount, type CompanySettings } from "@/modules/company/types";
import {
  LOGO_LIMITS,
  EMAIL_MESSAGE_MAX,
  applyDocumentPrefs,
  applyEmailMessages,
  applyProfile,
  documentPrefsValues,
  emailMessageValues,
  isAllowedDefaultTax,
  profileValues,
  validateCompanyProfile,
  validateDocumentPrefs,
  validateEmailMessages,
  validateLogo,
  type CompanyProfileValues,
  type DocumentPrefsValues,
  type EmailMessageValues,
  type FormErrors,
} from "@/modules/company/domain/company-form";
import { useCustomerBook } from "@/components/customers/use-customer-book";
import { useItemCatalog } from "@/components/products/use-item-catalog";
import { NifLookup } from "@/components/taxpayer/nif-lookup";
import { matchVatRegime } from "@/modules/taxpayer-lookup/domain/suggest";
import { FiscalHistoryCard } from "./fiscal-history-card";
import { SupportAccessCard } from "./support-access-card";
import { TeamTab } from "./team-tab";
import { useCompanySettings } from "./use-company-settings";

/** Consulta oficial de NIF no Portal do Contribuinte (AGT). */
const NIF_LOOKUP_URL = "https://portaldocontribuinte.minfin.gov.ao/consultar-nif-do-contribuinte";

const TABS = [
  { id: "company", label: "Empresa", icon: Building2 },
  { id: "documents", label: "Documentos", icon: FileText },
  { id: "email", label: "Email", icon: Mail },
  { id: "taxes", label: "Impostos", icon: Percent },
  { id: "team", label: "Utilizadores", icon: Users },
  { id: "data", label: "Dados", icon: Download },
  { id: "more", label: "Mais", icon: ShieldCheck },
] as const;

type TabId = (typeof TABS)[number]["id"];

const SETTINGS_FAQ: FaqItem[] = [
  {
    question: "Onde aparecem estes dados?",
    answer: "Os dados da empresa, o logótipo, o rodapé e as contas bancárias aparecem no topo e no fim de cada factura que emitir.",
  },
  {
    question: "Para que serve o regime de IVA?",
    answer:
      "Identifica a sua empresa tal como está registada na AGT. A taxa ou o motivo de isenção continuam a ser escolhidos em cada item, e o sistema avisa se escolher IVA 14% num regime em que não se cobra IVA.",
  },
  {
    question: "O sistema pode preencher os dados a partir do NIF?",
    answer:
      "Em parte. Escreva o NIF e carregue em Preencher pelo NIF. Vamos ao Portal do Contribuinte da AGT buscar o nome e mostramos o regime de IVA que lá aparece. A morada e os contactos não estão no portal, por isso tem de os escrever. Confira sempre os dados antes de guardar.",
  },
  {
    question: "O que é o histórico fiscal?",
    answer:
      "É a lista das mudanças ao NIF, ao nome da empresa, ao regime de IVA e à taxa sugerida nos itens novos, com quem as fez, quando, o valor antigo e o novo. Aparece no separador Empresa e só o proprietário e os administradores o vêem. Ninguém o pode alterar nem apagar, nem a nossa equipa.",
  },
  {
    question: "Posso criar outras taxas de imposto?",
    answer:
      "Não. As taxas disponíveis seguem a legislação em vigor e são revistas antes de serem activadas. Aqui escolhe apenas a taxa sugerida quando cria um item novo.",
  },
  {
    question: "As preferências do cliente contam mais do que estas?",
    answer:
      "Sim. Se um cliente tiver preferências próprias de cópias, vencimento ou meio de pagamento, são essas que se usam nas facturas dele. Os restantes usam as da empresa.",
  },
  {
    question: "Onde coloco a chave da facturação electrónica?",
    answer:
      "Não a coloque em nenhum campo do navegador. A ligação à AGT vai ser configurada de forma segura no servidor, para que as chaves nunca fiquem expostas.",
  },
  {
    question: "Como convido alguém para a minha empresa?",
    answer:
      "Em Utilizadores escreva o email da pessoa, escolha o papel e carregue em Enviar convite. Ela recebe um email com um link que vale 7 dias e entra com esse mesmo email, criando conta se ainda não tiver. Só o proprietário e os administradores convidam.",
  },
  {
    question: "Que papéis existem?",
    answer:
      "O proprietário criou a empresa e trata do plano. O administrador faz tudo o resto, incluindo gerir a equipa. O operador cria e emite facturas e regista pagamentos. O contabilista consulta, envia e descarrega documentos e exporta relatórios, sem alterar nada. Pode mudar o papel de alguém a qualquer momento e vale logo.",
  },
  {
    question: "Quantas pessoas posso ter na equipa?",
    answer:
      "Depende do plano. O número de lugares aparece no separador Utilizadores e conta consigo. Os convites por aceitar também ocupam lugar, por isso, se não precisar de um convite, cancele-o para libertar o lugar.",
  },
  {
    question: "O que acontece a quem retiro da equipa?",
    answer:
      "Deixa de entrar na empresa logo a seguir. Nada do que fez se perde: os documentos que emitiu continuam guardados, tal como estão.",
  },
  {
    question: "Para que servem as mensagens de email?",
    answer:
      "São o texto que já aparece escrito quando envia um documento por email: um para facturas, notas e pró-formas e outro para recibos. Em cada envio pode mudá-lo ou apagá-lo. O email diz sempre o nome do documento, o número e o valor, e leva o PDF original em anexo.",
  },
  {
    question: "Onde ficam guardadas as configurações?",
    answer: "No servidor do VN INVOICE, ligadas à sua empresa. Vê as mesmas em qualquer dispositivo onde entrar.",
  },
];

export function SettingsManager({ today }: { today: string }) {
  const [tab, setTab] = useState<TabId>("company");
  const { company, save } = useCompanySettings();
  const toast = useToast();

  const persist = async (next: CompanySettings, title: string) => {
    const saved = await save(next);
    if (saved.ok) toast({ tone: "success", title });
    else toast({ tone: "error", title: "Não foi possível guardar", description: saved.error });
    return saved.ok;
  };

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = TABS[(index + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next.id);
    document.getElementById(`settings-tab-${next.id}`)?.focus();
  }

  return (
    <>
      <PageHeader
        title="Configurações"
        help={<FaqButton items={SETTINGS_FAQ} />}
        description="Os dados da sua empresa e a forma como as facturas saem."
      />

      <div role="tablist" aria-label="Secções das configurações" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            id={`settings-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`settings-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors",
              tab === t.id ? "glass-accent" : "glass-subtle text-ink-muted hover:text-ink",
            )}
          >
            <t.icon aria-hidden className="size-4" />
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
        {/* `key` reinicia o formulário quando os dados gravados mudam noutro separador. */}
        {tab === "company" && <CompanyTab key={company.updatedAt} company={company} onSave={(c) => persist(c, "Dados da empresa guardados")} />}
        {tab === "documents" && <DocumentsTab key={company.updatedAt} company={company} onSave={(c) => persist(c, "Preferências dos documentos guardadas")} />}
        {tab === "email" && <EmailTab key={company.updatedAt} company={company} onSave={(c) => persist(c, "Mensagens de email guardadas")} />}
        {tab === "team" && (
          <>
            <TeamTab />
            <SupportAccessCard />
          </>
        )}
        {tab === "taxes" && <TaxesTab company={company} today={today} onSave={(c) => persist(c, "Taxa predefinida guardada")} />}
        {tab === "data" && <DataTab />}
        {tab === "more" && <MoreTab />}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ Empresa */

function CompanyTab({ company, onSave }: { company: CompanySettings; onSave: (c: CompanySettings) => void }) {
  const [values, setValues] = useState<CompanyProfileValues>(() => profileValues(company));
  const [errors, setErrors] = useState<FormErrors>({});
  const [logoError, setLogoError] = useState<string | null>(null);
  const set = <K extends keyof CompanyProfileValues>(k: K, v: CompanyProfileValues[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateCompanyProfile(values);
    setErrors(errs);
    if (Object.keys(errs).length === 0) onSave(applyProfile(company, values, new Date().toISOString()));
  }

  async function onLogo(file: File | undefined) {
    setLogoError(null);
    if (!file) return;
    const early = validateLogo(file);
    if (early) return setLogoError(early);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
    const dims = await new Promise<{ width: number; height: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    if (!dims) return setLogoError("Não foi possível ler esta imagem.");
    const err = validateLogo(file, dims);
    if (err) return setLogoError(err);
    onSave({ ...company, logoDataUrl: dataUrl, updatedAt: new Date().toISOString() });
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_18rem]">
      <GlassCard>
        <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <SectionHeader icon={<Building2 className="size-5" />} title="Dados da empresa" description="Aparecem em todas as facturas. * Campos obrigatórios" />
          </div>
          <Field label="Nome da empresa *" error={errors.name} className="sm:col-span-2">
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.name} onChange={(e) => set("name", e.target.value)} maxLength={200} autoComplete="organization" />}
          </Field>
          <div>
            <Field label="NIF *" error={errors.taxId}>
              {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.taxId} onChange={(e) => set("taxId", e.target.value)} maxLength={50} className="tabular uppercase" />}
            </Field>
            <NifLookup
              taxId={values.taxId}
              showVatRegime
              className="mt-2"
              onFound={(t) => {
                const regime = matchVatRegime(t.vatRegime);
                setValues((s) => ({ ...s, name: t.name, vatRegime: s.vatRegime || regime || "" }));
                setErrors((e) => ({ ...e, name: undefined, ...(regime ? { vatRegime: undefined } : {}) }));
              }}
            />
            <a href={NIF_LOOKUP_URL} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary-strong hover:underline">
              Confirmar dados e regime no Portal do Contribuinte
              <ExternalLink aria-hidden className="size-3" />
            </a>
          </div>
          <Field label="Regime de IVA *" error={errors.vatRegime}>
            {(p) => (
              <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.vatRegime} onChange={(e) => set("vatRegime", e.target.value as CompanyProfileValues["vatRegime"])}>
                <option value="">Escolha o regime</option>
                {VAT_REGIMES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </GlassSelect>
            )}
          </Field>
          <Field label="Telefone *" error={errors.phone}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+244" className="tabular" autoComplete="tel" />}
          </Field>
          <Field label="Endereço *" error={errors.address} className="sm:col-span-2">
            {(p) => (
              <textarea
                id={p.id}
                aria-describedby={p.describedBy}
                aria-invalid={p.invalid || undefined}
                value={values.address}
                onChange={(e) => set("address", e.target.value)}
                maxLength={120}
                rows={2}
                autoComplete="street-address"
                className="glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold"
              />
            )}
          </Field>
          <Field label="Província *" error={errors.province}>
            {(p) => (
              <GlassSelect id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.province} onChange={(e) => set("province", e.target.value)}>
                <option value="">Escolha uma opção</option>
                {ANGOLA_PROVINCES.map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </GlassSelect>
            )}
          </Field>
          <Field label="Município" error={errors.municipality}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.municipality} onChange={(e) => set("municipality", e.target.value)} autoComplete="address-level2" />}
          </Field>
          <Field label="Email" error={errors.email}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="email" value={values.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />}
          </Field>
          <Field label="Website" error={errors.website}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.website} onChange={(e) => set("website", e.target.value)} autoComplete="url" />}
          </Field>
          <Field label="Fax" error={errors.fax}>
            {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} type="tel" value={values.fax} onChange={(e) => set("fax", e.target.value)} className="tabular" />}
          </Field>
          <Field label="País">
            {(p) => <GlassInput id={p.id} value="Angola" readOnly disabled />}
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <GlassButton variant="accent" type="submit">
              Guardar
            </GlassButton>
          </div>
        </form>
      </GlassCard>

      <GlassCard className="flex flex-col gap-3">
        <SectionHeader icon={<ImageUp className="size-5" />} tone="indigo" title="Logótipo" />
        <div className="grid min-h-32 place-items-center rounded-control border border-dashed border-white/80 bg-white/50 p-3">
          {company.logoDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagem local (data URL), sem optimização possível
            <img src={company.logoDataUrl} alt={`Logótipo de ${company.name || "a empresa"}`} className="max-h-28 max-w-full object-contain" />
          ) : (
            <span className="text-xs text-ink-subtle">Ainda sem logótipo</span>
          )}
        </div>
        <label className="glass-subtle flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-control text-xs font-semibold text-ink hover:bg-white/70 focus-within:ring-2 focus-within:ring-primary">
          <ImageUp aria-hidden className="size-4" />
          {company.logoDataUrl ? "Trocar imagem" : "Escolher imagem"}
          <input type="file" accept={LOGO_LIMITS.types.join(",")} className="sr-only" onChange={(e) => onLogo(e.target.files?.[0])} />
        </label>
        {company.logoDataUrl && (
          <GlassButton size="sm" variant="ghost" onClick={() => onSave({ ...company, logoDataUrl: undefined, updatedAt: new Date().toISOString() })}>
            <Trash2 aria-hidden className="size-3.5" />
            Retirar logótipo
          </GlassButton>
        )}
        <p className={cn("text-[11px]", logoError ? "font-semibold text-danger-ink" : "text-ink-subtle")} role={logoError ? "alert" : undefined}>
          {logoError ?? "PNG ou JPEG, até 300 KB e 550 × 420 px."}
        </p>
      </GlassCard>

      <FiscalHistoryCard className="lg:col-span-2" />
    </div>
  );
}

/* --------------------------------------------------------------- Documentos */

function DocumentsTab({ company, onSave }: { company: CompanySettings; onSave: (c: CompanySettings) => void }) {
  const [values, setValues] = useState<DocumentPrefsValues>(() => documentPrefsValues(company));
  const [errors, setErrors] = useState<FormErrors>({});
  const set = <K extends keyof DocumentPrefsValues>(k: K, v: DocumentPrefsValues[K]) => setValues((s) => ({ ...s, [k]: v }));
  const setBank = (i: number, patch: Partial<BankAccount>) => {
    setValues((s) => ({ ...s, bankAccounts: s.bankAccounts.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
    setErrors((e) => ({ ...e, [`bank${i}`]: undefined, [`bankLabel${i}`]: undefined }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateDocumentPrefs(values);
    setErrors(errs);
    if (Object.keys(errs).length === 0) onSave(applyDocumentPrefs(company, values, new Date().toISOString()));
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <GlassCard className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <SectionHeader icon={<FileText className="size-5" />} title="Preferências das facturas" description="Usadas sempre que o cliente não tiver preferências próprias." />
        </div>
        <Field label="N.º de cópias">
          {(p) => (
            <GlassSelect id={p.id} value={values.copies} onChange={(e) => set("copies", e.target.value as DocumentPrefsValues["copies"])}>
              <option value="original">Original</option>
              <option value="duplicate">Em duplicado</option>
              <option value="triplicate">Em triplicado</option>
            </GlassSelect>
          )}
        </Field>
        <Field label="Vencimento">
          {(p) => (
            <GlassSelect id={p.id} value={values.paymentTermId} onChange={(e) => set("paymentTermId", e.target.value as DocumentPrefsValues["paymentTermId"])}>
              {PAYMENT_TERMS.filter((t) => t.days !== null).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <Field label="Meio de pagamento">
          {(p) => (
            <GlassSelect id={p.id} value={values.paymentMethodId} onChange={(e) => set("paymentMethodId", e.target.value as DocumentPrefsValues["paymentMethodId"])}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <Field label="Observações" error={errors.notes} hint="Por exemplo: ligue para o departamento financeiro depois de receber esta factura." className="sm:col-span-3">
          {(p) => (
            <textarea
              id={p.id}
              aria-describedby={p.describedBy}
              aria-invalid={p.invalid || undefined}
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
              maxLength={200}
              rows={2}
              className="glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold"
            />
          )}
        </Field>
        <Field label="Rodapé" error={errors.footer} hint="Uma linha no fim de cada página, por exemplo a morada e o telefone." className="sm:col-span-3">
          {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={values.footer} onChange={(e) => set("footer", e.target.value)} maxLength={200} />}
        </Field>
      </GlassCard>

      <GlassCard className="flex flex-col gap-3.5">
        <SectionHeader
          icon={<Landmark className="size-5" />}
          tone="cyan"
          title="Dados bancários"
          description="Com as suas contas na factura, os clientes pagam mais depressa."
          action={
            values.bankAccounts.length < MAX_BANK_ACCOUNTS && (
              <GlassButton size="sm" onClick={() => set("bankAccounts", [...values.bankAccounts, { kind: "iban", value: "" }])}>
                <Plus aria-hidden className="size-3.5" />
                Adicionar conta
              </GlassButton>
            )
          }
        />
        {values.bankAccounts.length === 0 && <p className="text-xs text-ink-subtle">Ainda não indicou nenhuma conta.</p>}
        {values.bankAccounts.map((b, i) => (
          <GlassPanel key={i} className="grid grid-cols-1 items-start gap-3 p-3 sm:grid-cols-[9rem_1fr_auto]">
            <Field label="Tipo">
              {(p) => (
                <GlassSelect id={p.id} value={b.kind} onChange={(e) => setBank(i, { kind: e.target.value as BankAccount["kind"] })}>
                  {BANK_ACCOUNT_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </GlassSelect>
              )}
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,10rem)_1fr]">
              {b.kind === "other" && (
                <Field label="Nome" error={errors[`bankLabel${i}`]}>
                  {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={b.label ?? ""} onChange={(e) => setBank(i, { label: e.target.value })} maxLength={30} placeholder="Ex.: Banco" />}
                </Field>
              )}
              <Field label="Número" error={errors[`bank${i}`]} className={b.kind === "other" ? "" : "sm:col-span-2"}>
                {(p) => <GlassInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={b.value} onChange={(e) => setBank(i, { value: e.target.value })} maxLength={56} className="tabular uppercase" />}
              </Field>
            </div>
            <GlassButton
              size="sm"
              variant="danger"
              className="sm:mt-6"
              aria-label={`Retirar a conta ${i + 1}`}
              onClick={() => {
                set("bankAccounts", values.bankAccounts.filter((_, j) => j !== i));
                setErrors({});
              }}
            >
              <Trash2 aria-hidden className="size-3.5" />
            </GlassButton>
          </GlassPanel>
        ))}
      </GlassCard>

      <div className="flex justify-end">
        <GlassButton variant="accent" type="submit">
          Guardar
        </GlassButton>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------- Email */

function EmailTab({ company, onSave }: { company: CompanySettings; onSave: (c: CompanySettings) => void }) {
  const [values, setValues] = useState<EmailMessageValues>(() => emailMessageValues(company));
  const [errors, setErrors] = useState<FormErrors>({});
  const set = (k: keyof EmailMessageValues, v: string) => setValues((s) => ({ ...s, [k]: v }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateEmailMessages(values);
    setErrors(errs);
    if (Object.keys(errs).length === 0) onSave(applyEmailMessages(company, values, new Date().toISOString()));
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <GlassCard className="flex flex-col gap-3.5">
        <SectionHeader
          icon={<Mail className="size-5" />}
          title="Mensagens de email"
          description="O texto que já aparece escrito quando envia um documento ao cliente. Em cada envio pode mudá-lo."
        />
        <Field label="Facturas, notas e pró-formas" error={errors.documents} hint="Por exemplo: obrigado pela preferência. Qualquer dúvida, estamos ao dispor.">
          {(p) => (
            <GlassTextarea
              id={p.id}
              aria-describedby={p.describedBy}
              aria-invalid={p.invalid || undefined}
              value={values.documents}
              onChange={(e) => set("documents", e.target.value)}
              maxLength={EMAIL_MESSAGE_MAX}
            />
          )}
        </Field>
        <Field label="Recibos" error={errors.receipts} hint="Por exemplo: confirmamos a recepção do seu pagamento. Muito obrigado.">
          {(p) => (
            <GlassTextarea
              id={p.id}
              aria-describedby={p.describedBy}
              aria-invalid={p.invalid || undefined}
              value={values.receipts}
              onChange={(e) => set("receipts", e.target.value)}
              maxLength={EMAIL_MESSAGE_MAX}
            />
          )}
        </Field>
        <p className="text-[11px] text-ink-subtle">
          O email já diz o nome do documento, o número e o valor, e leva o PDF original em anexo. Se o cliente responder, a resposta chega ao email da empresa.
        </p>
      </GlassCard>
      <div className="flex justify-end">
        <GlassButton variant="accent" type="submit">
          Guardar
        </GlassButton>
      </div>
    </form>
  );
}

/* ----------------------------------------------------------------- Impostos */

function TaxesTab({ company, today, onSave }: { company: CompanySettings; today: string; onSave: (c: CompanySettings) => void }) {
  const options = useMemo(() => itemTaxOptions(today), [today]);
  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader
        icon={<Percent className="size-5" />}
        title="Taxas de IVA disponíveis"
        description="Seguem a legislação em vigor. Escolha a que aparece já seleccionada quando cria um item."
      />
      <div role="radiogroup" aria-label="Taxa predefinida dos novos itens" className="flex flex-col gap-2">
        {options.map((r) => {
          const checked = company.defaultTaxRuleId === r.id;
          return (
            <label
              key={r.id}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-3 rounded-control border px-4 py-3 text-sm sm:text-xs",
                checked ? "border-primary/50 bg-white/80" : "border-white/70 bg-white/40 hover:bg-white/60",
              )}
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="default-tax"
                  value={r.id}
                  aria-label={r.label}
                  checked={checked}
                  onChange={() => isAllowedDefaultTax(r.id, today) && onSave({ ...company, defaultTaxRuleId: r.id, updatedAt: new Date().toISOString() })}
                  className="size-4 accent-current"
                />
                <span className="font-semibold text-ink">{r.label}</span>
              </span>
              {checked && <StatusBadge tone="success">Predefinida</StatusBadge>}
            </label>
          );
        })}
      </div>
      <p className="text-[11px] text-ink-subtle">Pode sempre mudar a taxa em cada item.</p>
    </GlassCard>
  );
}

/* -------------------------------------------------------------------- Dados */

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DataTab() {
  const { customers } = useCustomerBook();
  const { items } = useItemCatalog();

  const exportCustomers = () =>
    download(
      "vn-invoice-clientes.csv",
      toCsv(
        ["Nome", "NIF", "Tipo", "Endereço", "Município", "Província", "País", "Email", "Telefone", "Telemóvel"],
        customers.map((c) => [c.name, c.taxId, c.kind === "self_billing" ? "Autofacturação" : "Normal", c.address, c.municipality, c.province, c.country, c.email, c.phone, c.mobile]),
      ),
    );
  const exportItems = () =>
    download(
      "vn-invoice-itens.csv",
      toCsv(
        ["Código", "Descrição", "Unidade", "Preço unitário", "Taxa de IVA", "Motivo de isenção"],
        items.map((i) => [i.code, i.name, i.type === "service" ? "Serviço" : "Unidade", i.unitPrice.replace(".", ","), i.taxRuleId, i.exemptionCode]),
      ),
    );

  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader icon={<Download className="size-5" />} title="Exportar dados" description="Ficheiros CSV que abrem no Excel." />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <GlassPanel className="flex items-center justify-between gap-3 p-4">
          <span className="text-sm font-semibold text-ink sm:text-xs">
            Clientes <span className="font-normal text-ink-subtle">({customers.length})</span>
          </span>
          <GlassButton size="sm" onClick={exportCustomers} disabled={!customers.length}>
            <Download aria-hidden className="size-3.5" />
            Exportar
          </GlassButton>
        </GlassPanel>
        <GlassPanel className="flex items-center justify-between gap-3 p-4">
          <span className="text-sm font-semibold text-ink sm:text-xs">
            Itens <span className="font-normal text-ink-subtle">({items.length})</span>
          </span>
          <GlassButton size="sm" onClick={exportItems} disabled={!items.length}>
            <Download aria-hidden className="size-3.5" />
            Exportar
          </GlassButton>
        </GlassPanel>
      </div>
    </GlassCard>
  );
}

/* --------------------------------------------------------------------- Mais */

const COMING = [
  { icon: ShieldCheck, title: "Facturação electrónica", text: "Ligação segura à AGT para comunicar as facturas e pedir as séries de numeração." },
  { icon: CreditCard, title: "Pagamentos Multicaixa", text: "Referências de pagamento nas facturas para os clientes pagarem mais depressa." },
] as const;

function MoreTab() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {COMING.map((c) => (
        <GlassCard key={c.title} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-display text-sm font-bold text-ink">
              <c.icon aria-hidden className="size-4 text-primary" />
              {c.title}
            </span>
            <StatusBadge tone="neutral" dot={false}>
              Em breve
            </StatusBadge>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{c.text}</p>
        </GlassCard>
      ))}
    </div>
  );
}
