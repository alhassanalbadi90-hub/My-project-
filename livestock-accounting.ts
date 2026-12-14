export type LivestockEntry = {
  id?: number;
  project: "sheep" | "poultry" | "farm" | "home" | "future";
  type: string;
  category: string;
  amount: number | string;
  quantity: number | string | null;
  note?: string | null;
};

export type LivestockSummary = {
  remainingCount: number;
  totalAcquisitionQuantity: number;
  estimatedUnitCost: number | null;
  estimatedRemainingValue: number | null;
  /** Cash sales only; credit collections are never included here. */
  salesRevenue: number;
  /** Paid sales plus original credit-sale amounts, excluding later collections. */
  recognizedSalesRevenue: number;
  /** Cost of all recorded animal acquisitions/capital additions. */
  totalAcquisitionCost: number;
  capitalReturnedFromSales: number | null;
  saleProfitBeforeOperating: number | null;
  operatingExpenses: number;
  netProfit: number | null;
  deathCount: number;
  estimatedDeathValue: number | null;
};

export type LivestockBatchRecord = {
  id: string;
  closedAt: string;
  remainingCount: number;
  totalAcquisitionCost: number;
  netProfit: number | null;
  soldQuantity: number;
  deathCount: number;
  openingCapital?: number;
  closingCapital?: number;
  totalSpent?: number;
  operatingExpenses?: number;
  saleProfitBeforeOperating?: number | null;
  capitalReturnedFromSales?: number | null;
  salesRevenue?: number;
  entryIds?: number[];
};

export type LivestockCashSummary = {
  openingCapital: number;
  cashReceipts: number;
  totalSpent: number;
  capitalUsed: number;
  currentBalance: number;
};

export type LivestockPurchaseLot<T extends LivestockEntry = LivestockEntry> = {
  lotNumber: number;
  entry: T;
  date: string;
  quantity: number;
  amount: number;
  unitPrice: number | null;
  fromCapitalBalance: boolean;
};

export type LivestockSaleLotSlice = {
  lotNumber: number | null;
  lotId?: number;
  lotDate: string;
  quantity: number;
  unitCost: number;
  capitalCost: number;
};

export type LivestockSaleAllocation<T extends LivestockEntry = LivestockEntry> = {
  entry: T;
  quantity: number;
  saleRevenue: number;
  saleUnitPrice: number | null;
  capitalCost: number | null;
  saleProfit: number | null;
  slices: LivestockSaleLotSlice[];
};

export type LivestockLotRemaining<T extends LivestockEntry = LivestockEntry> = LivestockPurchaseLot<T> & {
  soldQuantity: number;
  remainingQuantity: number;
};

export type LivestockLotAnalysis<T extends LivestockEntry = LivestockEntry> = {
  lots: LivestockLotRemaining<T>[];
  saleAllocations: LivestockSaleAllocation<T>[];
  totalCapitalReturned: number | null;
  hasLotPricing: boolean;
};

export const CAPITAL_USAGE_MARKER = "من رصيد رأس المال مع الأرباح";

export const LOT_MARKER_REGEX = /\[lot:(\d+)\]/;

export function extractSaleLotId(note?: string | null): number | null {
  const match = (note ?? "").match(LOT_MARKER_REGEX);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function stripInternalEntryMarkers(note?: string | null): string {
  return (note ?? "")
    .replace(/\s*\[inventory:[^\]]+\]/g, "")
    .replace(/\s*\[lot:\d+\]/g, "")
    .trim();
}

export type InventoryTransaction = {
  id?: string;
  ledgerEntryId?: number;
  project: "sheep" | "poultry";
  item: string;
  variety?: string;
  action: "purchase" | "use";
  quantity: number;
  unitPrice: number;
  date: string;
  batchAfterId?: number;
};

export type InventoryVarietyBalance = {
  item: string;
  variety: string;
  quantity: number;
  value: number;
  unitPrice: number;
};

const normalizeVariety = (variety?: string) => (variety ?? "").trim();
const formatInventoryLabel = (item: string, variety?: string) => {
  const clean = normalizeVariety(variety);
  return clean ? `${item} (${clean})` : item;
};

/** Recalculate every use at the weighted-average price valid on its movement date. */
export function revalueInventoryMovements<T extends InventoryTransaction>(transactions: T[]): T[] {
  const result = transactions.map((transaction) => ({ ...transaction }));
  const balances = new Map<string, { quantity: number; value: number }>();
  const ordered = transactions
    .map((transaction, index) => ({ transaction, index }))
    .sort((a, b) => a.transaction.date.localeCompare(b.transaction.date) || a.index - b.index);

  for (const { transaction, index } of ordered) {
    if (!Number.isFinite(transaction.quantity) || transaction.quantity <= 0 ||
        !Number.isFinite(transaction.unitPrice) || transaction.unitPrice < 0) {
      throw new Error("بيانات حركة المخزون غير صالحة.");
    }
    const variety = normalizeVariety(transaction.variety);
    const key = `${transaction.project}\u0000${transaction.item}\u0000${variety}`;
    const balance = balances.get(key) ?? { quantity: 0, value: 0 };
    if (transaction.action === "purchase") {
      balance.quantity += transaction.quantity;
      balance.value += transaction.quantity * transaction.unitPrice;
    } else {
      if (transaction.quantity > balance.quantity + 0.0000001) {
        throw new Error(`لا يمكن تسجيل الصرف؛ رصيد «${formatInventoryLabel(transaction.item, variety)}» لا يكفي في تاريخ ${transaction.date}.`);
      }
      const average = balance.quantity > 0 ? balance.value / balance.quantity : 0;
      result[index] = { ...result[index], unitPrice: average };
      balance.quantity -= transaction.quantity;
      balance.value -= transaction.quantity * average;
      if (balance.quantity < 0.0000001) balance.quantity = 0;
      if (balance.value < 0.0000001) balance.value = 0;
    }
    balances.set(key, balance);
  }
  return result;
}

export function inventoryVarietyBalances(transactions: InventoryTransaction[], project: "sheep" | "poultry"): InventoryVarietyBalance[] {
  const balances = new Map<string, { item: string; variety: string; quantity: number; value: number }>();
  const ordered = transactions
    .filter((transaction) => transaction.project === project)
    .map((transaction, index) => ({ transaction, index }))
    .sort((a, b) => a.transaction.date.localeCompare(b.transaction.date) || a.index - b.index);
  for (const { transaction: move } of ordered) {
    const variety = normalizeVariety(move.variety);
    const key = `${move.item}\u0000${variety}`;
    const balance = balances.get(key) ?? { item: move.item, variety, quantity: 0, value: 0 };
    if (move.action === "purchase") {
      balance.quantity += move.quantity;
      balance.value += move.quantity * move.unitPrice;
    } else {
      const used = Math.min(balance.quantity, move.quantity);
      const average = balance.quantity ? balance.value / balance.quantity : 0;
      balance.quantity -= used;
      balance.value = Math.max(0, balance.value - used * average);
      if (balance.quantity < 0.0000001) balance.quantity = 0;
      if (balance.value < 0.0000001) balance.value = 0;
    }
    balances.set(key, balance);
  }
  return Array.from(balances.values()).map((entry) => ({
    ...entry,
    unitPrice: entry.quantity > 0 ? entry.value / entry.quantity : 0,
  }));
}

export function inventoryBalances(transactions: InventoryTransaction[], project: "sheep" | "poultry") {
  const balances = new Map<string, { quantity: number; value: number }>();
  for (const entry of inventoryVarietyBalances(transactions, project)) {
    const total = balances.get(entry.item) ?? { quantity: 0, value: 0 };
    total.quantity += entry.quantity;
    total.value += entry.value;
    balances.set(entry.item, total);
  }
  return balances;
}

export type AcquisitionCostOverride = {
  manualTotal: number;
  baselineAfterId: number;
  baselineQuantity: number;
  unitCost?: number;
};

export function acquisitionOverrideForManualCount(count: number, unitCost: number, baselineAfterId: number): AcquisitionCostOverride {
  return { manualTotal: count * unitCost, baselineAfterId, baselineQuantity: count, unitCost };
}

const numeric = (value: number | string | null | undefined) => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

const isAnimalAcquisition = (entry: LivestockEntry, project: "sheep" | "poultry") =>
  entry.category === "رأس المال" ||
  (project === "sheep" && entry.category.includes("شراء أغنام")) ||
  (project === "poultry" && entry.category.includes("شراء طيور"));

/** Return chronological purchase lots (lot 1, lot 2, ...) with per-head/bird unit cost. */
export function listLivestockPurchaseLots<T extends LivestockEntry & { date?: string }>(
  entries: T[],
  project: "sheep" | "poultry",
): LivestockPurchaseLot<T>[] {
  const lots = entries
    .filter((entry) => entry.project === project && isAnimalAcquisition(entry, project) && (entry.type === "stock" || entry.type === "expense"))
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.date ?? "").localeCompare(b.entry.date ?? "") || (a.entry.id ?? a.index) - (b.entry.id ?? b.index));
  return lots.map(({ entry }, idx) => {
    const quantity = numeric(entry.quantity);
    const amount = numeric(entry.amount);
    return {
      lotNumber: idx + 1,
      entry,
      date: entry.date ?? "",
      quantity,
      amount,
      unitPrice: quantity > 0 && amount > 0 ? amount / quantity : null,
      fromCapitalBalance: (entry.note ?? "").includes(CAPITAL_USAGE_MARKER),
    };
  });
}

/** Allocate each animal sale against its chosen purchase lot (or oldest-first FIFO) to track exact per-head purchase cost and sale profit. */
export function analyzeLivestockLots<T extends LivestockEntry & { date?: string }>(
  entries: T[],
  project: "sheep" | "poultry",
  acquisitionOverride?: AcquisitionCostOverride,
): LivestockLotAnalysis<T> {
  const rows = entries.filter((entry) => entry.project === project);
  const rawLots = listLivestockPurchaseLots(rows, project);

  // Build remaining-stock pools respecting any manual override baseline.
  type CostPool = {
    lotNumber: number | null;
    lotId?: number;
    lotDate: string;
    remaining: number;
    unitCost: number | null;
    lotIndex: number | null;
  };
  const lots: LivestockLotRemaining<T>[] = rawLots.map((lot) => ({
    ...lot,
    soldQuantity: 0,
    remainingQuantity: lot.quantity,
  }));
  const pools: CostPool[] = [];

  if (acquisitionOverride) {
    const baselineQty = Math.max(0, acquisitionOverride.baselineQuantity);
    const baselineUnit = baselineQty > 0
      ? acquisitionOverride.manualTotal / baselineQty
      : (acquisitionOverride.unitCost ?? null);
    if (baselineQty > 0) {
      pools.push({
        lotNumber: null,
        lotId: undefined,
        lotDate: "",
        remaining: baselineQty,
        unitCost: baselineUnit,
        lotIndex: null,
      });
    }
    lots.forEach((lot, idx) => {
      if ((lot.entry.id ?? 0) > acquisitionOverride.baselineAfterId) {
        pools.push({
          lotNumber: lot.lotNumber,
          lotId: lot.entry.id,
          lotDate: lot.date,
          remaining: lot.quantity,
          unitCost: lot.unitPrice,
          lotIndex: idx,
        });
      } else {
        lot.remainingQuantity = 0;
      }
    });
  } else {
    lots.forEach((lot, idx) => {
      pools.push({
        lotNumber: lot.lotNumber,
        lotId: lot.entry.id,
        lotDate: lot.date,
        remaining: lot.quantity,
        unitCost: lot.unitPrice,
        lotIndex: idx,
      });
    });
  }

  const pricedPools = pools.filter((pool) => pool.unitCost !== null && pool.remaining > 0);
  const fallbackUnitCost = (() => {
    const totalQty = pricedPools.reduce((sum, pool) => sum + pool.remaining, 0);
    const totalVal = pricedPools.reduce((sum, pool) => sum + pool.remaining * (pool.unitCost ?? 0), 0);
    if (totalQty > 0) return totalVal / totalQty;
    return acquisitionOverride?.unitCost ?? null;
  })();

  const sales = rows
    .filter((entry) => isAnimalSale(entry, project))
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.date ?? "").localeCompare(b.entry.date ?? "") || (a.entry.id ?? a.index) - (b.entry.id ?? b.index));

  const consumeFromPool = (pool: CostPool, wanted: number, slices: LivestockSaleLotSlice[]): number => {
    if (wanted <= 0 || pool.remaining <= 0 || pool.unitCost === null) return 0;
    const take = Math.min(pool.remaining, wanted);
    pool.remaining = Math.max(0, pool.remaining - take);
    if (pool.lotIndex !== null) {
      lots[pool.lotIndex].soldQuantity += take;
      lots[pool.lotIndex].remainingQuantity = Math.max(0, lots[pool.lotIndex].remainingQuantity - take);
    }
    slices.push({
      lotNumber: pool.lotNumber,
      lotId: pool.lotId,
      lotDate: pool.lotDate,
      quantity: take,
      unitCost: pool.unitCost,
      capitalCost: take * pool.unitCost,
    });
    return take;
  };

  const saleAllocations: LivestockSaleAllocation<T>[] = sales.map(({ entry }) => {
    const quantity = numeric(entry.quantity);
    const saleRevenue = numeric(entry.amount);
    const saleUnitPrice = quantity > 0 ? saleRevenue / quantity : null;
    if (quantity <= 0) {
      return { entry, quantity, saleRevenue, saleUnitPrice, capitalCost: 0, saleProfit: saleRevenue, slices: [] };
    }

    const slices: LivestockSaleLotSlice[] = [];
    let remainingToAllocate = quantity;
    const requestedLotId = extractSaleLotId(entry.note);

    if (requestedLotId !== null) {
      const preferred = pools.find((pool) => pool.lotId === requestedLotId);
      if (preferred) {
        remainingToAllocate -= consumeFromPool(preferred, remainingToAllocate, slices);
      }
    }

    for (const pool of pools) {
      if (remainingToAllocate <= 0.0000001) break;
      remainingToAllocate -= consumeFromPool(pool, remainingToAllocate, slices);
    }

    if (remainingToAllocate > 0.0000001 && fallbackUnitCost !== null) {
      slices.push({
        lotNumber: null,
        lotId: undefined,
        lotDate: "",
        quantity: remainingToAllocate,
        unitCost: fallbackUnitCost,
        capitalCost: remainingToAllocate * fallbackUnitCost,
      });
      remainingToAllocate = 0;
    }

    const capitalCost = remainingToAllocate > 0.0000001
      ? null
      : slices.reduce((sum, slice) => sum + slice.capitalCost, 0);
    const saleProfit = capitalCost === null ? null : saleRevenue - capitalCost;
    return { entry, quantity, saleRevenue, saleUnitPrice, capitalCost, saleProfit, slices };
  });

  const hasUnpricedSale = saleAllocations.some((allocation) => allocation.capitalCost === null);
  const totalCapitalReturned = hasUnpricedSale
    ? null
    : saleAllocations.reduce((sum, allocation) => sum + (allocation.capitalCost ?? 0), 0);

  return {
    lots,
    saleAllocations,
    totalCapitalReturned,
    hasLotPricing: pools.some((pool) => pool.lotNumber !== null && pool.unitCost !== null),
  };
}

const isAnimalSale = (entry: LivestockEntry, project: "sheep" | "poultry") =>
  entry.category.includes(project === "sheep" ? "بيع أغنام" : "بيع الطيور") ||
  (project === "sheep" && entry.category === "دين عميل");

const isCreditSale = (entry: LivestockEntry, project: "sheep" | "poultry") =>
  entry.type === "debt" && (isAnimalSale(entry, project) || entry.category === "دين عميل");

export function poultryCountAfterBaseline(
  entries: LivestockEntry[],
  manualCount: number,
  baselineAfterId: number,
): number {
  const delta = entries
    .filter((entry) => entry.project === "poultry" && (entry.id ?? 0) > baselineAfterId)
    .reduce((sum, entry) => {
      const quantity = numeric(entry.quantity);
      if (entry.type === "death" || entry.category.includes("نفوق") || isAnimalSale(entry, "poultry")) {
        return sum - quantity;
      }
      if (isAnimalAcquisition(entry, "poultry") && (entry.type === "stock" || entry.type === "expense")) {
        return sum + quantity;
      }
      return sum;
    }, 0);
  return Math.max(0, manualCount + delta);
}

export function poultrySalesQuantity(entries: LivestockEntry[]): number {
  return entries
    .filter((entry) => entry.project === "poultry" && isAnimalSale(entry, "poultry"))
    .reduce((sum, entry) => sum + numeric(entry.quantity), 0);
}

export type PoultryCreditBalance = {
  entry: LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null };
  remainingAmount: number;
};

export function poultryCreditBalances(entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[]): PoultryCreditBalance[] {
  const credits = entries.filter((entry) =>
    entry.project === "poultry" && entry.type === "debt" && entry.category === "بيع الطيور آجل",
  );
  return credits.map((entry) => {
    const settled = entries
      .filter((candidate) =>
        candidate.project === "poultry" && candidate.type === "debt" &&
        candidate.category === "تحصيل دين طيور" && candidate.note === `تسديد بيع الطيور #${entry.id}`,
      )
      .reduce((sum, candidate) => sum + numeric(candidate.amount), 0);
    return { entry, remainingAmount: Math.max(0, numeric(entry.amount) - settled) };
  }).filter((credit) => credit.remainingAmount > 0);
}

export function sheepCountAfterBaseline(entries: LivestockEntry[], manualCount: number, baselineAfterId: number): number {
  const delta = entries.filter(entry => entry.project === "sheep" && (entry.id ?? 0) > baselineAfterId).reduce((sum, entry) => {
    const quantity = numeric(entry.quantity);
    if (entry.type === "death" || entry.category.includes("نفوق") || isAnimalSale(entry, "sheep")) return sum - quantity;
    if (isAnimalAcquisition(entry, "sheep") && (entry.type === "stock" || entry.type === "expense")) return sum + quantity;
    return sum;
  }, 0);
  return Math.max(0, manualCount + delta);
}

export function sheepSalesQuantity(entries: LivestockEntry[]): number {
  return entries.filter(entry => entry.project === "sheep" && isAnimalSale(entry, "sheep")).reduce((sum, entry) => sum + numeric(entry.quantity), 0);
}

export function sheepCreditBalances(entries: (LivestockEntry & { id: number; customer?: string | null; date?: string; note?: string | null })[]): PoultryCreditBalance[] {
  const credits = entries.filter(entry => entry.project === "sheep" && entry.type === "debt" && (entry.category === "بيع أغنام آجل" || entry.category === "دين عميل"));
  return credits.map(entry => {
    const settled = entries.filter(candidate => candidate.project === "sheep" && candidate.type === "debt" && candidate.category === "تحصيل دين أغنام" && candidate.note === `تسديد بيع الأغنام #${entry.id}`).reduce((sum, candidate) => sum + numeric(candidate.amount), 0);
    return { entry, remainingAmount: Math.max(0, numeric(entry.amount) - settled) };
  }).filter(credit => credit.remainingAmount > 0);
}

/**
 * Acquisition cost is kept as capital/inventory, never as an operating expense.
 * Profit = recognized sales (including credit sales once) - sold-animal cost - estimated death loss - operating expenses.
 * Collections are excluded because the original credit sale was already recognized.
 */
export function summarizeLivestock(
  entries: LivestockEntry[],
  project: "sheep" | "poultry",
  acquisitionOverride?: AcquisitionCostOverride,
): LivestockSummary {
  const rows = entries.filter((entry) => entry.project === project);
  const acquisition = rows.filter((entry) =>
    isAnimalAcquisition(entry, project) && (entry.type === "stock" || entry.type === "expense"),
  );
  const pricedAcquisition = acquisition.filter((entry) => numeric(entry.quantity) > 0 && numeric(entry.amount) > 0);
  const quantityPurchased = acquisition.reduce((sum, entry) => sum + numeric(entry.quantity), 0);
  const acquisitionsAfterOverride = acquisitionOverride
    ? acquisition.filter((entry) => (entry.id ?? 0) > acquisitionOverride.baselineAfterId)
    : [];
  const totalAcquisitionCost = acquisitionOverride
    ? acquisitionOverride.manualTotal + acquisitionsAfterOverride.reduce((sum, entry) => sum + numeric(entry.amount), 0)
    : acquisition.reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const pricedCost = acquisitionOverride ? totalAcquisitionCost : pricedAcquisition.reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const pricedQuantity = acquisitionOverride
    ? acquisitionOverride.baselineQuantity + acquisitionsAfterOverride.reduce((sum, entry) => sum + numeric(entry.quantity), 0)
    : pricedAcquisition.reduce((sum, entry) => sum + numeric(entry.quantity), 0);
  const estimatedUnitCost = pricedQuantity > 0 && (acquisitionOverride !== undefined || pricedCost > 0)
    ? pricedCost / pricedQuantity
    : acquisitionOverride?.unitCost ?? null;
  const animalSales = rows.filter((entry) => isAnimalSale(entry, project));
  const countSold = animalSales.reduce((sum, entry) => sum + numeric(entry.quantity), 0);
  const countSoldOrLost = rows.filter((entry) =>
    entry.type === "death" || entry.category.includes("نفوق") || isAnimalSale(entry, project),
  );
  const removedCount = countSoldOrLost.reduce((sum, entry) => sum + numeric(entry.quantity), 0);
  const removedAfterOverride = acquisitionOverride
    ? countSoldOrLost.filter((entry) => (entry.id ?? 0) > acquisitionOverride.baselineAfterId).reduce((sum, entry) => sum + numeric(entry.quantity), 0)
    : removedCount;
  const totalAcquisitionQuantity = acquisitionOverride ? pricedQuantity : quantityPurchased;
  const remainingCount = Math.max(0, totalAcquisitionQuantity - removedAfterOverride);
  const deathCount = rows.filter((entry) => entry.type === "death" || entry.category.includes("نفوق")).reduce((sum, entry) => sum + numeric(entry.quantity), 0);
  const cashSales = rows.filter((entry) => entry.type === "sale").reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const creditSales = rows.filter((entry) => isCreditSale(entry, project)).reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const operatingExpenses = rows
    .filter((entry) => entry.type === "expense" && !isAnimalAcquisition(entry, project))
    .reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const estimatedDeathValue = estimatedUnitCost === null ? null : deathCount * estimatedUnitCost;
  const lotAnalysis = analyzeLivestockLots(rows, project, acquisitionOverride);
  const estimatedSoldCost = lotAnalysis.hasLotPricing
    ? lotAnalysis.totalCapitalReturned
    : (estimatedUnitCost === null ? null : countSold * estimatedUnitCost);
  const estimatedRemainingValue = estimatedUnitCost === null
    ? null
    : remainingCount * estimatedUnitCost;
  const recognizedSalesRevenue = cashSales + creditSales;
  const netProfit = estimatedSoldCost === null || estimatedDeathValue === null
    ? (countSold > 0 || deathCount > 0 ? null : recognizedSalesRevenue - operatingExpenses)
    : recognizedSalesRevenue - estimatedSoldCost - estimatedDeathValue - operatingExpenses;

  return {
    remainingCount,
    totalAcquisitionQuantity,
    estimatedUnitCost,
    estimatedRemainingValue,
    salesRevenue: cashSales,
    recognizedSalesRevenue,
    totalAcquisitionCost,
    capitalReturnedFromSales: estimatedSoldCost,
    saleProfitBeforeOperating: estimatedSoldCost === null ? null : recognizedSalesRevenue - estimatedSoldCost,
    operatingExpenses,
    netProfit,
    deathCount,
    estimatedDeathValue,
  };
}

/** Capital-with-profit balance updates from paid sales, credit collections, manual capital additions, and explicit capital usage for batches. */
export function summarizeLivestockCash(
  entries: LivestockEntry[],
  project: "sheep" | "poultry",
  openingCapital = 0,
  acquisitionOverride?: AcquisitionCostOverride,
): LivestockCashSummary {
  const rows = entries.filter((entry) => entry.project === project);
  const livestock = summarizeLivestock(rows, project, acquisitionOverride);
  const cashReceipts = rows.reduce((sum, entry) => {
    if (entry.type === "sale" || entry.type === "income") return sum + numeric(entry.amount);
    if (entry.type === "debt" && entry.category.includes("تحصيل")) return sum + numeric(entry.amount);
    return sum;
  }, 0);
  const capitalUsed = rows
    .filter((entry) => (entry.note ?? "").includes(CAPITAL_USAGE_MARKER))
    .reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const inventoryPurchases = rows
    .filter((entry) => entry.type === "stock" && entry.category.startsWith("شراء مخزون:"))
    .reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const inventoryUsageExpenses = rows
    .filter((entry) => entry.type === "expense" && (entry.note ?? "").startsWith("صرف مخزون"))
    .reduce((sum, entry) => sum + numeric(entry.amount), 0);
  const totalSpent = livestock.totalAcquisitionCost + livestock.operatingExpenses - inventoryUsageExpenses + inventoryPurchases;
  return {
    openingCapital,
    cashReceipts,
    totalSpent,
    capitalUsed,
    currentBalance: openingCapital + cashReceipts - capitalUsed,
  };
}

/** Operating cash totals exclude capital contributions and inventory movements. */
export function operatingCashDelta(entry: LivestockEntry): number {
  if (
    entry.category === "رأس المال" ||
    ((entry.project === "sheep" || entry.project === "poultry") &&
      isAnimalAcquisition(entry, entry.project))
  ) return 0;
  // Stock is paid for at purchase. Its later use is a batch expense, not a
  // second cash outflow in the monthly cash movement summary.
  if ((entry.project === "sheep" || entry.project === "poultry") &&
      entry.type === "expense" && (entry.note ?? "").startsWith("صرف مخزون")) return 0;
  if (entry.type === "income" || entry.type === "sale") return numeric(entry.amount);
  if (entry.type === "expense") return -numeric(entry.amount);
  if (entry.type === "debt") {
    if (entry.category.includes("تحصيل")) return numeric(entry.amount);
    if (entry.category.includes("سداد")) return -numeric(entry.amount);
  }
  return 0;
}
