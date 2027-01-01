/** Time clock calls. PINs, photos and hours are checked by the database. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call, refusal } from "@/lib/database";
import type { Kind } from "./hours";

const root = ["attendance"] as const;
const kinds = z.enum(["in", "break_out", "break_in", "out"]);

const staffSchema = z.array(
  z.object({
    employeeId: z.string(),
    name: z.string(),
    hasPin: z.boolean(),
    startTime: z.string().nullable(),
    state: z.enum(["out", "in", "break"]),
  }),
);
export type ClockStaff = z.infer<typeof staffSchema>[number];

export const staffQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "staff", branchId],
    queryFn: async () => staffSchema.parse(await call("clock_staff", { _branch_id: branchId })),
    refetchInterval: 30_000,
  });

export async function punch(input: {
  id: string;
  branchId: string;
  employeeId: string;
  pin: string;
  kind: Kind;
  photo: string | null;
}) {
  const result = z.object({ ok: z.boolean(), error: z.string().optional() }).parse(
    await call("clock_punch", {
      _id: input.id,
      _branch_id: input.branchId,
      _employee_id: input.employeeId,
      _pin: input.pin,
      _kind: input.kind,
      _photo: input.photo,
    }),
  );
  if (!result.ok) throw refusal(result.error ?? "");
}

const reportSchema = z.object({
  staff: z.array(
    z.object({
      employeeId: z.string(),
      name: z.string(),
      startTime: z.string().nullable(),
      endTime: z.string().nullable(),
      hasPin: z.boolean(),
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
  events: z.array(
    z.object({
      id: z.string(),
      employeeId: z.string(),
      name: z.string(),
      kind: kinds,
      at: z.string(),
      hasPhoto: z.boolean(),
      editReason: z.string().nullable(),
    }),
  ),
});

export const attendanceQuery = (branchId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...root, "report", branchId, from, to],
    queryFn: async () =>
      reportSchema.parse(
        await call("attendance_report", { _branch_id: branchId, _from: from, _to: to }),
      ),
  });

export const readPhoto = async (id: string) =>
  z
    .string()
    .nullable()
    .parse(await call("attendance_photo", { _id: id }));

export const setStaff = (input: {
  branchId: string;
  employeeId: string;
  start: string;
  end: string;
  pin: string;
}) =>
  call("set_attendance_staff", {
    _branch_id: input.branchId,
    _employee_id: input.employeeId,
    _start: input.start,
    _end: input.end,
    _pin: input.pin === "" ? null : input.pin,
  });

export const addEvent = (input: {
  id: string;
  branchId: string;
  employeeId: string;
  kind: Kind;
  at: string;
  reason: string;
}) =>
  call("attendance_add", {
    _id: input.id,
    _branch_id: input.branchId,
    _employee_id: input.employeeId,
    _kind: input.kind,
    _at: input.at,
    _reason: input.reason,
  });

export const fixEvent = (input: { id: string; at: string; reason: string }) =>
  call("attendance_fix", { _id: input.id, _at: input.at, _reason: input.reason });

export const removeEvent = (input: { id: string; reason: string }) =>
  call("attendance_remove", { _id: input.id, _reason: input.reason });

export const approveDay = (input: {
  branchId: string;
  employeeId: string;
  day: string;
  earlyOut: boolean;
  overtime: boolean;
}) =>
  call("attendance_approve", {
    _branch_id: input.branchId,
    _employee_id: input.employeeId,
    _day: input.day,
    _early_out: input.earlyOut,
    _overtime: input.overtime,
  });
