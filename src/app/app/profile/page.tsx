import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { ImageUpload } from "@/components/image-upload";
import { PageHeader, Panel } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getTenantContext } from "@/lib/auth/server";
import { countryOptions, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { MyServicesForm } from "../me/my-services";
import { removeMyPhoto, saveMyPhoto, saveMyProfile } from "./actions";

/** Everyone's own profile: a photo; with a staff profile also the name, bio and phone customers see, and their services. */
export default async function ProfilePage() {
  const { user, tenant, staffId, role } = await getTenantContext();
  const p = await withUser(user.id, async (c) => (await c.query(
    `select coalesce(s.photo_url, m.photo_url) photo, s.name, s.bio, s.phone, s.experience_years, l.name level, t.phone salon_phone
       from tenant_members m join tenants t on t.id = m.tenant_id
       left join staff s on s.tenant_id = m.tenant_id and s.id = m.staff_id
       left join staff_levels l on l.tenant_id = s.tenant_id and l.id = s.level_id
      where m.tenant_id = $1 and m.user_id = $2`, [tenant.id, user.id])).rows[0]);
  const name = p?.name ?? (user.name || user.email);
  const phoneCountry = (p?.phone && parsePhoneNumberFromString(p.phone)?.country)
    || (p?.salon_phone && parsePhoneNumberFromString(p.salon_phone)?.country)
    || "";

  return (
    <div className="grid gap-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-5">
          <Avatar src={p?.photo} name={name} className="size-20 text-2xl" />
          <div className="mr-auto grid gap-0.5">
            <h1 className="font-heading text-3xl font-medium tracking-tight">{name}</h1>
            <p className="text-sm text-muted-foreground">{[role.name, p?.level, user.email].filter(Boolean).join(" · ")}</p>
          </div>
          <Link href="/app/account" className={buttonVariants({ variant: "outline" })}>Password and security</Link>
        </div>
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel className="grid gap-4">
          <PageHeader title="Photo" description={staffId
            ? "Customers see it on the booking page, next to your name. A clear, friendly face works best."
            : "Shown on your account in the app."} />
          <div className="flex flex-wrap items-center gap-4">
            <Avatar src={p?.photo} name={name} className="size-28 text-3xl" />
            <div className="grid gap-2">
              <ImageUpload action={saveMyPhoto} label={p?.photo ? "Change photo" : "Upload photo"} />
              {p?.photo && <form action={removeMyPhoto}><Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">Remove photo</Button></form>}
            </div>
          </div>
        </Panel>

        {staffId ? (
          <Panel className="grid gap-4">
            <PageHeader title="About you" description="Your name, bio and experience show on the booking page. Your phone is only for the salon." />
            <ActionForm action={saveMyProfile} submit="Save profile">
              <Field label="Name customers see" name="name" defaultValue={p?.name ?? ""} required maxLength={100} />
              <div className="grid gap-2">
                <Label htmlFor="bio">Bio</Label>
                <Textarea id="bio" name="bio" rows={4} maxLength={1000} defaultValue={p?.bio ?? ""}
                  placeholder="What you love doing, your specialities, how long you've been styling…" />
              </div>
              <Field label="Years of experience (optional)" name="experience" type="number" inputMode="numeric" min={0} max={70} step={1}
                defaultValue={p?.experience_years ?? ""} placeholder="e.g. 8" />
              <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
                <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={phoneCountry} />
                <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="77 123 4567" defaultValue={p?.phone ? formatPhone(p.phone) : ""} />
              </div>
            </ActionForm>
          </Panel>
        ) : (
          <Panel className="grid gap-2">
            <PageHeader title="About you" description={`${user.name ? `${user.name} · ` : ""}${user.email}`} />
            <p className="text-sm text-muted-foreground">Your login isn&apos;t linked to a staff profile, so there&apos;s no bio or services to show customers. Link it on the <Link href="/app/team" className="underline">Team page</Link> if you take bookings.</p>
          </Panel>
        )}

        {staffId && (
          <Panel className="grid gap-4 lg:col-span-2">
            <PageHeader title="My services" description="Customers can only book you for the services ticked here." />
            <MyServicesForm userId={user.id} tenantId={tenant.id} staffId={staffId} submit="Save my services" />
          </Panel>
        )}
      </div>
    </div>
  );
}
