// SPDX-License-Identifier: GPL-3.0-or-later
// API riêng của trang trại: vật tư & sản phẩm, kho theo lô, khu / chuồng / ruộng, giống & định mức, lứa (nhật ký, thu
// hoạch, quyết toán), lịch công việc, chi phí chung, công nợ nhà cung cấp, đơn bán & xuất bán, truy xuất, báo cáo.
// Quyền kiểm ở tầng nghiệp vụ (app/farm/*).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AreaInput,
  BatchEditInput,
  BatchQuery,
  BreedInput,
  CancelBatchInput,
  CloseBatchInput,
  CreateBatchInput,
  DeliverInput,
  HarvestInput,
  ItemInput,
  LogInput,
  LotAdjustInput,
  LotQuery,
  MoveQuery,
  OverheadCancelInput,
  OverheadInput,
  RangeQuery,
  ReceiptInput,
  SoCancelInput,
  SoEditInput,
  SoInput,
  SoPaymentInput,
  SoQuery,
  SupplierPaymentInput,
  TaskDoneInput,
  TaskInput,
  TaskQuery,
  VoidLogInput,
} from '@farm/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { unauthorized } from '../core/errors.ts';
import * as stock from '../app/farm/stock.ts';
import * as catalog from '../app/farm/catalog.ts';
import * as batches from '../app/farm/batches.ts';
import * as tasks from '../app/farm/tasks.ts';
import * as costs from '../app/farm/costs.ts';
import * as sales from '../app/farm/sales.ts';
import * as tracing from '../app/farm/trace.ts';
import * as freports from '../app/farm/reports.ts';
import * as demo from '../app/demo.ts';
import { reqLang } from './app.ts';

const actorOf = (req: FastifyRequest): Actor => {
  if (!req.actor) throw unauthorized();
  return req.actor;
};
const Id = z.object({ id: z.string().min(1).max(64) });
const xlsx = (reply: FastifyReply, name: string, buf: Buffer) =>
  reply
    .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
    .send(buf);

export async function registerFarmRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const P = '/api/v1';
  const id = (req: FastifyRequest) => Id.parse(req.params).id;

  // ---------- vật tư & sản phẩm
  app.get(`${P}/items`, async (req) => stock.listItems(ctx, actorOf(req), z.object({ kind: z.enum(['material', 'product']).optional(), q: z.string().max(60).optional() }).parse(req.query)));
  app.post(`${P}/items`, async (req) => stock.saveItem(ctx, actorOf(req), null, ItemInput.parse(req.body)));
  app.put(`${P}/items/:id`, async (req) => stock.saveItem(ctx, actorOf(req), id(req), ItemInput.parse(req.body)));

  // ---------- kho theo lô
  app.get(`${P}/lots`, async (req) => stock.listLots(ctx, actorOf(req), LotQuery.parse(req.query)));
  app.post(`${P}/lots`, async (req) => stock.receipt(ctx, actorOf(req), ReceiptInput.parse(req.body)));
  app.post(`${P}/lots/:id/adjust`, async (req) => stock.adjustLot(ctx, actorOf(req), id(req), LotAdjustInput.parse(req.body)));
  app.get(`${P}/moves`, async (req) => stock.listMoves(ctx, actorOf(req), MoveQuery.parse(req.query)));

  // ---------- khu, giống & định mức
  app.get(`${P}/areas`, async (req) => catalog.listAreas(ctx, actorOf(req)));
  app.post(`${P}/areas`, async (req) => catalog.saveArea(ctx, actorOf(req), null, AreaInput.parse(req.body)));
  app.put(`${P}/areas/:id`, async (req) => catalog.saveArea(ctx, actorOf(req), id(req), AreaInput.parse(req.body)));
  app.get(`${P}/breeds`, async (req) => catalog.listBreeds(ctx, actorOf(req)));
  app.get(`${P}/breeds/:id`, async (req) => catalog.getBreed(ctx, actorOf(req), id(req)));
  app.post(`${P}/breeds`, async (req) => catalog.saveBreed(ctx, actorOf(req), null, BreedInput.parse(req.body)));
  app.put(`${P}/breeds/:id`, async (req) => catalog.saveBreed(ctx, actorOf(req), id(req), BreedInput.parse(req.body)));

  // ---------- lứa
  app.get(`${P}/batches`, async (req) => batches.listBatches(ctx, actorOf(req), BatchQuery.parse(req.query)));
  app.post(`${P}/batches`, async (req) => batches.createBatch(ctx, actorOf(req), CreateBatchInput.parse(req.body)));
  app.get(`${P}/batches/:id`, async (req) => batches.getBatch(ctx, actorOf(req), id(req)));
  app.put(`${P}/batches/:id`, async (req) => batches.editBatch(ctx, actorOf(req), id(req), BatchEditInput.parse(req.body)));
  app.post(`${P}/batches/:id/logs`, async (req) => batches.addLog(ctx, actorOf(req), id(req), LogInput.parse(req.body)));
  app.post(`${P}/logs/:id/void`, async (req) => batches.voidLog(ctx, actorOf(req), id(req), VoidLogInput.parse(req.body).reason));
  app.post(`${P}/batches/:id/harvests`, async (req) => batches.harvest(ctx, actorOf(req), id(req), HarvestInput.parse(req.body)));
  app.post(`${P}/batches/:id/close`, async (req) => batches.closeBatch(ctx, actorOf(req), id(req), CloseBatchInput.parse(req.body)));
  app.post(`${P}/batches/:id/cancel`, async (req) => batches.cancelBatch(ctx, actorOf(req), id(req), CancelBatchInput.parse(req.body).reason));

  // ---------- lịch công việc
  app.get(`${P}/tasks`, async (req) => tasks.listTasks(ctx, actorOf(req), TaskQuery.parse(req.query)));
  app.post(`${P}/tasks`, async (req) => tasks.createTask(ctx, actorOf(req), TaskInput.parse(req.body)));
  app.post(`${P}/tasks/:id/finish`, async (req) => tasks.finishTask(ctx, actorOf(req), id(req), TaskDoneInput.parse(req.body)));

  // ---------- chi phí chung, công nợ nhà cung cấp
  app.get(`${P}/overheads`, async (req) => costs.listOverheads(ctx, actorOf(req)));
  app.post(`${P}/overheads`, async (req) => costs.createOverhead(ctx, actorOf(req), OverheadInput.parse(req.body)));
  app.post(`${P}/overheads/:id/allocate`, async (req) => costs.allocateOverhead(ctx, actorOf(req), id(req)));
  app.post(`${P}/overheads/:id/cancel`, async (req) => costs.cancelOverhead(ctx, actorOf(req), id(req), OverheadCancelInput.parse(req.body).reason));
  app.get(`${P}/suppliers`, async (req) => costs.supplierDebts(ctx, actorOf(req)));
  app.get(`${P}/supplier-payments`, async (req) => costs.listSupplierPayments(ctx, actorOf(req)));
  app.post(`${P}/supplier-payments`, async (req) => costs.paySupplier(ctx, actorOf(req), SupplierPaymentInput.parse(req.body)));

  // ---------- đơn bán & xuất bán
  app.get(`${P}/sales-orders`, async (req) => sales.listSos(ctx, actorOf(req), SoQuery.parse(req.query)));
  app.post(`${P}/sales-orders`, async (req) => sales.createSo(ctx, actorOf(req), SoInput.parse(req.body)));
  app.get(`${P}/sales-orders/:id`, async (req) => sales.getSo(ctx, actorOf(req), id(req)));
  app.put(`${P}/sales-orders/:id`, async (req) => sales.editSo(ctx, actorOf(req), id(req), SoEditInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/confirm`, async (req) => sales.confirmSo(ctx, actorOf(req), id(req)));
  app.post(`${P}/sales-orders/:id/payments`, async (req) => sales.paySo(ctx, actorOf(req), id(req), SoPaymentInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/deliver`, async (req) => sales.deliverSo(ctx, actorOf(req), id(req), DeliverInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/cancel`, async (req) => sales.cancelSo(ctx, actorOf(req), id(req), SoCancelInput.parse(req.body)));
  app.get(`${P}/deliveries/:id`, async (req) => sales.getDelivery(ctx, actorOf(req), id(req)));

  // ---------- truy xuất lứa
  app.get(`${P}/trace`, async (req) => tracing.trace(ctx, actorOf(req), z.object({ code: z.string().max(80) }).parse(req.query).code));

  // ---------- báo cáo
  app.get(`${P}/dashboard`, async (req) => freports.farmToday(ctx, actorOf(req)));
  app.get(`${P}/reports`, async (req) => {
    const r = RangeQuery.parse(req.query);
    return freports.farmReport(ctx, actorOf(req), r.from, r.to);
  });
  app.get(`${P}/reports/export`, async (req, reply) => {
    const r = RangeQuery.parse(req.query);
    return xlsx(reply, `bao-cao-trang-trai_${r.from}_${r.to}.xlsx`, await freports.farmReportXlsx(ctx, actorOf(req), r.from, r.to, reqLang(req)));
  });

  app.post(`${P}/demo/seed`, async (req) => demo.seedDemo(ctx, actorOf(req)));
}
