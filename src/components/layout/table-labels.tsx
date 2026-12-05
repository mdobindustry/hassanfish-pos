"use client";

import { useEffect } from "react";

/** Copies each column heading of every `table.rtable` into `data-label` on its cells, so phones can show rows as labelled cards (see globals.css). */
export function TableLabels() {
  useEffect(() => {
    const label = () => {
      for (const table of document.querySelectorAll<HTMLTableElement>("table.rtable")) {
        const heads: string[] = [];
        const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
        if (!headRow) continue;
        for (const th of headRow.cells) {
          const text = (th.getAttribute("aria-label") ?? th.textContent ?? "").trim();
          for (let i = 0; i < th.colSpan; i++) heads.push(text);
        }
        for (const body of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]) {
          for (const row of body.rows) {
            let col = 0;
            for (const cell of row.cells) {
              const text = cell.colSpan > 1 && row.cells.length === 1 ? "" : heads[col];
              if (text && cell.getAttribute("data-label") !== text) cell.setAttribute("data-label", text);
              else if (!text && cell.hasAttribute("data-label")) cell.removeAttribute("data-label");
              col += cell.colSpan;
            }
          }
        }
      }
    };
    label();
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(label);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
