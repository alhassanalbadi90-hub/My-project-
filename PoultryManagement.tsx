import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { trpc } from "@/lib/trpc";
import { acquisitionOverrideForManualCount, analyzeLivestockLots, CAPITAL_USAGE_MARKER, poultryCountAfterBaseline, poultryCreditBalances, poultrySalesQuantity, summarizeLivestock, summarizeLivestockCash, type LivestockBatchRecord, type LivestockEntry } from "@/lib/livestock-accounting";
import { BadgeDollarSign, Bird, Boxes, CalendarDays, Check, ChevronDown, CircleDollarSign, CreditCard, HandCoins, Package, PackagePlus, Pencil, Pill, Plus, Users, Wallet, Trash2, Skull, ChevronLeft, Flame, Fan, ClipboardList, Wheat } from "lucide-react";

type PoultrySettings = {
  poultryManualCount: number | null;
  poultryManualCountAfterId: number | null;
  poultryPurchaseUnitPrice: number | null;
  poultryPurchaseTotal: number | null;
  poultryPurchaseTotalAfterId: number | null;
  poultryPurchaseQuantityBaseline: number | null;
  poultrySaleUnitPrice: number | null;
  poultryBatchAfterId: number | null;
  poultryOpeningCapital: number | null;
  poultryBatches: LivestockBatchRecord[];
};

type Movement = {
  project: "poultry";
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
  settings: PoultrySettings;
  savingSettings: boolean;
  savingMovement: boolean;
  onSaveSettings: (settings: PoultrySettings) => Promise<unknown>;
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
  { name: "الأدوية والتحصينات والمعقمات", icon: Pill, isInventory: true },
  { name: "نشارة الخشب", icon: Package, isInventory: true },
  { name: "مطعم الأعلاف للماء والعلف", icon: Boxes, isInventory: true },
  { name: "صيانة لمبات التدفئة", icon: Flame },
  { name: "مراوح الشفط", icon: Fan },
  { name: "أخرى", icon: ClipboardList },
];

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const format = (value: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const formatCount = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);

export default function PoultryManagement({ entries, settings, savingSettings, savingMovement, onSaveSettings, onCreateBackup, onAddMovement, onOpenExpense, onOpenInventoryItem, inventoryStockByItem, closeBatchTarget, inventoryPanel }: Props) {
  const customerQuery = trpc.customers.list.useQuery({ project: "poultry" }, { retry: false });
  const summary = useMemo(() => summarizeLivestock(entries, "poultry", settings.poultryPurchaseTotal === null ? undefined : {
    manualTotal: settings.poultryPurchaseTotal,
    baselineAfterId: settings.poultryPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.poultryPurchaseQuantityBaseline ?? 0,
    unitCost: settings.poultryPurchaseUnitPrice ?? undefined,
  }), [entries, settings.poultryPurchaseTotal, settings.poultryPurchaseTotalAfterId, settings.poultryPurchaseQuantityBaseline, settings.poultryPurchaseUnitPrice]);
  const batchStartAfterId = settings.poultryBatchAfterId ?? 0;
  const batchEntries = useMemo(() => entries.filter(entry => entry.project === "poultry" && entry.id > batchStartAfterId), [entries, batchStartAfterId]);
  const batchSummary = useMemo(() => summarizeLivestock(batchEntries, "poultry", settings.poultryPurchaseTotal === null ? undefined : {
    manualTotal: settings.poultryPurchaseTotal,
    baselineAfterId: settings.poultryPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.poultryPurchaseQuantityBaseline ?? 0,
    unitCost: settings.poultryPurchaseUnitPrice ?? undefined,
  }), [batchEntries, settings.poultryPurchaseTotal, settings.poultryPurchaseTotalAfterId, settings.poultryPurchaseQuantityBaseline, settings.poultryPurchaseUnitPrice]);
  const cashSummary = useMemo(() => summarizeLivestockCash(batchEntries, "poultry", settings.poultryOpeningCapital ?? settings.poultryBatches[0]?.closingCapital ?? 0, settings.poultryPurchaseTotal === null ? undefined : {
    manualTotal: settings.poultryPurchaseTotal,
    baselineAfterId: settings.poultryPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.poultryPurchaseQuantityBaseline ?? 0,
    unitCost: settings.poultryPurchaseUnitPrice ?? undefined,
  }), [batchEntries, settings.poultryOpeningCapital, settings.poultryBatches, settings.poultryPurchaseTotal, settings.poultryPurchaseTotalAfterId, settings.poultryPurchaseQuantityBaseline, settings.poultryPurchaseUnitPrice]);
  const currentCount = settings.poultryManualCount === null
    ? summary.remainingCount
    : poultryCountAfterBaseline(entries, settings.poultryManualCount, settings.poultryManualCountAfterId ?? 0);
  const soldQuantity = poultrySalesQuantity(batchEntries);
  const batchAcquisitionOverride = settings.poultryPurchaseTotal === null ? undefined : {
    manualTotal: settings.poultryPurchaseTotal,
    baselineAfterId: settings.poultryPurchaseTotalAfterId ?? 0,
    baselineQuantity: settings.poultryPurchaseQuantityBaseline ?? 0,
    unitCost: settings.poultryPurchaseUnitPrice ?? undefined,
  };
  const lotAnalysis = useMemo(() => analyzeLivestockLots(batchEntries, "poultry", batchAcquisitionOverride), [batchEntries, settings.poultryPurchaseTotal, settings.poultryPurchaseTotalAfterId, settings.poultryPurchaseQuantityBaseline, settings.poultryPurchaseUnitPrice]);
  const purchaseLots = lotAnalysis.lots;
  const availablePurchaseLots = useMemo(() => purchaseLots.filter(lot => lot.remainingQuantity > 0 && lot.unitPrice !== null && lot.entry.id !== undefined), [purchaseLots]);

  const [editCount, setEditCount] = useState(false);
  const [countDraft, setCountDraft] = useState("");
  const [salePrice, setSalePrice] = useState(settings.poultrySaleUnitPrice === null ? "" : String(settings.poultrySaleUnitPrice));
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
    const unitPrice = settings.poultryPurchaseUnitPrice ?? summary.estimatedUnitCost;
    const acquisitionOverride = unitPrice === null ? null : acquisitionOverrideForManualCount(count, unitPrice, lastEntryId);
    onSaveSettings({
      ...settings,
      poultryManualCount: count,
      poultryManualCountAfterId: lastEntryId,
      ...(acquisitionOverride ? {
        poultryPurchaseUnitPrice: settings.poultryPurchaseUnitPrice ?? unitPrice,
        poultryPurchaseTotal: acquisitionOverride.manualTotal,
        poultryPurchaseTotalAfterId: acquisitionOverride.baselineAfterId,
        poultryPurchaseQuantityBaseline: acquisitionOverride.baselineQuantity,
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
      setError("أدخل كمية البيع وسعر الطائر واسم المشتري.");
      return;
    }
    if (quantity > currentCount) {
      setError(`الكمية أكبر من العدد المتاح (${format(currentCount)} طير).`);
      return;
    }
    const chosenLot = selectedLotId !== "auto" ? availablePurchaseLots.find(lot => String(lot.entry.id) === selectedLotId) : undefined;
    if (selectedLotId !== "auto" && (!chosenLot || quantity > chosenLot.remainingQuantity)) {
      setError(chosenLot
        ? `الكمية (${formatCount(quantity)}) أكبر من المتبقي في دفعة شراء ${formatCount(chosenLot.lotNumber)} (${formatCount(chosenLot.remainingQuantity)} طير). اختر «الأقدم أولًا (تلقائي)» للبيع من أكثر من دفعة أو قلّل الكمية.`
        : "الدفعة المختارة لم تعد متاحة؛ اختر دفعة أخرى أو الأقدم أولًا.");
      return;
    }
    const lotTag = chosenLot?.entry.id ? ` [lot:${chosenLot.entry.id}]` : "";
    try {
      await onAddMovement({
        project: "poultry",
        type: paid ? "sale" : "debt",
        category: paid ? "بيع الطيور" : "بيع الطيور آجل",
        amount: quantity * unitPrice,
        quantity,
        date: saleDate,
        customer: buyer,
        note: `${paid ? "بيع مدفوع" : "بيع آجل — المبلغ لم يُدفع بعد"}${lotTag}`,
      });
      if (settings.poultrySaleUnitPrice !== unitPrice) onSaveSettings({ ...settings, poultrySaleUnitPrice: unitPrice });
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
    const fallbackUnit = batchSummary.estimatedUnitCost ?? settings.poultryPurchaseUnitPrice;
    if (fallbackUnit !== null) {
      const capital = qty * fallbackUnit;
      return { gross, capital, profit: gross - capital, breakdown: `${formatCount(qty)} × ${format(fallbackUnit)} ر.ع` };
    }
    return { gross, capital: null as number | null, profit: null as number | null, breakdown: "" };
  }, [saleQuantity, salePrice, selectedLotId, availablePurchaseLots, batchSummary.estimatedUnitCost, settings.poultryPurchaseUnitPrice]);

  const registerPurchase = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = Number(purchaseQuantity);
    const totalInput = Number(purchaseTotal);
    const unitInput = Number(purchaseUnitPrice);
    const total = purchaseTotal.trim() ? totalInput : quantity * unitInput;
    if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(total) || total <= 0 || (purchaseTotal.trim() && purchaseUnitPrice.trim() && (!Number.isFinite(unitInput) || unitInput <= 0))) {
      setError("أدخل كمية شراء صحيحة وسعر الطير أو إجماليًا أكبر من صفر.");
      return;
    }
    if (useCapitalBalance && total > cashSummary.currentBalance + 0.000001) {
      setError(`إجمالي الشراء أكبر من المتاح في رأس المال مع الأرباح (${format(cashSummary.currentBalance)} ر.ع).`);
      return;
    }
    try {
      await onAddMovement({ project: "poultry", type: "stock", category: "شراء طيور", amount: total, quantity, date: purchaseDate, customer: "", note: useCapitalBalance ? `شراء طيور · ${CAPITAL_USAGE_MARKER}` : "شراء طيور" });
      if (settings.poultryPurchaseUnitPrice !== total / quantity) onSaveSettings({ ...settings, poultryPurchaseUnitPrice: total / quantity });
      setPurchaseQuantity(""); setPurchaseTotal(""); setPurchaseUnitPrice(""); setUseCapitalBalance(false); setPurchaseOpen(false); setError("");
    } catch { setError("تعذر حفظ شراء الطيور؛ حاول مرة أخرى."); }
  };

  const registerDeath = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = Number(deathQuantity);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > currentCount) {
      setError(`أدخل عددًا صحيحًا موجبًا لا يتجاوز العدد الحالي (${formatCount(currentCount)} طير).`);
      return;
    }
    try {
      await onAddMovement({ project: "poultry", type: "death", category: "نفوق طيور", amount: 0, quantity, date: deathDate, customer: "", note: deathNote.trim() });
      setDeathQuantity(""); setDeathNote(""); setDeathOpen(false); setError("");
    } catch { setError("تعذر تسجيل النفوق؛ حاول مرة أخرى."); }
  };

  const closeBatch = async () => {
    const lastEntryId = entries.reduce((maximum, entry) => Math.max(maximum, entry.id), 0);
    const archive: LivestockBatchRecord = {
      id: `poultry-${Date.now()}-${lastEntryId}`,
      closedAt: today(),
      remainingCount: currentCount,
      totalAcquisitionCost: batchSummary.totalAcquisitionCost,
      netProfit: batchSummary.netProfit,
      soldQuantity: poultrySalesQuantity(batchEntries),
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
      poultryBatchAfterId: lastEntryId,
      poultryBatches: [archive, ...settings.poultryBatches],
      poultryManualCount: 0,
      poultryManualCountAfterId: lastEntryId,
      poultryPurchaseUnitPrice: null,
      poultryPurchaseTotal: 0,
      poultryPurchaseTotalAfterId: lastEntryId,
      poultryPurchaseQuantityBaseline: 0,
      poultryOpeningCapital: cashSummary.currentBalance,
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
  const hasBatchData = batchEntries.length > 0 || currentCount > 0 || settings.poultryPurchaseUnitPrice !== null || settings.poultryOpeningCapital !== null || batchSummary.totalAcquisitionCost > 0;



  return <><section className="poultryManagerCard" aria-labelledby="poultry-manager-heading">

    <div className="poultryManagerHeading">
      <span className="poultryManagerIcon"><Bird size={22}/></span>
      <div><h2 id="poultry-manager-heading">إدارة الدواجن والبيع</h2><p>إدارة مستقلة للعدد والأسعار والبيع والنفوق</p></div>
    </div>

    <div className="poultryStats" aria-live="polite">
      <div className="poultryStat statCount"><span><Bird size={17}/> العدد الحالي</span><strong>{formatCount(currentCount)} <small>طير</small></strong><button type="button" onClick={() => { setCountDraft(String(currentCount)); setEditCount((value) => !value); setError(""); }}><Pencil size={14}/> ضبط يدوي</button></div>

      <div className="poultryStat statSold"><span><Check size={17}/> كمية البيع المسجلة</span><strong>{formatCount(soldQuantity)} <small>طير</small></strong><small className="poultryStatHint">تتحدث تلقائيًا مع كل بيع</small></div>
      <div className="poultryStat deathCountStat statDeath"><span><Skull size={17}/> إجمالي النفوق</span><strong>{formatCount(batchSummary.deathCount)} <small>طير</small></strong><small className="poultryStatHint">في الدفعة الحالية</small></div>
    </div>

    {editCount && <form className="poultryInlineEditor" onSubmit={saveManualCount}><label>أدخل العدد الحالي يدويًا<input type="number" min="0" step="1" inputMode="numeric" required value={countDraft} onChange={(event) => setCountDraft(event.target.value)}/></label><button type="submit" disabled={savingSettings}><Check size={16}/> حفظ العدد</button><small>يحفظ كرصيد افتتاحي، ويحدّث إجمالي الشراء حسب سعر الطائر المسجل.</small></form>}

    <button className="poultryDisclosureButton saleDisclosureButton" type="button" aria-expanded={saleOpen} onClick={() => setSaleOpen(value => !value)}><BadgeDollarSign size={19}/><span>تسجيل بيع</span><ChevronDown size={17}/></button>
    {saleOpen && <form className="poultrySaleForm" onSubmit={registerSale}>
      <h3><CircleDollarSign size={18}/> تسجيل بيع طيور</h3>
      <div className="poultrySaleFields">
        <label>الكمية<input type="number" min="1" step="1" inputMode="numeric" required value={saleQuantity} onChange={(event) => setSaleQuantity(event.target.value)} placeholder="عدد الطيور"/></label>
        <label>سعر البيع للطير (ر.ع)<input type="number" min="0.001" step="0.001" inputMode="decimal" required value={salePrice} onChange={(event) => setSalePrice(event.target.value)} placeholder="سعر الطير"/></label>
        {availablePurchaseLots.length > 0 && <label className="saleLotSelector">دفعة الشراء (تحديد رأس مال الطير)<select value={selectedLotId} onChange={event => setSelectedLotId(event.target.value)}><option value="auto">الأقدم أولًا (تلقائي)</option>{availablePurchaseLots.map(lot => <option key={lot.entry.id} value={String(lot.entry.id)}>دفعة شراء {formatCount(lot.lotNumber)} ({lot.date || "بدون تاريخ"}) · شراء {format(lot.unitPrice!)} ر.ع · متبقٍ {formatCount(lot.remainingQuantity)} طير</option>)}</select></label>}
        <label>اسم المشتري<input list="poultry-buyer-suggestions" required value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="اسم الزبون"/><datalist id="poultry-buyer-suggestions">{(customerQuery.data ?? []).map((item) => <option key={item.id} value={item.name}/>)}</datalist></label>
        <label><span><CalendarDays size={15}/> تاريخ البيع</span><input type="date" required value={saleDate} onChange={(event) => setSaleDate(event.target.value)}/></label>
      </div>
      <label className="poultryPaidChoice"><input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)}/><span>{paid ? "مدفوع بالكامل" : "لم يدفع — سجله كدين على المشتري"}</span></label>
      <div className="saleProfitPreview">
        <span>رأس المال للرأس (سعر الشراء) <b>{salePreview.capital === null ? "غير محدد" : `${format(salePreview.capital)} ر.ع`}</b></span>
        <span>صافي ربح البيع <b>{salePreview.profit === null ? "غير محدد" : `${format(salePreview.profit)} ر.ع`}</b></span>
        <span className="salePreviewGross">الإجمالي (يُضاف لرأس المال مع الأرباح) <b>{format(salePreview.gross)} ر.ع</b></span>
        {salePreview.breakdown && <small>{salePreview.breakdown}</small>}
      </div>
      <button className="poultrySubmitSale" type="submit" disabled={savingMovement}><Plus size={17}/>{savingMovement ? "جارٍ الحفظ…" : paid ? "حفظ البيع" : "حفظ البيع كدين"}</button>
    </form>}

    <button className="poultryDisclosureButton purchaseDisclosureButton" type="button" aria-expanded={purchaseOpen} onClick={() => setPurchaseOpen(value => !value)}><PackagePlus size={19}/><span>تسجيل شراء طيور{purchaseLots.length > 0 ? ` (${formatCount(purchaseLots.length)} ${purchaseLots.length === 1 ? "دفعة" : "دفعات"})` : ""}</span><ChevronDown size={17}/></button>
    {purchaseOpen && <><form className="poultryPurchaseForm" onSubmit={registerPurchase}><label>الكمية<input type="number" min="1" step="1" required value={purchaseQuantity} onChange={event => setPurchaseQuantity(event.target.value)} placeholder="عدد الطيور"/></label><label>سعر الطير الواحد (ر.ع)<input type="number" min="0.001" step="0.001" value={purchaseUnitPrice} onChange={event => setPurchaseUnitPrice(event.target.value)} placeholder="اختياري عند إدخال الإجمالي"/></label><label>إجمالي الشراء (ر.ع)<input type="number" min="0.001" step="0.001" value={purchaseTotal} onChange={event => setPurchaseTotal(event.target.value)} placeholder="اختياري عند إدخال سعر الطير"/></label><label>تاريخ الشراء<input type="date" required value={purchaseDate} onChange={event => setPurchaseDate(event.target.value)}/></label>{cashSummary.currentBalance > 0 && <label className="purchaseCapitalChoice"><input type="checkbox" checked={useCapitalBalance} onChange={event => setUseCapitalBalance(event.target.checked)}/><span>الدفع من رصيد «رأس المال مع الأرباح» (المتاح: {format(cashSummary.currentBalance)} ر.ع)</span></label>}<small>أدخل سعر الطير أو الإجمالي؛ يسجل كمخزون ويزيد عدد الطيور دون إضافته إلى المصروفات التشغيلية.</small><button className="poultrySubmitPurchase" type="submit" disabled={savingMovement}><Plus size={16}/>{savingMovement ? "جارٍ الحفظ…" : "حفظ الشراء"}</button></form>
    {purchaseLots.length > 0 && <div className="purchaseLotsCard" aria-label="تفاصيل دفعات شراء الطيور">
      <div className="purchaseLotsHeader"><strong>دفعات الشراء في الدفعة الحالية ({formatCount(purchaseLots.length)})</strong><small>الإجمالي {formatCount(purchaseLots.reduce((s, lot) => s + lot.quantity, 0))} طير · {format(purchaseLots.reduce((s, lot) => s + lot.amount, 0))} ر.ع</small></div>
      <div className="purchaseLotsList">{purchaseLots.map(lot => <div className="purchaseLotItem" key={lot.entry.id ?? lot.lotNumber}>
        <div className="purchaseLotTop"><strong>دفعة شراء {formatCount(lot.lotNumber)}</strong><span><CalendarDays size={13}/> {lot.date || "بدون تاريخ"} · {lot.remainingQuantity > 0 ? `متبقٍ ${formatCount(lot.remainingQuantity)} طير` : "تم بيعها بالكامل"}</span></div>
        <div className="purchaseLotMeta"><span>العدد <b>{formatCount(lot.quantity)} طير</b></span><span>سعر الطير <b>{lot.unitPrice === null ? "—" : `${format(lot.unitPrice)} ر.ع`}</b></span><span>الإجمالي <b>{format(lot.amount)} ر.ع</b></span></div>
        {lot.fromCapitalBalance && <small className="purchaseLotTag">مدفوعة من رصيد رأس المال مع الأرباح</small>}
      </div>)}</div>
    </div>}</>}

    <button className="poultryDisclosureButton deathDisclosureButton" type="button" aria-expanded={deathOpen} onClick={() => setDeathOpen(value => !value)}><Skull size={18}/><span>تسجيل نفوق طيور</span><ChevronDown size={17}/></button>
    {deathOpen && <form className="poultryDeathForm" onSubmit={registerDeath}><label>عدد الطيور النافقة<input type="number" min="1" max={Math.floor(currentCount)} step="1" inputMode="numeric" required value={deathQuantity} onChange={event => setDeathQuantity(event.target.value)} placeholder="عدد الطيور"/></label><label>تاريخ النفوق<input type="date" required value={deathDate} onChange={event => setDeathDate(event.target.value)}/></label><label className="poultryDeathNote">ملاحظة (اختيارية)<input value={deathNote} maxLength={500} onChange={event => setDeathNote(event.target.value)} placeholder="مثال: سبب أو تفاصيل"/></label><small>يُخصم العدد مباشرةً، ولا يُسجل كمصروف.</small><button className="poultrySubmitDeath" type="submit" disabled={savingMovement}><Skull size={16}/>{savingMovement ? "جارٍ الحفظ…" : "حفظ النفوق"}</button></form>}


    <details className="poultryOperatingExpenses">
      <summary><span className="poultryOperatingIcon"><Wallet size={18}/></span><strong>المصاريف التشغيلية</strong><small>الأعلاف، العلاج، التجهيزات وغيرها</small><ChevronDown size={18}/></summary>
      <div className="poultryOperatingItems">{operatingExpenseItems.map(({ name, icon: Icon, isInventory }) => {
        const remaining = isInventory ? (inventoryStockByItem?.get(name)?.quantity ?? 0) : 0;
        return <button type="button" key={name} onClick={() => (isInventory && onOpenInventoryItem ? onOpenInventoryItem(name) : onOpenExpense(name))}><span><Icon size={18}/></span><span className="operatingItemLabel"><strong>{name}</strong>{remaining > 0.0000001 && <small className="operatingItemStock">متبقٍ {new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(remaining)}</small>}</span><ChevronLeft size={16}/></button>;
      })}</div>
      {inventoryPanel}
    </details>


    {error && <p className="poultryManagerError" role="alert">{error}</p>}
  </section>{closeBatchTarget && createPortal(<button className="poultryCloseBatch" type="button" disabled={savingSettings || savingMovement || !hasBatchData} onClick={closeBatch}><Check size={25}/><span>{savingSettings ? "جارٍ حفظ الدفعة…" : "إقفال الدفعة وبدء دفعة جديدة"}</span></button>, closeBatchTarget)}</>;
}


export function PoultryTransactionLog({ entries, onDelete, deleting = false }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onDelete: (entry: LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null }) => void;
  deleting?: boolean;
}) {
  const transactions = useMemo(() => entries.filter(entry =>
    entry.project === "poultry" && (["sale", "debt"].includes(entry.type) || (entry.type === "stock" && entry.category.includes("شراء طيور"))),
  ).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id), [entries]);
  return <details className="poultryTransactions">
    <summary><span>سجل معاملات الدواجن</span><b>{transactions.length}</b><ChevronDown size={17}/></summary>
    <div className="poultryTransactionList">{transactions.length === 0 ? <p className="poultryNoCredits">لا توجد معاملات بيع أو شراء أو تحصيل مسجلة.</p> : transactions.map(entry => <article className="poultryTransaction" key={entry.id}>
      <span><strong>{entry.category}</strong><small>{entry.date}{entry.customer ? ` · ${entry.customer}` : ""}{Number(entry.quantity ?? 0) > 0 ? ` · ${formatCount(Number(entry.quantity))} طير` : ""}</small></span>
      <b>{format(Number(entry.amount))} ر.ع{entry.type === "stock" ? ` · شراء ${formatCount(Number(entry.quantity ?? 0))} طير` : ""}</b>
      <button className="poultryDeleteButton" type="button" disabled={deleting} onClick={() => onDelete(entry)} aria-label={`حذف ${entry.category} بتاريخ ${entry.date}`}><Trash2 size={15}/><span>حذف</span></button>
    </article>)}</div>
  </details>;
}


export function PoultryLossLog({ entries, onDelete, deleting = false }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onDelete: (entry: LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null }) => void;
  deleting?: boolean;
}) {
  const losses = useMemo(() => entries.filter(entry => entry.project === "poultry" && entry.type === "death").sort((a,b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id), [entries]);
  return <details className="poultryLosses">
    <summary><span><Skull size={17}/> سجل نفوق الطيور</span><b>{losses.length}</b><ChevronDown size={17}/></summary>
    <div className="poultryLossList">{losses.length === 0 ? <p className="poultryNoCredits">لا توجد خسائر مسجلة.</p> : losses.map(entry => <article key={entry.id}><span>{entry.date}</span><strong>{formatCount(Number(entry.quantity ?? 0))} طير</strong>{entry.note && <small>{entry.note}</small>}<button className="poultryDeleteButton" type="button" disabled={deleting} onClick={() => onDelete(entry)} aria-label={`حذف سجل نفوق بتاريخ ${entry.date}`}><Trash2 size={15}/><span>حذف</span></button></article>)}</div>
  </details>;
}

export function PoultryCredits({ entries, onAddMovement, savingMovement }: {
  entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[];
  onAddMovement: (movement: Movement) => Promise<unknown>;
  savingMovement: boolean;
}) {
  const openCredits = useMemo(() => poultryCreditBalances(entries).sort((a, b) => (b.entry.date ?? "").localeCompare(a.entry.date ?? "")), [entries]);
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [settlementAmount, setSettlementAmount] = useState("");
  const [error, setError] = useState("");
  const registerCollection = async (event: React.FormEvent, credit: (typeof openCredits)[number]) => {
    event.preventDefault();
    const amount = Number(settlementAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > credit.remainingAmount + 0.000001) { setError(`أدخل مبلغًا من 0.001 إلى ${format(credit.remainingAmount)} ر.ع.`); return; }
    try {
      await onAddMovement({ project: "poultry", type: "debt", category: "تحصيل دين طيور", amount, quantity: 0, date: today(), customer: credit.entry.customer ?? "", note: `تسديد بيع الطيور #${credit.entry.id}` });
      setSettlingId(null); setSettlementAmount(""); setError("");
    } catch { setError("تعذر تسجيل التحصيل؛ حاول مرة أخرى."); }
  };
  return <details className="poultryCredits">
    <summary><span><CreditCard size={18}/> مبيعات الطيور غير المسددة</span><b>{openCredits.length}</b><ChevronDown size={18}/></summary>
    {openCredits.length === 0 ? <p className="poultryNoCredits">لا توجد مبالغ غير مسددة.</p> : <div className="poultryCreditList">{openCredits.map(credit => <article className="poultryCreditItem" key={credit.entry.id}>
      <div className="poultryCreditIdentity"><Users size={17}/><strong>{credit.entry.customer || "مشتري غير محدد"}</strong><small><CalendarDays size={13}/> {credit.entry.date}</small></div>
      <div className="poultryCreditDetails"><span>العدد الأصلي <b>{formatCount(Number(credit.entry.quantity ?? 0))} طير</b></span><span>سعر الوحدة <b>{format(Number(credit.entry.amount) / Math.max(1, Number(credit.entry.quantity ?? 0)))} ر.ع</b></span><span>المبلغ الأصلي <b>{format(Number(credit.entry.amount))} ر.ع</b></span><span>المبلغ المتبقي <b>{format(credit.remainingAmount)} ر.ع</b></span></div>
      {settlingId === credit.entry.id ? <form className="poultrySettlementForm" onSubmit={event => registerCollection(event, credit)}><label>مبلغ التحصيل<input type="number" min="0.001" max={credit.remainingAmount} step="0.001" inputMode="decimal" required value={settlementAmount} onChange={event => setSettlementAmount(event.target.value)}/></label><button type="submit" disabled={savingMovement}><HandCoins size={15}/> تسجيل السداد</button><button type="button" onClick={() => setSettlingId(null)}>إلغاء</button></form> : <button className="poultryCollectButton" type="button" onClick={() => { setSettlingId(credit.entry.id); setSettlementAmount(String(credit.remainingAmount)); setError(""); }}><HandCoins size={15}/> تسجيل سداد</button>}
    </article>)}</div>}
    {error && <p className="poultryManagerError" role="alert">{error}</p>}
  </details>;
}
