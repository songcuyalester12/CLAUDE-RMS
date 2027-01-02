import { useEffect, useRef } from "react";

import { useSidebar } from "@/components/ui/sidebar";

/** Keeps the side menu closed while a screen that needs the whole tablet is open. */
export function useClosedMenu() {
  const sidebar = useSidebar();
  const menu = useRef(sidebar);
  menu.current = sidebar;
  useEffect(() => {
    const wasOpen = menu.current.open;
    menu.current.setOpen(false);
    return () => menu.current.setOpen(wasOpen);
  }, []);
}
