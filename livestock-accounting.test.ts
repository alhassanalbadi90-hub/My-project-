import { describe, expect, it } from "vitest";
import { acquisitionOverrideForManualCount, analyzeLivestockLots, CAPITAL_USAGE_MARKER, inventoryBalances, inventoryVarietyBalances, listLivestockPurchaseLots, operatingCashDelta, poultryCountAfterBaseline, poultryCreditBalances, poultrySalesQuantity, revalueInventoryMovements, sheepCountAfterBaseline, sheepCreditBalances, sheepSalesQuantity, stripInternalEntryMarkers, summarizeLivestock, summarizeLivestockCash } from "../client/src/lib/livestock-accounting";
import { buildInventoryLedgerData, isLegacyInventoryLedgerEntry, requiresInventoryVariety } from "./inventory";

const sheep = (type: string, category: string, amount: number, quantity: number) => ({
  project: "sheep" as const, type, category, amount, quantity,
});

describe("livestock accounting", () => {
  it("derives average head cost only from priced quantity records and values remaining stock", () => {
    const result = summarizeLivestock([
      sheep("stock", "رأس المال", 300, 10),
      sheep("stock", "شراء أغنام", 120, 4),
      sheep("sale", "بيع أغنام", 180, 3),
      sheep("death", "نفوق", 0, 1),
    ], "sheep");
    expect(result.estimatedUnitCost).toBe(30);
    expect(result.remainingCount).toBe(10);
    expect(result.salesRevenue).toBe(180);
    expect(result.estimatedDeathValue).toBe(30);
    expect(result.estimatedRemainingValue).toBe(300);
    expect(result.totalAcquisitionCost).toBe(420);
    expect(result.netProfit).toBe(60);
    expect(result.capitalReturnedFromSales).toBe(90);
    expect(result.saleProfitBeforeOperating).toBe(90);
  });

  it("does not invent a value when no acquisition unit cost can be inferred", () => {
    const result = summarizeLivestock([sheep("stock", "شراء أغنام", 0, 8), sheep("death", "نفوق", 0, 2)], "sheep");
    expect(result.remainingCount).toBe(6);
    expect(result.estimatedUnitCost).toBeNull();
    expect(result.estimatedRemainingValue).toBeNull();
  });

  it("keeps sale profit, operating costs, and recovered capital-plus-profit separate", () => {
    const sheepResult = summarizeLivestock([
      sheep("stock", "شراء أغنام", 120, 4),
      sheep("sale", "بيع أغنام", 125, 2),
      sheep("expense", "الأعلاف", 20, 0),
    ], "sheep");
    const poultryResult = summarizeLivestock([
      { project: "poultry" as const, type: "stock", category: "شراء طيور", amount: 120, quantity: 4 },
      { project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 125, quantity: 2 },
      { project: "poultry" as const, type: "expense", category: "الأعلاف", amount: 20, quantity: 0 },
    ], "poultry");

    for (const result of [sheepResult, poultryResult]) {
      expect(result.capitalReturnedFromSales).toBe(60);
      expect(result.saleProfitBeforeOperating).toBe(65);
      expect(result.capitalReturnedFromSales! + result.saleProfitBeforeOperating!).toBe(result.recognizedSalesRevenue);
      expect(result.operatingExpenses).toBe(20);
      expect(result.netProfit).toBe(45);
    }
  });

  it("does not count fodder stock as animals and keeps legacy animal purchases out of operating expenses", () => {
    const purchase = sheep("expense", "شراء أغنام", 125, 5);
    const result = summarizeLivestock([
      purchase,
      sheep("stock", "مخزون أعلاف", 60, 100),
    ], "sheep");
    expect(result.remainingCount).toBe(5);
    expect(result.estimatedUnitCost).toBe(25);
    expect(operatingCashDelta(purchase)).toBe(0);
    expect(operatingCashDelta(sheep("stock", "مخزون أعلاف", 60, 100))).toBe(0);
  });

  it("counts bird sales as removals, excludes egg quantity from bird count, and includes egg revenue", () => {
    const result = summarizeLivestock([
      { project: "poultry" as const, type: "stock", category: "شراء طيور", amount: 200, quantity: 20 },
      { project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 90, quantity: 5 },
      { project: "poultry" as const, type: "sale", category: "بيع البيض", amount: 12, quantity: 0 },
    ], "poultry");
    expect(result.remainingCount).toBe(15);
    expect(result.salesRevenue).toBe(102);
  });

  it("keeps capital, stock, and deaths out of operating cash while counting revenue and expenses", () => {
    expect(operatingCashDelta(sheep("stock", "رأس المال", 500, 10))).toBe(0);
    expect(operatingCashDelta(sheep("stock", "شراء أغنام", 100, 2))).toBe(0);
    expect(operatingCashDelta(sheep("death", "نفوق", 0, 1))).toBe(0);
    expect(operatingCashDelta(sheep("sale", "بيع أغنام", 150, 1))).toBe(150);
    expect(operatingCashDelta(sheep("expense", "الأعلاف", 20, 0))).toBe(-20);
  });

  it("updates a manually set bird count only from later animal movements and bird sales", () => {
    const entries = [
      { id: 11, project: "poultry" as const, type: "stock", category: "شراء طيور", amount: 200, quantity: 20 },
      { id: 12, project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 30, quantity: 3 },
      { id: 13, project: "poultry" as const, type: "death", category: "نفوق", amount: 0, quantity: 1 },
      { id: 14, project: "poultry" as const, type: "stock", category: "مخزون أعلاف", amount: 60, quantity: 100 },
      { id: 15, project: "poultry" as const, type: "debt", category: "بيع الطيور آجل", amount: 40, quantity: 2 },
    ];
    expect(poultryCountAfterBaseline(entries, 50, 10)).toBe(64);
    expect(poultrySalesQuantity(entries)).toBe(5);
  });

  it("subtracts poultry deaths entered after the manual-count baseline exactly once", () => {
    const entries = [
      { id: 20, project: "poultry" as const, type: "death", category: "نفوق طيور", amount: 0, quantity: 3 },
      { id: 21, project: "poultry" as const, type: "expense", category: "نفوق طيور", amount: 0, quantity: 2 },
    ];
    expect(poultryCountAfterBaseline(entries, 40, 19)).toBe(35);
    expect(summarizeLivestock([{ project: "poultry", type: "stock", category: "شراء طيور", amount: 100, quantity: 40 }, ...entries], "poultry").remainingCount).toBe(35);
    expect(operatingCashDelta(entries[0])).toBe(0);
  });

  it("shows the unpaid balance against its specific poultry sale after partial collection", () => {
    const entries = [
      { id: 7, project: "poultry" as const, type: "debt", category: "بيع الطيور آجل", amount: 40, quantity: 2, customer: "سالم", date: "2026-12-01", note: null },
      { id: 8, project: "poultry" as const, type: "debt", category: "تحصيل دين طيور", amount: 15, quantity: 0, customer: "سالم", date: "2026-12-03", note: "تسديد بيع الطيور #7" },
      { id: 9, project: "poultry" as const, type: "debt", category: "تحصيل دين طيور", amount: 50, quantity: 0, customer: "آخر", date: "2026-12-03", note: "تسديد بيع الطيور #99" },
    ];
    const balances = poultryCreditBalances(entries);
    expect(balances).toHaveLength(1);
    expect(balances[0].remainingAmount).toBe(25);
    expect(balances[0].entry.customer).toBe("سالم");
  });

  it("counts credit sales once, excludes collections from revenue, and keeps capital out of operating costs", () => {
    const result = summarizeLivestock([
      { project: "poultry", type: "stock", category: "رأس المال", amount: 300, quantity: 10 },
      { project: "poultry", type: "sale", category: "بيع الطيور", amount: 60, quantity: 2 },
      { project: "poultry", type: "debt", category: "بيع الطيور آجل", amount: 90, quantity: 3 },
      { project: "poultry", type: "debt", category: "تحصيل دين طيور", amount: 20, quantity: 0 },
      { project: "poultry", type: "expense", category: "الأعلاف", amount: 30, quantity: 0 },
      { project: "poultry", type: "death", category: "نفوق طيور", amount: 0, quantity: 1 },
    ], "poultry");

    expect(result.totalAcquisitionCost).toBe(300);
    expect(result.salesRevenue).toBe(60);
    expect(result.recognizedSalesRevenue).toBe(150);
    expect(result.operatingExpenses).toBe(30);
    expect(result.netProfit).toBe(-60);
  });

  it("does not claim a net profit when animal cost cannot be estimated", () => {
    const result = summarizeLivestock([
      { project: "sheep", type: "sale", category: "بيع أغنام", amount: 100, quantity: 1 },
    ], "sheep");
    expect(result.totalAcquisitionCost).toBe(0);
    expect(result.netProfit).toBeNull();
  });

  it("uses manually adjusted sheep capital as the cost basis, not as sale income", () => {
    const result = summarizeLivestock([
      { id: 1, ...sheep("stock", "رأس المال", 300, 10) },
      { id: 2, ...sheep("sale", "بيع أغنام", 120, 2) },
    ], "sheep", { manualTotal: 400, baselineAfterId: 2, baselineQuantity: 10 });

    expect(result.totalAcquisitionCost).toBe(400);
    expect(result.recognizedSalesRevenue).toBe(120);
    expect(result.estimatedUnitCost).toBe(40);
    expect(result.netProfit).toBe(40);
  });

  it("adds future purchases to a manually set sheep capital baseline exactly once", () => {
    const result = summarizeLivestock([
      { id: 1, ...sheep("stock", "رأس المال", 300, 10) },
      { id: 2, ...sheep("stock", "شراء أغنام", 100, 2) },
      { id: 3, ...sheep("sale", "بيع أغنام", 120, 2) },
    ], "sheep", { manualTotal: 400, baselineAfterId: 1, baselineQuantity: 10 });

    expect(result.totalAcquisitionCost).toBe(500);
    expect(result.totalAcquisitionQuantity).toBe(12);
    expect(result.estimatedUnitCost).toBeCloseTo(500 / 12);
  });

  it("updates sheep and poultry purchase totals from the manually entered current count and unit price", () => {
    const sheepOverride = acquisitionOverrideForManualCount(8, 25, 10);
    const poultryOverride = acquisitionOverrideForManualCount(30, 2.5, 20);
    const sheepResult = summarizeLivestock([
      { id: 9, ...sheep("stock", "شراء أغنام", 300, 10) },
      { id: 11, ...sheep("stock", "شراء أغنام", 50, 2) },
      { id: 12, ...sheep("sale", "بيع أغنام", 100, 2) },
    ], "sheep", sheepOverride);
    const poultryResult = summarizeLivestock([
      { id: 15, project: "poultry" as const, type: "stock", category: "شراء طيور", amount: 200, quantity: 20 },
      { id: 22, project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 40, quantity: 4 },
    ], "poultry", poultryOverride);

    expect(sheepOverride.manualTotal).toBe(200);
    expect(sheepResult.totalAcquisitionCost).toBe(250);
    expect(sheepResult.estimatedUnitCost).toBeCloseTo(250 / 10);
    expect(sheepResult.remainingCount).toBe(8);
    expect(poultryOverride.manualTotal).toBe(75);
    expect(poultryResult.totalAcquisitionCost).toBe(75);
    expect(poultryResult.estimatedUnitCost).toBe(2.5);
    expect(poultryResult.remainingCount).toBe(26);
    expect(poultryResult.netProfit).toBe(30);
  });

  it("retains the configured unit cost when the manually adjusted current count is zero", () => {
    const result = summarizeLivestock([
      { id: 1, project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 100, quantity: 4 },
    ], "poultry", acquisitionOverrideForManualCount(0, 2.5, 1));

    expect(result.totalAcquisitionCost).toBe(0);
    expect(result.estimatedUnitCost).toBe(2.5);
    expect(result.netProfit).toBe(90);
  });

  it("applies sheep manual baseline only to later purchases, sales and deaths", () => {
    const entries = [
      { id: 4, ...sheep("stock", "شراء أغنام", 200, 4) },
      { id: 6, ...sheep("sale", "بيع أغنام", 60, 1) },
      { id: 8, ...sheep("debt", "بيع أغنام آجل", 30, 1) },
      { id: 9, ...sheep("death", "نفوق أغنام", 0, 1) },
      { id: 10, ...sheep("expense", "الأعلاف", 20, 5) },
    ];
    expect(sheepCountAfterBaseline(entries, 10, 5)).toBe(7);
    expect(sheepSalesQuantity(entries)).toBe(2);
  });

  it("tracks sheep receivables against their linked partial settlements", () => {
    const entries = [
      { id: 31, ...sheep("debt", "بيع أغنام آجل", 90, 3), customer: "ناصر", date: "2026-12-01", note: null },
      { id: 32, ...sheep("debt", "تحصيل دين أغنام", 25, 0), customer: "ناصر", date: "2026-12-02", note: "تسديد بيع الأغنام #31" },
    ];
    expect(sheepCreditBalances(entries)[0].remainingAmount).toBe(65);
    expect(summarizeLivestock(entries, "sheep").remainingCount).toBe(0);
  });

  it("treats legacy sheep customer-debt entries as credit sales for count and profit", () => {
    const entry = { id: 7, ...sheep("debt", "دين عميل", 30, 1) };
    expect(sheepCountAfterBaseline([entry], 10, 6)).toBe(9);
    expect(sheepSalesQuantity([entry])).toBe(1);
    expect(summarizeLivestock([entry], "sheep").recognizedSalesRevenue).toBe(30);
  });

  it("updates capital-with-profit only from capital additions, paid sales and collections without auto-deducting ordinary purchases or operating expenses", () => {
    const entries = [
      { id: 1, ...sheep("stock", "شراء أغنام", 500, 10) },
      { id: 2, ...sheep("sale", "بيع أغنام", 180, 3) },
      { id: 3, ...sheep("debt", "بيع أغنام آجل", 60, 1) },
      { id: 4, ...sheep("debt", "تحصيل دين أغنام", 20, 0) },
      { id: 5, ...sheep("expense", "الأعلاف", 30, 0) },
      { id: 6, project: "poultry" as const, type: "sale", category: "بيع الطيور", amount: 999, quantity: 1 },
    ];

    const result = summarizeLivestockCash(entries, "sheep", 400);
    expect(result.openingCapital).toBe(400);
    expect(result.cashReceipts).toBe(200);
    expect(result.totalSpent).toBe(530);
    expect(result.capitalUsed).toBe(0);
    expect(result.currentBalance).toBe(600);
  });

  it("carries the closing balance into the next batch and deducts only purchases explicitly funded from capital-with-profit", () => {
    const nextBatch = [
      { id: 7, ...sheep("stock", "شراء أغنام", 40, 1), note: `شراء أغنام · ${CAPITAL_USAGE_MARKER}` },
      { id: 8, ...sheep("expense", "الأعلاف", 15, 0) },
      { id: 9, ...sheep("sale", "بيع أغنام", 100, 1) },
      { id: 10, ...sheep("debt", "بيع أغنام آجل", 90, 1) },
    ];
    const result = summarizeLivestockCash(nextBatch, "sheep", 600);
    expect(result.capitalUsed).toBe(40);
    expect(result.cashReceipts).toBe(100);
    expect(result.currentBalance).toBe(660);
  });

  it("carries unused stock across batches and values usage at weighted average cost", () => {
    const moves = [
      { project: "sheep" as const, item: "الأعلاف", action: "purchase" as const, quantity: 10, unitPrice: 2, date: "2026-10-01" },
      { project: "sheep" as const, item: "الأعلاف", action: "use" as const, quantity: 5, unitPrice: 2, date: "2026-10-03" },
      { project: "sheep" as const, item: "الأعلاف", action: "purchase" as const, quantity: 5, unitPrice: 4, date: "2026-11-01" },
      { project: "poultry" as const, item: "الأعلاف", action: "purchase" as const, quantity: 20, unitPrice: 1, date: "2026-10-01" },
    ];
    const sheep = inventoryBalances(moves, "sheep").get("الأعلاف");
    expect(sheep?.quantity).toBe(10);
    expect(sheep?.value).toBe(30);
    expect(inventoryBalances(moves, "poultry").get("الأعلاف")?.quantity).toBe(20);
  });

  it("records inventory purchase directly as an operating expense and keeps consumption quantity-only with zero price", () => {
    const purchaseLedger = buildInventoryLedgerData({
      id: "inv-buy", project: "sheep", item: "الأعلاف", variety: "شعير",
      action: "purchase", quantity: 10, unitPrice: 2, date: "2026-12-01", batchAfterId: 0,
    });
    const useLedger = buildInventoryLedgerData({
      id: "inv-use", project: "sheep", item: "الأعلاف", variety: "شعير",
      action: "use", quantity: 4, unitPrice: 2, date: "2026-12-02", batchAfterId: 0,
    });
    expect(purchaseLedger.type).toBe("expense");
    expect(purchaseLedger.amount).toBe("20.000");
    expect(useLedger.type).toBe("stock");
    expect(useLedger.amount).toBe("0.000");

    const entries = [
      { id: 1, ...purchaseLedger },
      { id: 2, ...useLedger },
    ];
    const cash = summarizeLivestockCash(entries, "sheep", 100);
    const profit = summarizeLivestock(entries, "sheep");
    expect(cash.totalSpent).toBe(20);
    expect(cash.currentBalance).toBe(100);
    expect(profit.operatingExpenses).toBe(20);
    expect(operatingCashDelta(entries[0])).toBe(-20);
    expect(operatingCashDelta(entries[1])).toBe(0);
  });

  it("revalues later consumption when an earlier purchase is edited", () => {
    const movements = [
      { id: "buy-1", project: "sheep" as const, item: "الأعلاف", action: "purchase" as const, quantity: 10, unitPrice: 2, date: "2026-10-01" },
      { id: "use-1", project: "sheep" as const, item: "الأعلاف", action: "use" as const, quantity: 4, unitPrice: 2, date: "2026-10-03" },
      { id: "buy-2", project: "sheep" as const, item: "الأعلاف", action: "purchase" as const, quantity: 5, unitPrice: 4, date: "2026-11-01" },
      { id: "use-2", project: "sheep" as const, item: "الأعلاف", action: "use" as const, quantity: 3, unitPrice: 2, date: "2026-11-03" },
    ];
    const edited = revalueInventoryMovements(movements.map((movement) => movement.id === "buy-1" ? { ...movement, unitPrice: 4 } : movement));
    expect(edited.find((movement) => movement.id === "use-1")?.unitPrice).toBe(4);
    expect(edited.find((movement) => movement.id === "use-2")?.unitPrice).toBe(4);
    const ending = inventoryBalances(edited, "sheep").get("الأعلاف");
    expect(ending?.quantity).toBe(8);
    expect(ending?.value).toBe(32);
  });

  it("rejects an edit or cancellation that would make the stock balance negative", () => {
    const valid = [
      { id: "buy", project: "poultry" as const, item: "الأدوية", action: "purchase" as const, quantity: 4, unitPrice: 3, date: "2026-12-01" },
      { id: "use", project: "poultry" as const, item: "الأدوية", action: "use" as const, quantity: 3, unitPrice: 3, date: "2026-12-02" },
    ];
    expect(() => revalueInventoryMovements(valid.map((movement) => movement.id === "buy" ? { ...movement, quantity: 2 } : movement))).toThrow("لا يمكن تسجيل الصرف");
    expect(() => revalueInventoryMovements(valid.filter((movement) => movement.id !== "buy"))).toThrow("لا يمكن تسجيل الصرف");
    expect(revalueInventoryMovements(valid.filter((movement) => movement.id !== "use"))).toHaveLength(1);
  });

  it("cleans only clearly tagged legacy stock entries, never ordinary expenses or other projects", () => {
    expect(isLegacyInventoryLedgerEntry({ project: "sheep", type: "stock", category: "شراء مخزون: الأعلاف", note: "شراء مخزون · 10 · 2 ر.ع للوحدة" })).toBe(true);
    expect(isLegacyInventoryLedgerEntry({ project: "poultry", type: "expense", category: "الأعلاف", note: "صرف مخزون · 4 · سعر الوحدة 2 ر.ع" })).toBe(true);
    expect(isLegacyInventoryLedgerEntry({ project: "sheep", type: "expense", category: "الأعلاف", note: "صرف مخزون يدوي · 4" })).toBe(false);
    expect(isLegacyInventoryLedgerEntry({ project: "farm", type: "stock", category: "شراء مخزون: الأعلاف", note: "شراء مخزون · 10 · 2 ر.ع للوحدة" })).toBe(false);
    expect(isLegacyInventoryLedgerEntry({ project: "sheep", type: "expense", category: "الأعلاف", note: "صرف مخزون · 4 · سعر الوحدة 2 ر.ع [inventory:new-id]" })).toBe(false);
  });

  it("tracks separate remaining balances and weighted average prices per feed or medicine variety", () => {
    const moves = revalueInventoryMovements([
      { id: "f1", project: "sheep" as const, item: "الأعلاف", variety: "شعير", action: "purchase" as const, quantity: 10, unitPrice: 2, date: "2026-12-01" },
      { id: "f2", project: "sheep" as const, item: "الأعلاف", variety: "برسيم", action: "purchase" as const, quantity: 5, unitPrice: 4, date: "2026-12-01" },
      { id: "f3", project: "sheep" as const, item: "الأعلاف", variety: "شعير", action: "use" as const, quantity: 4, unitPrice: 0, date: "2026-12-02" },
      { id: "m1", project: "sheep" as const, item: "الأدوية والتحصينات", variety: "مضاد حيوي", action: "purchase" as const, quantity: 3, unitPrice: 5, date: "2026-12-02" },
    ]);
    expect(moves.find((move) => move.id === "f3")?.unitPrice).toBe(2);
    const varieties = inventoryVarietyBalances(moves, "sheep");
    expect(varieties.find((entry) => entry.variety === "شعير")).toMatchObject({ item: "الأعلاف", quantity: 6, value: 12, unitPrice: 2 });
    expect(varieties.find((entry) => entry.variety === "برسيم")).toMatchObject({ item: "الأعلاف", quantity: 5, value: 20, unitPrice: 4 });
    expect(varieties.find((entry) => entry.variety === "مضاد حيوي")).toMatchObject({ item: "الأدوية والتحصينات", quantity: 3, value: 15, unitPrice: 5 });
    expect(inventoryBalances(moves, "sheep").get("الأعلاف")).toEqual({ quantity: 11, value: 32 });

    expect(() => revalueInventoryMovements([
      ...moves,
      { id: "f4", project: "sheep" as const, item: "الأعلاف", variety: "برسيم", action: "use" as const, quantity: 6, unitPrice: 0, date: "2026-12-03" },
    ])).toThrow("برسيم");
  });

  it("requires a variety name for feed and medicine items without forcing one on equipment", () => {
    expect(requiresInventoryVariety("الأعلاف")).toBe(true);
    expect(requiresInventoryVariety("الأدوية والتحصينات")).toBe(true);
    expect(requiresInventoryVariety("الأدوية والتحصينات والمعقمات")).toBe(true);
    expect(requiresInventoryVariety("مطعم الأعلاف للماء والعلف")).toBe(false);
    expect(requiresInventoryVariety("نشارة الخشب")).toBe(false);
  });

  it("lists multiple sheep and poultry purchase lots in chronological order with per-head unit prices", () => {
    const entries = [
      { id: 2, ...sheep("stock", "شراء أغنام", 280, 7), date: "2026-12-14", note: `شراء أغنام · ${CAPITAL_USAGE_MARKER}` },
      { id: 1, ...sheep("stock", "شراء أغنام", 245, 7), date: "2026-12-04", note: "شراء أغنام" },
      { id: 3, ...sheep("expense", "الأعلاف", 20, 4), date: "2026-12-05" },
      { id: 4, project: "poultry" as const, type: "stock", category: "شراء طيور", amount: 50, quantity: 20, date: "2026-12-06" },
    ];
    const sheepLots = listLivestockPurchaseLots(entries, "sheep");
    expect(sheepLots).toHaveLength(2);
    expect(sheepLots[0]).toMatchObject({ lotNumber: 1, date: "2026-12-04", quantity: 7, amount: 245, unitPrice: 35, fromCapitalBalance: false });
    expect(sheepLots[1]).toMatchObject({ lotNumber: 2, date: "2026-12-14", quantity: 7, amount: 280, unitPrice: 40, fromCapitalBalance: true });
    const poultryLots = listLivestockPurchaseLots(entries, "poultry");
    expect(poultryLots).toHaveLength(1);
    expect(poultryLots[0]).toMatchObject({ lotNumber: 1, date: "2026-12-06", quantity: 20, amount: 50, unitPrice: 2.5 });
  });

  it("calculates exact per-lot capital cost and sale profit when selling from different purchase prices or across multiple lots", () => {
    const entries = [
      { id: 10, ...sheep("stock", "شراء أغنام", 364, 7), date: "2026-12-04" }, // 52 per head
      { id: 11, ...sheep("stock", "شراء أغنام", 385, 7), date: "2026-12-14" }, // 55 per head
      { id: 12, ...sheep("sale", "بيع أغنام", 75, 1), date: "2026-12-15", note: "بيع مدفوع [lot:10]" },
      { id: 13, ...sheep("sale", "بيع أغنام", 80, 1), date: "2026-12-16", note: "بيع مدفوع [lot:11]" },
    ];
    const analysis = analyzeLivestockLots(entries, "sheep");
    expect(analysis.saleAllocations[0]).toMatchObject({ capitalCost: 52, saleProfit: 23, saleRevenue: 75 });
    expect(analysis.saleAllocations[1]).toMatchObject({ capitalCost: 55, saleProfit: 25, saleRevenue: 80 });
    expect(analysis.lots[0].remainingQuantity).toBe(6);
    expect(analysis.lots[1].remainingQuantity).toBe(6);

    const summary = summarizeLivestock(entries, "sheep");
    expect(summary.capitalReturnedFromSales).toBe(107);
    expect(summary.saleProfitBeforeOperating).toBe(48);
    expect(summary.capitalReturnedFromSales! + summary.saleProfitBeforeOperating!).toBe(155);

    // Multi-head FIFO sale spanning remaining 6 from lot 1 (52) + 2 from lot 2 (55) = 422 capital
    const spanned = analyzeLivestockLots([
      ...entries,
      { id: 14, ...sheep("sale", "بيع أغنام", 600, 8), date: "2026-12-18", note: "بيع مدفوع" },
    ], "sheep");
    expect(spanned.saleAllocations[2]).toMatchObject({ capitalCost: 422, saleProfit: 178, saleRevenue: 600 });
    expect(spanned.saleAllocations[2].slices).toHaveLength(2);
    expect(spanned.lots[0].remainingQuantity).toBe(0);
    expect(spanned.lots[1].remainingQuantity).toBe(4);
    expect(stripInternalEntryMarkers("بيع مدفوع [lot:10]")).toBe("بيع مدفوع");
  });

});
