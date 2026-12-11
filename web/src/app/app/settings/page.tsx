import { redirect } from "next/navigation";

/** /app/settings has no page of its own: send people to the first settings screen. */
export default function SettingsIndex() {
  redirect("/app/settings/business");
}
