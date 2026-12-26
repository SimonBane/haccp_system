import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { getApiErrorPresentation } from "@/lib/api/error-presentation";

/** For a failure told away from its control, which has to say what failed. */
export function useNotSavedToast(): (error: Error) => void {
  const t = useTranslations("NotificationMenu");
  const tErrors = useTranslations("ApiErrors");

  return (error) => {
    const { message, description } = getApiErrorPresentation(error, tErrors);
    toast.error(t("notSaved"), {
      description: [message, description].filter(Boolean).join(" "),
    });
  };
}
