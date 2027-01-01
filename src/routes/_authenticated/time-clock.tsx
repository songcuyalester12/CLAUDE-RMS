import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { TimeClockPage } from "@/features/attendance/time-clock-page";
import { moduleHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/time-clock")({
  head: () => moduleHead("time-clock"),
  component: TimeClockPage,
  errorComponent: RouteError,
});
