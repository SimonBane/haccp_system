"use client";

import { BellIcon, XIcon, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { MobileFormSheet } from "@/components/ui/responsive-form-dialog";
import { NotificationsSection } from "@/features/notification-settings/components/notifications-section";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

type Section = {
  id: string;
  icon: LucideIcon;
  titleKey: "sections.notifications";
  Component: ComponentType;
};

const SECTIONS: [Section, ...Section[]] = [
  {
    id: "notifications",
    icon: BellIcon,
    titleKey: "sections.notifications",
    Component: NotificationsSection,
  },
];

function SectionBlock({
  section: { titleKey, Component },
  headingClassName,
}: {
  section: Section;
  headingClassName: string;
}) {
  const t = useTranslations("Settings");
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className={headingClassName}>
        {t(titleKey)}
      </h3>
      <Component />
    </section>
  );
}

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("Settings");
  const isMobile = useIsMobile();
  const [sectionId, setSectionId] = useState(SECTIONS[0].id);
  const active = SECTIONS.find(({ id }) => id === sectionId) ?? SECTIONS[0];

  if (isMobile) {
    return (
      <MobileFormSheet
        open={open}
        onOpenChange={onOpenChange}
        title={t("title")}
        closeLabel={t("close")}
      >
        <div className="flex flex-col gap-6 pb-[env(safe-area-inset-bottom)]">
          {SECTIONS.map((section) => (
            <SectionBlock
              key={section.id}
              section={section}
              headingClassName="font-semibold"
            />
          ))}
        </div>
      </MobileFormSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-150 gap-0 overflow-hidden p-0 sm:max-w-[min(47.5rem,calc(100%-2rem))]"
      >
        <div className="flex w-49 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-2.5 text-sidebar-foreground">
          <DialogTitle className="px-2.5 pt-2.5 text-base font-semibold">
            {t("title")}
          </DialogTitle>
          <nav className="flex flex-col gap-0.5">
            {SECTIONS.map(({ id, icon: Icon, titleKey }) => (
              <Button
                key={id}
                type="button"
                variant="ghost"
                aria-current={id === active.id ? "page" : undefined}
                className={cn(
                  "h-(--control-h) justify-start",
                  id === active.id && "bg-sidebar-accent",
                )}
                onClick={() => setSectionId(id)}
              >
                <Icon />
                {t(titleKey)}
              </Button>
            ))}
          </nav>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon-lg"
                className="m-2.5 self-end"
                aria-label={t("close")}
              />
            }
          >
            <XIcon />
          </DialogClose>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            {/* The list beside it already shows the name. */}
            <SectionBlock
              key={active.id}
              section={active}
              headingClassName="sr-only"
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
