import { PageHeader, Panel } from "@/components/page-header";
import { NewBookingForm } from "./form";

/** Full-page version, for a refresh or a shared link; in-app links open the modal (@modal/(.)bookings/new). */
export default async function NewBookingPage({ searchParams }: PageProps<"/app/bookings/new">) {
  return (
    <Panel className="mx-auto grid w-full max-w-lg gap-4">
      <PageHeader title="New booking" back={{ href: "/app/bookings", label: "Bookings" }} />
      <NewBookingForm sp={await searchParams} />
    </Panel>
  );
}
