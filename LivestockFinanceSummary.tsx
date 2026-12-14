import { useMemo, useState } from "react";
import { Archive, CircleDollarSign, PackageCheck, Receipt, Trash2, TrendingUp } from "lucide-react";
import { analyzeLivestockLots, stripInternalEntryMarkers, summarizeLivestock, summarizeLivestockCash, type AcquisitionCostOverride, type LivestockBatchRecord, type LivestockEntry, type LivestockSaleLotSlice } from "@/lib/livestock-accounting";

type FinanceEntry = LivestockEntry & { id?: number; date?: string; customer?: string | null; note?: string | null };
type Props = {
  entries: FinanceEntry[];
  project: "sheep" | "poultry";
  openingCapital: number | null;
  acquisitionOverride?: AcquisitionCostOverride;
  batchStartAfterId: number;
  archivedBatches: LivestockBatchRecord[];
  onAdjustBalance: (openingBalance: number) => Promise<unknown>;
  onDeleteBatch: (id: string) => void;
  onDeleteEntry: (entry: FinanceEntry & { id: number }) => void;
};

const format = (value: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const formatCount = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
const isAcquisition = (entry: FinanceEntry, project: Props["project"]) => entry.category === "رأس المال" || (project === "sheep" ? entry.category.includes("شراء أغنام") : entry.category.includes("شراء طيور"));
const isSale = (entry: FinanceEntry, project: Props["project"]) => entry.type === "sale" || (entry.type === "debt" && (entry.category.includes("بيع") || (project === "sheep" && entry.category === "دين عميل")));
const isInventoryManagedEntry = (entry: FinanceEntry) => (entry.note ?? "").includes("[inventory:") || (entry.note ?? "").startsWith("صرف مخزون");
const displayNote = (note: string | null | undefined) => stripInternalEntryMarkers(note);

export default function LivestockFinanceSummary({ entries, project, openingCapital, acquisitionOverride, batchStartAfterId, archivedBatches, onDeleteBatch, onDeleteEntry, onAdjustBalance }: Props) {
  const [cardOpen, setCardOpen] = useState(false);
  const [balanceMode, setBalanceMode] = useState<null | "add" | "use" | "edit">(null);
  const [balanceDraft, setBalanceDraft] = useState("");
  const [balanceError, setBalanceError] = useState("");
  const { activeEntries, archivedDetails, summary, totalOperating, saleProfit, capitalReturned, saleRevenue, soldQuantity } = useMemo(() => {
    const activeEntries = entries.filter(entry => entry.project === project && (entry.id ?? 0) > batchStartAfterId);
    const activeSummary = summarizeLivestock(activeEntries, project, acquisitionOverride);
    const archivedDetails = archivedBatches.map((batch, index) => {
      const endId = Number(batch.id.match(/-(\d+)$/)?.[1]);
      const previousEndId = index + 1 < archivedBatches.length ? Number(archivedBatches[index + 1].id.match(/-(\d+)$/)?.[1]) || 0 : 0;
      const rows = batch.entryIds
        ? entries.filter(entry => batch.entryIds!.includes(entry.id ?? -1))
        : entries.filter(entry => entry.project === project && Number.isFinite(endId) && (entry.id ?? 0) <= endId && (entry.id ?? 0) > previousEndId);
      const oldSummary = summarizeLivestock(rows, project);
      return { batch, rows, oldSummary };
    });
    const totalOperating = activeSummary.operatingExpenses;
    const saleProfit = activeSummary.saleProfitBeforeOperating;
    const capitalReturned = activeSummary.capitalReturnedFromSales;
    const saleRevenue = activeSummary.recognizedSalesRevenue;
    const soldQuantity = activeEntries.filter(entry => isSale(entry, project)).reduce((sum, entry) => sum + Number(entry.quantity ?? 0), 0);
    return {
      activeEntries, archivedDetails,
      summary: activeSummary,
      totalOperating, saleProfit, capitalReturned, saleRevenue, soldQuantity: Math.max(0, soldQuantity),
    };
  }, [entries, project, batchStartAfterId, archivedBatches, acquisitionOverride?.manualTotal, acquisitionOverride?.baselineAfterId, acquisitionOverride?.baselineQuantity, acquisitionOverride?.unitCost]);

  const lotAnalysis = useMemo(() => analyzeLivestockLots(activeEntries, project, acquisitionOverride), [activeEntries, project, acquisitionOverride?.manualTotal, acquisitionOverride?.baselineAfterId, acquisitionOverride?.baselineQuantity, acquisitionOverride?.unitCost]);
  const purchaseLots = lotAnalysis.lots;
  const saleAllocations = useMemo(() => lotAnalysis.saleAllocations.slice().reverse(), [lotAnalysis.saleAllocations]);
  const totalPurchasedQty = purchaseLots.reduce((sum, lot) => sum + lot.quantity, 0);
  const totalPurchasedAmount = purchaseLots.reduce((sum, lot) => sum + lot.amount, 0);
  const avgPurchaseUnit = totalPurchasedQty > 0 && totalPurchasedAmount > 0 ? totalPurchasedAmount / totalPurchasedQty : null;
  const operatingRows = activeEntries.filter(entry => entry.type === "expense" && !isAcquisition(entry, project));
  const formatSlices = (slices: LivestockSaleLotSlice[]) => slices
    .map(slice => slice.lotNumber !== null
      ? `دفعة ${formatCount(slice.lotNumber)} (${formatCount(slice.quantity)} × ${format(slice.unitCost)} ر.ع)`
      : `${formatCount(slice.quantity)} × ${format(slice.unitCost)} ر.ع`)
    .join(" + ");
  const inheritedOpening = openingCapital ?? archivedBatches[0]?.closingCapital ?? 0;
  const cashSummary = summarizeLivestockCash(activeEntries, project, inheritedOpening, acquisitionOverride);
  const availableCash = cashSummary.currentBalance;
  const openBalanceForm = (mode: "add" | "use" | "edit") => {
    setCardOpen(true);
    setBalanceMode(mode);
    setBalanceDraft(mode === "edit" ? String(Math.max(0, availableCash)) : "");
    setBalanceError("");
  };
  const submitBalanceAction = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(balanceDraft);
    if (balanceMode === "add") {
      if (!Number.isFinite(value) || value <= 0) { setBalanceError("أدخل مبلغ رأس مال أكبر من صفر."); return; }
      try { await onAdjustBalance(inheritedOpening + value); setBalanceMode(null); setBalanceError(""); }
      catch { setBalanceError("تعذر حفظ الإضافة؛ حاول مرة أخرى."); }
      return;
    }
    if (balanceMode === "use") {
      if (!Number.isFinite(value) || value <= 0) { setBalanceError("أدخل مبلغًا صحيحًا أكبر من صفر."); return; }
      if (value > availableCash + 0.000001) { setBalanceError(`المبلغ أكبر من الرصيد المتاح (${format(availableCash)} ر.ع).`); return; }
      try { await onAdjustBalance(inheritedOpening - value); setBalanceMode(null); setBalanceError(""); }
      catch { setBalanceError("تعذر خصم المبلغ؛ حاول مرة أخرى."); }
      return;
    }
    if (!Number.isFinite(value) || value < 0) { setBalanceError("أدخل مبلغًا صحيحًا يساوي صفرًا أو أكثر."); return; }
    try { await onAdjustBalance(value - (availableCash - inheritedOpening)); setBalanceMode(null); setBalanceError(""); }
    catch { setBalanceError("تعذر حفظ الرصيد؛ حاول مرة أخرى."); }
  };
  const animal = project === "sheep" ? "رأس" : "طير";
  const unit = (quantity: number) => `${formatCount(quantity)} ${animal}`;
  const formatMoney = (value: number | null) => value === null ? "غير مكتمل" : <>{format(value)} <small>ر.ع</small></>;
  const detailList = (rows: FinanceEntry[], empty: string, type: "money" | "sale", allowDelete = false) => rows.length ? <div className="livestockFinanceDetails">{rows.slice().sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || (b.id ?? 0) - (a.id ?? 0)).map((entry, index) => {
    const cleanedNote = displayNote(entry.note);
    const fromInventory = isInventoryManagedEntry(entry);
    const showUnitPrice = (type === "sale" || fromInventory || isAcquisition(entry, project)) && Number(entry.quantity ?? 0) > 0 && Number(entry.amount) > 0;
    return <div className="livestockFinanceDetailRow" key={`${entry.id ?? "row"}-${index}`}><span><strong>{entry.category}</strong><small>{entry.date ?? ""}{entry.customer ? ` · ${entry.customer}` : ""}{Number(entry.quantity ?? 0) > 0 ? fromInventory ? ` · الكمية ${format(Number(entry.quantity))}` : ` · ${unit(Number(entry.quantity))}` : ""}{cleanedNote ? ` · ${cleanedNote}` : ""}</small></span><b>{format(Number(entry.amount))} ر.ع{showUnitPrice ? <small> · {format(Number(entry.amount) / Number(entry.quantity))} ر.ع/{fromInventory ? "الوحدة" : animal}</small> : null}</b>{allowDelete && entry.id !== undefined && (fromInventory ? <span className="financeInventoryTag" title="يُعدّل أو يُلغى من بند الأعلاف/الأدوية">مخزون</span> : <button className="financeDetailDelete" type="button" onClick={() => onDeleteEntry(entry as FinanceEntry & { id: number })} aria-label={`حذف ${entry.category} بتاريخ ${entry.date ?? ""}`} title="حذف الحركة"><Trash2 size={14}/></button>)}</div>;
  })}</div> : <small className="livestockFinanceEmpty">{empty}</small>;

  return <section className={`livestockFinanceSummary ${project}`} aria-label={`ملخص رأس المال وصافي ربح ${project === "sheep" ? "الأغنام" : "الدواجن"}`}>
    <details className="livestockCarryoverCard" open={cardOpen} onToggle={event => setCardOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary><span><CircleDollarSign size={20}/> رأس المال مع الأرباح</span><strong>{format(availableCash)} <small>ر.ع</small></strong><small>{capitalReturned !== null && saleProfit !== null && soldQuantity > 0 && Math.abs(cashSummary.cashReceipts - saleRevenue) < 0.001 ? `إجمالي رأس المال للرأس (${format(capitalReturned)}) + صافي ربح البيع (${format(saleProfit)} ر.ع) · متاح للدفعات القادمة` : "يتحدث عند البيع المدفوع والتحصيل وإضافة رأس المال فقط · متاح للدفعات القادمة"}</small><div className="livestockCarryoverActions"><button className="livestockCarryoverEdit primary" type="button" onClick={event=>{event.preventDefault();event.stopPropagation();openBalanceForm("add")}}>+ إضافة رأس مال</button><button className="livestockCarryoverEdit" type="button" disabled={availableCash <= 0} onClick={event=>{event.preventDefault();event.stopPropagation();openBalanceForm("use")}}>استخدام لدفعة</button><button className="livestockCarryoverEdit" type="button" onClick={event=>{event.preventDefault();event.stopPropagation();openBalanceForm("edit")}}>تعديل الرصيد</button></div></summary>
      {balanceMode&&<form className="livestockCarryoverEditForm" onSubmit={submitBalanceAction}><label>{balanceMode==="add"?"مبلغ رأس المال المضاف (ر.ع)":balanceMode==="use"?"المبلغ المستخدم للدفعة القادمة (ر.ع)":"الرصيد المتاح الجديد (ر.ع)"}<input type="number" min={balanceMode==="edit"?"0":"0.001"} max={balanceMode==="use"?String(Math.max(0,availableCash)):undefined} step="0.001" inputMode="decimal" required value={balanceDraft} onChange={event=>setBalanceDraft(event.target.value)} placeholder="0.000"/></label><button type="submit">{balanceMode==="add"?"إضافة للرصيد":balanceMode==="use"?"تأكيد الاستخدام":"حفظ الرصيد"}</button><button type="button" onClick={()=>{setBalanceMode(null);setBalanceError("")}}>إلغاء</button>{balanceError&&<small role="alert">{balanceError}</small>}</form>}
      <div className="livestockCarryoverHistory"><strong>سجل الرصيد حسب الدفعة</strong>{archivedBatches.length ? archivedBatches.map((batch, index) => <div className="livestockCarryoverRow" key={batch.id}><span>دفعة {archivedBatches.length-index} · {batch.closedAt}</span><span>الربح {batch.netProfit === null ? "غير مكتمل" : `${format(batch.netProfit)} ر.ع`}</span><b>الرصيد عند الإقفال {batch.closingCapital === undefined ? "غير مسجل" : `${format(batch.closingCapital)} ر.ع`}</b></div>) : <small>سيظهر رصيد كل دفعة هنا بعد إقفالها.</small>}<div className="livestockCarryoverRow current"><span>الدفعة الحالية</span><span>المحصّل من البيع +{format(cashSummary.cashReceipts)} ر.ع{capitalReturned !== null && saleProfit !== null && soldQuantity > 0 ? (Math.abs(cashSummary.cashReceipts - saleRevenue) < 0.001 ? ` (رأس المال للرأس ${format(capitalReturned)} + صافي ربح البيع ${format(saleProfit)})` : ` · إجمالي الدفعة: رأس المال للرأس ${format(capitalReturned)} + صافي ربح البيع ${format(saleProfit)} ر.ع`) : ""}{cashSummary.capitalUsed > 0 ? ` · المستخدم −${format(cashSummary.capitalUsed)} ر.ع` : ""}</span><b>الناتج الكلي المتاح للدفعات القادمة: {format(availableCash)} ر.ع</b></div></div>
    </details>
    <h3>الدفعة الحالية · رأس المال وصافي الربح · {project === "sheep" ? "الأغنام" : "الدواجن"}</h3>
    <div className="livestockFinanceMetrics" aria-live="polite">
      <details className="livestockFinanceMetric capitalMetric"><summary><span><CircleDollarSign size={19}/> إجمالي تكلفة الشراء</span><strong>{format(summary.totalAcquisitionCost)} <small>ر.ع</small></strong><small className="livestockFinanceHint">شراء القطيع/الطيور كرأس مال فقط{purchaseLots.length > 0 ? ` · ${purchaseLots.length} ${purchaseLots.length === 1 ? "دفعة شراء" : "دفعات شراء"}` : ""}</small><span className="financeCardPrompt">تفاصيل دفعات الشراء <ChevronMark/></span></summary>{purchaseLots.length > 0 ? <div className="purchaseLotsWrap"><div className="livestockSaleBreakdown"><span>عدد دفعات الشراء <b>{formatCount(purchaseLots.length)}</b></span><span>إجمالي العدد <b>{unit(totalPurchasedQty)}</b></span>{avgPurchaseUnit !== null && <span>متوسط سعر ال{animal} <b>{format(avgPurchaseUnit)} ر.ع</b></span>}</div><div className="livestockFinanceDetails">{purchaseLots.map((lot, index) => <div className="livestockFinanceDetailRow purchaseLotRow" key={`${lot.entry.id ?? "lot"}-${index}`}><span><strong>دفعة شراء {formatCount(lot.lotNumber)} <small className="purchaseLotDate">{lot.date || "بدون تاريخ"}</small></strong><small>العدد {unit(lot.quantity)}{lot.unitPrice !== null ? ` · سعر ال${animal} ${format(lot.unitPrice)} ر.ع` : ""} · {lot.remainingQuantity > 0 ? `متبقٍ ${unit(lot.remainingQuantity)}` : "مباعة بالكامل"}{lot.fromCapitalBalance ? " · من رصيد رأس المال مع الأرباح" : ""}</small></span><b>{format(lot.amount)} ر.ع{lot.unitPrice !== null ? <small> · {format(lot.unitPrice)} ر.ع/{animal}</small> : null}</b>{lot.entry.id !== undefined && <button className="financeDetailDelete" type="button" onClick={() => onDeleteEntry(lot.entry as FinanceEntry & { id: number })} aria-label={`حذف دفعة شراء ${lot.lotNumber} بتاريخ ${lot.date}`} title="حذف دفعة الشراء"><Trash2 size={14}/></button>}</div>)}</div></div> : <small className="livestockFinanceEmpty">لا توجد دفعات شراء مسجلة لهذه الدفعة.</small>}</details>
      <details className="livestockFinanceMetric spendingMetric"><summary><span><Receipt size={19}/> إجمالي المصاريف التشغيلية</span><strong>{format(totalOperating)} <small>ر.ع</small></strong><small className="livestockFinanceHint">لا تشمل تكلفة شراء القطيع/الطيور</small><span className="financeCardPrompt">تفاصيل المصروفات <ChevronMark/></span></summary>{detailList(operatingRows, "لا توجد مصاريف تشغيلية مسجلة لهذه الدفعة.", "money", true)}</details>
      <details className={`livestockFinanceMetric saleProfitMetric ${saleProfit !== null && saleProfit < 0 ? "lossMetric" : ""}`}><summary><span><TrendingUp size={19}/> صافي ربح البيع فقط</span><strong>{formatMoney(summary.saleProfitBeforeOperating)}</strong><small className="livestockFinanceHint">ربح كل بيعة بسعر شرائها الحقيقي، قبل مصاريف التشغيل</small><span className="financeCardPrompt">تفاصيل ربح كل بيعة <ChevronMark/></span></summary><div className="livestockSaleBreakdown"><span>صافي ربح البيع الإجمالي <b>{saleProfit === null ? "غير مكتمل" : `${format(saleProfit)} ر.ع`}</b></span><span>الكمية المباعة <b>{unit(soldQuantity)}</b></span></div>{saleAllocations.length ? <div className="livestockFinanceDetails">{saleAllocations.map((allocation, index) => <div className="livestockFinanceDetailRow" key={`${allocation.entry.id ?? "sale"}-${index}`}><span><strong>{allocation.entry.customer || allocation.entry.category} · {unit(allocation.quantity)}</strong><small>{allocation.entry.date ?? ""}{allocation.slices.length ? ` · الشراء: ${formatSlices(allocation.slices)}` : ""}{allocation.saleUnitPrice !== null ? ` · البيع ${format(allocation.saleUnitPrice)} ر.ع/${animal}` : ""}</small></span><b>{allocation.saleProfit === null ? "غير مكتمل" : `${format(allocation.saleProfit)} ر.ع`}<small> · بيع {format(allocation.saleRevenue)} ر.ع</small></b>{allocation.entry.id !== undefined && <button className="financeDetailDelete" type="button" onClick={() => onDeleteEntry(allocation.entry as FinanceEntry & { id: number })} aria-label={`حذف ${allocation.entry.category} بتاريخ ${allocation.entry.date ?? ""}`} title="حذف البيع"><Trash2 size={14}/></button>}</div>)}</div> : <small className="livestockFinanceEmpty">لا توجد مبيعات مسجلة لهذه الدفعة.</small>}</details>
      <details className="livestockFinanceMetric capitalReturnedMetric"><summary><span><PackageCheck size={19}/> رأس المال للرأس</span><strong>{formatMoney(capitalReturned)}</strong><small className="livestockFinanceHint">سعر الشراء للمباع فقط بدون الربح · {unit(soldQuantity)}</small><span className="financeCardPrompt">تفاصيل سعر الشراء لكل بيعة <ChevronMark/></span></summary><div className="livestockSaleBreakdown"><span>إجمالي رأس المال للرأس (بدون الربح) <b>{capitalReturned === null ? "غير مكتمل" : `${format(capitalReturned)} ر.ع`}</b></span><span>الكمية المباعة <b>{unit(soldQuantity)}</b></span></div>{saleAllocations.length ? <div className="livestockFinanceDetails">{saleAllocations.map((allocation, index) => <div className="livestockFinanceDetailRow saleAllocationRow" key={`${allocation.entry.id ?? "cap"}-${index}`}><span><strong>{allocation.entry.customer || allocation.entry.category} · {unit(allocation.quantity)}</strong><small>{allocation.entry.date ?? ""}{allocation.slices.length ? ` · ${formatSlices(allocation.slices)}` : ""}</small></span><b>{allocation.capitalCost === null ? "غير مكتمل" : `${format(allocation.capitalCost)} ر.ع`}<small> · سعر الشراء</small></b></div>)}</div> : <small className="livestockFinanceEmpty">يظهر هنا سعر الشراء لكل {animal} مباع بدون الربح بعد تسجيل المبيعات.</small>}</details>
    </div>
    {archivedBatches.length > 0 && <details className="livestockBatchArchive">
      <summary className="livestockBatchArchiveToggle"><h4><Archive size={17}/> الدفعات المغلقة</h4></summary>
      <div className="livestockBatchList">{archivedDetails.map(({ batch, rows }, index) => <article className="livestockBatchCard" key={batch.id}>
        <div className="livestockBatchTitle"><strong>دفعة {archivedBatches.length - index}</strong><small>{batch.closedAt}</small></div>
        <div className="livestockBatchDetails"><span>المتبقي عند الإقفال <b>{unit(batch.remainingCount)}</b></span><span>المباع <b>{unit(batch.soldQuantity)}</b></span><span>النافق <b>{unit(batch.deathCount)}</b></span></div>
        <div className="livestockBatchTotals"><span>إجمالي الشراء <b>{format(batch.totalAcquisitionCost)} ر.ع</b></span><span>رأس المال المسترد <b>{batch.capitalReturnedFromSales === undefined ? "غير مسجل" : batch.capitalReturnedFromSales === null ? "غير مكتمل" : `${format(batch.capitalReturnedFromSales)} ر.ع`}</b></span><span>إجمالي قيمة البيع <b>{batch.salesRevenue === undefined ? "غير مسجل" : `${format(batch.salesRevenue)} ر.ع`}</b></span><span>رصيد البداية <b>{batch.openingCapital === undefined ? "غير مسجل" : `${format(batch.openingCapital)} ر.ع`}</b></span><span>المصاريف التشغيلية <b>{batch.operatingExpenses === undefined ? "غير مسجل" : `${format(batch.operatingExpenses)} ر.ع`}</b></span><span>إجمالي الصرف <b>{batch.totalSpent === undefined ? "غير مسجل" : `${format(batch.totalSpent)} ر.ع`}</b></span><span>رصيد الإقفال <b>{batch.closingCapital === undefined ? "غير مسجل" : `${format(batch.closingCapital)} ر.ع`}</b></span><span>صافي ربح البيع <b>{batch.saleProfitBeforeOperating === undefined ? "غير مسجل" : batch.saleProfitBeforeOperating === null ? "غير مكتمل" : `${format(batch.saleProfitBeforeOperating)} ر.ع`}</b></span><span>صافي الربح بعد التشغيل <b>{batch.netProfit === null ? "غير مكتمل" : `${format(batch.netProfit)} ر.ع`}</b></span></div>
        <details className="archivedBatchTransactions"><summary>تفاصيل حركات الدفعة ({rows.length})</summary>{detailList(rows, "لا توجد حركات محفوظة لهذا الأرشيف.", "money")}</details>
        <button className="livestockBatchDelete" type="button" onClick={() => onDeleteBatch(batch.id)} aria-label={`حذف ملخص الدفعة ${batch.closedAt}`} title="حذف الملخص فقط؛ سجل الحركات يبقى محفوظاً"><Trash2 size={15}/> حذف الملخص</button>
      </article>)}</div>
      <p className="livestockBatchNote">حذف ملخص دفعة يخفيه من الأرشيف فقط؛ سجل البيع والشراء والمصروفات يبقى محفوظًا.</p>
    </details>}
  </section>;
}

function ChevronMark() { return <span className="financeChevron" aria-hidden="true">⌄</span>; }
