"use server";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import { requireAdmin } from "./currentUser";
import { MIN_PASSWORD, hashPassword } from "./passwords";

const back = (msg: string, ok = true): never => redirect(`/settings/users?${ok ? "ok" : "error"}=${encodeURIComponent(msg)}`);
const role = (v: FormDataEntryValue | null) => (v === "ADMIN" || v === "STAFF" ? v : "AGENT");

export async function createUser(form: FormData) {
  await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!name || !username) back("Name and username are needed", false);
  if (!/^[a-z0-9._@-]{3,40}$/.test(username)) back("Username: 3–40 letters, numbers, . _ - @ (no spaces)", false);
  if (username === (process.env.ADMIN_USER ?? "").toLowerCase()) back("That username is taken", false);
  if (password.length < MIN_PASSWORD) back(`Password must be at least ${MIN_PASSWORD} characters`, false);
  if (await prisma.user.findUnique({ where: { username } })) back("That username is taken", false);
  await prisma.user.create({ data: { name, username, passwordHash: await hashPassword(password), role: role(form.get("role")) } });
  back(`${name} can now sign in as "${username}"`);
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
