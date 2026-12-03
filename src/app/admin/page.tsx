import { requireAdmin } from "@/lib/auth/server";

// ponytail: placeholder until the Day 14 tenants admin.
export default async function AdminHome() {
  const user = await requireAdmin();
  return <main className="p-4"><h1 className="font-heading text-3xl">Admin · {user.email}</h1></main>;
}
