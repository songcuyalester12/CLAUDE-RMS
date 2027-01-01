import { CalendarDays } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { rangePresets, type ResolvedRange } from "@/lib/date-range";
import { formatRange } from "@/lib/dates";

/** The calendar works with local dates; these keep the day the person tapped. */
function toDate(day: string): Date {
  return new Date(`${day}T00:00:00`);
}

function toDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

interface DateRangeFilterProps {
  range: ResolvedRange;
  today: string;
  earliestDay: string;
  onChange: (next: { range: string; from?: string; to?: string }) => void;
}

/** Preset periods, or two days picked on a calendar. */
export function DateRangeFilter({ range, today, earliestDay, onChange }: DateRangeFilterProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [picked, setPicked] = useState<DateRange | undefined>();

  function openCalendar(open: boolean) {
    if (open) setPicked({ from: toDate(range.from), to: toDate(range.to) });
    setCalendarOpen(open);
  }

  return (
    <>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Dates</p>
        <Select
          value={range.preset}
          onValueChange={(preset) => {
            onChange({ range: preset });
            if (preset === "custom") openCalendar(true);
          }}
        >
          <SelectTrigger className="h-11 bg-card sm:w-44" aria-label="Dates">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {rangePresets.map((preset) => (
              <SelectItem key={preset.id} value={preset.id} className="py-2.5">
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {range.preset === "custom" && (
        <Popover open={calendarOpen} onOpenChange={openCalendar}>
          <PopoverTrigger asChild>
            <Button variant="outline" className="h-11 border-input bg-card">
              <CalendarDays aria-hidden="true" />
              {formatRange(range.from, range.to)}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-auto p-3"
            // The dates list hands focus back as it closes, which would shut the calendar again.
            onFocusOutside={(event) => event.preventDefault()}
          >
            <p className="px-1 text-sm text-muted-foreground">Tap the first day, then the last.</p>
            <Calendar
              className="bg-transparent"
              mode="range"
              selected={picked}
              onSelect={setPicked}
              defaultMonth={toDate(range.to)}
              startMonth={toDate(earliestDay)}
              endMonth={toDate(today)}
              disabled={{ before: toDate(earliestDay), after: toDate(today) }}
              resetOnSelect
            />
            <Button
              className="mt-2 h-11 w-full"
              disabled={!picked?.from}
              onClick={() => {
                if (!picked?.from) return;
                onChange({
                  range: "custom",
                  from: toDay(picked.from),
                  to: toDay(picked.to ?? picked.from),
                });
                setCalendarOpen(false);
              }}
            >
              Show these dates
            </Button>
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
