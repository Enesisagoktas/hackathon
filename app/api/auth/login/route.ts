import { NextResponse } from "next/server";

import { setSessionCookie } from "@/lib/auth/session";
import { checkRateLimit, getClientIp, resetRateLimit } from "@/lib/auth/rate-limit";
import { AuthError, authenticateUser, isValidEmailAddress, sanitizeEmail } from "@/lib/auth/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;
/** Bir IP'den 15 dakikada en fazla bu kadar giriş denemesi. */
const MAX_ATTEMPTS_PER_IP = 30;
/** Tek bir hesaba 15 dakikada en fazla bu kadar giriş denemesi. */
const MAX_ATTEMPTS_PER_EMAIL = 10;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
    const email = sanitizeEmail(body?.email ?? "");
    const password = body?.password ?? "";

    if (!isValidEmailAddress(email) || !password) {
      return NextResponse.json({ message: "E-posta ve şifre gerekli." }, { status: 400 });
    }

    const ipLimit = checkRateLimit(`login:ip:${getClientIp(request)}`, MAX_ATTEMPTS_PER_IP, WINDOW_MS);
    const emailKey = `login:email:${email}`;
    const emailLimit = checkRateLimit(emailKey, MAX_ATTEMPTS_PER_EMAIL, WINDOW_MS);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      return tooManyAttempts(Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds));
    }

    const user = await authenticateUser(email, password);
    resetRateLimit(emailKey);
    setSessionCookie(user.id);

    return NextResponse.json({ user: { id: user.id, fullName: user.fullName, email: user.email } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }

    console.error("Login failed", error);
    return NextResponse.json({ message: "Giriş sırasında hata oluştu." }, { status: 500 });
  }
}

function tooManyAttempts(retryAfterSeconds: number) {
  return NextResponse.json(
    { message: "Çok fazla giriş denemesi yapıldı. Lütfen birkaç dakika sonra tekrar deneyin." },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}
