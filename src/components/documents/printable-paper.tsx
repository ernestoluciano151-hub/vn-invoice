"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Largura de desenho do papel A4 no ecrã. Num espaço mais estreito, o papel encolhe por inteiro. */
export const PAPER_SCREEN_WIDTH = 680;

const noSubscription = () => () => {};

/**
 * Papel A4 no ecrã e na impressão do navegador.
 *
 * Ecrã: abaixo de {@link PAPER_SCREEN_WIDTH}, o papel é reduzido como um todo (como um PDF no telemóvel),
 * em vez de apertar as colunas até os textos se sobreporem.
 *
 * Impressão: uma cópia do papel fica no fim do `body`, fora de janelas, colunas e áreas com deslocamento.
 * O `@media print` de `globals.css` só mostra essa cópia e retira o resto da página do desenho, por isso o
 * documento corre pelas páginas A4 a partir da primeira, sem páginas em branco nem cortes.
 */
export function PrintablePaper({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(noSubscription, () => true, () => false);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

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
        <div style={scale < 1 ? { width: PAPER_SCREEN_WIDTH, zoom: scale } : undefined}>{children}</div>
      </div>
      {mounted && createPortal(<div className="print-root">{children}</div>, document.body)}
    </>
  );
}
