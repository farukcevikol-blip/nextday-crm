"use server";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import { requireAdmin } from "./currentUser";
import type { FormProblem } from "./formProblem";
import { JOIN_LINK_DAYS, joinLinkOpen } from "./joinLink";
import { MIN_PASSWORD, hashPassword } from "./passwords";
import { SESSION_COOKIE, SESSION_MAX_AGE, makeSession } from "./session";

const back = (msg: string, ok = true): never => redirect(`/settings/users?${ok ? "ok" : "error"}=${encodeURIComponent(msg)}`);
const role = (v: FormDataEntryValue | null) => (v === "ADMIN" || v === "STAFF" ? v : "AGENT");

type NewPerson = { name: string; username: string; password: string };

async function readNewPerson(form: FormData): Promise<NewPerson | FormProblem> {
  const name = String(form.get("name") ?? "").trim();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!name || !username) return { error: "Name and username are needed", field: name ? "username" : "name" };
  if (!/^[a-z0-9._@-]{3,40}$/.test(username)) return { error: "Username: 3–40 letters, numbers, . _ - @ (no spaces)", field: "username" };
  if (username === (process.env.ADMIN_USER ?? "").toLowerCase()) return { error: "That username is taken", field: "username" };
  if (password.length < MIN_PASSWORD) return { error: `Password must be at least ${MIN_PASSWORD} characters`, field: "password" };
  if (await prisma.user.findUnique({ where: { username } })) return { error: "That username is taken", field: "username" };
  return { name, username, password };
}

export async function createUser(form: FormData) {
  await requireAdmin();
  const p = await readNewPerson(form);
  if ("error" in p) return back(p.error, false);
  await prisma.user.create({ data: { name: p.name, username: p.username, passwordHash: await hashPassword(p.password), role: role(form.get("role")) } });
  back(`${p.name} can now sign in as "${p.username}"`);
}

/** Admin: a new sign-up link for agents. The one before stops working. */
export async function createJoinLink() {
  await requireAdmin();
  const data = { token: randomBytes(24).toString("base64url"), expiresAt: new Date(Date.now() + JOIN_LINK_DAYS * 864e5) };
  await prisma.joinLink.upsert({ where: { id: "default" }, create: data, update: data });
  back("Sign-up link is ready: copy it and send it to your agents");
}

export async function closeJoinLink() {
  await requireAdmin();
  await prisma.joinLink.deleteMany({});
  back("Sign-up link turned off");
}

/** Public, with a working sign-up link: the agent makes their own login. Always the Agent role. */
export async function joinAsAgent(form: FormData): Promise<FormProblem | void> {
  if (!(await joinLinkOpen(String(form.get("token") ?? "")))) return { error: "This link no longer works. Ask your manager for a new one." };
  const p = await readNewPerson(form);
  if ("error" in p) return p;
  let user;
  try {
    user = await prisma.user.create({ data: { name: p.name.slice(0, 60), username: p.username, passwordHash: await hashPassword(p.password), role: "AGENT", lastLoginAt: new Date() } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { error: "That username is taken", field: "username" };
    throw e;
  }
  (await cookies()).set(SESSION_COOKIE, await makeSession(user.id, user.sessionVersion), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE,
  });
  redirect("/");
}

export async function setUserRole(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id"));
  await prisma.user.update({ where: { id }, data: { role: role(form.get("role")) } });
  back("Role saved");
}

export async function resetUserPassword(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id"));
  const password = String(form.get("password") ?? "");
  if (password.length < MIN_PASSWORD) back(`Password must be at least ${MIN_PASSWORD} characters`, false);
  // New password signs the user out on every device.
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), sessionVersion: { increment: 1 } } });
  back("Password changed");
}

export async function setUserActive(form: FormData) {
  const me = await requireAdmin();
  const id = String(form.get("id"));
  const active = form.get("active") === "1";
  if (!active && id === me.id) back("You can't turn off your own login", false);
  await prisma.user.update({ where: { id }, data: { active, sessionVersion: { increment: 1 } } });
  back(active ? "Login turned on" : "Login turned off: signed out everywhere");
}
