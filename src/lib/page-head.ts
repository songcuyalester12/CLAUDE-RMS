import { business } from "@/config/business";
import { getModule, type ModuleId } from "@/config/modules";

/** Title and description tags for a module's page. */
export function moduleHead(id: ModuleId) {
  const { title, summary } = getModule(id);
  return subpageHead(title, summary);
}

/** The same tags for a page inside a module. */
export function subpageHead(title: string, summary: string) {
  const fullTitle = `${title} | ${business.shortName}`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: summary },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: summary },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
}
