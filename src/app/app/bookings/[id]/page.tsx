import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader, Panel } from "@/components/page-header";
import { requireFeaturePermission } from "@/lib/auth/server";
import { BookingDetail } from "../panel";

/** A booking on its own page: a refresh or a shared link of /app/bookings/[id]. Inside the app it opens as a modal. */
export default async function BookingPage({ params }: PageProps<"/app/bookings/[id]">) {
  const [ctx, { id }] = await Promise.all([requireFeaturePermission("bookings", "bookings:view", "my-bookings:view"), params]);
  if (!z.uuid().safeParse(id).success) notFound();
  return (
    <Panel className="mx-auto grid w-full max-w-xl gap-4">
      <PageHeader title="Booking details" back={{ href: "/app/calendar", label: "Calendar" }} />
      <BookingDetail id={id} ctx={ctx} />
    </Panel>
  );
}
