// Operations module: tasks & maintenance, vendor bills, rent renewals, property interest, notifications, Google Tasks.
import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { OpsController } from './ops.controller';
import { TasksService } from './tasks.service';
import { VendorsService } from './vendors.service';
import { RenewalsService } from './renewals.service';
import { InterestService } from './interest.service';
import { NotifyService } from './notify.service';
import { GoogleTasksService } from './google.service';
import { RemindersService } from './reminders.service';

@Module({
  imports: [MailModule],
  controllers: [OpsController],
  providers: [TasksService, VendorsService, RenewalsService, InterestService, NotifyService, GoogleTasksService, RemindersService],
})
export class OpsModule {}
