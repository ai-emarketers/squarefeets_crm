// /api/ops — tasks, vendors & bills, rent renewals, property interest, notifications and Google Tasks.
// Permission checks live in the services (one controller spans several modules).
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../auth/auth.decorators';
import { TasksService } from './tasks.service';
import { VendorsService } from './vendors.service';
import { RenewalsService } from './renewals.service';
import { InterestService } from './interest.service';
import { NotifyService } from './notify.service';
import { GoogleTasksService } from './google.service';
import { RemindersService } from './reminders.service';

@Controller('ops')
export class OpsController {
  constructor(
    private tasks: TasksService, private vendors: VendorsService, private renewals: RenewalsService, private interest: InterestService,
    private notify: NotifyService, private google: GoogleTasksService, private reminders: RemindersService,
  ) {}

  /** Everything the new screens need, filtered by the user's permissions. */
  @Get('state')
  async state(@CurrentUser() u: AuthUser) {
    await this.reminders.maybeSweep();
    const [tasks, vendors, leases, interest, notifications, google] = await Promise.all([
      this.tasks.list(u), this.vendors.state(u), this.renewals.list(u), this.interest.state(u), this.notify.list(u.name), this.google.status(u),
    ]);
    return { tasks, ...vendors, leases, ...interest, notifications, google };
  }

  @Get('notifications')
  async notifications(@CurrentUser() u: AuthUser) { await this.reminders.maybeSweep(); return this.notify.list(u.name); }
  @Post('notifications/read') read(@CurrentUser() u: AuthUser, @Body() b: { ids?: string[] }) { return this.notify.markRead(u.name, b?.ids); }

  @Post('tasks') addTask(@CurrentUser() u: AuthUser, @Body() b: any) { return this.tasks.create(u, b); }
  @Patch('tasks/:id') editTask(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.tasks.update(u, id, b); }
  @Post('tasks/:id/comment') comment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: { text?: string }) { return this.tasks.comment(u, id, b?.text); }
  @Delete('tasks/:id') delTask(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.tasks.remove(u, id); }

  @Post('vendors') addVendor(@CurrentUser() u: AuthUser, @Body() b: any) { return this.vendors.saveVendor(u, b); }
  @Patch('vendors/:id') editVendor(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.vendors.saveVendor(u, b, id); }
  @Delete('vendors/:id') delVendor(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.vendors.removeVendor(u, id); }
  @Post('bills') addBill(@CurrentUser() u: AuthUser, @Body() b: any) { return this.vendors.createBill(u, b); }
  @Delete('bills/:id') delBill(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.vendors.removeBill(u, id); }
  @Post('bills/:id/payments') pay(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.vendors.pay(u, id, b); }
  @Delete('payments/:id') delPay(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.vendors.removePayment(u, id); }

  @Post('agreements') addAgreement(@CurrentUser() u: AuthUser, @Body() b: any) { return this.renewals.save(u, b); }
  @Patch('agreements/:id') editAgreement(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.renewals.save(u, b, id); }
  @Delete('agreements/:id') delAgreement(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.renewals.remove(u, id); }

  @Post('interests') addInterest(@CurrentUser() u: AuthUser, @Body() b: any) { return this.interest.save(u, b); }
  @Patch('interests/:id') editInterest(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.interest.save(u, b, id); }
  @Delete('interests/:id') delInterest(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.interest.remove(u, id); }

  @Get('google/connect') googleConnect(@CurrentUser() u: AuthUser) { return this.google.authUrl(u); }
  @Post('google/sync') googleSync(@CurrentUser() u: AuthUser) { return this.google.syncUser(u.id); }
  @Delete('google') googleDisconnect(@CurrentUser() u: AuthUser) { return this.google.disconnect(u); }

  /** Google sends the browser here after consent. Public: the signed `state` says which member asked. */
  @Public() @Get('google/callback')
  async callback(@Query('code') code: string, @Query('state') state: string, @Res() res: Response) {
    let result = 'connected';
    try { await this.google.connect(code, state); } catch (e: any) { console.error('[google] connect failed:', e?.message); result = 'failed'; }
    res.redirect('/tasks?google=' + result);
  }
}
