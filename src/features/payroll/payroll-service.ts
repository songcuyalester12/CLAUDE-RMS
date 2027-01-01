/** Weekly salary calls. Only the owner may make them; the database checks. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";

const amounts = z.object({
  cashAdvance: z.number(),
  sss: z.number(),
  philhealth: z.number(),
  pagibig: z.number(),
  other: z.number(),
});
export type Deductions = z.infer<typeof amounts>;

export const deductionName: Record<keyof Deductions, string> = {
  cashAdvance: "Cash advance",
  sss: "SSS",
  philhealth: "PhilHealth",
  pagibig: "Pag-IBIG",
  other: "Other deduction",
};

/** What is kept with a paid week, so the payslip never changes afterwards. */
const details = z.object({
  name: z.string(),
  rate: z.number(),
  days: z.array(
    z.object({
      day: z.string(),
      regularMinutes: z.number(),
      lateMinutes: z.number(),
      underMinutes: z.number(),
      paidOvertimeMinutes: z.number(),
      holiday: z.enum(["regular", "special"]).nullable(),
      total: z.number(),
    }),
  ),
});
export type SlipDetails = z.infer<typeof details>;

const weekSchema = z.object({
  staff: z.array(
    z.object({
      employeeId: z.string(),
      name: z.string(),
      startTime: z.string().nullable(),
      endTime: z.string().nullable(),
      rate: z.number().nullable(),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      employeeId: z.string(),
      name: z.string(),
      kind: z.enum(["in", "break_out", "break_in", "out"]),
      at: z.string(),
      hasPhoto: z.boolean(),
      editReason: z.string().nullable(),
    }),
  ),
  approvals: z.array(
    z.object({
      employeeId: z.string(),
      day: z.string(),
      earlyOut: z.boolean(),
      overtime: z.boolean(),
    }),
  ),
  holidays: z.array(z.object({ day: z.string(), kind: z.enum(["regular", "special"]) })),
  settings: z.object({
    overtimePct: z.number(),
    regularHolidayPct: z.number(),
    specialDayPct: z.number(),
    holidayOvertimePct: z.number(),
    nightPct: z.number(),
  }),
  payslips: z.array(
    z.object({
      id: z.string(),
      employeeId: z.string(),
      gross: z.number(),
      additions: z.number(),
      deductions: amounts,
      net: z.number(),
      details,
      paidAt: z.string(),
    }),
  ),
});
export type WeekData = z.infer<typeof weekSchema>;
export type Payslip = WeekData["payslips"][number];

export const weekQuery = (branchId: string, weekStart: string) =>
  queryOptions({
    queryKey: ["payroll", branchId, weekStart],
    queryFn: async () =>
      weekSchema.parse(
        await call("payroll_week", { _branch_id: branchId, _week_start: weekStart }),
      ),
  });

export const setRate = (input: { branchId: string; employeeId: string; rate: number }) =>
  call("set_pay_rate", {
    _branch_id: input.branchId,
    _employee_id: input.employeeId,
    _rate: input.rate,
  });

export const setSettings = (input: { branchId: string; settings: WeekData["settings"] }) =>
  call("set_pay_settings", {
    _branch_id: input.branchId,
    _overtime: input.settings.overtimePct,
    _regular: input.settings.regularHolidayPct,
    _special: input.settings.specialDayPct,
    _holiday_overtime: input.settings.holidayOvertimePct,
    _night: input.settings.nightPct,
  });

export const setHoliday = (input: {
  branchId: string;
  day: string;
  kind: "regular" | "special" | null;
}) => call("set_pay_holiday", { _branch_id: input.branchId, _day: input.day, _kind: input.kind });

export const payWeek = (input: {
  id: string;
  branchId: string;
  employeeId: string;
  weekStart: string;
  gross: number;
  additions: number;
  deductions: Deductions;
  details: SlipDetails;
}) =>
  call("pay_week", {
    _id: input.id,
    _branch_id: input.branchId,
    _employee_id: input.employeeId,
    _week_start: input.weekStart,
    _gross: input.gross,
    _additions: input.additions,
    _deductions: input.deductions,
    _details: input.details,
  });

export const voidPayslip = (input: { id: string; reason: string }) =>
  call("void_payslip", { _id: input.id, _reason: input.reason });
