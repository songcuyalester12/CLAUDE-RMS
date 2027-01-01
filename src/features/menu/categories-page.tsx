import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { count } from "@/lib/format";
import { CategoryForm } from "./category-form";
import { menuQuery, saveCategory } from "./menu-service";

export function CategoriesPage() {
  const { access, can } = useAccess();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const change = useRecordAction(saveCategory);
  const canManage = can("menu.manage");
  const restaurants = [
    ...new Map(access.branches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ];

  return (
    <div className="max-w-4xl space-y-5">
      <PageIntro title="Categories" description="Groups on the menu. Each restaurant has its own.">
        {canManage && (
          <FormDialog
            title="Add category"
            trigger={
              <Button className="h-11">
                <Plus aria-hidden="true" /> Add category
              </Button>
            }
          >
            {(close) => <CategoryForm onSaved={close} />}
          </FormDialog>
        )}
      </PageIntro>
      {menu.categories.length === 0 && (
        <EmptyNote>No categories yet. Add the first one, such as Silog meals.</EmptyNote>
      )}
      {restaurants.map(([id, name]) => {
        const categories = menu.categories.filter((category) => category.restaurantId === id);
        if (categories.length === 0) return null;
        return (
          <Panel key={id} title={name}>
            <ul className="divide-y">
              {categories.map((category) => {
                const items = menu.items.filter((item) => item.categoryId === category.id).length;
                return (
                  <li
                    key={category.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        {category.name} {!category.isActive && <StatusBadge active={false} />}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {count(items)} {items === 1 ? "item" : "items"}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex gap-2">
                        <FormDialog
                          title={`Rename ${category.name}`}
                          trigger={
                            <Button
                              variant="outline"
                              className="h-10 bg-card"
                              aria-label={`Rename ${category.name}`}
                            >
                              <Pencil aria-hidden="true" /> Rename
                            </Button>
                          }
                        >
                          {(close) => <CategoryForm category={category} onSaved={close} />}
                        </FormDialog>
                        <Button
                          variant={category.isActive ? "ghost" : "outline"}
                          className="h-10"
                          disabled={change.isPending}
                          aria-label={`${category.isActive ? "Deactivate" : "Reactivate"} ${category.name}`}
                          onClick={() =>
                            void change
                              .mutateAsync({ ...category, isActive: !category.isActive })
                              .then(() =>
                                toast.success(
                                  `${category.name} was ${category.isActive ? "deactivated" : "reactivated"}.`,
                                ),
                              )
                              .catch((error: Error) => toast.error(error.message))
                          }
                        >
                          {category.isActive ? "Deactivate" : "Reactivate"}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
