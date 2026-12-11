/**
 * The client's own branding (logo + business name), remembered in this browser so the loading screen can show it
 * before `/auth/me` answers. Only the logo version and the name are stored; the image itself stays behind the API's
 * cookie auth (and the browser's private cache). Cleared on sign-out.
 */
const KEY = "eghai.brand";

export interface Brand { name: string; logo_version: string | null }

export function rememberBrand(b: Brand | null) {
  try {
    if (b) localStorage.setItem(KEY, JSON.stringify(b));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked: the loader just shows the eGhai logo */ }
}

export function recallBrand(): Brand | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Brand | null;
    return v && typeof v.name === "string" ? v : null;
  } catch {
    return null;
  }
}
