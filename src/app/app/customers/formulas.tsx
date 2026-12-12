import { ActionForm, Field } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { addFormula, deleteFormula } from "./actions";

/** 1.38: colour formulas, newest first. Shared by the client profile and the booking drawer. */
export type Formula = {
  id: string; product: string; ratio: string | null; developer: string | null; processing_min: number | null;
  notes: string | null; staff: string | null; created_at: string | Date;
};

/** The query's select list: alias the table `f`, join staff as `fs`. */
export const FORMULA_COLUMNS = "f.id, f.product, f.ratio, f.developer, f.processing_min, unseal(f.notes) notes, fs.name staff, f.created_at";

export function FormulaList({ formulas, tz, canDelete }: { formulas: Formula[]; tz: string; canDelete?: boolean }) {
  if (!formulas.length) return <p className="text-sm text-muted-foreground">No formulas yet.</p>;
  return (
    <ul className="grid gap-2 text-sm">
      {formulas.map((f) => (
        <li key={f.id} className="grid gap-0.5 rounded-xl bg-muted/50 p-2">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{f.product}</span>
            {[f.ratio && `ratio ${f.ratio}`, f.developer && `developer ${f.developer}`, f.processing_min != null && `${f.processing_min} min`]
              .filter(Boolean).join(" · ")}
            <span className="ml-auto text-muted-foreground">{new Date(f.created_at).toLocaleDateString("en", { timeZone: tz, dateStyle: "medium" })}{f.staff && ` · ${f.staff}`}</span>
          </p>
          {f.notes && <p className="whitespace-pre-line text-muted-foreground">{f.notes}</p>}
          {canDelete && (
            <div className="justify-self-end">
              <FormDialog label="Delete" title="Delete colour formula?" variant="ghost" size="sm"
                description={`Remove the formula record for “${f.product}”? This can't be undone.`}>
                <form action={deleteFormula.bind(null, f.id)}>
                  <Button type="submit" variant="destructive">Delete formula</Button>
                </form>
              </FormDialog>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** fixed: the drawer's booking (its staff member and visit); the profile passes extra fields as children instead. */
export function FormulaForm({ customerId, fixed, children }: {
  customerId: string; fixed?: { staffId: string; appointmentId: string }; children?: React.ReactNode;
}) {
  return (
    <ActionForm action={addFormula.bind(null, customerId, fixed ?? null)} submit="Save formula">
      <Field label="Colour or product" name="product" required maxLength={200} placeholder="Koleston 7/0 + 7/1" />
      <Field label="Ratio" name="ratio" maxLength={50} placeholder="1:1" />
      <Field label="Developer" name="developer" maxLength={50} placeholder="6%" />
      <Field label="Processing time (minutes)" name="processing" type="number" min={0} max={600} />
      {children}
      <Field label="Notes" name="notes" maxLength={1000} />
    </ActionForm>
  );
}
