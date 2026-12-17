import { NextResponse } from "next/server";
import { defaultCustomLook, isSaleTemplate, readCustomLook } from "../../../lib/saleTemplates";
import { requireAdmin } from "../../../lib/server/access";
import { ensureSchema } from "../../../lib/server/db";
import { hideHomeSale, listHomeSaleChoices, showHomeSale } from "../../../lib/server/ownSales";
import { isUuid } from "../../../lib/services";

// Admin → Holiday sale: which shops' and services' sales show at the top of the home page.
// GET: their sales now and coming. PUT { ownerId, kind, template, custom }: show one.
// DELETE { ownerId, kind }: take it off the home page (the owner's prices don't change).

type Body = { ownerId?: unknown; kind?: unknown; template?: unknown; custom?: unknown };

/** Makes the change (null: it went well), then answers with the list as it is now. */
async function answer(change: () => Promise<NextResponse | null>) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  try {
    await ensureSchema();
    return (await change()) ?? NextResponse.json(await listHomeSaleChoices(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[mesbo] Home page sales could not be changed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The sales could not be loaded or saved." }, { status: 500 });
  }
}

async function readSale(request: Request) {
  const body = await request.json().catch(() => null) as Body | null;
  if (!body || !isUuid(body.ownerId) || (body.kind !== "shop" && body.kind !== "service")) return null;
  return { ownerId: body.ownerId, kind: body.kind, body } as const;
}

const gone = () => NextResponse.json({ error: "This sale is over or was deleted." }, { status: 404 });

export const GET = () => answer(async () => null);

export const PUT = (request: Request) => answer(async () => {
  const sale = await readSale(request);
  if (!sale) return gone();
  const { template } = sale.body;
  const custom = sale.body.custom === undefined ? defaultCustomLook : readCustomLook(sale.body.custom);
  if (!isSaleTemplate(template) || !custom) return NextResponse.json({ error: "Choose one of the templates." }, { status: 400 });
  return (await showHomeSale(sale.ownerId, sale.kind, template, custom)) ? null : gone();
});

export const DELETE = (request: Request) => answer(async () => {
  const sale = await readSale(request);
  if (!sale) return gone();
  await hideHomeSale(sale.ownerId, sale.kind);
  return null;
});
