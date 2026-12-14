import { createHash, randomUUID } from "node:crypto";
import { addBackupArchive, getBackupArchiveForPeriod, getLedgerBackupData } from "./db";

export async function createLedgerBackup(ownerOpenId: string, options: { allowAdditional?: boolean } = {}) {
  const now = new Date();
  const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const existing = await getBackupArchiveForPeriod(ownerOpenId, period);
  if (existing && !options.allowAdditional) return { period, archiveId: existing.id, skipped: true };

  const apiUrl = (process.env.MANUS_API_URL ?? "").replace(/\/$/, "");
  const apiKey = process.env.MANUS_API_KEY ?? "";
  if (!apiUrl || !apiKey) throw new Error("خدمة التخزين غير متاحة");

  const ownerHash = createHash("sha256").update(ownerOpenId).digest("hex");
  const suffix = options.allowAdditional ? `-batch-close-${randomUUID()}` : "";
  const objectKey = `private/backups/${ownerHash}/${period}${suffix}.json`;
  const fileName = options.allowAdditional ? `mashro3i-backup-${period}-batch-close-${randomUUID().slice(0, 8)}.json` : `mashro3i-backup-${period}.json`;
  const content = JSON.stringify(await getLedgerBackupData(ownerOpenId));
  const signed = await fetch(`${apiUrl}/v1/storage/presign/put?path=${encodeURIComponent(objectKey)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const signedBody = await signed.json() as { url?: string; error?: string };
  if (!signed.ok || !signedBody.url) throw new Error(signedBody.error ?? "تعذر تجهيز مساحة النسخ الخاصة");

  const uploaded = await fetch(signedBody.url, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: content,
  });
  if (!uploaded.ok) throw new Error(`تعذر رفع النسخة (HTTP ${uploaded.status})`);
  const archiveId = await addBackupArchive({ ownerOpenId, objectKey, fileName, period });
  return { period, archiveId, skipped: false };
}
