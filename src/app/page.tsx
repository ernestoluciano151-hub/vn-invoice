import Decimal from "decimal.js";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SiteAnalytics } from "@/components/analytics/site-analytics";
import { LandingPage, PRODUCER } from "@/components/landing/landing-page";
import { prisma } from "@/lib/server/prisma";
import { publicPage, SITE_URL } from "@/lib/seo";
import { getSession } from "@/modules/identity/session";
import { loadPlans } from "@/modules/plans/catalog-store";
import { TRIAL_PLAN_CODE } from "@/modules/plans/config/trial";
import type { CatalogPlan } from "@/modules/plans/domain/catalog";

const DESCRIPTION =
  "Software de facturação online para empresas em Angola: facturas, recibos, notas de crédito, clientes e o que falta receber, num só sítio. Experimente grátis durante 30 dias.";

export const metadata: Metadata = publicPage({
  path: "/",
  title: "VN INVOICE · Software de facturação para empresas em Angola",
  description: DESCRIPTION,
  absoluteTitle: true,
});

/**
 * Endereço principal: quem tem sessão vai para a app; quem não tem vê a apresentação (revisão da D-35 a
 * 07/11/2026). Os preços vêm só das versões publicadas do catálogo; sem nenhuma, a secção não aparece.
 */
export default async function Home() {
  if (await getSession()) redirect("/app/invoices/new");
  const plans = await publishedPlans();
  const trial = plans.find((p) => p.code === TRIAL_PLAN_CODE)?.limits ?? null;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(plans) }} />
      <LandingPage plans={plans} trial={trial} />
      <SiteAnalytics />
    </>
  );
}

async function publishedPlans(): Promise<CatalogPlan[]> {
  try {
    const plans = await loadPlans(prisma, null, { forSale: true });
    return plans.map(({ code, name, prices, limits }) => ({ code, name, prices, limits }));
  } catch (error) {
    // Sem base, a apresentação abre na mesma, sem preços; o erro fica no log.
    console.error(`[apresentação] catálogo indisponível: ${error instanceof Error ? error.name : "erro"}`);
    return [];
  }
}

/** Dados estruturados (schema.org): quem produz o software e, com planos publicados, os preços. */
function jsonLd(plans: readonly CatalogPlan[]): string {
  // Valores monetários em decimal.js (CLAUDE.md), nunca em number.
  const prices = plans.flatMap((p) => Object.values(p.prices)).map((v) => new Decimal(v)).filter((d) => d.gt(0));
  const organization = {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organizacao`,
    name: PRODUCER.name,
    taxID: PRODUCER.taxId,
    telephone: PRODUCER.tel,
    url: SITE_URL,
    logo: `${SITE_URL}/brand/vn-invoice-icon-512.png`,
  };
  const software = {
    "@type": "SoftwareApplication",
    name: "VN INVOICE",
    alternateName: "Versão de Negócios Invoice",
    url: SITE_URL,
    description: DESCRIPTION,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: "pt-AO",
    publisher: { "@id": organization["@id"] },
    ...(prices.length > 0
      ? {
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: "AOA",
            lowPrice: Decimal.min(...prices).toFixed(2),
            highPrice: Decimal.max(...prices).toFixed(2),
            offerCount: prices.length,
          },
        }
      : {}),
  };
  // `<` escapado, como recomenda o guia do Next.js (JSON-LD), para nada fechar o script.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [organization, software] }).replace(/</g, "\\u003c");
}
