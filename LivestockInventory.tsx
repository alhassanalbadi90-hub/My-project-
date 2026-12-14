import { useEffect, useMemo, useState } from "react";
import { Boxes, CalendarDays, ChevronDown, Minus, PackagePlus, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { inventoryVarietyBalances, type InventoryTransaction } from "@/lib/livestock-accounting";

export type InventoryMovement = InventoryTransaction & { id: string; batchAfterId: number };
type Project = "sheep" | "poultry";

export type InventoryChange =
  | { operation: "add"; project: Project; item: string; variety?: string; action: "purchase" | "use"; quantity: number; unitPrice: number; date: string; batchAfterId: number }
  | { operation: "edit"; id: string; project: Project; item: string; variety?: string; action: "purchase" | "use"; quantity: number; unitPrice: number; date: string; batchAfterId: number }
  | { operation: "delete"; id: string; project: Project };

const fmt = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
const fmtMoney = (value: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export function requiresVarietyForItem(item: string): boolean {
  return item === "الأعلاف" || item === "الأدوية والتحصينات" || item === "الأدوية والتحصينات والمعقمات";
}

function varietyFieldMeta(item: string) {
  if (item === "الأعلاف") {
    return { label: "اسم / نوع العلف", placeholder: "مثال: شعير، برسيم، علف بادي…", required: true };
  }
  if (item === "الأدوية والتحصينات" || item === "الأدوية والتحصينات والمعقمات") {
    return { label: "اسم الدواء / التحصين", placeholder: "مثال: مضاد حيوي، فيتامينات، معقم…", required: true };
  }
  return { label: "النوع / الاسم (اختياري)", placeholder: "مثال: نوع النشارة أو الحجم…", required: false };
}

type RemainingProps = {
  project: Project;
  movements: InventoryMovement[];
  ready: boolean;
  initializationError?: string;
};

/** Compact informational icon/card showing only remaining stock balances by item and variety. */
export function InventoryRemainingBadge({ project, movements, ready, initializationError }: RemainingProps) {
  const activeBalances = useMemo(
    () => inventoryVarietyBalances(movements, project).filter((entry) => entry.quantity > 0.0000001),
    [movements, project],
  );
  const totalValue = useMemo(
    () => activeBalances.reduce((sum, entry) => sum + entry.value, 0),
    [activeBalances],
  );

  return (
    <details className={`inventoryRemainingCard ${project}`}>
      <summary>
        <span className="inventoryRemainingIcon"><Boxes size={16} /></span>
        <span className="inventoryRemainingTitle">
          <strong>المتبقي في المخزون</strong>
          <small>
            {!ready && !initializationError
              ? "جارٍ تجهيز السجلات…"
              : activeBalances.length === 0
                ? "لا يوجد متبقٍ حاليًا · يُرحّل المتبقي تلقائيًا"
                : `${activeBalances.length} ${activeBalances.length === 1 ? "نوع متبقٍ" : "أنواع متبقية"} · القيمة ${fmtMoney(totalValue)} ر.ع`}
          </small>
        </span>
        <ChevronDown size={16} />
      </summary>
      <div className="inventoryRemainingBody">
        {initializationError && <small className="inventorySetupError" role="alert">{initializationError}</small>}
        {activeBalances.length === 0 ? (
          <p className="inventoryRemainingEmpty">لا توجد كميات متبقية حاليًا. اضغط على أيقونة الأعلاف أو الأدوية أعلاه للإضافة أو الصرف.</p>
        ) : (
          <div className="inventoryRemainingGrid">
            {activeBalances.map((entry) => (
              <div className="inventoryRemainingItem" key={`${entry.item}-${entry.variety}`}>
                <span className="inventoryRemainingName">
                  <strong>{entry.variety || "رصيد عام"}</strong>
                  <small>{entry.item}</small>
                </span>
                <b>{fmt(entry.quantity)} متبقٍ</b>
                <small>متوسط الوحدة {fmtMoney(entry.unitPrice)} ر.ع · القيمة {fmtMoney(entry.value)} ر.ع</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

type ModalProps = {
  project: Project;
  item: string;
  movements: InventoryMovement[];
  batchAfterId: number;
  saving: boolean;
  ready: boolean;
  initializationError?: string;
  onClose: () => void;
  onChange: (change: InventoryChange) => Promise<unknown>;
};

export function LivestockInventoryModal({
  project,
  item,
  movements,
  batchAfterId,
  saving,
  ready,
  initializationError,
  onClose,
  onChange,
}: ModalProps) {
  const fieldMeta = varietyFieldMeta(item);
  const itemBalances = useMemo(
    () => inventoryVarietyBalances(movements, project).filter((entry) => entry.item === item),
    [movements, project, item],
  );
  const availableBalances = useMemo(
    () => itemBalances.filter((entry) => entry.quantity > 0.0000001),
    [itemBalances],
  );
  const knownVarieties = useMemo(() => {
    const seen = new Set<string>();
    for (const movement of movements) {
      if (movement.project === project && movement.item === item && movement.variety?.trim()) {
        seen.add(movement.variety.trim());
      }
    }
    return Array.from(seen);
  }, [movements, project, item]);

  const rows = useMemo(
    () => movements.filter((movement) => movement.project === project && movement.item === item).slice().reverse(),
    [movements, project, item],
  );

  const [action, setAction] = useState<"purchase" | "use">("purchase");
  const [variety, setVariety] = useState("");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(today());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const editing = editingId ? rows.find((movement) => movement.id === editingId) ?? null : null;

  useEffect(() => {
    if (action === "use" && !editing) {
      const current = availableBalances.find((entry) => entry.variety === variety.trim());
      if (!current && availableBalances.length > 0) {
        setVariety(availableBalances[0].variety);
      }
    }
  }, [action, availableBalances, editing, variety]);

  const selectedBalance = useMemo(
    () => itemBalances.find((entry) => entry.variety === variety.trim()) ?? { item, variety: variety.trim(), quantity: 0, value: 0, unitPrice: 0 },
    [itemBalances, item, variety],
  );

  const useOptions = useMemo(() => {
    const list = availableBalances.slice();
    if (editing && !list.some((entry) => entry.variety === (editing.variety ?? "").trim())) {
      list.unshift({
        item,
        variety: (editing.variety ?? "").trim(),
        quantity: selectedBalance.quantity,
        value: selectedBalance.value,
        unitPrice: editing.unitPrice,
      });
    }
    return list;
  }, [availableBalances, editing, item, selectedBalance]);

  const resetForm = () => {
    setEditingId(null);
    setQuantity("");
    setPrice("");
    setDate(today());
    setAction("purchase");
    setVariety("");
    setError("");
  };

  const startEdit = (movement: InventoryMovement) => {
    if (!movement.ledgerEntryId) {
      setError("هذه حركة قديمة؛ ستتم تهيئتها بعد حفظ النسخة الاحتياطية.");
      return;
    }
    setEditingId(movement.id);
    setAction(movement.action);
    setVariety(movement.variety ?? "");
    setQuantity(String(movement.quantity));
    setPrice(String(movement.unitPrice));
    setDate(movement.date);
    setError("");
  };

  const effectiveUnitPrice = action === "purchase"
    ? (Number(price) || 0)
    : 0;
  const previewTotal = (Number(quantity) || 0) * effectiveUnitPrice;
  const remainingAfterUse = Math.max(0, selectedBalance.quantity + (editing && editing.action === "use" && (editing.variety ?? "").trim() === variety.trim() ? editing.quantity : 0) - (Number(quantity) || 0));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(quantity);
    const enteredUnitPrice = Number(price);
    const cleanVariety = variety.trim();

    if (!ready) {
      setError("يُجهّز النظام السجلات القديمة بعد حفظ نسخة احتياطية؛ انتظر لحظات ثم أعد المحاولة.");
      return;
    }
    const allowsLegacyBlankUse = action === "use" && !cleanVariety && itemBalances.some((entry) => entry.variety === "" && entry.quantity > 0);
    if (fieldMeta.required && !cleanVariety && !allowsLegacyBlankUse) {
      setError(item === "الأعلاف" ? "أدخل اسم نوع العلف أولًا." : "أدخل اسم الدواء أو التحصين أولًا.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || (action === "purchase" && (!Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0)) || !date) {
      setError("أدخل كمية وسعرًا وتاريخًا صحيحًا.");
      return;
    }
    if (!editing && action === "use" && amount > selectedBalance.quantity + 0.0000001) {
      setError(`الكمية المطلوبة أكبر من المتبقي من «${cleanVariety || item}» (${fmt(selectedBalance.quantity)}).`);
      return;
    }

    const unitPrice = action === "purchase" ? enteredUnitPrice : 0;

    try {
      const common = {
        project,
        item,
        ...(cleanVariety ? { variety: cleanVariety } : {}),
        action,
        quantity: amount,
        unitPrice,
        date,
        batchAfterId: editing?.batchAfterId ?? batchAfterId,
      };
      await onChange(editing ? { operation: "edit", id: editing.id, ...common } : { operation: "add", ...common });
      resetForm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر حفظ الحركة؛ لم يتغير المخزون أو دفتر المصاريف.");
    }
  };

  const remove = async (movement: InventoryMovement) => {
    if (!movement.ledgerEntryId) {
      setError("هذه حركة قديمة غير مرتبطة بقيد محدد؛ لم يتم حذفها.");
      return;
    }
    const label = movement.action === "purchase" ? "الإضافة" : "الصرف";
    const title = movement.variety ? `${movement.item} (${movement.variety})` : movement.item;
    if (!window.confirm(`إلغاء ${label} ${title} بتاريخ ${movement.date}؟ سيُعاد احتساب الرصيد المتبقي والقيد المرتبط في المصاريف. إذا أصبح الرصيد سالبًا سيُرفض الإلغاء.`)) return;
    setError("");
    try {
      await onChange({ operation: "delete", id: movement.id, project });
      if (editingId === movement.id) resetForm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر إلغاء الحركة؛ لم يتغير المخزون أو دفتر المصاريف.");
    }
  };

  return (
    <div className="modalBackdrop" onClick={onClose}>
      <div className="entryModal inventoryItemModal" dir="rtl" onClick={(event) => event.stopPropagation()}>
        <div className="modalHead">
          <div>
            <span className="eyebrow">المصاريف التشغيلية · {project === "sheep" ? "الأغنام" : "الدواجن"}</span>
            <h2>{item}</h2>
          </div>
          <button type="button" className="roundBtn closeBtn" aria-label="إغلاق" onClick={onClose}><X /></button>
        </div>

        <p className="livestockInventoryIntro">
          عند الشراء يُسجّل السعر مباشرةً في المصاريف التشغيلية ويُضاف للرصيد المتبقي؛ وعند الصرف تُسجّل الكمية فقط لمتابعة المتبقي دون احتساب أي سعر إضافي.
        </p>

        {availableBalances.length > 0 && (
          <div className="inventoryModalStockStrip">
            {availableBalances.map((entry) => (
              <span key={entry.variety || "default"}>
                <strong>{entry.variety || "رصيد عام"}</strong>
                <b>{fmt(entry.quantity)} متبقٍ</b>
                <small>{fmtMoney(entry.unitPrice)} ر.ع/وحدة</small>
              </span>
            ))}
          </div>
        )}

        <form className="livestockInventoryForm" onSubmit={submit}>
          <div className="inventoryActionSwitch">
            <button
              type="button"
              disabled={!ready || Boolean(editing)}
              className={action === "purchase" ? "selected" : ""}
              onClick={() => { setAction("purchase"); setError(""); }}
            >
              <PackagePlus size={15} /> شراء (مصروف)
            </button>
            <button
              type="button"
              disabled={!ready || Boolean(editing)}
              className={action === "use" ? "selected" : ""}
              onClick={() => { setAction("use"); setError(""); }}
            >
              <Minus size={15} /> صرف (كمية فقط)
            </button>
          </div>

          {action === "use" ? (
            <label className="inventoryWideField">
              {fieldMeta.label}
              {useOptions.length > 0 ? (
                <select disabled={!ready} value={variety} onChange={(event) => setVariety(event.target.value)}>
                  {useOptions.map((entry) => (
                    <option key={entry.variety || "legacy"} value={entry.variety}>
                      {(entry.variety || "رصيد سابق بدون اسم")} — متبقٍ {fmt(entry.quantity)}
                    </option>
                  ))}
                </select>
              ) : (
                <input type="text" readOnly value="لا يوجد رصيد متبقٍ للصرف — أضف كمية أولًا" />
              )}
            </label>
          ) : (
            <label className="inventoryWideField">
              {fieldMeta.label}
              <input
                disabled={!ready}
                type="text"
                maxLength={80}
                required={fieldMeta.required}
                list={`variety-suggestions-${project}-${item}`}
                value={variety}
                onChange={(event) => setVariety(event.target.value)}
                placeholder={fieldMeta.placeholder}
              />
              <datalist id={`variety-suggestions-${project}-${item}`}>
                {knownVarieties.map((name) => <option key={name} value={name} />)}
              </datalist>
            </label>
          )}

          {action === "purchase" && knownVarieties.length > 0 && (
            <div className="inventoryVarietyChips">
              {knownVarieties.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={variety.trim() === name ? "selected" : ""}
                  onClick={() => setVariety(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          <label>
            الكمية
            <input
              disabled={!ready || (action === "use" && useOptions.length === 0)}
              type="number"
              min="0.001"
              step="0.001"
              inputMode="decimal"
              required
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              placeholder="مثال: 5"
            />
          </label>

          {action === "purchase" ? (
            <label>
              سعر الوحدة (ر.ع)
              <input
                disabled={!ready}
                type="number"
                min="0"
                step="0.001"
                inputMode="decimal"
                required
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="0.000"
              />
            </label>
          ) : (
            <div className="inventoryTotalPreview">
              <span>المتبقي بعد الصرف</span>
              <strong>{fmt(remainingAfterUse)}</strong>
            </div>
          )}

          <label>
            التاريخ
            <input disabled={!ready} type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
          </label>

          {action === "purchase" ? (
            <div className="inventoryTotalPreview">
              <span>إجمالي المصروف</span>
              <strong>{fmtMoney(previewTotal)} <small>ر.ع</small></strong>
            </div>
          ) : (
            <div className="inventoryTotalPreview inventoryUseOnlyNote">
              <span>الصرف للكمية فقط</span>
              <small>لا يدخل في السعر — سُجّل سعره عند الشراء</small>
            </div>
          )}

          <button
            className="inventorySubmitButton"
            disabled={saving || !ready || (action === "use" && useOptions.length === 0)}
            type="submit"
          >
            {editing ? <Pencil size={16} /> : action === "purchase" ? <PackagePlus size={16} /> : <Minus size={16} />}
            {saving ? "جارٍ الحفظ…" : editing ? "حفظ التعديل" : action === "purchase" ? "تسجيل الشراء في المصاريف" : "تسجيل صرف الكمية"}
          </button>

          {editing && (
            <button className="inventoryCancelEdit" type="button" onClick={resetForm}>
              <RotateCcw size={15} /> إلغاء التعديل
            </button>
          )}

          {!ready && !initializationError && <small className="inventorySetupNote" role="status">جارٍ تجهيز السجلات القديمة بعد حفظ نسخة احتياطية…</small>}
          {initializationError && <small className="inventorySetupError" role="alert">{initializationError}</small>}
          {error && <small className="inventoryActionError" role="alert">{error}</small>}
        </form>

        <div className="livestockInventoryLog">
          <strong>سجل {item} ({rows.length})</strong>
          {rows.length === 0 ? (
            <small>لا توجد حركات مسجلة لهذا البند بعد.</small>
          ) : (
            rows.map((movement) => (
              <div className="livestockInventoryLogRow" key={movement.id}>
                <span>
                  <b>
                    {movement.action === "purchase" ? "شراء (مصروف)" : "صرف كمية"}
                    {movement.variety ? ` · ${movement.variety}` : ""}
                  </b>
                  <small>
                    <CalendarDays size={12} /> {movement.date} · الكمية {fmt(movement.quantity)}
                    {movement.action === "purchase" ? ` · سعر الوحدة ${fmtMoney(movement.unitPrice)} ر.ع` : " · لا يدخل في السعر"}
                  </small>
                </span>
                <b>{movement.action === "purchase" ? `${fmtMoney(movement.quantity * movement.unitPrice)} ر.ع` : "كمية فقط"}</b>
                <span className="inventoryRowActions">
                  <button
                    type="button"
                    disabled={saving || !ready || !movement.ledgerEntryId}
                    aria-label={`تعديل حركة ${movement.variety || movement.item} بتاريخ ${movement.date}`}
                    title="تعديل الحركة"
                    onClick={() => startEdit(movement)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={saving || !ready || !movement.ledgerEntryId}
                    aria-label={`إلغاء حركة ${movement.variety || movement.item} بتاريخ ${movement.date}`}
                    title="إلغاء الحركة وإعادة الاحتساب"
                    onClick={() => void remove(movement)}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
