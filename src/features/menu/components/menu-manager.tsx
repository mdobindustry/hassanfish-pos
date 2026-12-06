"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Badge, btn, Card, Input, Select } from "@/components/ui";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { formatRs } from "@/lib/calculations/money";
import type { MenuAdminItem, MenuAdminSection, MenuCandidate } from "../queries";
import { addMenuItemAction, deleteMenuSectionAction, moveMenuItemAction, removeMenuItemAction, saveMenuSectionAction, setMenuPriceAction, updateMenuItemAction } from "../actions";

type Data = {
  sections: MenuAdminSection[];
  candidates: MenuCandidate[];
  day: string;
};
type Result = { ok: boolean; error?: string; message?: string };

export function MenuManager({ data, canEditPrice }: { data: Data; canEditPrice: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const run = (fn: () => Promise<Result>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { tone: "ok", text: r.message } : null) : { tone: "error", text: r.error ?? "Could not save." });
      router.refresh();
    });

  const total = data.sections.reduce((n, s) => n + s.items.length, 0);
  const live = data.sections.reduce((n, s) => n + (s.isActive ? s.items.filter((i) => i.isEnabled && !i.soldOutToday && !i.offSale).length : 0), 0);

  return (
    <div className="space-y-6" aria-busy={pending}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="green">{live} showing on the POS today</Badge>
        <Badge tone="gray">{total} on the menu</Badge>
        <span className="text-muted">Today: {data.day} (Pakistan time). “Not available today” clears itself tomorrow.</span>
      </div>
      {msg && (
        <p
          role={msg.tone === "error" ? "alert" : "status"}
          className={`rounded-lg px-4 py-3 text-sm font-medium ${msg.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}
        >
          {msg.text}
        </p>
      )}
      <AddProduct sections={data.sections} candidates={data.candidates} pending={pending} onAdd={(input) => run(() => addMenuItemAction(input))} />
      {data.sections.map((s) => (
        <SectionCard key={s.id} section={s} sections={data.sections} canEditPrice={canEditPrice} pending={pending} run={run} />
      ))}
      <Sections sections={data.sections} pending={pending} run={run} />
    </div>
  );
}

function AddProduct({
  sections,
  candidates,
  pending,
  onAdd,
}: {
  sections: MenuAdminSection[];
  candidates: MenuCandidate[];
  pending: boolean;
  onAdd: (i: { productId: string; variantId: string | null; sectionId: string }) => void;
}) {
  const [q, setQ] = useState("");
  const [sectionId, setSectionId] = useState(sections.find((s) => s.isActive)?.id ?? sections[0]?.id ?? "");
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return candidates.filter((c) => c.name.toLowerCase().includes(t) || c.code.toLowerCase().includes(t) || (c.nameUr ?? "").includes(t) || (c.category ?? "").toLowerCase().includes(t)).slice(0, 30);
  }, [q, candidates]);
  return (
    <Card title="Add a product to the menu" description="Search your products (name, code or category), pick the menu section, then tap Add.">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <label className="block">
          <span className="sr-only">Search products</span>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" inputMode="search" autoComplete="off" data-testid="menu-search" />
        </label>
        <label className="block">
          <span className="sr-only">Menu section</span>
          <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} data-testid="menu-add-section">
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive ? "" : " (hidden)"}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {q.trim() && (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
          {found.length === 0 && <li className="p-4 text-sm text-muted">No product matches “{q}”. New products are added in Admin → Products.</li>}
          {found.map((c) => (
            <li key={c.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-navy-900">{c.name}</span>
                <span className="text-xs text-muted">
                  {c.code}
                  {c.category ? ` · ${c.category}` : ""} · {c.price ? `${formatRs(c.price)}/${c.unitLabel}` : "price at till"}
                </span>
              </span>
              {c.onMenu ? (
                <Badge tone="blue">On menu: {c.onMenu}</Badge>
              ) : (
                <button
                  type="button"
                  disabled={pending || !sectionId}
                  className={btn("secondary", "h-10")}
                  onClick={() =>
                    onAdd({
                      productId: c.productId,
                      variantId: c.variantId,
                      sectionId,
                    })
                  }
                  data-testid="menu-add"
                >
                  Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SectionCard({
  section: s,
  sections,
  canEditPrice,
  pending,
  run,
}: {
  section: MenuAdminSection;
  sections: MenuAdminSection[];
  canEditPrice: boolean;
  pending: boolean;
  run: (fn: () => Promise<Result>) => void;
}) {
  return (
    <Card
      title={`${s.name} (${s.items.length})`}
      description={s.isActive ? undefined : "This section is hidden on the POS. Switch it on under Menu sections below."}
      actions={
        s.nameUr ? (
          <span className="text-sm text-muted" dir="rtl" lang="ur">
            {s.nameUr}
          </span>
        ) : undefined
      }
    >
      {s.items.length === 0 ? (
        <p className="text-sm text-muted">Nothing in this section yet. Use “Add a product to the menu” above.</p>
      ) : (
        <ul className="divide-y divide-line" data-section={s.name}>
          {s.items.map((i, idx) => (
            <ItemRow key={i.id} item={i} sections={sections} first={idx === 0} last={idx === s.items.length - 1} canEditPrice={canEditPrice} pending={pending} run={run} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ItemRow({
  item: i,
  sections,
  first,
  last,
  canEditPrice,
  pending,
  run,
}: {
  item: MenuAdminItem;
  sections: MenuAdminSection[];
  first: boolean;
  last: boolean;
  canEditPrice: boolean;
  pending: boolean;
  run: (fn: () => Promise<Result>) => void;
}) {
  const [label, setLabel] = useState(i.label ?? "");
  const [price, setPrice] = useState(i.price ?? "");
  const status = i.offSale ? (
    <Badge tone="red">Not on sale in Products</Badge>
  ) : !i.isEnabled ? (
    <Badge tone="gray">Hidden</Badge>
  ) : i.soldOutToday ? (
    <Badge tone="amber">Not available today</Badge>
  ) : (
    <Badge tone="green">Showing</Badge>
  );
  const small = "h-9 rounded-lg border border-line bg-white px-2.5 text-sm font-semibold text-navy-900 hover:border-navy-700 disabled:opacity-40";
  return (
    <li className="space-y-1.5 py-2.5" data-menu-item={i.name}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-navy-900">{i.name}</span>
          <span className="text-xs text-muted">
            {i.code} · {i.price ? `${formatRs(i.price)}/${i.unitLabel}` : "price at till"}
          </span>
        </span>
        {status}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            key={`on-${i.isEnabled}`}
            type="checkbox"
            className="size-5 accent-brand-red"
            defaultChecked={i.isEnabled}
            disabled={pending}
            onChange={(e) => run(() => updateMenuItemAction(i.id, { isEnabled: e.target.checked }))}
            aria-label={`Show ${i.name} on the menu`}
          />
          On menu
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            key={`today-${i.soldOutToday}`}
            type="checkbox"
            className="size-5 accent-brand-red"
            defaultChecked={!i.soldOutToday}
            disabled={pending}
            onChange={(e) =>
              run(() =>
                updateMenuItemAction(i.id, {
                  availableToday: e.target.checked,
                }),
              )
            }
            aria-label={`${i.name} available today`}
          />
          Available today
        </label>
        <span className="w-44 shrink-0">
          <Select
            key={`sec-${i.updatedAt}`}
            aria-label={`Section of ${i.name}`}
            className="h-9 py-0 text-sm"
            defaultValue={sections.find((s) => s.items.some((x) => x.id === i.id))?.id}
            disabled={pending}
            onChange={(e) => run(() => updateMenuItemAction(i.id, { sectionId: e.target.value }))}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </span>
        <span className="flex gap-1">
          <button type="button" className={small} disabled={pending || first} onClick={() => run(() => moveMenuItemAction(i.id, "up"))} aria-label={`Move ${i.name} up`}>
            ↑
          </button>
          <button type="button" className={small} disabled={pending || last} onClick={() => run(() => moveMenuItemAction(i.id, "down"))} aria-label={`Move ${i.name} down`}>
            ↓
          </button>
        </span>
        <span className="ms-auto">
          <ConfirmButton
            label="Remove"
            variant="danger"
            title={`Remove ${i.name} from the menu?`}
            message={<p>It disappears from the Daily Menu on every till. The product itself is not deleted: it stays in All Products with its stock and sales history.</p>}
            confirmLabel="Remove from menu"
            run={() => removeMenuItemAction(i.id)}
            testId="menu-remove"
          />
        </span>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-muted">Edit name on card{canEditPrice ? " / price" : ""}</summary>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="text-xs font-semibold text-muted">Short name on the menu card (bills keep the product name)</span>
            <Input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder={i.name} className="h-9" />
          </label>
          <button type="button" className={small} disabled={pending || label === (i.label ?? "")} onClick={() => run(() => updateMenuItemAction(i.id, { label: label.trim() || null }))}>
            Save name
          </button>
          {canEditPrice && (
            <>
              <label className="block">
                <span className="text-xs font-semibold text-muted">Price per {i.unitLabel || "unit"} (all branches without their own price)</span>
                <Input value={price} inputMode="decimal" onChange={(e) => setPrice(e.target.value)} placeholder="Price at till" className="h-9" aria-label={`Price of ${i.name}`} />
              </label>
              <button
                type="button"
                className={small}
                disabled={pending || price === (i.price ?? "")}
                onClick={() =>
                  run(() =>
                    setMenuPriceAction({
                      productId: i.productId,
                      variantId: i.variantId,
                      price,
                    }),
                  )
                }
              >
                Save price
              </button>
            </>
          )}
        </div>
      </details>
    </li>
  );
}

function Sections({ sections, pending, run }: { sections: MenuAdminSection[]; pending: boolean; run: (fn: () => Promise<Result>) => void }) {
  const [name, setName] = useState("");
  return (
    <Card title="Menu sections" description="The rows on the POS, top to bottom by order number. Hidden sections do not show on the POS.">
      <ul className="divide-y divide-line">
        {sections.map((s) => (
          <SectionRow key={`${s.id}:${s.name}:${s.sortOrder}:${s.isActive}`} section={s} pending={pending} run={run} />
        ))}
      </ul>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() =>
            saveMenuSectionAction({
              name,
              sortOrder: (sections.at(-1)?.sortOrder ?? 0) + 10,
              isActive: true,
            }),
          );
          setName("");
        }}
      >
        <label className="block">
          <span className="text-xs font-semibold text-muted">New section</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Prawns" maxLength={30} className="h-10" />
        </label>
        <button type="submit" disabled={pending || name.trim().length < 2} className={btn("secondary", "h-10")}>
          Add section
        </button>
      </form>
    </Card>
  );
}

function SectionRow({ section: s, pending, run }: { section: MenuAdminSection; pending: boolean; run: (fn: () => Promise<Result>) => void }) {
  const [name, setName] = useState(s.name);
  const [nameUr, setNameUr] = useState(s.nameUr ?? "");
  const [order, setOrder] = useState(String(s.sortOrder));
  const [active, setActive] = useState(s.isActive);
  const dirty = name !== s.name || nameUr !== (s.nameUr ?? "") || order !== String(s.sortOrder) || active !== s.isActive;
  return (
    <li className="flex flex-wrap items-end gap-2 py-3">
      <label className="block w-20">
        <span className="text-xs font-semibold text-muted">Order</span>
        <Input value={order} inputMode="numeric" onChange={(e) => setOrder(e.target.value)} className="h-9" aria-label={`Order of ${s.name}`} />
      </label>
      <label className="block min-w-40 flex-1">
        <span className="text-xs font-semibold text-muted">Name</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className="h-9" aria-label={`Name of ${s.name}`} />
      </label>
      <label className="block min-w-32 flex-1">
        <span className="text-xs font-semibold text-muted">Urdu</span>
        <Input value={nameUr} onChange={(e) => setNameUr(e.target.value)} maxLength={30} dir="rtl" lang="ur" className="h-9" />
      </label>
      <label className="flex h-9 items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-5 accent-brand-red" checked={active} onChange={(e) => setActive(e.target.checked)} /> Show
      </label>
      <button
        type="button"
        disabled={pending || !dirty}
        className={btn("outline", "h-9")}
        onClick={() =>
          run(() =>
            saveMenuSectionAction({
              id: s.id,
              name,
              nameUr: nameUr || null,
              sortOrder: Number(order) || 0,
              isActive: active,
            }),
          )
        }
      >
        Save
      </button>
      {s.items.length === 0 && (
        <ConfirmButton
          label="Delete"
          variant="danger"
          title={`Delete the section “${s.name}”?`}
          message={<p>The section is empty, so nothing else changes.</p>}
          confirmLabel="Delete section"
          run={() => deleteMenuSectionAction(s.id)}
        />
      )}
    </li>
  );
}
