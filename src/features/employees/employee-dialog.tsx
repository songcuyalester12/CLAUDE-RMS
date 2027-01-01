import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { roles, type RoleId } from "@/config/roles";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { usernameSchema } from "@/lib/login";
import { useCreateEmployee, useUpdateEmployee, type Employee } from "./employees-service";

interface EmployeeDialogProps {
  trigger: ReactNode;
  /** Leave out to add someone new. */
  employee?: Employee;
  onCreated?: (created: { fullName: string; username: string; password: string }) => void;
}

export function EmployeeDialog(props: EmployeeDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{props.trigger}</DialogTrigger>
      <DialogContent
        className="max-h-svh overflow-y-auto bg-card sm:max-w-md"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>
            {props.employee ? `Edit ${props.employee.fullName}` : "Add employee"}
          </DialogTitle>
        </DialogHeader>
        <EmployeeForm {...props} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EmployeeForm({
  employee,
  onCreated,
  onClose,
}: EmployeeDialogProps & { onClose: () => void }) {
  const { access } = useAccess();
  const create = useCreateEmployee();
  const update = useUpdateEmployee();
  const [fullName, setFullName] = useState(employee?.fullName ?? "");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<RoleId | "">(employee?.role ?? "");
  const [branchIds, setBranchIds] = useState<string[]>(
    employee?.branchIds ?? (access.branches.length === 1 ? access.branches.map((b) => b.id) : []),
  );
  const [problem, setProblem] = useState<string | null>(null);

  // The database applies the same rule: administrators cannot create administrators.
  const grantable = roles.filter(
    ({ id }) => id !== "owner" && (access.role === "owner" || id !== "administrator"),
  );
  const pending = create.isPending || update.isPending;

  async function submit() {
    setProblem(null);
    if (!role) return setProblem("Choose a role.");
    if (branchIds.length === 0) return setProblem("Choose at least one branch.");
    const details = { fullName, role, branchIds };
    try {
      if (employee) {
        await update.mutateAsync({ id: employee.id, ...details });
        toast.success("Employee saved.");
      } else {
        const parsed = usernameSchema.safeParse(username);
        if (!parsed.success)
          return setProblem(parsed.error.issues[0]?.message ?? "Check the username.");
        const password = await create.mutateAsync({ ...details, username: parsed.data });
        onCreated?.({ fullName, username: parsed.data, password });
      }
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <FormField
        label="Full name"
        required
        maxLength={80}
        value={fullName}
        onChange={(event) => setFullName(event.target.value)}
      />
      {!employee && (
        <FormField
          label="Username"
          hint="What they type to log in. Example: maria.santos"
          required
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      )}
      <div className="space-y-1.5">
        <Label id="role-label">Role</Label>
        <Select
          value={role}
          onValueChange={(value) => setRole(roles.find((item) => item.id === value)?.id ?? "")}
        >
          <SelectTrigger className="h-11 text-base" aria-labelledby="role-label">
            <SelectValue placeholder="Choose a role" />
          </SelectTrigger>
          <SelectContent>
            {grantable.map((item) => (
              <SelectItem key={item.id} value={item.id} className="py-2.5">
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Branches they can access</legend>
        {access.branches.map((branch) => (
          <Label key={branch.id} className="flex min-h-11 items-center gap-3 text-base font-normal">
            <Checkbox
              className="size-5"
              checked={branchIds.includes(branch.id)}
              onCheckedChange={(checked) =>
                setBranchIds((current) =>
                  checked === true
                    ? [...current, branch.id]
                    : current.filter((id) => id !== branch.id),
                )
              }
            />
            {branchLabel(branch, access.branches)}
            {!branch.isActive && " (deactivated)"}
          </Label>
        ))}
      </fieldset>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={pending}>
        {pending ? "Saving…" : employee ? "Save" : "Create account"}
      </Button>
    </form>
  );
}
