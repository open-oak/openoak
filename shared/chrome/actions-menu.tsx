"use client";

import { Check } from "lucide-react";
import { createContext, Fragment, useContext, useId, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { cn } from "../lib/utils";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";
import { useIsMobile } from "./use-mobile";

export type ActionsMenuItem = {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
} & (
  | { onSelect: () => void; active?: boolean; destructive?: boolean; groups?: never }
  | { groups: readonly ActionsMenuGroup[]; onSelect?: never }
);

export type ActionsMenuGroup = {
  id: string;
  label?: string;
  items: readonly ActionsMenuItem[];
};

type RootProps = Pick<ComponentProps<typeof DropdownMenu>, "open" | "defaultOpen" | "onOpenChange">;
type ContentProps = { label: string; groups: readonly ActionsMenuGroup[] };
const MobileMenu = createContext(false);

export function ActionsMenuRoot({ children, open, defaultOpen = false, onOpenChange }: RootProps & { children: ReactNode }) {
  const mobile = useIsMobile();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const Root = mobile ? Sheet : DropdownMenu;

  return (
    <MobileMenu.Provider value={mobile}>
      <Root open={open ?? uncontrolledOpen} onOpenChange={(next) => {
        if (open === undefined) setUncontrolledOpen(next);
        onOpenChange?.(next);
      }}>
        {children}
      </Root>
    </MobileMenu.Provider>
  );
}

export function ActionsMenuTrigger(props: ComponentProps<typeof DropdownMenuTrigger>) {
  const mobile = useContext(MobileMenu);
  const Trigger = mobile ? SheetTrigger : DropdownMenuTrigger;
  return <Trigger {...props} />;
}

export function ActionsMenu({ trigger, label, groups, ...rootProps }: RootProps & ContentProps & { trigger: ReactElement }) {
  return (
    <ActionsMenuRoot {...rootProps}>
      <ActionsMenuTrigger asChild>{trigger}</ActionsMenuTrigger>
      <ActionsMenuContent label={label} groups={groups} />
    </ActionsMenuRoot>
  );
}

export function ActionsMenuContent({ label, groups }: ContentProps) {
  const mobile = useContext(MobileMenu);

  if (mobile) {
    return (
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        className="max-h-[85dvh] gap-0 rounded-t-2xl pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        showCloseButton={false}
      >
        <SheetTitle className="sr-only">{label}</SheetTitle>
        <div aria-hidden="true" className="mx-auto my-2.5 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/30" />
        <div className="min-h-0 overflow-y-auto overscroll-contain px-3">
          <MenuGroups groups={groups} mobile />
        </div>
      </SheetContent>
    );
  }

  return (
    <DropdownMenuContent align="end" aria-label={label} className="w-56">
      <MenuGroups groups={groups} />
    </DropdownMenuContent>
  );
}

function MenuGroups({ groups, mobile = false }: { groups: readonly ActionsMenuGroup[]; mobile?: boolean }) {
  return groups.filter((group) => group.items.length > 0).map((group, index) => (
    <Fragment key={group.id}>
      {index > 0 && (mobile ? <hr className="my-1 border-border" /> : <DropdownMenuSeparator />)}
      <MenuGroup group={group} mobile={mobile} />
    </Fragment>
  ));
}

function MenuGroup({ group, mobile }: { group: ActionsMenuGroup; mobile: boolean }) {
  const labelId = useId();
  if (mobile) {
    return (
      <div role="group" aria-labelledby={group.label ? labelId : undefined}>
        {group.label && <p id={labelId} className="px-3 py-1.5 text-xs font-medium text-muted-foreground">{group.label}</p>}
        {group.items.map((item) => <SheetItem key={item.label} item={item} />)}
      </div>
    );
  }

  return (
    <DropdownMenuGroup aria-labelledby={group.label ? labelId : undefined}>
      {group.label && <DropdownMenuLabel id={labelId}>{group.label}</DropdownMenuLabel>}
      {group.items.map((item) => item.groups ? (
        <DropdownMenuSub key={item.label}>
          <DropdownMenuSubTrigger disabled={item.disabled}>
            <ItemLabel item={item} />
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent aria-label={item.label}>
              <MenuGroups groups={item.groups} />
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      ) : (
        <DropdownMenuItem
          key={item.label}
          disabled={item.disabled}
          aria-current={item.active || undefined}
          variant={item.destructive ? "destructive" : "default"}
          onSelect={item.onSelect}
        >
          <ItemLabel item={item} />
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  );
}

const sheetItemClass = "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground disabled:opacity-50";

function SheetItem({ item }: { item: ActionsMenuItem }) {
  if (item.groups) {
    return <SheetSubmenu item={item} groups={item.groups} />;
  }

  return (
    <SheetClose asChild>
      <button
        type="button"
        disabled={item.disabled}
        aria-current={item.active || undefined}
        className={cn(sheetItemClass, item.destructive && "text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive")}
        onClick={item.onSelect}
      >
        <ItemLabel item={item} />
      </button>
    </SheetClose>
  );
}

function SheetSubmenu({ item, groups }: { item: ActionsMenuItem; groups: readonly ActionsMenuGroup[] }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <>
      <button
        type="button"
        disabled={item.disabled}
        aria-expanded={expanded}
        aria-controls={panelId}
        className={sheetItemClass}
        onClick={() => setExpanded(!expanded)}
      >
        <ItemLabel item={item} />
      </button>
      <div id={panelId} hidden={!expanded} className="ml-3 border-l pl-2">
        {expanded && <MenuGroups groups={groups} mobile />}
      </div>
    </>
  );
}

function ItemLabel({ item }: { item: ActionsMenuItem }) {
  const active = "active" in item && item.active;
  return (
    <>
      {item.icon && <span aria-hidden="true" className="shrink-0 [&_svg]:size-4">{item.icon}</span>}
      <span className={cn("min-w-0 flex-1", active && "font-semibold")}>{item.label}</span>
      {active && <Check aria-hidden="true" className="size-4 shrink-0" />}
    </>
  );
}
