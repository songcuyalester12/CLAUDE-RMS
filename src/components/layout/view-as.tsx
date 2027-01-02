import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { roles } from "@/config/roles";
import { useAccess } from "@/features/access/access-context";

/** Lets the owner see the screens as another role would. */
export function ViewAs() {
  const { access, shownRole, previewRole } = useAccess();
  if (access.role !== "owner") return null;
  return (
    <>
      <span className="hidden text-sm text-muted-foreground sm:inline">View as</span>
      <Select
        value={shownRole}
        onValueChange={(value) => {
          const next = roles.find((item) => item.id === value);
          if (next) previewRole(next.id);
        }}
      >
        <SelectTrigger className="h-10 w-36 bg-card sm:w-[12.5rem]" aria-label="View as role">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {roles.map((item) => (
            <SelectItem key={item.id} value={item.id} className="py-2.5">
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
