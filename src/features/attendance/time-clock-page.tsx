import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { punch, staffQuery, type ClockStaff } from "./attendance-service";
import { Camera, takePhoto } from "./camera";
import { kindName, type Kind } from "./hours";
import { ManagePanel } from "./manage-panel";

const steps: Record<ClockStaff["state"], readonly Kind[]> = {
  out: ["in"],
  in: ["break_out", "out"],
  break: ["break_in"],
};
const stateName = { out: "Not in", in: "Working", break: "On break" } as const;

export function TimeClockPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const staff = useQuery({ ...staffQuery(branchId), enabled: branchId !== "" });
  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  return (
    <div className="space-y-4">
      <PageIntro title="Time Clock" />
      {branches.length > 1 && (
        <div className="max-w-xs">
          <SelectField
            label="Branch"
            value={branchId}
            options={branches.map((branch) => ({
              value: branch.id,
              label: branchLabel(branch, access.branches),
            }))}
            onChange={setBranchId}
          />
        </div>
      )}
      {!staff.data ? (
        <EmptyNote>{staff.error?.message ?? "Loading…"}</EmptyNote>
      ) : (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {staff.data.map((person) => (
            <li key={person.employeeId}>
              <Punch branchId={branchId} person={person} />
            </li>
          ))}
        </ul>
      )}
      {can("attendance.manage") && <ManagePanel key={branchId} branchId={branchId} />}
    </div>
  );
}

function Punch({ branchId, person }: { branchId: string; person: ClockStaff }) {
  return (
    <FormDialog
      title={person.name}
      description={stateName[person.state]}
      trigger={
        <Button
          variant={person.state === "out" ? "outline" : "default"}
          className="h-auto w-full flex-col whitespace-normal py-4"
        >
          <span className="text-base font-semibold">{person.name}</span>
          <span className="text-sm">{stateName[person.state]}</span>
        </Button>
      }
    >
      {(close) =>
        person.hasPin ? (
          <PunchForm branchId={branchId} person={person} close={close} />
        ) : (
          <p>You have no PIN yet. Ask the manager to set one.</p>
        )
      }
    </FormDialog>
  );
}

function PunchForm({
  branchId,
  person,
  close,
}: {
  branchId: string;
  person: ClockStaff;
  close: () => void;
}) {
  const save = useRecordAction(punch);
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<Kind>(steps[person.state][0]!);
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        const photo = kind === "in" ? takePhoto(video.current) : null;
        if (kind === "in" && !photo) return setProblem("Wait for the camera, then try again.");
        save
          .mutateAsync({ id, branchId, employeeId: person.employeeId, pin, kind, photo })
          .then(() => {
            toast.success(`${person.name}: ${kindName[kind]} recorded.`);
            close();
          })
          .catch((error: Error) => {
            setPin("");
            setProblem(error.message);
          });
      }}
    >
      {steps[person.state].length > 1 && (
        <div className="grid grid-cols-2 gap-2">
          {steps[person.state].map((step) => (
            <Button
              key={step}
              type="button"
              variant={kind === step ? "default" : "outline"}
              className="h-12"
              aria-pressed={kind === step}
              onClick={() => setKind(step)}
            >
              {kindName[step]}
            </Button>
          ))}
        </div>
      )}
      {kind === "in" && <Camera video={video} />}
      <FormField
        label="Your PIN"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]{4}"
        maxLength={4}
        required
        value={pin}
        onChange={(event) => setPin(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-12 w-full" disabled={save.isPending}>
        {kindName[kind]}
      </Button>
    </form>
  );
}
