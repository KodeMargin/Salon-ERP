"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getTenantContext } from "@/lib/auth/server";
import { withUser } from "@/lib/db";

/** 1.83: opening a notification marks it read and goes where it points. RLS keeps it to your own. */
export async function openNotification(id: string) {
  const { user } = await getTenantContext();
  if (!z.uuid().safeParse(id).success) return;
  const link = await withUser(user.id, async (c) =>
    (await c.query("update notifications set read_at = coalesce(read_at, now()) where id = $1 returning link", [id])).rows[0]?.link as string | undefined);
  if (link?.startsWith("/app/")) redirect(link);
  refresh();
}

export async function markAllRead() {
  const { user } = await getTenantContext();
  await withUser(user.id, (c) => c.query("update notifications set read_at = now() where read_at is null"));
  refresh();
}
