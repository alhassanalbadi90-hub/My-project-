import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { trpc } from "@/lib/trpc";
import { acquisitionOverrideForManualCount, analyzeLivestockLots, CAPITAL_USAGE_MARKER, sheepCountAfterBaseline, sheepCreditBalances, sheepSalesQuantity, summarizeLivestock, summarizeLivestockCash, type LivestockBatchRecord, type LivestockEntry } from "@/lib/livestock-accounting";
import { Activity, BadgeDollarSign, CalendarDays, Check, ChevronDown, CircleDollarSign, CreditCard, HandCoins, PackagePlus, Pencil, Pill, Plus, Users, Wallet, Trash2, Skull, ChevronLeft, Stethoscope, Truck, Scissors, ClipboardList, Wheat } from "lucide-react";

type SheepSettings = {
  sheepManualCount: number | null;
  sheepManualCountAfterId: number | null;
  sheepPurchaseUnitPrice: number | null;
  sheepPurchaseTotal: number | null;
  sheepPurchaseTotalAfterId: number | null;
  sheepPurchaseQuantityBaseline: number | null;
  sheepSaleUnitPrice: number | null;
  sheepBatchAfterId: number | null;
  sheepOpeningCapital: number | null;
  sheepBatches: LivestockBatchRecord[];
};

type Movement = {
  project: "sheep";
  type: "sale" | "debt" | "stock" | "death";
  category: string;
  amount: number;
  quantity: number;
  date: string;
  customer: string;
  note: string;
};

type Props = {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  settings: SheepSettings;
  savingSettings: boolean;
  savingMovement: boolean;
  onSaveSettings: (settings: SheepSettings) => Promise<unknown>;
  onCreateBackup: () => Promise<unknown>;
  onAddMovement: (movement: Movement) => Promise<unknown>;
  onOpenExpense: (category: string) => void;
  onOpenInventoryItem?: (category: string) => void;
  inventoryStockByItem?: Map<string, { quantity: number; value: number }>;
  closeBatchTarget?: HTMLDivElement | null;
  inventoryPanel?: ReactNode;
};

const operatingExpenseItems = [
  { name: "الأعلاف", icon: Wheat, isInventory: true },
  { name: "الأدوية والتحصينات", icon: Pill, isInventory: true },
  { name: "البيطري", icon: Stethoscope },
  { name: "النقل", icon: Truck },
  { name: "المسلخ", icon: Scissors },
  { name: "مكافأة العامل", icon: HandCoins },
  { name: "أخرى", icon: ClipboardList },
];

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const format = (value: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const formatCount = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);

export default function SheepManagement({ entries, settings, savingSettings, savingMovement, onSaveSettings, onCreateBackup, onAddMovement, onOpenExpense, onOpenInventoryItem, inventoryStockByItem, closeBatchTarget, inventoryPanel }: Props) {
  const customerQuery = trpc.customers.list.useQuery({ project: "sheep" }, { retry: false });
  const summary = useMemo(() => summarizeLivestock(entries, "sheep", settings.sheepPurchaseTotal === null ? undefined : {
    manualTotal: settings.sheepPurchaseTotal,
    baselineAfterId: settings.sheepPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.sheepPurchaseQuantityBaseline ?? 0,
    unitCost: settings.sheepPurchaseUnitPrice ?? undefined,
  }), [entries, settings.sheepPurchaseTotal, settings.sheepPurchaseTotalAfterId, settings.sheepPurchaseQuantityBaseline, settings.sheepPurchaseUnitPrice]);
  const batchStartAfterId = settings.sheepBatchAfterId ?? 0;
  const batchEntries = useMemo(() => entries.filter(entry => entry.project === "sheep" && entry.id > batchStartAfterId), [entries, batchStartAfterId]);
  const batchSummary = useMemo(() => summarizeLivestock(batchEntries, "sheep", settings.sheepPurchaseTotal === null ? undefined : {
    manualTotal: settings.sheepPurchaseTotal,
    baselineAfterId: settings.sheepPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.sheepPurchaseQuantityBaseline ?? 0,
    unitCost: settings.sheepPurchaseUnitPrice ?? undefined,
  }), [batchEntries, settings.sheepPurchaseTotal, settings.sheepPurchaseTotalAfterId, settings.sheepPurchaseQuantityBaseline, settings.sheepPurchaseUnitPrice]);
  const cashSummary = useMemo(() => summarizeLivestockCash(batchEntries, "sheep", settings.sheepOpeningCapital ?? settings.sheepBatches[0]?.closingCapital ?? 0, settings.sheepPurchaseTotal === null ? undefined : {
    manualTotal: settings.sheepPurchaseTotal,
    baselineAfterId: settings.sheepPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.sheepPurchaseQuantityBaseline ?? 0,
    unitCost: settings.sheepPurchaseUnitPrice ?? undefined,
  }), [batchEntries, settings.sheepOpeningCapital, settings.sheepBatches, settings.sheepPurchaseTotal, settings.sheepPurchaseTotalAfterId, settings.sheepPurchaseQuantityBaseline, settings.sheepPurchaseUnitPrice]);
  const currentCount = settings.sheepManualCount === null
    ? summary.remainingCount
    : sheepCountAfterBaseline(entries, settings.sheepManualCount, settings.sheepManualCountAfterId ?? 0);
  const soldQuantity = sheepSalesQuantity(batchEntries);
  const batchAcquisitionOverride = settings.sheepPurchaseTotal === null ? undefined : {
    manualTotal: settings.sheepPurchaseTotal,
    baselineAfterId: settings.sheepPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.sheepPurchaseQuantityBaseline ?? 0,
    unitCost: settings.sheepPurchaseUnitPrice ?? undefined,
  };
  const lotAnalysis = useMemo(() => analyzeLivestockLots(batchEntries, "sheep", batchAcquisitionOverride), [batchEntries, settings.sheepPurchaseTotal, settings.sheepPurchaseTotalAfterId, settings.sheepPurchaseQuantityBaseline, settings.sheepPurchaseUnitPrice]);
  const purchaseLots = lotAnalysis.lots;
  const availablePurchaseLots = useMemo(() => purchaseLots.filter(lot => lot.remainingQuantity > 0 && lot.unitPrice !== null && lot.entry.id !== undefined), [purchaseLots]);

  const [editCount, setEditCount] = useState(false);
  const [countDraft, setCountDraft] = useState("");
  const [salePrice, setSalePrice] = useState(settings.sheepSaleUnitPrice === null ? "" : String(settings.sheepSaleUnitPrice));
  const [saleQuantity, setSaleQuantity] = useState("");
  const [selectedLotId, setSelectedLotId] = useState<string>("auto");
  const [saleOpen, setSaleOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [deathOpen, setDeathOpen] = useState(false);
  const [deathQuantity, setDeathQuantity] = useState("");
  const [deathDate, setDeathDate] = useState(today());
  const [deathNote, setDeathNote] = useState("");
  const [purchaseQuantity, setPurchaseQuantity] = useState("");
  const [purchaseTotal, setPurchaseTotal] = useState("");
  const [purchaseUnitPrice, setPurchaseUnitPrice] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [useCapitalBalance, setUseCapitalBalance] = useState(false);
  const [customer, setCustomer] = useState("");
  const [saleDate, setSaleDate] = useState(today());
  const [paid, setPaid] = useState(true);
  const [error, setError] = useState("");

  const saveManualCount = (event: React.FormEvent) => {
    event.preventDefault();
    const count = Number(countDraft);
    if (!Number.isInteger(count) || count < 0) return setError("أدخل عددًا صحيحًا يساوي صفرًا أو أكثر.");
    const lastEntryId = entries.reduce((maximum, entry) => Math.max(maximum, entry.id), 0);
    const unitPrice = settings.sheepPurchaseUnitPrice ?? summary.estimatedUnitCost;
    const acquisitionOverride = unitPrice === null ? null : acquisitionOverrideForManualCount(count, unitPrice, lastEntryId);
    onSaveSettings({
      ...settings,
      sheepManualCount: count,
      sheepManualCountAfterId: lastEntryId,
      ...(acquisitionOverride ? {
        sheepPurchaseUnitPrice: settings.sheepPurchaseUnitPrice ?? unitPrice,
        sheepPurchaseTotal: acquisitionOverride.manualTotal,
        sheepPurchaseTotalAfterId: acquisitionOverride.baselineAfterId,
        sheepPurchaseQuantityBaseline: acquisitionOverride.baselineQuantity,
      } : {}),
    });
    setEditCount(false);
    setError("");
  };

  const registerSale = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = Number(saleQuantity);
    const unitPrice = Number(salePrice);
    const buyer = customer.trim();
    if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice <= 0 || !buyer) {
      setError("أدخل كمية البيع وسعر الرأس واسم المشتري.");
      return;
    }
    if (quantity > currentCount) {
      setError(`الكمية أكبر من العدد المتاح (${format(currentCount)} رأس).`);
      return;
    }
    const chosenLot = selectedLotId !== "auto" ? availablePurchaseLots.find(lot => String(lot.entry.id) === selectedLotId) : undefined;
    if (selectedLotId !== "auto" && (!chosenLot || quantity > chosenLot.remainingQuantity)) {
      setError(chosenLot
        ? `الكمية (${formatCount(quantity)}) أكبر من المتبقي في دفعة شراء ${formatCount(chosenLot.lotNumber)} (${formatCount(chosenLot.remainingQuantity)} رأس). اختر «الأقدم أولًا (تلقائي)» للبيع من أكثر من دفعة أو قلّل الكمية.`
        : "الدفعة المختارة لم تعد متاحة؛ اختر دفعة أخرى أو الأقدم أولًا.");
      return;
    }
    const lotTag = chosenLot?.entry.id ? ` [lot:${chosenLot.entry.id}]` : "";
    try {
      await onAddMovement({
        project: "sheep",
        type: paid ? "sale" : "debt",
        category: paid ? "بيع أغنام" : "بيع أغنام آجل",
        amount: quantity * unitPrice,
        quantity,
        date: saleDate,
        customer: buyer,
        note: `${paid ? "بيع مدفوع" : "بيع آجل — المبلغ لم يُدفع بعد"}${lotTag}`,
      });
      if (settings.sheepSaleUnitPrice !== unitPrice) onSaveSettings({ ...settings, sheepSaleUnitPrice: unitPrice });
      setSaleQuantity("");
      setCustomer("");
      setSelectedLotId("auto");
      setPaid(true);
      setError("");
    } catch {
      setError("تعذر حفظ البيع؛ بقيت البيانات في النموذج، حاول مرة أخرى.");
    }
  };

  const salePreview = useMemo(() => {
    const qty = Number(saleQuantity) || 0;
    const price = Number(salePrice) || 0;
    const gross = qty * price;
    if (qty <= 0) return { gross: 0, capital: null as number | null, profit: null as number | null, breakdown: "" };
    const chosen = selectedLotId !== "auto" ? availablePurchaseLots.find(lot => String(lot.entry.id) === selectedLotId) : undefined;
    if (chosen && chosen.unitPrice !== null) {
      const capital = qty * chosen.unitPrice;
      return { gross, capital, profit: gross - capital, breakdown: `دفعة ${formatCount(chosen.lotNumber)} · ${formatCount(qty)} × ${format(chosen.unitPrice)} ر.ع` };
    }
    if (availablePurchaseLots.length > 0) {
      let rem = qty;
      let capital = 0;
      const parts: string[] = [];
      for (const lot of availablePurchaseLots) {
        if (rem <= 0) break;
        const take = Math.min(lot.remainingQuantity, rem);
        if (take > 0 && lot.unitPrice !== null) {
          capital += take * lot.unitPrice;
          parts.push(`دفعة ${formatCount(lot.lotNumber)} (${formatCount(take)}×${format(lot.unitPrice)})`);
          rem -= take;
        }
      }
      if (rem === 0) return { gross, capital, profit: gross - capital, breakdown: parts.join(" + ") };
    }
    const fallbackUnit = batchSummary.estimatedUnitCost ?? settings.sheepPurchaseUnitPrice;
    if (fallbackUnit !== null) {
      const capital = qty * fallbackUnit;
      return { gross, capital, profit: gross - capital, breakdown: `${formatCount(qty)} × ${format(fallbackUnit)} ر.ع` };
    }
    return { gross, capital: null as number | null, profit: null as number | null, breakdown: "" };
  }, [saleQuantity, salePrice, selectedLotId, availablePurchaseLots, batchSummary.estimatedUnitCost, settings.sheepPurchaseUnitPrice]);

  const registerPurchase = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = Number(purchaseQuantity);
    const totalInput = Number(purchaseTotal);
    const unitInput = Number(purchaseUnitPrice);
    const total = purchaseTotal.trim() ? totalInput : quantity * unitInput;
    if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(total) || total <= 0 || (purchaseTotal.trim() && purchaseUnitPrice.trim() && (!Number.isFinite(unitInput) || unitInput <= 0))) {
      setError("أدخل كمية شراء صحيحة وسعر الرأس أو إجماليًا أكبر من صفر.");
      return;
    }
    if (useCapitalBalance && total > cashSummary.currentBalance + 0.000001) {
      setError(`إجمالي الشراء أكبر من المتاح في رأس المال مع الأرباح (${format(cashSummary.currentBalance)} ر.ع).`);
      return;
    }
    try {
      await onAddMovement({ project: "sheep", type: "stock", category: "شراء أغنام", amount: total, quantity, date: purchaseDate, customer: "", note: useCapitalBalance ? `شراء أغنام · ${CAPITAL_USAGE_MARKER}` : "شراء أغنام" });
      if (settings.sheepPurchaseUnitPrice !== total / quantity) onSaveSettings({ ...settings, sheepPurchaseUnitPrice: total / quantity });
      setPurchaseQuantity(""); setPurchaseTotal(""); setPurchaseUnitPrice(""); setUseCapitalBalance(false); setPurchaseOpen(false); setError("");
    } catch { setError("تعذر حفظ شراء الأغنام؛ حاول مرة أخرى."); }
  };

  const registerDeath = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = Number(deathQuantity);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > currentCount) {
      setError(`أدخل عددًا صحيحًا موجبًا لا يتجاوز العدد الحالي (${formatCount(currentCount)} رأس).`);
      return;
    }
    try {
      await onAddMovement({ project: "sheep", type: "death", category: "نفوق أغنام", amount: 0, quantity, date: deathDate, customer: "", note: deathNote.trim() });
      setDeathQuantity(""); setDeathNote(""); setDeathOpen(false); setError("");
    } catch { setError("تعذر تسجيل النفوق؛ حاول مرة أخرى."); }
  };

  const closeBatch = async () => {
    const lastEntryId = entries.reduce((maximum, entry) => Math.max(maximum, entry.id), 0);
    const archive: LivestockBatchRecord = {
      id: `sheep-${Date.now()}-${lastEntryId}`,
      closedAt: today(),
      remainingCount: currentCount,
      totalAcquisitionCost: batchSummary.totalAcquisitionCost,
      netProfit: batchSummary.netProfit,
      soldQuantity: sheepSalesQuantity(batchEntries),
      deathCount: batchSummary.deathCount,
      openingCapital: cashSummary.openingCapital,
      closingCapital: cashSummary.currentBalance,
      totalSpent: cashSummary.totalSpent,
      operatingExpenses: batchSummary.operatingExpenses,
      saleProfitBeforeOperating: batchSummary.saleProfitBeforeOperating,
      capitalReturnedFromSales: batchSummary.capitalReturnedFromSales,
      salesRevenue: batchSummary.recognizedSalesRevenue,
      entryIds: batchEntries.flatMap(entry => entry.id === undefined ? [] : [entry.id]),
    };
    try {
      await onSaveSettings({
      ...settings,
      sheepBatchAfterId: lastEntryId,
      sheepBatches: [archive, ...settings.sheepBatches],
      sheepManualCount: 0,
      sheepManualCountAfterId: lastEntryId,
      sheepPurchaseUnitPrice: null,
      sheepPurchaseTotal: 0,
      sheepPurchaseTotalAfterId: lastEntryId,
      sheepPurchaseQuantityBaseline: 0,
      sheepOpeningCapital: cashSummary.currentBalance,
      });
    } catch {
      setError("تعذر حفظ الدفعة؛ لم يبدأ الإقفال. حاول مرة أخرى.");
      return;
    }
    setEditCount(false);
    setSaleOpen(false); setPurchaseOpen(false); setDeathOpen(false);
    setError("");
    try {
      await onCreateBackup();
    } catch {
      setError("تم إقفال الدفعة وحفظ تفاصيلها، لكن تعذر إنشاء النسخة الاحتياطية تلقائيًا. أعد المحاولة من قسم الملخص.");
    }
  };
  const hasBatchData = batchEntries.length > 0 || currentCount > 0 || settings.sheepPurchaseUnitPrice !== null || settings.sheepOpeningCapital !== null || batchSummary.totalAcquisitionCost > 0;



  return <><section className="sheepManagerCard" aria-labelledby="sheep-manager-heading">

    <div className="sheepManagerHeading">
      <span className="sheepManagerIcon"><Activity size={22}/></span>
      <div><h2 id="sheep-manager-heading">إدارة الأغنام والبيع</h2><p>إدارة مستقلة للعدد والأسعار والبيع والنفوق</p></div>
    </div>

    <div className="sheepStats" aria-live="polite">
      <div className="sheepStat statCount"><span><Activity size={17}/> العدد الحالي</span><strong>{formatCount(currentCount)} <small>رأس</small></strong><button type="button" onClick={() => { setCountDraft(String(currentCount)); setEditCount((value) => !value); setError(""); }}><Pencil size={14}/> ضبط يدوي</button></div>

      <div className="sheepStat statSold"><span><Check size={17}/> كمية البيع المسجلة</span><strong>{formatCount(soldQuantity)} <small>رأس</small></strong><small className="sheepStatHint">تتحدث تلقائيًا مع كل بيع</small></div>
      <div className="sheepStat deathCountStat statDeath"><span><Skull size={17}/> إجمالي النفوق</span><strong>{formatCount(batchSummary.deathCount)} <small>رأس</small></strong><small className="sheepStatHint">في الدفعة الحالية</small></div>
    </div>

    {editCount && <form className="sheepInlineEditor" onSubmit={saveManualCount}><label>أدخل العدد الحالي يدويًا<input type="number" min="0" step="1" inputMode="numeric" required value={countDraft} onChange={(event) => setCountDraft(event.target.value)}/></label><button type="submit" disabled={savingSettings}><Check size={16}/> حفظ العدد</button><small>يحفظ كرصيد افتتاحي، ويحدّث إجمالي الشراء حسب سعر الرأس المسجل.</small></form>}

    <button className="sheepDisclosureButton saleDisclosureButton" type="button" aria-expanded={saleOpen} onClick={() => setSaleOpen(value => !value)}><BadgeDollarSign size={19}/><span>تسجيل بيع</span><ChevronDown size={17}/></button>
    {saleOpen && <form className="sheepSaleForm" onSubmit={registerSale}>
      <h3><CircleDollarSign size={18}/> تسجيل بيع أغنام</h3>
      <div className="sheepSaleFields">
        <label>الكمية<input type="number" min="1" step="1" inputMode="numeric" required value={saleQuantity} onChange={(event) => setSaleQuantity(event.target.value)} placeholder="عدد الأغنام"/></label>
        <label>سعر البيع للرأس (ر.ع)<input type="number" min="0.001" step="0.001" inputMode="decimal" required value={salePrice} onChange={(event) => setSalePrice(event.target.value)} placeholder="سعر الرأس"/></label>
        {availablePurchaseLots.length > 0 && <label className="saleLotSelector">دفعة الشراء (تحديد رأس مال الرأس)<select value={selectedLotId} onChange={event => setSelectedLotId(event.target.value)}><option value="auto">الأقدم أولًا (تلقائي)</option>{availablePurchaseLots.map(lot => <option key={lot.entry.id} value={String(lot.entry.id)}>دفعة شراء {formatCount(lot.lotNumber)} ({lot.date || "بدون تاريخ"}) · شراء {format(lot.unitPrice!)} ر.ع · متبقٍ {formatCount(lot.remainingQuantity)} رأس</option>)}</select></label>}
        <label>اسم المشتري<input list="sheep-buyer-suggestions" required value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="اسم الزبون"/><datalist id="sheep-buyer-suggestions">{(customerQuery.data ?? []).map((item) => <option key={item.id} value={item.name}/>)}</datalist></label>
        <label><span><CalendarDays size={15}/> تاريخ البيع</span><input type="date" required value={saleDate} onChange={(event) => setSaleDate(event.target.value)}/></label>
      </div>
      <label className="sheepPaidChoice"><input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)}/><span>{paid ? "مدفوع بالكامل" : "لم يدفع — سجله كدين على المشتري"}</span></label>
      <div className="saleProfitPreview">
        <span>رأس المال للرأس (سعر الشراء) <b>{salePreview.capital === null ? "غير محدد" : `${format(salePreview.capital)} ر.ع`}</b></span>
        <span>صافي ربح البيع <b>{salePreview.profit === null ? "غير محدد" : `${format(salePreview.profit)} ر.ع`}</b></span>
        <span className="salePreviewGross">الإجمالي (يُضاف لرأس المال مع الأرباح) <b>{format(salePreview.gross)} ر.ع</b></span>
        {salePreview.breakdown && <small>{salePreview.breakdown}</small>}
      </div>
      <button className="sheepSubmitSale" type="submit" disabled={savingMovement}><Plus size={17}/>{savingMovement ? "جارٍ الحفظ…" : paid ? "حفظ البيع" : "حفظ البيع كدين"}</button>
    </form>}

    <button className="sheepDisclosureButton purchaseDisclosureButton" type="button" aria-expanded={purchaseOpen} onClick={() => setPurchaseOpen(value => !value)}><PackagePlus size={19}/><span>تسجيل شراء أغنام{purchaseLots.length > 0 ? ` (${formatCount(purchaseLots.length)} ${purchaseLots.length === 1 ? "دفعة" : "دفعات"})` : ""}</span><ChevronDown size={17}/></button>
    {purchaseOpen && <><form className="sheepPurchaseForm" onSubmit={registerPurchase}><label>الكمية<input type="number" min="1" step="1" required value={purchaseQuantity} onChange={event => setPurchaseQuantity(event.target.value)} placeholder="عدد الأغنام"/></label><label>سعر الرأس الواحد (ر.ع)<input type="number" min="0.001" step="0.001" value={purchaseUnitPrice} onChange={event => setPurchaseUnitPrice(event.target.value)} placeholder="اختياري عند إدخال الإجمالي"/></label><label>إجمالي الشراء (ر.ع)<input type="number" min="0.001" step="0.001" value={purchaseTotal} onChange={event => setPurchaseTotal(event.target.value)} placeholder="اختياري عند إدخال سعر الرأس"/></label><label>تاريخ الشراء<input type="date" required value={purchaseDate} onChange={event => setPurchaseDate(event.target.value)}/></label>{cashSummary.currentBalance > 0 && <label className="purchaseCapitalChoice"><input type="checkbox" checked={useCapitalBalance} onChange={event => setUseCapitalBalance(event.target.checked)}/><span>الدفع من رصيد «رأس المال مع الأرباح» (المتاح: {format(cashSummary.currentBalance)} ر.ع)</span></label>}<small>أدخل سعر الرأس أو الإجمالي؛ يسجل كمخزون ويزيد عدد الأغنام دون إضافته إلى المصروفات التشغيلية.</small><button className="sheepSubmitPurchase" type="submit" disabled={savingMovement}><Plus size={16}/>{savingMovement ? "جارٍ الحفظ…" : "حفظ الشراء"}</button></form>
    {purchaseLots.length > 0 && <div className="purchaseLotsCard" aria-label="تفاصيل دفعات شراء الأغنام">
      <div className="purchaseLotsHeader"><strong>دفعات الشراء في الدفعة الحالية ({formatCount(purchaseLots.length)})</strong><small>الإجمالي {formatCount(purchaseLots.reduce((s, lot) => s + lot.quantity, 0))} رأس · {format(purchaseLots.reduce((s, lot) => s + lot.amount, 0))} ر.ع</small></div>
      <div className="purchaseLotsList">{purchaseLots.map(lot => <div className="purchaseLotItem" key={lot.entry.id ?? lot.lotNumber}>
        <div className="purchaseLotTop"><strong>دفعة شراء {formatCount(lot.lotNumber)}</strong><span><CalendarDays size={13}/> {lot.date || "بدون تاريخ"} · {lot.remainingQuantity > 0 ? `متبقٍ ${formatCount(lot.remainingQuantity)} رأس` : "تم بيعها بالكامل"}</span></div>
        <div className="purchaseLotMeta"><span>العدد <b>{formatCount(lot.quantity)} رأس</b></span><span>سعر الرأس <b>{lot.unitPrice === null ? "—" : `${format(lot.unitPrice)} ر.ع`}</b></span><span>الإجمالي <b>{format(lot.amount)} ر.ع</b></span></div>
        {lot.fromCapitalBalance && <small className="purchaseLotTag">مدفوعة من رصيد رأس المال مع الأرباح</small>}
      </div>)}</div>
    </div>}</>}

    <button className="sheepDisclosureButton deathDisclosureButton" type="button" aria-expanded={deathOpen} onClick={() => setDeathOpen(value => !value)}><Skull size={18}/><span>تسجيل نفوق أغنام</span><ChevronDown size={17}/></button>
    {deathOpen && <form className="sheepDeathForm" onSubmit={registerDeath}><label>عدد الأغنام النافقة<input type="number" min="1" max={Math.floor(currentCount)} step="1" inputMode="numeric" required value={deathQuantity} onChange={event => setDeathQuantity(event.target.value)} placeholder="عدد الأغنام"/></label><label>تاريخ النفوق<input type="date" required value={deathDate} onChange={event => setDeathDate(event.target.value)}/></label><label className="sheepDeathNote">ملاحظة (اختيارية)<input value={deathNote} maxLength={500} onChange={event => setDeathNote(event.target.value)} placeholder="مثال: سبب أو تفاصيل"/></label><small>يُخصم العدد مباشرةً، ولا يُسجل كمصروف.</small><button className="sheepSubmitDeath" type="submit" disabled={savingMovement}><Skull size={16}/>{savingMovement ? "جارٍ الحفظ…" : "حفظ النفوق"}</button></form>}


    <details className="sheepOperatingExpenses">
      <summary><span className="sheepOperatingIcon"><Wallet size={17}/></span><strong>المصاريف التشغيلية</strong><small>الأعلاف والعلاج والنقل وغيرها</small><ChevronDown size={17}/></summary>
      <div className="sheepOperatingItems">{operatingExpenseItems.map(({ name, icon: Icon, isInventory }) => {
        const remaining = isInventory ? (inventoryStockByItem?.get(name)?.quantity ?? 0) : 0;
        return <button type="button" key={name} onClick={() => (isInventory && onOpenInventoryItem ? onOpenInventoryItem(name) : onOpenExpense(name))}><span><Icon size={18}/></span><span className="operatingItemLabel"><strong>{name}</strong>{remaining > 0.0000001 && <small className="operatingItemStock">متبقٍ {new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(remaining)}</small>}</span><ChevronLeft size={16}/></button>;
      })}</div>
      {inventoryPanel}
    </details>


    {error && <p className="sheepManagerError" role="alert">{error}</p>}
  </section>{closeBatchTarget && createPortal(<button className="sheepCloseBatch" type="button" disabled={savingSettings || savingMovement || !hasBatchData} onClick={closeBatch}><Check size={25}/><span>{savingSettings ? "جارٍ حفظ الدفعة…" : "إقفال الدفعة وبدء دفعة جديدة"}</span></button>, closeBatchTarget)}</>;
}


export function SheepTransactionLog({ entries, onDelete, deleting = false }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onDelete: (entry: LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null }) => void;
  deleting?: boolean;
}) {
  const transactions = useMemo(() => entries.filter(entry =>
    entry.project === "sheep" && (["sale", "debt"].includes(entry.type) || ((entry.type === "stock" || entry.type === "expense") && entry.category.includes("شراء أغنام"))),
  ).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id), [entries]);
  return <details className="sheepTransactions">
    <summary><span>سجل معاملات الأغنام</span><b>{transactions.length}</b><ChevronDown size={17}/></summary>
    <div className="sheepTransactionList">{transactions.length === 0 ? <p className="sheepNoCredits">لا توجد معاملات بيع أو شراء أو تحصيل مسجلة.</p> : transactions.map(entry => <article className="sheepTransaction" key={entry.id}>
      <span><strong>{entry.category}</strong><small>{entry.date}{entry.customer ? ` · ${entry.customer}` : ""}{Number(entry.quantity ?? 0) > 0 ? ` · ${formatCount(Number(entry.quantity))} رأس` : ""}</small></span>
      <b>{format(Number(entry.amount))} ر.ع{entry.type === "stock" ? ` · شراء ${formatCount(Number(entry.quantity ?? 0))} رأس` : ""}</b>
      <button className="sheepDeleteButton" type="button" disabled={deleting} onClick={() => onDelete(entry)} aria-label={`حذف ${entry.category} بتاريخ ${entry.date}`}><Trash2 size={15}/><span>حذف</span></button>
    </article>)}</div>
  </details>;
}


export function SheepLossLog({ entries, onDelete, deleting = false }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onDelete: (entry: LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null }) => void;
  deleting?: boolean;
}) {
  const losses = useMemo(() => entries.filter(entry => entry.project === "sheep" && entry.type === "death").sort((a,b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id), [entries]);
  return <details className="sheepLosses">
    <summary><span><Skull size={17}/> سجل نفوق الأغنام</span><b>{losses.length}</b><ChevronDown size={17}/></summary>
    <div className="sheepLossList">{losses.length === 0 ? <p className="sheepNoCredits">لا توجد خسائر مسجلة.</p> : losses.map(entry => <article key={entry.id}><span>{entry.date}</span><strong>{formatCount(Number(entry.quantity ?? 0))} رأس</strong>{entry.note && <small>{entry.note}</small>}<button className="sheepDeleteButton" type="button" disabled={deleting} onClick={() => onDelete(entry)} aria-label={`حذف سجل نفوق بتاريخ ${entry.date}`}><Trash2 size={15}/><span>حذف</span></button></article>)}</div>
  </details>;
}

export function SheepCredits({ entries, onAddMovement, savingMovement }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onAddMovement: (movement: Movement) => Promise<unknown>;
  savingMovement: boolean;
}) {
  const openCredits = useMemo(() => sheepCreditBalances(entries).sort((a, b) => (b.entry.date ?? "").localeCompare(a.entry.date ?? "")), [entries]);
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [settlementAmount, setSettlementAmount] = useState("");
  const [error, setError] = useState("");
  const registerCollection = async (event: React.FormEvent, credit: (typeof openCredits)[number]) => {
    event.preventDefault();
    const amount = Number(settlementAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > credit.remainingAmount + 0.000001) { setError(`أدخل مبلغًا من 0.001 إلى ${format(credit.remainingAmount)} ر.ع.`); return; }
    try {
      await onAddMovement({ project: "sheep", type: "debt", category: "تحصيل دين أغنام", amount, quantity: 0, date: today(), customer: credit.entry.customer ?? "", note: `تسديد بيع أغنام #${credit.entry.id}` });
      setSettlingId(null); setSettlementAmount(""); setError("");
    } catch { setError("تعذر تسجيل التحصيل؛ حاول مرة أخرى."); }
  };
  return <details className="sheepCredits">
    <summary><span><CreditCard size={18}/> مبيعات الأغنام غير المسددة</span><b>{openCredits.length}</b><ChevronDown size={18}/></summary>
    {openCredits.length === 0 ? <p className="sheepNoCredits">لا توجد مبالغ غير مسددة.</p> : <div className="sheepCreditList">{openCredits.map(credit => <article className="sheepCreditItem" key={credit.entry.id}>
      <div className="sheepCreditIdentity"><Users size={17}/><strong>{credit.entry.customer || "مشتري غير محدد"}</strong><small><CalendarDays size={13}/> {credit.entry.date}</small></div>
      <div className="sheepCreditDetails"><span>العدد الأصلي <b>{formatCount(Number(credit.entry.quantity ?? 0))} رأس</b></span><span>سعر الوحدة <b>{format(Number(credit.entry.amount) / Math.max(1, Number(credit.entry.quantity ?? 0)))} ر.ع</b></span><span>المبلغ الأصلي <b>{format(Number(credit.entry.amount))} ر.ع</b></span><span>المبلغ المتبقي <b>{format(credit.remainingAmount)} ر.ع</b></span></div>
      {settlingId === credit.entry.id ? <form className="sheepSettlementForm" onSubmit={event => registerCollection(event, credit)}><label>مبلغ التحصيل<input type="number" min="0.001" max={credit.remainingAmount} step="0.001" inputMode="decimal" required value={settlementAmount} onChange={event => setSettlementAmount(event.target.value)}/></label><button type="submit" disabled={savingMovement}><HandCoins size={15}/> تسجيل السداد</button><button type="button" onClick={() => setSettlingId(null)}>إلغاء</button></form> : <button className="sheepCollectButton" type="button" onClick={() => { setSettlingId(credit.entry.id); setSettlementAmount(String(credit.remainingAmount)); setError(""); }}><HandCoins size={15}/> تسجيل سداد</button>}
    </article>)}</div>}
    {error && <p className="sheepManagerError" role="alert">{error}</p>}
  </details>;
}
