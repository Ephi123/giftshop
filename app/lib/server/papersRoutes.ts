import { NextResponse, after } from "next/server";
import { isUuid } from "../services";
import { checkDocument, checkNote } from "../trust";
import { requireAdmin } from "./access";
import { ensureSchema } from "./db";
import { geminiConfigured, mayUseAi } from "./gemini";
import { checkIdDocument } from "./idCheck";
import { policyAgreed, policyNeeded } from "./sellerPolicy";
import { loadDocumentFile, loadOwnerDocuments, reviewDocuments, saveOwnerDocument, type OwnerKind } from "./trust";
import { redirectToPrivateFile } from "./storage";

// The papers routes (business licence and national ID) are the same for shop owners and
// service owners; only who may call them and which profile they belong to differ.

type Owner = { ok: true; ownerId: string } | { ok: false; response: NextResponse };

export function ownerPapersRoutes(kind: OwnerKind, requireOwner: () => Promise<Owner>) {
  return {
    async GET() {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      try {
        return NextResponse.json(await loadOwnerDocuments(owner.ownerId, kind), { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("[mesbo] Papers could not be loaded:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "Your papers could not be loaded." }, { status: 500 });
      }
    },
    async PUT(request: Request) {
      const owner = await requireOwner();
      if (!owner.ok) return owner.response;
      if (!(await policyAgreed(owner.ownerId, kind))) return policyNeeded();
      if (Number(request.headers.get("content-length") || 0) > 4_500_000) {
        return NextResponse.json({ error: "The PDF is too large: send one under 3 MB, or a photo instead." }, { status: 413 });
      }
      const checked = checkDocument(await request.json().catch(() => null));
      if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
      try {
        const saved = await saveOwnerDocument(owner.ownerId, kind, checked);
        if (typeof saved === "string") return NextResponse.json({ error: saved }, { status: 409 });
        // The AI looks at a new national ID after the answer is sent; the admin sees what it thought.
        if (checked.kind === "national_id" && geminiConfigured() && mayUseAi("id-check", owner.ownerId)) {
          after(() => checkIdDocument(owner.ownerId));
        }
        return NextResponse.json(saved);
      } catch (error) {
        console.error("[mesbo] Paper could not be saved:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "Your paper could not be saved. Please try again." }, { status: 500 });
      }
    },
  };
}

export function adminPapersRoutes(kind: OwnerKind) {
  const notFound = kind === "shop" ? "Shop owner not found." : "Service owner not found.";
  return {
    async GET(request: Request, context: { params: Promise<{ id: string }> }) {
      const access = await requireAdmin(kind === "shop" ? "shops" : "services");
      if (!access.ok) return access.response;
      const { id } = await context.params;
      const paper = new URL(request.url).searchParams.get("kind");
      if (!isUuid(id) || (paper !== "licence" && paper !== "national_id")) return NextResponse.json({ error: "Paper not found." }, { status: 404 });
      await ensureSchema();
      const file = await loadDocumentFile(id, paper);
      if (!file) return NextResponse.json({ error: "Paper not found." }, { status: 404 });
      const extension = file.content_type === "application/pdf" ? "pdf" : "jpg";
      // In Cloudflare R2: the admin's browser is sent on to a link that works for a few minutes.
      if (!file.data_base64 && file.storage_key) {
        return redirectToPrivateFile(file.storage_key, { contentType: file.content_type, fileName: `${paper}.${extension}` });
      }
      return new NextResponse(Buffer.from(file.data_base64 || "", "base64"), {
        headers: {
          "Content-Type": file.content_type,
          // Shown in the browser, never run as a page.
          "Content-Disposition": `inline; filename="${paper}.${extension}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    },
    async PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
      const access = await requireAdmin(kind === "shop" ? "shops" : "services");
      if (!access.ok) return access.response;
      const { id } = await context.params;
      if (!isUuid(id)) return NextResponse.json({ error: notFound }, { status: 404 });
      const body = await request.json().catch(() => null) as { approve?: unknown; note?: unknown; aiCheck?: unknown } | null;
      // The admin asks the AI to look at the national ID (again).
      if (body?.aiCheck === true) {
        if (!geminiConfigured()) return NextResponse.json({ error: "The AI check is off: set GEMINI_API_KEY in .env.local." }, { status: 409 });
        if (!mayUseAi("id-check-admin", access.session.user.id)) return NextResponse.json({ error: "Too many AI checks just now. Try again in a few minutes." }, { status: 429 });
        await ensureSchema();
        const result = await checkIdDocument(id);
        if (!result) return NextResponse.json({ error: "There's no national ID to check." }, { status: 404 });
        return NextResponse.json({ ai: result });
      }
      let answer: { approve: true } | { note: string };
      if (body?.approve === true) answer = { approve: true };
      else {
        const note = checkNote(body?.note);
        if (!note) return NextResponse.json({ error: "Tell the owner what is wrong with their papers (5–500 characters)." }, { status: 400 });
        answer = { note };
      }
      try {
        await ensureSchema();
        const result = await reviewDocuments(id, kind, answer);
        if (result === "missing") return NextResponse.json({ error: notFound }, { status: 404 });
        if (result === "not-ready") return NextResponse.json({ error: "These papers aren't waiting for you. Look again." }, { status: 409 });
        return NextResponse.json({ updated: true });
      } catch (error) {
        console.error("[mesbo] Papers could not be answered:", error instanceof Error ? error.message : error);
        return NextResponse.json({ error: "The answer could not be saved." }, { status: 500 });
      }
    },
  };
}
