import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { checkPassword } from "@/lib/passwords";
import { OWNER_ID, SESSION_COOKIE, SESSION_MAX_AGE, makeSession, safeEqual, safeNext } from "@/lib/session";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const u = String(form.get("username") ?? "").trim();
  const p = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? "/"));
  const owner = process.env.ADMIN_USER ?? "";
  const ownerPass = process.env.ADMIN_PASSWORD ?? "";

  let token: string | null = null;
  if (owner && ownerPass && safeEqual(u, owner) && safeEqual(p, ownerPass)) {
    token = await makeSession(OWNER_ID, 0);
  } else if (u && p) {
    const user = await prisma.user.findUnique({ where: { username: u.toLowerCase() } });
    if (user?.active && (await checkPassword(p, user.passwordHash))) {
      token = await makeSession(user.id, user.sessionVersion);
      await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    }
  }
  if (!token) {
    const url = new URL("/login", req.url);
    url.searchParams.set("error", "1");
    url.searchParams.set("next", next);
    return NextResponse.redirect(url, 303);
  }
  const res = NextResponse.redirect(new URL(next, req.url), 303);
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE,
  });
  return res;
}
