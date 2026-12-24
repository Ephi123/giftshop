import { ensureSchema, getDb } from "./db";
import { checkFooter, defaultFooter, type FooterContent } from "../siteFooter";

/** The footer Admin saved, or the built-in one. */
export async function loadFooter(): Promise<FooterContent> {
  await ensureSchema();
  const result = await getDb().query<{ content: unknown }>("SELECT content FROM site_footer WHERE id");
  const saved = result.rows[0] ? checkFooter(result.rows[0].content) : null;
  return saved && !("error" in saved) ? saved : defaultFooter;
}

export async function saveFooter(content: FooterContent): Promise<void> {
  await ensureSchema();
  await getDb().query(
    `INSERT INTO site_footer (id, content, updated_at) VALUES (true, $1, now())
     ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = now()`,
    [JSON.stringify(content)],
  );
}
