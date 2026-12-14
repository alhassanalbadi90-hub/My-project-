import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, decimal, index, uniqueIndex } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// TODO: Add your tables here
export const ledgerEntries = mysqlTable("ledger_entries", {
  id: int("id").autoincrement().primaryKey(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }).notNull(),
  project: mysqlEnum("project", ["farm", "home", "sheep", "poultry"]).notNull(),
  type: mysqlEnum("type", ["income", "expense", "stock", "sale", "death", "debt"]).notNull(),
  category: varchar("category", { length: 160 }).notNull(),
  amount: decimal("amount", { precision: 12, scale: 3 }).default("0").notNull(),
  quantity: decimal("quantity", { precision: 12, scale: 3 }).default("0").notNull(),
  customer: varchar("customer", { length: 180 }),
  note: text("note"),
  date: varchar("date", { length: 10 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({ ownerIdx: index("ledger_entries_owner_idx").on(table.ownerOpenId) }));
export type LedgerEntry = typeof ledgerEntries.$inferSelect;


export const projectCustomers = mysqlTable("project_customers", {
  id: int("id").autoincrement().primaryKey(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }).notNull(),
  project: mysqlEnum("project", ["sheep", "poultry"]).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  phone: varchar("phone", { length: 32 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({ ownerProjectIdx: index("project_customers_owner_project_idx").on(table.ownerOpenId, table.project) }));
export type ProjectCustomer = typeof projectCustomers.$inferSelect;


export const userPreferences = mysqlTable("user_preferences", {
  id: int("id").autoincrement().primaryKey(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }).notNull(),
  preferenceKey: varchar("preferenceKey", { length: 80 }).notNull(),
  value: text("value").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({ ownerPreferenceIdx: uniqueIndex("user_preferences_owner_key_idx").on(table.ownerOpenId, table.preferenceKey) }));
export type UserPreference = typeof userPreferences.$inferSelect;


export const backupArchives = mysqlTable("backup_archives", {
  id: int("id").autoincrement().primaryKey(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }).notNull(),
  objectKey: varchar("objectKey", { length: 512 }).notNull(),
  fileName: varchar("fileName", { length: 160 }).notNull(),
  period: varchar("period", { length: 7 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({ ownerPeriodIdx: index("backup_archives_owner_period_idx").on(table.ownerOpenId, table.period), ownerCreatedIdx: index("backup_archives_owner_created_idx").on(table.ownerOpenId, table.createdAt) }));
export type BackupArchive = typeof backupArchives.$inferSelect;

export const scheduledBackups = mysqlTable("scheduled_backups", {
  id: int("id").autoincrement().primaryKey(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }).notNull(),
  taskUid: varchar("taskUid", { length: 128 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({ ownerIdx: uniqueIndex("scheduled_backups_owner_idx").on(table.ownerOpenId), taskIdx: uniqueIndex("scheduled_backups_task_idx").on(table.taskUid) }));
export type ScheduledBackup = typeof scheduledBackups.$inferSelect;
