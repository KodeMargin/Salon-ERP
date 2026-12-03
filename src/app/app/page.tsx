import { getTenantContext } from "@/lib/auth/server";

// ponytail: placeholder until the Day 13 dashboard.
export default async function Dashboard() {
  const { user, tenant } = await getTenantContext();
  return <h1 className="font-heading text-3xl">Welcome, {user.name}. {tenant.name} is set up.</h1>;
}
