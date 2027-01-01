import { useSuspenseQuery } from "@tanstack/react-query";
import { KeyRound, Pencil, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { roleName } from "@/config/roles";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { EmployeeDialog } from "./employee-dialog";
import {
  employeesQuery,
  useResetPassword,
  useSetEmployeeActive,
  type Employee,
} from "./employees-service";
import { TemporaryPasswordDialog, type NewLogin } from "./temporary-password-dialog";

export function EmployeesPage() {
  const { data: employees } = useSuspenseQuery(employeesQuery);
  const [login, setLogin] = useState<NewLogin | null>(null);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Employees</h1>
          <p className="mt-1 text-muted-foreground">
            Only people you add here can log in. Each one sees only their branches and pages.
          </p>
        </div>
        <EmployeeDialog
          onCreated={setLogin}
          trigger={
            <Button className="h-11">
              <UserPlus aria-hidden="true" /> Add employee
            </Button>
          }
        />
      </div>
      <ul className="divide-y rounded-lg border bg-card">
        {employees.map((employee) => (
          <EmployeeRow key={employee.id} employee={employee} onLogin={setLogin} />
        ))}
      </ul>
      <TemporaryPasswordDialog login={login} onClose={() => setLogin(null)} />
    </div>
  );
}

function EmployeeRow({
  employee,
  onLogin,
}: {
  employee: Employee;
  onLogin: (login: NewLogin) => void;
}) {
  const { access } = useAccess();
  const reset = useResetPassword();
  const setActive = useSetEmployeeActive();
  const branches =
    employee.role === "owner"
      ? "All restaurants and branches"
      : access.branches
          .filter((branch) => employee.branchIds.includes(branch.id))
          .map((branch) => branchLabel(branch, access.branches))
          .join("; ") || "No branch";

  function changeActive(isActive: boolean) {
    setActive.mutate(
      { id: employee.id, isActive },
      {
        onSuccess: () =>
          toast.success(`${employee.fullName} was ${isActive ? "reactivated" : "deactivated"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <li className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 font-medium">
          {employee.fullName}
          <StatusBadge active={employee.isActive} />
          {employee.mustChangePassword && <Badge variant="secondary">Temporary password</Badge>}
        </div>
        <p className="text-sm">
          {roleName(employee.role)}
          {employee.username && (
            <span className="text-muted-foreground">, username {employee.username}</span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">{branches}</p>
      </div>
      {employee.canManage && (
        <div className="flex shrink-0 flex-wrap gap-2">
          <EmployeeDialog
            employee={employee}
            trigger={
              <Button
                variant="outline"
                className="h-10 bg-card"
                aria-label={`Edit ${employee.fullName}`}
              >
                <Pencil aria-hidden="true" /> Edit
              </Button>
            }
          />
          {employee.isActive ? (
            <>
              <ConfirmDialog
                trigger={
                  <Button variant="outline" className="h-10 bg-card" disabled={reset.isPending}>
                    <KeyRound aria-hidden="true" /> Reset password
                  </Button>
                }
                title={`Reset the password of ${employee.fullName}?`}
                description="Their old password stops working. You get a temporary one to give them."
                confirmLabel="Reset password"
                onConfirm={() =>
                  reset.mutate(employee.id, {
                    onSuccess: (password) =>
                      onLogin({
                        fullName: employee.fullName,
                        username: employee.username ?? "",
                        password,
                      }),
                    onError: (error) => toast.error(error.message),
                  })
                }
              />
              <ConfirmDialog
                trigger={
                  <Button
                    variant="ghost"
                    className="h-10 text-destructive hover:text-destructive"
                    disabled={setActive.isPending}
                  >
                    Deactivate
                  </Button>
                }
                title={`Deactivate ${employee.fullName}?`}
                description="They lose access right away. Their records stay, and you can reactivate them later."
                confirmLabel="Deactivate"
                onConfirm={() => changeActive(false)}
              />
            </>
          ) : (
            <Button
              variant="outline"
              className="h-10 bg-card"
              disabled={setActive.isPending}
              onClick={() => changeActive(true)}
            >
              Reactivate
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
