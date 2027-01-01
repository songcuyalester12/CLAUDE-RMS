import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { roles, type RoleId } from "@/config/roles";
import { supabase } from "@/integrations/supabase/client";
import { createEmployee, resetEmployeePassword } from "@/lib/employees.functions";
import { friendlyError } from "@/lib/errors";

const employeeSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  username: z.string().nullable(),
  role: z.enum(roles.map((role) => role.id)),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  branchIds: z.array(z.string()),
  canManage: z.boolean(),
});

export type Employee = z.infer<typeof employeeSchema>;

const employeesKey = ["employees"] as const;

export const employeesQuery = queryOptions({
  queryKey: employeesKey,
  queryFn: async () => {
    const { data, error } = await supabase.rpc("list_employees");
    if (error) throw error;
    return z.array(employeeSchema).parse(data);
  },
});

export interface EmployeeDetails {
  fullName: string;
  role: RoleId;
  branchIds: string[];
}

function useEmployeeMutation<Input, Result>(mutationFn: (input: Input) => Promise<Result>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: employeesKey }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]),
  });
}

/** Both return the temporary password, which is shown once and never stored. */
export function useCreateEmployee() {
  const create = useServerFn(createEmployee);
  return useEmployeeMutation(async (input: EmployeeDetails & { username: string }) => {
    const result = await create({ data: input });
    if (!result.ok) throw new Error(result.message);
    return result.password;
  });
}

export function useResetPassword() {
  const reset = useServerFn(resetEmployeePassword);
  return useEmployeeMutation(async (userId: string) => {
    const result = await reset({ data: { userId } });
    if (!result.ok) throw new Error(result.message);
    return result.password;
  });
}

export function useUpdateEmployee() {
  return useEmployeeMutation(async (input: EmployeeDetails & { id: string }) => {
    const { error } = await supabase.rpc("update_employee", {
      _user_id: input.id,
      _full_name: input.fullName,
      _role: input.role,
      _branch_ids: input.branchIds,
    });
    if (error) throw friendlyError(error, "This employee already exists.");
  });
}

export function useSetEmployeeActive() {
  return useEmployeeMutation(async (input: { id: string; isActive: boolean }) => {
    const { error } = await supabase.rpc("set_employee_active", {
      _user_id: input.id,
      _is_active: input.isActive,
    });
    if (error) throw friendlyError(error, "This employee already exists.");
  });
}
