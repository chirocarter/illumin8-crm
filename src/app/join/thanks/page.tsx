import { Icon } from "@/components/icons";
import { fmtSlotRange } from "@/lib/screening";
import { parseLang, THANKS_COPY, fmtDateFor, timeFor } from "@/lib/join-i18n";

export const metadata = { title: "Thanks! · Illumin8 Chiropractic" };

// The general contact form isn't a sign-up to be scheduled, and a screening
// sign-up may come with a booked time, so each gets its own wording. Every
// other form keeps the original copy. ?lang=es comes from the Spanish view of
// a screening form; copy for both languages is in lib/join-i18n.ts.

/** Only a well-formed window start is ever shown back — the URL is not trusted. */
const SLOT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/;

export default async function ThanksPage({ searchParams }: { searchParams: Promise<{ f?: string; t?: string; w?: string; lang?: string }> }) {
  const { f, t, w, lang: langParam } = await searchParams;
  const lang = parseLang(langParam);
  const COPY = THANKS_COPY[lang];
  const slot = f === "screening" && t && SLOT.test(t) ? t : null;
  const slotTime = slot ? timeFor(fmtSlotRange(slot), lang) : "";
  const copy = f === "contact" ? COPY.contact
    : f === "screening" ? (w === "1" ? COPY.waitlist : COPY.screening)
    : COPY.signup;
  return (
    <div lang={lang} className="flex min-h-screen items-center justify-center bg-canvas px-5">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-good-soft text-good">
          <Icon name="check" className="h-7 w-7" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight">{copy.title}</h1>
        {slot ? (
          <p className="mt-2 text-sm text-soft">
            {COPY.slotLead} <strong className="font-semibold text-ink">{fmtDateFor(slot, lang)} · {slotTime}</strong>
            {/* "a.m." already ends in a period; don't print a second one. */}
            {slotTime.endsWith(".") ? "" : "."} {COPY.slotTail}
          </p>
        ) : (
          <p className="mt-2 text-sm text-soft">{copy.body}</p>
        )}
      </div>
    </div>
  );
}
