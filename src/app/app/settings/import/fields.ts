// 1.09: what each import can fill in, and the column headings that map to each field automatically.

export type ImportKind = "clients" | "services" | "products" | "staff";
export type ImportField = { key: string; label: string; required?: boolean; aliases: string[] };

export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  clients: [
    { key: "name", label: "Name", required: true, aliases: ["full name", "client", "customer", "client name", "customer name"] },
    { key: "first", label: "First name (joined to Last name when there's no Name)", aliases: ["first name", "firstname", "given name"] },
    { key: "last", label: "Last name", aliases: ["last name", "lastname", "surname", "family name"] },
    { key: "email", label: "Email", aliases: ["e-mail", "email address"] },
    { key: "phone", label: "Phone", aliases: ["mobile", "mobile number", "phone number", "tel", "telephone", "cell"] },
    { key: "birthday", label: "Birthday (YYYY-MM-DD)", aliases: ["date of birth", "dob", "birth date"] },
    { key: "gender", label: "Gender", aliases: ["sex"] },
    { key: "source", label: "How they found you", aliases: ["referral", "referral source", "source"] },
    { key: "tags", label: "Tags (separated by commas)", aliases: ["tag", "groups", "labels"] },
    { key: "notes", label: "Notes", aliases: ["note", "comments", "client notes"] },
  ],
  services: [
    { key: "name", label: "Name", required: true, aliases: ["service", "service name", "treatment"] },
    { key: "category", label: "Category", aliases: ["group", "service category", "type"] },
    { key: "duration", label: "Duration (minutes)", required: true, aliases: ["minutes", "length", "time", "duration (min)", "mins"] },
    { key: "price", label: "Price", required: true, aliases: ["cost", "amount", "retail price"] },
    { key: "description", label: "Description", aliases: ["details", "about"] },
  ],
  products: [
    { key: "name", label: "Name", required: true, aliases: ["product", "product name", "item"] },
    { key: "brand", label: "Brand", aliases: ["manufacturer", "make"] },
    { key: "sku", label: "SKU", aliases: ["code", "product code", "item code"] },
    { key: "barcode", label: "Barcode", aliases: ["ean", "upc", "gtin"] },
    { key: "cost", label: "Cost price", aliases: ["cost", "supply price", "unit cost"] },
    { key: "price", label: "Retail price", aliases: ["price", "sell price", "selling price", "rrp"] },
    { key: "usage", label: "Use (retail, professional or both)", aliases: ["type", "usage", "use"] },
    { key: "stock", label: "Stock on hand", aliases: ["stock", "quantity", "qty", "on hand", "in stock"] },
    { key: "reorder", label: "Reorder level", aliases: ["reorder", "min stock", "minimum stock", "reorder point"] },
  ],
  staff: [
    { key: "name", label: "Name", required: true, aliases: ["full name", "staff", "staff name", "employee", "stylist"] },
    { key: "email", label: "Email", aliases: ["e-mail", "email address"] },
    { key: "phone", label: "Phone", aliases: ["mobile", "mobile number", "phone number", "tel", "telephone", "cell"] },
    { key: "experience", label: "Years of experience", aliases: ["experience", "years", "experience years"] },
    { key: "bio", label: "Bio", aliases: ["about", "description", "profile"] },
  ],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Column index per field, guessed from the headings (-1 = not in the file). */
export function guessMapping(kind: ImportKind, header: string[]) {
  const cols = header.map(norm);
  return Object.fromEntries(IMPORT_FIELDS[kind].map((f) => {
    const names = [f.key, f.label, ...f.aliases].map(norm);
    return [f.key, cols.findIndex((c) => names.includes(c))];
  })) as Record<string, number>;
}

/** The template's heading row: the importer's own labels, so every column maps itself. Clients use Name, not First/Last. */
export function templateHeader(kind: ImportKind) {
  return IMPORT_FIELDS[kind].filter((f) => kind !== "clients" || (f.key !== "first" && f.key !== "last"))
    .map((f) => (f.required ? `${f.label} *` : f.label));
}

export const MAX_IMPORT_ROWS = 2000;
