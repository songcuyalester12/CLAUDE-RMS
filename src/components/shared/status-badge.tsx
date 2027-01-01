import { Badge } from "@/components/ui/badge";

export function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge variant="outline" className="border-success text-success">
      Active
    </Badge>
  ) : (
    <Badge variant="secondary">Deactivated</Badge>
  );
}
