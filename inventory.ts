import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { revalueInventoryMovements, type InventoryTransaction } from "../client/src/lib/livestock-accounting";
import { ledgerEntries, userPreferences } from "../drizzle/schema";
import { createLedgerBackup } from "./backup";
import { getDb } from "./db";

type Project = "sheep" | "poultry";
type Action = "purchase" | "use";
export type StoredInventoryMovement = InventoryTransaction & { id: string; batchAfterId: number };

type InventoryChange =
  | { operation: "add"; project: Project; item: string; variety?: string; action: Action; quantity: number; unitPrice: number; date: string; batchAfterId: number }
  | { operation: "edit"; id: string; project: Project; item: string; variety?: string; action: Action; quantity: number; unitPrice: number; date: string; batchAfterId: number }
  | { operation: "delete"; id: string; project: Project };

type LedgerShape = {
  id: number;
  project: Project | "farm" | "home";
  type: string;
  category: string;
  amount: string | number;
  quantity: string | number;
  note: string | null;
  date: string;
};

const PREF_KEY = "ledger-ui";
const markerFor = (id: string) => `[inventory:${id}]`;
const money = (value: number) => (Math.round((value + Number.EPSILON) * 1000) / 1000).toFixed(3);
const quantityText = (value: number) => (Math.round((value + Number.EPSILON) * 1000) / 1000).toFixed(3);

export function requiresInventoryVariety(item: string): boolean {
  return item === "الأعلاف" || item === "الأدوية والتحصينات" || item === "الأدوية والتحصينات والمعقمات";
}

function parsePreferences(value: string | null | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseMovements(value: unknown): StoredInventoryMovement[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const movement = candidate as Record<string, unknown>;
    if (typeof movement.id !== "string" || (movement.project !== "sheep" && movement.project !== "poultry") ||
        typeof movement.item !== "string" || (movement.action !== "purchase" && movement.action !== "use") ||
        typeof movement.quantity !== "number" || !Number.isFinite(movement.quantity) || movement.quantity <= 0 ||
        typeof movement.unitPrice !== "number" || !Number.isFinite(movement.unitPrice) || movement.unitPrice < 0 ||
        typeof movement.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(movement.date) ||
        typeof movement.batchAfterId !== "number" || !Number.isInteger(movement.batchAfterId) || movement.batchAfterId < 0) return [];
    return [{
      id: movement.id,
      project: movement.project,
      item: movement.item,
      ...(typeof movement.variety === "string" && movement.variety.trim()
        ? { variety: movement.variety.trim().slice(0, 80) }
        : {}),
      action: movement.action,
      quantity: movement.quantity,
      unitPrice: movement.unitPrice,
      date: movement.date,
      batchAfterId: movement.batchAfterId,
      ...(typeof movement.ledgerEntryId === "number" && Number.isInteger(movement.ledgerEntryId) && movement.ledgerEntryId > 0
        ? { ledgerEntryId: movement.ledgerEntryId }
        : {}),
    } as StoredInventoryMovement];
  });
}

export function isLegacyInventoryLedgerEntry(entry: Pick<LedgerShape, "project" | "type" | "category" | "note">): boolean {
  if ((entry.project !== "sheep" && entry.project !== "poultry") || (entry.note ?? "").includes("[inventory:")) return false;
  // Match the exact note templates emitted by the legacy inventory form, not just a label/prefix.
  const number = "[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?";
  const note = entry.note ?? "";
  return (entry.type === "stock" && entry.category.startsWith("شراء مخزون:") &&
      new RegExp(`^شراء مخزون · ${number} · ${number} ر\\.ع للوحدة$`).test(note)) ||
    (entry.type === "expense" && new RegExp(`^صرف مخزون · ${number} · سعر الوحدة ${number} ر\\.ع$`).test(note));
}

async function writePreference(tx: any, ownerOpenId: string, value: Record<string, unknown>) {
  await tx.insert(userPreferences).values({ ownerOpenId, preferenceKey: PREF_KEY, value: JSON.stringify(value) })
    .onDuplicateKeyUpdate({ set: { value: JSON.stringify(value) } });
}

/** One-time, owner-scoped cleanup. A private full backup must succeed before any legacy rows are removed. */
export async function cleanupLegacyInventory(ownerOpenId: string) {
  const db = await getDb();
  if (!db) throw new Error("قاعدة البيانات غير متاحة؛ لم تُحذف أي سجلات.");
  const currentRows = await db.select().from(userPreferences)
    .where(and(eq(userPreferences.ownerOpenId, ownerOpenId), eq(userPreferences.preferenceKey, PREF_KEY))).limit(1);
  const currentPreferences = parsePreferences(currentRows[0]?.value);
  if (currentPreferences.inventoryVersion === 2) return { migrated: false, removedMovements: 0, removedEntries: 0, backupCreated: false };

  const ledger = await db.select().from(ledgerEntries).where(eq(ledgerEntries.ownerOpenId, ownerOpenId));
  const legacyEntries = ledger.filter((entry) => isLegacyInventoryLedgerEntry(entry as LedgerShape));
  const oldMovements = parseMovements(currentPreferences.livestockInventory).filter((movement) => movement.ledgerEntryId === undefined);
  let backupCreated = false;
  if (legacyEntries.length > 0 || oldMovements.length > 0) {
    // The backup is complete (all projects, customers, and preferences) and private to this owner.
    await createLedgerBackup(ownerOpenId, { allowAdditional: true });
    backupCreated = true;
  }

  return db.transaction(async (tx) => {
    const lockedRows = await tx.select().from(userPreferences)
      .where(and(eq(userPreferences.ownerOpenId, ownerOpenId), eq(userPreferences.preferenceKey, PREF_KEY)))
      .limit(1).for("update");
    const preferences = parsePreferences(lockedRows[0]?.value);
    if (preferences.inventoryVersion === 2) return { migrated: false, removedMovements: 0, removedEntries: 0, backupCreated };

    const movements = parseMovements(preferences.livestockInventory);
    const retainedMovements = movements.filter((movement) => movement.ledgerEntryId !== undefined);
    const rows = await tx.select().from(ledgerEntries).where(eq(ledgerEntries.ownerOpenId, ownerOpenId)).for("update");
    const deleteIds = rows.filter((entry) => isLegacyInventoryLedgerEntry(entry as LedgerShape)).map((entry) => entry.id);
    for (const id of deleteIds) {
      await tx.delete(ledgerEntries).where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.id, id)));
    }

    const nextPreferences = { ...preferences, inventoryVersion: 2, livestockInventory: retainedMovements };
    await writePreference(tx, ownerOpenId, nextPreferences);
    return { migrated: true, removedMovements: movements.length - retainedMovements.length, removedEntries: deleteIds.length, backupCreated };
  });
}

export function buildInventoryLedgerData(movement: StoredInventoryMovement) {
  const amount = money(movement.quantity * movement.unitPrice);
  const quantity = quantityText(movement.quantity);
  const marker = markerFor(movement.id);
  const variety = movement.variety?.trim() ?? "";
  const label = variety ? `${movement.item} — ${variety}` : movement.item;
  if (movement.action === "purchase") {
    return {
      project: movement.project,
      type: "expense" as const,
      category: label.slice(0, 160),
      amount,
      quantity,
      customer: null,
      note: `شراء مخزون${variety ? ` (${variety})` : ""} · ${quantity} · ${money(movement.unitPrice)} ر.ع للوحدة ${marker}`,
      date: movement.date,
    };
  }
  return {
    project: movement.project,
    type: "stock" as const,
    category: `صرف مخزون: ${label}`.slice(0, 160),
    amount: "0.000",
    quantity,
    customer: null,
    note: `صرف مخزون (كمية فقط)${variety ? ` (${variety})` : ""} · ${quantity} ${marker}`,
    date: movement.date,
  };
}

function ensureLinkedEntry(movement: StoredInventoryMovement, rows: LedgerShape[]) {
  if (!movement.ledgerEntryId) throw new Error("هذه حركة قديمة غير مرتبطة بسجلها المالي؛ حدّث الصفحة بعد اكتمال تجهيز المخزون.");
  const row = rows.find((entry) => entry.id === movement.ledgerEntryId && entry.project === movement.project && (entry.note ?? "").includes(markerFor(movement.id)));
  if (!row) throw new Error("تعذر التحقق من ارتباط الحركة المالية؛ لم يُعدّل أو يُحذف أي سجل.");
  return row;
}

/** Add, edit, and cancel are committed with their linked ledger entries in one database transaction. */
export async function applyInventoryChange(ownerOpenId: string, input: InventoryChange) {
  const db = await getDb();
  if (!db) throw new Error("قاعدة البيانات غير متاحة.");

  return db.transaction(async (tx) => {
    const preferenceRows = await tx.select().from(userPreferences)
      .where(and(eq(userPreferences.ownerOpenId, ownerOpenId), eq(userPreferences.preferenceKey, PREF_KEY)))
      .limit(1).for("update");
    const preferences = parsePreferences(preferenceRows[0]?.value);
    if (preferences.inventoryVersion !== 2) throw new Error("جارٍ تجهيز سجل المخزون القديم؛ أعد المحاولة بعد اكتمال النسخة الاحتياطية.");

    const allMovements = parseMovements(preferences.livestockInventory);
    const projectRows = await tx.select().from(ledgerEntries)
      .where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.project, input.project))).for("update");
    const rows = projectRows as LedgerShape[];
    let deletedMovement: StoredInventoryMovement | undefined;
    let nextProjectMovements: StoredInventoryMovement[];

    if (input.operation === "delete") {
      deletedMovement = allMovements.find((movement) => movement.project === input.project && movement.id === input.id);
      if (!deletedMovement) throw new Error("حركة المخزون غير موجودة.");
      ensureLinkedEntry(deletedMovement, rows);
      nextProjectMovements = allMovements.filter((movement) => movement.id !== input.id && movement.project === input.project);
    } else {
      if (!input.item.trim() || input.item.trim().length > 160 || !Number.isFinite(input.quantity) || input.quantity <= 0 ||
          !Number.isFinite(input.unitPrice) || input.unitPrice < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
        throw new Error("أدخل الصنف والكمية والسعر والتاريخ بصورة صحيحة.");
      }
      const cleanItem = input.item.trim();
      const cleanVariety = (input.variety ?? "").trim().slice(0, 80);
      const allowsLegacyBlankVariety = input.action === "use" && !cleanVariety &&
        allMovements.some((candidate) => candidate.project === input.project && candidate.item === cleanItem && !(candidate.variety ?? "").trim());
      if (requiresInventoryVariety(cleanItem) && !cleanVariety && !allowsLegacyBlankVariety) {
        throw new Error(cleanItem === "الأعلاف" ? "أدخل اسم نوع العلف." : "أدخل اسم الدواء أو التحصين.");
      }
      let movement: StoredInventoryMovement;
      if (input.operation === "edit") {
        const existing = allMovements.find((candidate) => candidate.project === input.project && candidate.id === input.id);
        if (!existing) throw new Error("حركة المخزون غير موجودة.");
        ensureLinkedEntry(existing, rows);
        const { variety: _previousVariety, ...rest } = existing;
        movement = {
          ...rest,
          item: cleanItem,
          ...(cleanVariety ? { variety: cleanVariety } : {}),
          action: input.action,
          quantity: input.quantity,
          unitPrice: input.unitPrice,
          date: input.date,
        };
        nextProjectMovements = allMovements.filter((candidate) => candidate.project === input.project && candidate.id !== input.id);
      } else {
        movement = {
          id: randomUUID(), project: input.project, item: cleanItem,
          ...(cleanVariety ? { variety: cleanVariety } : {}),
          action: input.action,
          quantity: input.quantity, unitPrice: input.unitPrice, date: input.date, batchAfterId: input.batchAfterId,
        };
        nextProjectMovements = allMovements.filter((candidate) => candidate.project === input.project);
      }
      nextProjectMovements.push(movement);
    }

    const recalculated = revalueInventoryMovements(nextProjectMovements);
    const newId = input.operation === "add" ? nextProjectMovements[nextProjectMovements.length - 1]?.id : undefined;
    const removedId = input.operation === "delete" ? deletedMovement?.id : undefined;
    const existingMovements = recalculated.filter((movement) => movement.id !== newId && movement.id !== removedId);

    // Revalue all surviving ledger rows for this project, so changing a prior purchase never
    // leaves a later consumption expense at the old average cost.
    for (const movement of existingMovements) {
      const row = ensureLinkedEntry(movement, rows);
      const data = buildInventoryLedgerData(movement);
      await tx.update(ledgerEntries).set(data)
        .where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.id, row.id), eq(ledgerEntries.project, input.project)));
    }

    if (input.operation === "delete" && deletedMovement) {
      const row = ensureLinkedEntry(deletedMovement, rows);
      await tx.delete(ledgerEntries).where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.id, row.id), eq(ledgerEntries.project, input.project)));
    }

    let createdMovement: StoredInventoryMovement | undefined;
    if (input.operation === "add") {
      const requestedId = nextProjectMovements[nextProjectMovements.length - 1]?.id;
      const priced = recalculated.find((movement) => movement.id === requestedId);
      if (!priced) throw new Error("تعذر إعداد حركة المخزون.");
      const data = buildInventoryLedgerData(priced);
      const result = await tx.insert(ledgerEntries).values({ ownerOpenId, ...data });
      createdMovement = { ...priced, ledgerEntryId: Number(result[0].insertId) };
    }

    const recalculatedById = new Map(recalculated.map((movement) => [movement.id, movement]));
    const updatedAll = allMovements.flatMap((movement) => {
      if (movement.project !== input.project) return [movement];
      const updated = recalculatedById.get(movement.id);
      return updated ? [updated] : [];
    });
    if (createdMovement) updatedAll.push(createdMovement);
    const finalMovements = input.operation === "add"
      ? updatedAll
      : updatedAll.map((movement) => movement);

    const nextPreferences = { ...preferences, inventoryVersion: 2, livestockInventory: finalMovements };
    await writePreference(tx, ownerOpenId, nextPreferences);
    return { ok: true as const, movement: createdMovement ?? null, removedId: input.operation === "delete" ? input.id : null };
  });
}
