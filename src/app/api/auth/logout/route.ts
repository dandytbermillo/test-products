import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  destroySessionByRawToken,
  readRawTokenFromCookies,
} from "@/lib/auth/sessions";

export const dynamic = "force-dynamic";

export async function POST() {
  const rawToken = await readRawTokenFromCookies();
  if (rawToken) {
    await destroySessionByRawToken(rawToken);
  }
  await clearSessionCookie();
  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
