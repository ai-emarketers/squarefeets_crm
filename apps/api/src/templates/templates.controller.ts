// /api/templates — the template master (WhatsApp / email messages).
import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { Act, AuthUser, CurrentUser } from '../auth/auth.decorators';
import { TemplatesService } from './templates.service';

@Controller('templates')
export class TemplatesController {
  constructor(private svc: TemplatesService) {}
  @Get() list() { return this.svc.list(); }
  @Post() @Act('masters') add(@CurrentUser() u: AuthUser, @Body() b: any) { return this.svc.save(u, b); }
  @Patch(':id') @Act('masters') edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.svc.save(u, b, id); }
  @Delete(':id') @Act('masters') del(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u, id); }
}
