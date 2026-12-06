import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Permission } from "@/lib/auth/permissions";
import type { ImportKind } from "./fields";
import { Importer } from "./importer";

const LABELS: Record<ImportKind, string> = { clients: "Clients", services: "Services", products: "Products", staff: "Staff" };

/** Which imports this user may run (the server action checks the same again). */
export function importKinds(flags: string[], can: (p: Permission) => boolean): ImportKind[] {
  if (!flags.includes("data_import")) return [];
  return ([
    ["clients", can("customers:update") && can("bookings:create")],
    ["services", can("services:manage") && can("prices:update")],
    ["products", can("inventory:manage")],
    ["staff", can("staff:manage")],
  ] as const).filter(([, ok]) => ok).map(([k]) => k);
}

/** 1.09: one tab per kind, each with its own template and upload. */
export function ImportTabs({ kinds, initial }: { kinds: ImportKind[]; initial?: ImportKind }) {
  return (
    <Tabs defaultValue={initial ?? kinds[0]} className="gap-4">
      <TabsList>{kinds.map((k) => <TabsTrigger key={k} value={k}>{LABELS[k]}</TabsTrigger>)}</TabsList>
      {kinds.map((k) => <TabsContent key={k} value={k}><Importer kind={k} /></TabsContent>)}
    </Tabs>
  );
}
