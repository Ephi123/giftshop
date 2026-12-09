import { cookies } from "next/headers";
import { isLang, LANG_COOKIE, translator, type Lang } from "./index";

/** The visitor's chosen language, for server components. */
export async function getLang(): Promise<Lang> {
  const value = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(value) ? value : "en";
}

export async function getTranslator() {
  return translator(await getLang());
}
