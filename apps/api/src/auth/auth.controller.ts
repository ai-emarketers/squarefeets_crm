// Authentication endpoints: POST /api/auth/login · GET /api/auth/me · POST /api/auth/password
import { Body, Controller, Get, HttpException, Post, Req, UnauthorizedException } from '@nestjs/common';
import { IsEmail, IsString, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { AuthUser, CurrentUser, Public } from './auth.decorators';

// Request body of /login, validated automatically by the global ValidationPipe.
class LoginDto { @IsEmail() email: string; @IsString() password: string; }

// Request body of /password: validated before it reaches the service.
class ChangePasswordDto { @IsString() current: string; @IsString() @MinLength(8, { message: 'New password must be at least 8 characters.' }) next: string; }

// Wrong passwords in the last 15 minutes: 10 per email and address, 50 per email. Kept in memory, so a restart clears it.
const WINDOW = 15 * 60000;
const fails = new Map<string, { n: number; at: number }>();
const count = (k: string) => { const f = fails.get(k); return f && Date.now() - f.at < WINDOW ? f.n : 0; };
const fail = (k: string) => { if (fails.size > 5000) fails.clear(); const n = count(k); fails.set(k, { n: n + 1, at: n ? (fails.get(k) as any).at : Date.now() }); };

// Auth endpoints: login, current user, change password.
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  // Only public route besides /health — everything else requires a token.
  @Public() @Post('login') async login(@Body() b: LoginDto, @Req() req: any) {
    const email = String(b.email).toLowerCase().trim();
    const here = email + '|' + (String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || req.ip);
    if (count(here) >= 10 || count(email) >= 50) throw new HttpException('Too many wrong passwords. Please wait 15 minutes and try again.', 429);
    try { const r = await this.auth.login(b.email, b.password); fails.delete(here); fails.delete(email); return r; } catch (e) { if (e instanceof UnauthorizedException) { fail(here); fail(email); } throw e; }
  }
  // Who am I + what may I do (used by the web app on start-up).
  @Get('me') me(@CurrentUser() u: AuthUser) { return this.auth.profile(u.id); }
  // Change my own password.
  @Post('password') pw(@CurrentUser() u: AuthUser, @Body() b: ChangePasswordDto) { return this.auth.changePassword(u.id, b.current, b.next); }
}
