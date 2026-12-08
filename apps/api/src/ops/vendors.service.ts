// VendorsService — vendors / contractors, the bills they raise (with uploaded scans) and what has been paid.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../auth/permissions.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.decorators';
import { removeFile } from '../files/files.util';
import { dateStr, money, need, oneOf, text, todayIST } from './ops.util';

const MODES = ['UPI', 'NEFT', 'Cheque', 'Cash', 'Card'] as const;
const round = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class VendorsService {
  constructor(private prisma: PrismaService, private perms: PermissionsService, private audit: AuditService) {}
  private get db(): any { return this.prisma; }

  /** Vendors and bills (with payments, balance and attachments). Task pickers need vendor names, so those are always given. */
  async state(user: AuthUser) {
    const vendors = await this.db.vendor.findMany({ orderBy: { name: 'asc' } });
    const level = await this.perms.level(user, 'vendors');
    if (level === 'none') return { vendors: vendors.map((v: any) => ({ id: v.id, name: v.name, trade: v.trade, active: v.active })), bills: [] };
    const [bills, payments, files] = await Promise.all([
      this.db.vendorBill.findMany({ orderBy: { createdAt: 'desc' } }),
      this.db.vendorPayment.findMany({ orderBy: { createdAt: 'asc' } }),
      this.db.fileRecord.findMany({ where: { scope: { startsWith: 'bill:' } }, orderBy: { createdAt: 'asc' } }),
    ]);
    const see = await this.perms.canSeeNumbers(user);
    return {
      vendors: vendors.map((v: any) => ({
        ...v,
        ...(see ? {} : { phone: v.phone ? '••••••' + v.phone.slice(-3) : '', phone2: v.phone2 ? '••••••' + v.phone2.slice(-3) : '', email: v.email ? '•••' : '' }),
        // bank details only for people who may record payments
        ...(level === 'write' ? {} : { account: v.account ? '••••' + v.account.slice(-4) : '', ifsc: '', upi: v.upi ? '•••' : '' }),
      })),
      bills: bills.map((b: any) => {
        const pays = payments.filter((p: any) => p.billId === b.id);
        const paid = round(pays.reduce((a: number, p: any) => a + p.amount, 0));
        return {
          ...b, payments: pays, paid, balance: Math.max(0, round(b.amount - paid)),
          status: paid >= b.amount ? 'Paid' : b.dueDate && b.dueDate < todayIST() ? 'Overdue' : paid > 0 ? 'Part paid' : 'Unpaid',
          files: files.filter((f: any) => f.scope === 'bill:' + b.id).map((f: any) => ({ id: f.id, name: f.name, cat: f.cat, type: f.mime })),
        };
      }),
    };
  }

  private vendorFields(b: any, existing?: any) {
    const d: any = {};
    const has = (k: string) => b && b[k] !== undefined;
    if (has('name')) { d.name = text(b.name, 120); if (!d.name) throw new BadRequestException('Enter the vendor’s name.'); }
    if (has('kind')) d.kind = oneOf(b.kind, ['Vendor', 'Contractor'] as const, 'Vendor');
    for (const [k, max] of [['trade', 80], ['gstin', 20], ['address', 300], ['notes', 1000], ['payee', 120], ['bankName', 80]] as const) if (has(k)) d[k] = text(b[k], max);
    // a masked value sent back by a user who cannot see numbers must not replace the real one
    for (const k of ['phone', 'phone2', 'email'] as const) if (has(k) && !(existing && String(b[k]).includes('•'))) d[k] = text(b[k], 120);
    if (has('account')) { d.account = text(b.account, 30).replace(/[\s-]/g, ''); if (d.account && !/^\d{6,20}$/.test(d.account)) throw new BadRequestException('Account number should be 6 to 20 digits.'); }
    if (has('ifsc')) { d.ifsc = text(b.ifsc, 20).replace(/\s/g, '').toUpperCase(); if (d.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(d.ifsc)) throw new BadRequestException('IFSC looks wrong. It is 11 characters, like HDFC0001234.'); }
    if (has('upi')) { d.upi = text(b.upi, 80); if (d.upi && !/^[\w.-]+@[\w.-]+$/.test(d.upi)) throw new BadRequestException('UPI ID looks wrong. It is like name@bank.'); }
    if (has('active')) d.active = !!b.active;
    return d;
  }

  async saveVendor(user: AuthUser, b: any, id?: string) {
    await need(this.perms, user, 'vendors', 'write');
    if (!id) return this.db.vendor.create({ data: this.vendorFields({ ...b, name: b?.name ?? '' }) });
    const v = await this.db.vendor.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Vendor not found.');
    return this.db.vendor.update({ where: { id }, data: this.vendorFields(b, v) });
  }

  async removeVendor(user: AuthUser, id: string) {
    await need(this.perms, user, 'vendors', 'write');
    const [bills, tasks] = await Promise.all([this.db.vendorBill.count({ where: { vendorId: id } }), this.db.task.count({ where: { vendorId: id } })]);
    if (bills || tasks) throw new BadRequestException(`This vendor has ${bills} bill(s) and ${tasks} task(s). Mark them inactive instead.`);
    await this.db.vendor.delete({ where: { id } });
    return { ok: true };
  }

  async createBill(user: AuthUser, b: any) {
    await need(this.perms, user, 'vendors', 'write');
    const vendorId = text(b?.vendorId, 40);
    const vendor = vendorId ? await this.db.vendor.findUnique({ where: { id: vendorId } }) : null;
    if (!vendor) throw new BadRequestException('Choose the vendor.');
    const amount = money(b.amount, 'Bill amount');
    if (!amount) throw new BadRequestException('Enter the bill amount.');
    const task = b.taskId ? await this.db.task.findUnique({ where: { id: text(b.taskId, 40) } }) : null;
    const bill = await this.db.vendorBill.create({
      data: {
        vendorId, amount, taskId: task?.id || '', propertyId: text(b.propertyId, 40) || task?.propertyId || '', number: text(b.number, 60),
        billDate: dateStr(b.billDate, 'Bill date') || todayIST(), dueDate: dateStr(b.dueDate, 'Due date'), notes: text(b.notes, 1000), createdBy: user.name,
      },
    });
    await this.audit.log(user.name, 'vendor.bill.add', vendor.name, { bill: bill.id, amount });
    return bill;
  }

  async removeBill(user: AuthUser, id: string) {
    await need(this.perms, user, 'vendors', 'write');
    const bill = await this.db.vendorBill.findUnique({ where: { id } });
    if (!bill) throw new NotFoundException('Bill not found.');
    if (await this.db.vendorPayment.count({ where: { billId: id } })) throw new BadRequestException('Remove the payments on this bill first.');
    for (const f of await this.db.fileRecord.findMany({ where: { scope: 'bill:' + id } })) {
      await this.db.fileRecord.delete({ where: { id: f.id } });
      await removeFile(f.path);
    }
    await this.db.vendorBill.delete({ where: { id } });
    await this.audit.log(user.name, 'vendor.bill.delete', id, { amount: bill.amount });
    return { ok: true };
  }

  async pay(user: AuthUser, billId: string, b: any) {
    await need(this.perms, user, 'vendors', 'write');
    const bill = await this.db.vendorBill.findUnique({ where: { id: billId } });
    if (!bill) throw new NotFoundException('Bill not found.');
    const amount = money(b?.amount);
    if (!amount) throw new BadRequestException('Enter the amount paid.');
    const paid = (await this.db.vendorPayment.findMany({ where: { billId } })).reduce((a: number, p: any) => a + p.amount, 0);
    if (amount > bill.amount - paid + 0.005) throw new BadRequestException(`Only ₹${Math.max(0, round(bill.amount - paid)).toLocaleString('en-IN')} is pending on this bill.`);
    const p = await this.db.vendorPayment.create({
      data: { billId, amount, date: dateStr(b.date, 'Payment date') || todayIST(), mode: oneOf(b.mode, MODES, 'UPI'), reference: text(b.reference, 80), note: text(b.note, 500), by: user.name },
    });
    await this.audit.log(user.name, 'vendor.payment.add', billId, { amount });
    return p;
  }

  async removePayment(user: AuthUser, id: string) {
    await need(this.perms, user, 'vendors', 'write');
    const p = await this.db.vendorPayment.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Payment not found.');
    await this.db.vendorPayment.delete({ where: { id } });
    await this.audit.log(user.name, 'vendor.payment.delete', p.billId, { amount: p.amount });
    return { ok: true };
  }
}
