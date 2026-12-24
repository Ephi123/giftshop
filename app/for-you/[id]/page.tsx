"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import DeliveryLocationCard from "../../components/DeliveryLocationCard";
import { PreferenceToggles, usePreferences } from "../../components/Preferences";

// The recipient of a gift sent without a gift message opens this from the link in their
// "a gift is coming" SMS or Telegram (/m/<code>), and confirms where to deliver it.

type Summary = { recipientName: string; sender: string; editable: boolean };

function Bi({ am, en, as: Tag = "p" }: { am: string; en: string; as?: "p" | "h1" | "span" }) {
  return (
    <Tag className="bilingual">
      <span lang="am" className="bilingual-am">{am}</span>
      <span lang="en" className="bilingual-en">{en}</span>
    </Tag>
  );
}

export default function ForYouPage() {
  const params = useParams<{ id: string }>();
  const { t } = usePreferences();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch(`/api/recipient/${encodeURIComponent(params.id)}/location`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as Summary;
        if (active) setSummary(data);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [params.id]);

  const recipient = summary?.recipientName.trim().split(/\s+/)[0] || "";
  const sender = summary?.sender || "";
  let body;
  if (failed) {
    body = (
      <>
        <span className="recipient-emoji" aria-hidden="true">🔗</span>
        <Bi as="h1" am="ይህን ሊንክ መክፈት አልተቻለም" en="This link can't be opened here" />
        <Bi am="በኤስኤምኤስ ወይም በቴሌግራም የደረሰዎትን ሊንክ በዚህ ስልክ ይክፈቱ።" en="Open the link from your SMS or Telegram on this phone." />
      </>
    );
  } else if (!summary) {
    body = <Bi am="በመጫን ላይ…" en="Loading…" />;
  } else if (!summary.editable) {
    body = (
      <>
        <span className="recipient-emoji" aria-hidden="true">💝</span>
        <Bi as="h1" am={recipient ? `ሰላም ${recipient}! ስጦታዎ ደርሷል` : "ስጦታዎ ደርሷል"} en={recipient ? `Hello ${recipient}! Your gift has been delivered` : "Your gift has been delivered"} />
        <Bi am={sender ? `ከ${sender} በፍቅር።` : "በፍቅር የተላከ።"} en={sender ? `With love from ${sender}.` : "Sent with love."} />
      </>
    );
  } else {
    body = (
      <>
        <span className="recipient-emoji recipient-emoji-bounce" aria-hidden="true">🎁</span>
        <Bi as="h1" am={recipient ? `ሰላም ${recipient}! ስጦታ እየመጣልዎ ነው` : "ስጦታ እየመጣልዎ ነው!"} en={recipient ? `Hello ${recipient}! A gift is on its way to you` : "A gift is on its way to you!"} />
        <Bi am={sender ? `💝 ከ${sender} በፍቅር የተላከ ስጦታ ነው።` : "💝 በፍቅር የተላከ ስጦታ ነው።"} en={sender ? `💝 ${sender} sent it with love.` : "💝 Someone sent it with love."} />
        <ol className="gift-journey" aria-label={t("What happens next")}>
          <li className="active"><span aria-hidden="true">📍</span><Bi as="span" am="የሚደርስበትን ቦታ ያረጋግጡ" en="Confirm where to bring it" /></li>
          <li><span aria-hidden="true">🚚</span><Bi as="span" am="አድራሻዎ ላይ እናደርሳለን" en="We bring it to you" /></li>
        </ol>
      </>
    );
  }

  return (
    <main className="recipient-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> {t("A PRIVATE LITTLE SURPRISE")}</span>
        <PreferenceToggles />
      </header>
      <section className="recipient-card" aria-live="polite">{body}</section>
      {summary?.editable && <DeliveryLocationCard orderId={params.id} />}
      <footer className="recipient-footer">
        <a href="/">Mesob · መሶብ</a>
        <span>{t("Made with a little extra love")} <b>♥</b></span>
      </footer>
    </main>
  );
}
