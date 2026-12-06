"use client";

import { useState, useTransition, type ReactNode } from "react";
import type { FormState } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Phone photos are several MB, over the 1 MB Server Action limit (iPhones turn HEIC into JPEG for this accept list). The browser decodes the
 * photo and re-encodes it as a JPEG at most 1600 px on its long side, usually 150-400 KB. The server still checks the bytes.
 */
async function shrink(file: File, max = 1600): Promise<Blob> {
  const img = await createImageBitmap(file); // applies the EXIF rotation
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.85));
}

/** A button that uploads one photo, or several one at a time (each its own request, to stay under the limit). */
export function ImageUpload({ action, label, multiple }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  label: ReactNode;
  multiple?: boolean;
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>();
  return (
    <div className="grid gap-1">
      <label className={cn(buttonVariants({ variant: "outline" }), "w-fit cursor-pointer has-focus-visible:ring-3 has-focus-visible:ring-ring/50", pending && "pointer-events-none opacity-50")}>
        {pending ? "Uploading…" : label}
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple={multiple} disabled={pending} className="sr-only"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = ""; // picking the same file again still fires change
            start(async () => {
              let result: FormState;
              for (const file of files) {
                const form = new FormData();
                try {
                  form.append("image", await shrink(file), "photo.jpg");
                } catch {
                  result = { error: `Couldn't read ${file.name}. Try a JPEG or PNG photo.` };
                  break;
                }
                result = await action(undefined, form);
                if (result?.error) break;
              }
              setState(result);
            });
          }} />
      </label>
      {state?.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state?.ok && !pending && <p role="status" className="text-sm text-muted-foreground">{state.ok}</p>}
    </div>
  );
}
