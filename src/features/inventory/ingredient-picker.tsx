import { Check, ChevronsUpDown } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface Option {
  id: string;
  name: string;
  code: string;
}

interface IngredientPickerProps {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  options: readonly Option[];
  /** Adds a first choice that clears the selection, for filters. */
  allLabel?: string;
  placeholder?: string;
}

/** A dropdown with a search box, because lists of ingredients and menu items get long. */
export function IngredientPicker({
  label,
  value,
  onChange,
  options,
  allLabel,
  placeholder = "Choose an ingredient",
}: IngredientPickerProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.id === value);

  function choose(next: string | null) {
    onChange(next);
    setOpen(false);
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <Label id={`${id}-label`} className={cn(allLabel && "block leading-5")}>
        {label}
      </Label>
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-labelledby={`${id}-label ${id}`}
            className="h-11 w-full justify-between bg-card px-3 text-base font-normal"
          >
            <span className={cn("truncate", !selected && !allLabel && "text-muted-foreground")}>
              {selected?.name ?? allLabel ?? placeholder}
            </span>
            <ChevronsUpDown className="opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-60 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search name or code" />
            <CommandList>
              <CommandEmpty>Nothing found.</CommandEmpty>
              {allLabel && (
                <CommandItem value={allLabel} className="py-2.5" onSelect={() => choose(null)}>
                  {allLabel}
                </CommandItem>
              )}
              {options.map((option) => (
                <CommandItem
                  key={option.id}
                  value={`${option.name} ${option.code}`}
                  className="py-2.5"
                  onSelect={() => choose(option.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  <span className="text-muted-foreground">{option.code}</span>
                  {option.id === value && <Check aria-hidden="true" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
