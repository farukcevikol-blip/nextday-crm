import { prisma } from "./db";
import { safeEqual } from "./session";

export const JOIN_LINK_DAYS = 7;

/** The sign-up link that works now, or null. */
export async function joinLink() {
  const l = await prisma.joinLink.findUnique({ where: { id: "default" } });
  return l && l.expiresAt > new Date() ? l : null;
}

export async function joinLinkOpen(token: string): Promise<boolean> {
  const l = await joinLink();
  return !!l && safeEqual(l.token, token);
}
