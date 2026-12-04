"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CopyLabel } from "@/modules/documents/domain/print-copies";

/** Largura de desenho do papel A4 no ecrã. Num espaço mais estreito, o papel encolhe por inteiro. */
export const PAPER_SCREEN_WIDTH = 680;

const noSubscription = () => () => {};

/**
 * Papel A4 no ecrã e na impressão do navegador.
 *
 * Ecrã: mostra a primeira via (o original). Abaixo de {@link PAPER_SCREEN_WIDTH}, o papel é reduzido como
 * um todo (como um PDF no telemóvel), em vez de apertar as colunas até os textos se sobreporem.
 *
 * Impressão: uma cópia de cada via (`copies`, pelo N.º de cópias configurado) fica no fim do `body`, fora
 * de janelas, colunas e áreas com deslocamento. O `@media print` de `globals.css` só mostra essas cópias e
 * retira o resto da página do desenho; cada via começa numa página nova. Sem páginas em branco nem cortes.
 */
export function PrintablePaper({ copies, render }: { copies: readonly CopyLabel[]; render: (copy: CopyLabel) => ReactNode }) {
  const mounted = useSyncExternalStore(noSubscription, () => true, () => false);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const printed = copies.length > 0 ? copies : (["Original"] as const);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth > 0 ? Math.min(1, el.clientWidth / PAPER_SCREEN_WIDTH) : 1);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={box} className="w-full">
        <div style={scale < 1 ? { width: PAPER_SCREEN_WIDTH, zoom: scale } : undefined}>{render(printed[0])}</div>
      </div>
      {mounted &&
        createPortal(
          <div className="print-root">
            {printed.map((copy) => (
              <div key={copy} className="print-copy">
                {render(copy)}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
