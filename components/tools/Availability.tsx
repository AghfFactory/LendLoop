import { StatusTag } from "@/components/ui";
import { formatDay } from "@/lib/format";

type Availability = {
  state: "available" | "on_loan" | "overdue";
  until?: string;
  nextBookingStart?: string;
};

export function AvailabilityTag({ availability }: { availability: Availability }) {
  if (availability.state === "on_loan") {
    return <StatusTag tone="loaned">On loan until {formatDay(availability.until!)}</StatusTag>;
  }
  if (availability.state === "overdue") {
    return <StatusTag tone="overdue">On loan, overdue since {formatDay(availability.until!)}</StatusTag>;
  }
  if (availability.nextBookingStart) {
    return (
      <StatusTag tone="available">
        Available, booked from {formatDay(availability.nextBookingStart)}
      </StatusTag>
    );
  }
  return <StatusTag tone="available">Available</StatusTag>;
}
