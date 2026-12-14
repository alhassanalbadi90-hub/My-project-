import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from './_core/env';

// The managed database closes a connection after about 340 seconds without
// traffic, and TCP keep-alive does not prevent it. Keep this pool when changing
// the file: it closes idle connections first, so a request after a quiet period
// does not pick up a connection the server already dropped.
const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql = typeof query === "string" ? query : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  const pool = mysql.createPool({
    uri,
    connectionLimit: 10,
    // mysql2 closes idle connections only when maxIdle is below connectionLimit.
    maxIdle: 5,
    idleTimeout: IDLE_TIMEOUT_MS,
  });

  // Retry a read once on another connection when its connection was lost.
  // Writes are not retried: a lost connection cannot tell whether they applied.
  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (...args: unknown[]) => Promise<unknown>;
    const runWithRetry = async (...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (error) {
        if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
        return run(...args);
      }
    };
    Object.assign(pool, { [method]: runWithRetry });
  }

  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// TODO: add feature queries here as your schema grows.

import { and, desc } from "drizzle-orm";
export async function listLedgerEntries(ownerOpenId: string) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return db.select().from(ledgerEntries).where(eq(ledgerEntries.ownerOpenId, ownerOpenId)).orderBy(desc(ledgerEntries.date), desc(ledgerEntries.id));
}
export async function addLedgerEntry(data: typeof ledgerEntries.$inferInsert) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const result = await db.insert(ledgerEntries).values(data);
  return Number(result[0].insertId);
}
export async function removeLedgerEntry(ownerOpenId: string, id: number) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.delete(ledgerEntries).where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.id, id)));
}

export async function updateLedgerEntry(ownerOpenId: string, id: number, data: Pick<typeof ledgerEntries.$inferInsert, "project"|"type"|"category"|"amount"|"quantity"|"customer"|"note"|"date">) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.update(ledgerEntries).set(data).where(and(eq(ledgerEntries.ownerOpenId, ownerOpenId), eq(ledgerEntries.id, id)));
}


export async function listProjectCustomers(ownerOpenId: string, project: "sheep" | "poultry") {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return db.select().from(projectCustomers).where(and(eq(projectCustomers.ownerOpenId, ownerOpenId), eq(projectCustomers.project, project))).orderBy(desc(projectCustomers.createdAt));
}
export async function addProjectCustomer(data: typeof projectCustomers.$inferInsert) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const result = await db.insert(projectCustomers).values(data);
  return Number(result[0].insertId);
}
export async function updateProjectCustomer(ownerOpenId: string, id: number, data: Pick<typeof projectCustomers.$inferInsert, "name" | "phone">) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.update(projectCustomers).set(data).where(and(eq(projectCustomers.ownerOpenId, ownerOpenId), eq(projectCustomers.id, id)));
}
export async function removeProjectCustomer(ownerOpenId: string, id: number) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.delete(projectCustomers).where(and(eq(projectCustomers.ownerOpenId, ownerOpenId), eq(projectCustomers.id, id)));
}


export async function getUserPreference(ownerOpenId: string, preferenceKey: string) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows = await db.select({ value: userPreferences.value }).from(userPreferences).where(and(eq(userPreferences.ownerOpenId, ownerOpenId), eq(userPreferences.preferenceKey, preferenceKey))).limit(1);
  return rows[0]?.value ?? null;
}
export async function setUserPreference(ownerOpenId: string, preferenceKey: string, value: string) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.insert(userPreferences).values({ ownerOpenId, preferenceKey, value }).onDuplicateKeyUpdate({ set: { value } });
}


import { backupArchives, scheduledBackups, ledgerEntries, projectCustomers, userPreferences } from "../drizzle/schema";
export async function addBackupArchive(data: typeof backupArchives.$inferInsert) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const result = await db.insert(backupArchives).values(data); return Number(result[0].insertId);
}
export async function listBackupArchives(ownerOpenId: string) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return db.select({id:backupArchives.id,fileName:backupArchives.fileName,period:backupArchives.period,createdAt:backupArchives.createdAt}).from(backupArchives).where(eq(backupArchives.ownerOpenId,ownerOpenId)).orderBy(desc(backupArchives.createdAt)).limit(100);
}
export async function getBackupArchive(ownerOpenId: string,id:number) {
  const db = await getDb(); if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows=await db.select().from(backupArchives).where(and(eq(backupArchives.ownerOpenId,ownerOpenId),eq(backupArchives.id,id))).limit(1); return rows[0]??null;
}
export async function getBackupArchiveForPeriod(ownerOpenId:string,period:string) {
  const db=await getDb(); if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows=await db.select().from(backupArchives).where(and(eq(backupArchives.ownerOpenId,ownerOpenId),eq(backupArchives.period,period))).limit(1); return rows[0]??null;
}
export async function getBackupOwnerByTask(taskUid:string) {
  const db=await getDb(); if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows=await db.select().from(scheduledBackups).where(eq(scheduledBackups.taskUid,taskUid)).limit(1); return rows[0]?.ownerOpenId??null;
}
export async function addScheduledBackup(ownerOpenId:string,taskUid:string) {
  const db=await getDb(); if(!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.insert(scheduledBackups).values({ownerOpenId,taskUid}).onDuplicateKeyUpdate({set:{taskUid}});
}

export async function getLedgerBackupData(ownerOpenId:string) {
  const db=await getDb(); if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const [entries,customers,preferences]=await Promise.all([
    db.select().from(ledgerEntries).where(eq(ledgerEntries.ownerOpenId,ownerOpenId)).orderBy(ledgerEntries.id),
    db.select().from(projectCustomers).where(eq(projectCustomers.ownerOpenId,ownerOpenId)).orderBy(projectCustomers.id),
    db.select({preferenceKey:userPreferences.preferenceKey,value:userPreferences.value,updatedAt:userPreferences.updatedAt}).from(userPreferences).where(eq(userPreferences.ownerOpenId,ownerOpenId)).orderBy(userPreferences.preferenceKey),
  ]);
  return {format:"mashro3i-backup-v1",ownerOpenId,createdAt:new Date().toISOString(),entries,customers,preferences};
}

export type LedgerBackupRestoreData = {
  entries: Array<{project:"farm"|"home"|"sheep"|"poultry";type:"income"|"expense"|"stock"|"sale"|"death"|"debt";category:string;amount:string;quantity:string;customer:string|null;note:string|null;date:string}>;
  customers: Array<{project:"sheep"|"poultry";name:string;phone:string}>;
  preferences: Array<{preferenceKey:string;value:string}>;
};
export async function restoreLedgerBackup(ownerOpenId:string,data:LedgerBackupRestoreData) {
  const db=await getDb(); if(!db) throw new Error("قاعدة البيانات غير متاحة");
  await db.transaction(async(tx)=>{
    await tx.delete(ledgerEntries).where(eq(ledgerEntries.ownerOpenId,ownerOpenId));
    await tx.delete(projectCustomers).where(eq(projectCustomers.ownerOpenId,ownerOpenId));
    await tx.delete(userPreferences).where(eq(userPreferences.ownerOpenId,ownerOpenId));
    if(data.entries.length) await tx.insert(ledgerEntries).values(data.entries.map(row=>({...row,ownerOpenId})));
    if(data.customers.length) await tx.insert(projectCustomers).values(data.customers.map(row=>({...row,ownerOpenId})));
    if(data.preferences.length) await tx.insert(userPreferences).values(data.preferences.map(row=>({...row,ownerOpenId})));
  });
}
