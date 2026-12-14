import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { addLedgerEntry, listLedgerEntries, removeLedgerEntry, updateLedgerEntry, listProjectCustomers, addProjectCustomer, updateProjectCustomer, removeProjectCustomer, getUserPreference, setUserPreference, listBackupArchives, getBackupArchive, restoreLedgerBackup } from "./db";
import { z } from "zod";
import { createLedgerBackup } from "./backup";
import { poultryCreditBalances, sheepCreditBalances, sheepCountAfterBaseline } from "../client/src/lib/livestock-accounting";
import { applyInventoryChange, cleanupLegacyInventory } from "./inventory";

const inventoryMovementInput = z.object({
  project: z.enum(["sheep", "poultry"]),
  item: z.string().trim().min(1).max(160),
  variety: z.string().trim().max(80).optional(),
  action: z.enum(["purchase", "use"]),
  quantity: z.number().positive().max(999999999),
  unitPrice: z.number().min(0).max(999999999),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  batchAfterId: z.number().int().min(0),
});

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  customers: router({
    list: protectedProcedure.input(z.object({project:z.enum(["sheep","poultry"])})).query(({ctx,input}) => listProjectCustomers(ctx.user.openId,input.project)),
    add: protectedProcedure.input(z.object({project:z.enum(["sheep","poultry"]),name:z.string().trim().min(2).max(160),phone:z.string().trim().min(5).max(32)})).mutation(async ({ctx,input}) => ({id:await addProjectCustomer({ownerOpenId:ctx.user.openId,...input})})),
    update: protectedProcedure.input(z.object({id:z.number().int().positive(),name:z.string().trim().min(2).max(160),phone:z.string().trim().min(5).max(32)})).mutation(async ({ctx,input}) => { const {id,...data}=input; await updateProjectCustomer(ctx.user.openId,id,data); return {ok:true}; }),
    remove: protectedProcedure.input(z.object({id:z.number().int().positive()})).mutation(async ({ctx,input}) => { await removeProjectCustomer(ctx.user.openId,input.id); return {ok:true}; }),
  }),

  backups: router({
    createNow: protectedProcedure.mutation(async ({ctx}) => createLedgerBackup(ctx.user.openId)),
    createBatchClose: protectedProcedure.mutation(async ({ctx}) => createLedgerBackup(ctx.user.openId, { allowAdditional: true })),
    list: protectedProcedure.query(({ctx}) => listBackupArchives(ctx.user.openId)),
    download: protectedProcedure.input(z.object({id:z.number().int().positive()})).mutation(async ({ctx,input}) => { const archive=await getBackupArchive(ctx.user.openId,input.id); if(!archive) throw new Error("النسخة غير موجودة"); ctx.res.setHeader("Cache-Control","no-store"); const apiUrl=(process.env.MANUS_API_URL??"").replace(/\/$/,""); const apiKey=process.env.MANUS_API_KEY??""; if(!apiUrl||!apiKey) throw new Error("خدمة التنزيل غير متاحة"); const response=await fetch(`${apiUrl}/v1/storage/presign/get?path=${encodeURIComponent(archive.objectKey)}&expires=300`,{headers:{Authorization:`Bearer ${apiKey}`}}); const result=await response.json() as {url?:string;error?:string}; if(!response.ok||!result.url) throw new Error(result.error??"تعذر تجهيز التنزيل"); return {url:result.url,fileName:archive.fileName}; }),
    restore: protectedProcedure.input(z.object({id:z.number().int().positive()})).mutation(async ({ctx,input})=>{
      const archive=await getBackupArchive(ctx.user.openId,input.id); if(!archive) throw new Error("النسخة غير موجودة");
      const apiUrl=(process.env.MANUS_API_URL??"").replace(/\/$/,""); const apiKey=process.env.MANUS_API_KEY??""; if(!apiUrl||!apiKey) throw new Error("خدمة الاستعادة غير متاحة");
      const signed=await fetch(`${apiUrl}/v1/storage/presign/get?path=${encodeURIComponent(archive.objectKey)}&expires=300`,{headers:{Authorization:`Bearer ${apiKey}`}}); const signedData=await signed.json() as {url?:string;error?:string}; if(!signed.ok||!signedData.url) throw new Error(signedData.error??"تعذر فتح ملف النسخة");
      const file=await fetch(signedData.url); if(!file.ok) throw new Error("تعذر قراءة ملف النسخة"); const raw=await file.text(); if(raw.length>25_000_000) throw new Error("حجم النسخة أكبر من الحد المدعوم للاستعادة");
      let parsed:unknown; try{parsed=JSON.parse(raw)}catch{throw new Error("ملف النسخة غير صالح")};
      const entry=z.object({project:z.enum(["farm","home","sheep","poultry"]),type:z.enum(["income","expense","stock","sale","death","debt"]),category:z.string().min(1).max(160),amount:z.string().regex(/^\d+(?:\.\d{1,3})?$/),quantity:z.string().regex(/^\d+(?:\.\d{1,3})?$/),customer:z.string().max(180).nullable(),note:z.string().max(2000).nullable(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)});
      const backup=z.object({format:z.literal("mashro3i-backup-v1"),ownerOpenId:z.string().min(1).max(64),entries:z.array(entry).max(50000),customers:z.array(z.object({project:z.enum(["sheep","poultry"]),name:z.string().min(2).max(160),phone:z.string().min(5).max(32)})).max(10000),preferences:z.array(z.object({preferenceKey:z.string().min(1).max(80),value:z.string().max(20000)})).max(500)}).safeParse(parsed);
      if(!backup.success) throw new Error("محتوى النسخة لا يطابق صيغة دفتر المشاريع");
      if(backup.data.ownerOpenId!==ctx.user.openId) throw new Error("النسخة لا تخص هذا الحساب");
      await restoreLedgerBackup(ctx.user.openId,backup.data); return {ok:true,entries:backup.data.entries.length,customers:backup.data.customers.length};
    }),
  }),

  preferences: router({
    get: protectedProcedure.input(z.object({key:z.string().min(1).max(80)})).query(({ctx,input}) => getUserPreference(ctx.user.openId,input.key)),
    set: protectedProcedure.input(z.object({key:z.string().min(1).max(80),value:z.string().max(20000)})).mutation(async ({ctx,input}) => { await setUserPreference(ctx.user.openId,input.key,input.value); return {ok:true}; }),
  }),

  inventory: router({
    cleanupLegacy: protectedProcedure.mutation(({ctx}) => cleanupLegacyInventory(ctx.user.openId)),
    change: protectedProcedure.input(z.discriminatedUnion("operation", [
      inventoryMovementInput.extend({ operation: z.literal("add") }),
      inventoryMovementInput.extend({ operation: z.literal("edit"), id: z.string().min(1).max(64) }),
      z.object({ operation: z.literal("delete"), id: z.string().min(1).max(64), project: z.enum(["sheep", "poultry"]) }),
    ])).mutation(({ctx,input}) => applyInventoryChange(ctx.user.openId,input)),
  }),

  ledger: router({
    list: protectedProcedure.query(({ctx}) => listLedgerEntries(ctx.user.openId)),
    add: protectedProcedure.input(z.object({project:z.enum(["farm","home","sheep","poultry"]),type:z.enum(["income","expense","stock","sale","death","debt"]),category:z.string().min(1).max(160),amount:z.number().min(0).max(999999999),quantity:z.number().min(0).max(999999999).optional(),customer:z.string().max(180).optional(),note:z.string().max(2000).optional(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)})).mutation(async ({ctx,input}) => {
      if(input.project==="sheep"&&(input.type==="sale"||input.type==="debt"&&input.category==="بيع أغنام آجل"||input.type==="death")){
        const entries=await listLedgerEntries(ctx.user.openId);
        const prefsRaw=await getUserPreference(ctx.user.openId,"ledger-ui"); let pref:any={}; try{pref=JSON.parse(prefsRaw??"{}")}catch{}
        const current=typeof pref.sheepManualCount==="number"?sheepCountAfterBaseline(entries,pref.sheepManualCount,pref.sheepManualCountAfterId??0):entries.filter(e=>e.project==="sheep").reduce((n,e)=>n+(e.type==="stock"&&e.category.includes("شراء أغنام")?Number(e.quantity):e.type==="death"||e.category.includes("نفوق")||e.category.includes("بيع أغنام")?-Number(e.quantity):0),0);
        if(input.quantity===undefined||!Number.isInteger(input.quantity)||input.quantity<=0||input.quantity>current)throw new Error(`الكمية تتجاوز العدد المتاح (${current}).`);
      }
      if(input.project==="sheep"&&input.type==="debt"&&input.category==="تحصيل دين أغنام"){
        const match=input.note?.match(/^تسديد بيع الأغنام #(\d+)$/); if(!match)throw new Error("تعذر ربط التحصيل بعملية البيع.");
        const entries=await listLedgerEntries(ctx.user.openId); const credit=sheepCreditBalances(entries).find(item=>item.entry.id===Number(match[1]));
        if(!credit)throw new Error("الدين غير موجود أو تم سداده بالكامل."); if(input.amount>credit.remainingAmount+0.000001)throw new Error(`مبلغ التحصيل يتجاوز المتبقي (${credit.remainingAmount}).`);
      }
      if(input.project==="poultry"&&input.type==="debt"&&input.category==="تحصيل دين طيور"){
        const match=input.note?.match(/^تسديد بيع الطيور #(\d+)$/);
        if(!match) throw new Error("تعذر ربط التحصيل بعملية بيع الطيور.");
        const entries=await listLedgerEntries(ctx.user.openId);
        const credit=poultryCreditBalances(entries).find(item=>item.entry.id===Number(match[1]));
        if(!credit) throw new Error("الدين غير موجود أو تم سداده بالكامل.");
        if(input.amount>credit.remainingAmount+0.000001) throw new Error(`مبلغ التحصيل يتجاوز المتبقي (${credit.remainingAmount}).`);
      }
      return {id:await addLedgerEntry({ownerOpenId:ctx.user.openId,...input,quantity:String(input.quantity??0),amount:String(input.amount),customer:input.customer||null,note:input.note||null})};
    }),
    update: protectedProcedure.input(z.object({id:z.number().int().positive(),project:z.enum(["farm","home","sheep","poultry"]),type:z.enum(["income","expense","stock","sale","death","debt"]),category:z.string().min(1).max(160),amount:z.number().min(0).max(999999999),quantity:z.number().min(0).max(999999999).optional(),customer:z.string().max(180).optional(),note:z.string().max(2000).optional(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)})).mutation(async ({ctx,input}) => { const {id,...data}=input; await updateLedgerEntry(ctx.user.openId,id,{...data,quantity:String(data.quantity??0),amount:String(data.amount),customer:data.customer||null,note:data.note||null}); return {ok:true}; }),
    remove: protectedProcedure.input(z.object({id:z.number().int().positive()})).mutation(async ({ctx,input}) => { const entries=await listLedgerEntries(ctx.user.openId); const target=entries.find(e=>e.id===input.id); if((target?.note??"").includes("[inventory:"))throw new Error("تُعدل أو تُلغى حركات المخزون من بندها داخل المصاريف التشغيلية لضبط الرصيد تلقائيًا."); if(target?.project==="sheep"){const linked=entries.some(e=>e.project==="sheep"&&e.type==="debt"&&e.category==="تحصيل دين أغنام"&&e.note===`تسديد بيع الأغنام #${target.id}`);if(linked)throw new Error("احذف التحصيلات المرتبطة قبل حذف البيع.")} await removeLedgerEntry(ctx.user.openId,input.id); return {ok:true}; }),
  }),

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;
