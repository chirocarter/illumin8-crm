// PUBLIC page — what people see when they scan a campaign QR code. No login,
// mobile-first, styled like a mini landing page. Seven form variants:
//   patient      → new-patient sign-up (lead)
//   partnership  → a business that wants to partner (account + contact + lead)
//   lunch        → a business interested in a lunch & learn (account + contact + lead)
//   contact      → general contact: name, phone, email, "already a patient?",
//                  optional question (lead)
//   screening    → "yes, I'll take part in the spinal health screening at
//                  <event>": name, phone, email, current symptoms (lead)
//   screening_slots → the same, plus one 10-minute window (lead + booking on
//                  the campaign's time sheet); a waitlist when every window is full
//   bundle       → "Learn More or Book $50": two choices. Book now → the $50
//                  Stripe checkout (then scheduling); Learn more first → a
//                  contact form (lead). Offer copy: lib/bundle-offer.ts
//
// Both screening forms can be shown in English or Spanish: an English | Español
// toggle in the hero, or a link with ?lang=es. Same campaign, same windows and
// same capacity either way; copy lives in lib/join-i18n.ts.
//
// Both screening forms open with a sample neck EMG read-out (NeckScanPreview)
// so people see what the screening is before they sign up.
//
// LAYOUT RULES, both learned on real phones:
//   • On a phone the form fills the screen edge to edge. The floating card with
//     gutters only appears from the sm breakpoint up, where there is room for it.
//   • Every field is 16px text. iPhone Safari zooms in on focus for anything
//     smaller, which pushes the page wider than the screen and makes it scroll
//     side to side — the exact thing this page must never do.
import { notFound } from "next/navigation";
import { db, schema as s } from "@/db";
import { eq } from "drizzle-orm";
import { Icon } from "@/components/icons";
import { NeckScanPreview } from "@/components/NeckScanPreview";
import { BundleGraphic, LearnMoreIntro } from "@/components/BundleOffer";
import { BUNDLE_OFFER } from "@/lib/bundle-offer";
import {
  normalizePublicForm, isScreeningForm, PARTNERSHIP_INTERESTS, SCREENING_SYMPTOMS, type PublicFormType,
} from "@/lib/taxonomy";
import { screeningState, type ScreeningState } from "@/lib/screening-intake";
import { fmtSlotTime } from "@/lib/screening";
import { submitPublicLead } from "./actions";
import { parseLang, SCREENING_COPY, symptomLabel, fmtDateFor, timeFor } from "@/lib/join-i18n";

export const metadata = { title: "Illumin8 Chiropractic" };
export const dynamic = "force-dynamic";

const EMPLOYEE_RANGES = ["1–5", "6–15", "16–50", "50+"];
const TIMEFRAMES = ["This month", "Next 1–2 months", "Just exploring"];

const CONFIG: Record<PublicFormType, { headline: string; sub: string; cta: string; privacy: string }> = {
  patient: {
    headline: "Book your first visit",
    sub: "Leave your details and we'll reach out to get you scheduled.",
    cta: "Sign me up",
    privacy: "We'll only use this to contact you about your visit. No spam.",
  },
  partnership: {
    headline: "Let's partner up",
    sub: "Tell us about your business — we'll find the right fit together.",
    cta: "Start the conversation",
    privacy: "We'll only use this to reach out about partnering. No spam.",
  },
  lunch: {
    headline: "Bring a lunch & learn to your team",
    sub: "A free, catered wellness session for your workplace.",
    cta: "Count us in",
    privacy: "We'll only use this to plan your lunch & learn. No spam.",
  },
  contact: {
    headline: "Get in touch",
    sub: "Leave your details and someone from our team will reach out.",
    cta: "Send",
    privacy: "We'll only use this to get back to you. No spam.",
  },
  // Screening subs are replaced with the event's own name when there is one.
  screening: {
    headline: "Spinal Health Screening",
    sub: "Sign up for our upcoming screening — it takes a minute.",
    cta: "Count me in",
    privacy: "We'll only use this to plan your screening and follow up. No spam.",
  },
  screening_slots: {
    headline: "Spinal Health Screening",
    sub: "Pick a time for your screening — it takes a minute.",
    cta: "Reserve my time",
    privacy: "We'll only use this to plan your screening and follow up. No spam.",
  },
  // "Learn More or Book $50": the CTA and privacy line belong to the learn-more
  // form; booking leaves this page for Stripe.
  bundle: {
    headline: `Your first two visits, $${BUNDLE_OFFER.price}`,
    sub: "Chiropractic care that starts with a complete look at your spine — then your first adjustment.",
    cta: "Reach out to me",
    privacy: "We'll only use this to get back to you. No spam.",
  },
};

// text-base (16px) is load-bearing, not a style choice: below 16px iPhone
// Safari zooms the page on focus and the form starts scrolling sideways.
const inputCls =
  "block w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-base text-neutral-900 outline-none transition-shadow placeholder:text-neutral-400 focus:border-[#d97706] focus:ring-2 focus:ring-[#fdf3e3]";
const labelCls = "mb-1.5 block text-[0.8rem] font-medium text-neutral-500";

export default async function JoinPage({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string; lang?: string }>;
}) {
  const { token } = await params;
  const { error, lang: langParam } = await searchParams;
  const campaign = await db.query.campaigns.findFirst({ where: eq(s.campaigns.publicToken, token) });
  if (!campaign || campaign.status === "Completed") notFound();

  const formType = normalizePublicForm(campaign.publicForm);
  const isBusiness = formType === "partnership" || formType === "lunch";
  const cfg = CONFIG[formType];
  const locations = await db.query.locations.findMany({ where: eq(s.locations.active, true) });
  // The patient form is used across many channels (gyms, restaurants, events),
  // so it keeps a clean universal title. Business forms lead with the campaign's
  // offer line ("Drop a card, win team lunch"), which is written as a headline.
  const headline = isBusiness ? (campaign.offer?.trim() || cfg.headline) : cfg.headline;

  const isContact = formType === "contact";
  const isBundle = formType === "bundle";
  // The learn-more half of the bundle form collects what the contact form does.
  const contactLike = isContact || isBundle;
  // The campaign's own city only — a printout in Albuquerque shouldn't offer
  // another market's clinics.
  const cityLocations = locations.filter((l) => !campaign.cityId || l.cityId === campaign.cityId);
  const isScreening = isScreeningForm(formType);
  const screening: ScreeningState | null = isScreening ? await screeningState(campaign) : null;
  const windows = screening?.windows ?? [];
  const openWindows = windows.filter((w) => !w.full).length;
  // Every window taken: still take their details, as a waitlist.
  const waitlist = formType === "screening_slots" && windows.length > 0 && openWindows === 0;
  const eventName = screening?.event?.name ?? null;
  // Only the screening forms are translated; every other form stays English.
  const lang = isScreening ? parseLang(langParam) : "en";
  const tx = SCREENING_COPY[lang];

  const chips = isScreening
    ? [
        ...(screening?.date ? [fmtDateFor(screening.date, lang)] : []),
        ...(screening?.event?.locationText ? [screening.event.locationText.slice(0, 40)] : []),
        windows.length ? tx.chipSlots : tx.chipQuick,
      ]
    : isContact
    ? ["Takes 30 seconds", "No spam"]
    : [
        `${locations.length} ABQ location${locations.length === 1 ? "" : "s"}`,
        "2-minute sign-up",
        "No spam",
      ];
  const sub = !isScreening ? cfg.sub
    : eventName ? tx.atEvent(eventName)
    : formType === "screening_slots" ? tx.subSlots : tx.subInterest;
  const title = isScreening ? tx.headline : headline;
  const cta = waitlist ? tx.ctaWaitlist
    : !isScreening ? cfg.cta
    : formType === "screening_slots" ? tx.ctaSlots : tx.ctaInterest;
  const errorText =
    error === "slot" ? tx.errSlot
    : error === "pick" ? tx.errPick
    : isScreening ? tx.errMissing
    : contactLike ? "Please add your first name and a phone number."
    : isBusiness ? "Please add your business name, your name, and a phone number or email."
    : "Please add your name and a phone number or email.";

  return (
    <div lang={lang} className="min-h-screen w-full overflow-x-hidden bg-white sm:flex sm:items-start sm:justify-center sm:bg-gradient-to-b sm:from-[#fff7ed] sm:to-[#f4f4f5] sm:px-4 sm:py-8">
      <div className="min-h-screen w-full overflow-hidden bg-white sm:min-h-0 sm:max-w-md sm:rounded-[1.75rem] sm:shadow-[0_10px_40px_-8px_rgba(180,83,9,0.25)]">
        {/* Hero */}
        <div className="relative overflow-hidden bg-gradient-to-br from-brand-from to-brand-to px-6 pb-8 pt-9 text-center text-white">
          <div aria-hidden className="pointer-events-none absolute -top-20 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full bg-white/20 blur-2xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-10 h-40 w-40 rounded-full bg-black/10 blur-2xl" />
          {isScreening && (
            // Language toggle. Plain links, so it works before any JS loads and
            // a Spanish link can be shared on its own (?lang=es).
            <nav aria-label="Language / Idioma" className="relative mx-auto -mt-4 mb-4 flex w-fit rounded-full bg-black/15 p-0.5 text-xs font-semibold ring-1 ring-white/30">
              {([["en", "English", `/join/${token}`], ["es", "Español", `/join/${token}?lang=es`]] as const).map(([code, label, href]) => (
                <a key={code} href={href} lang={code} hrefLang={code} aria-current={lang === code ? "true" : undefined}
                  className={`rounded-full px-3 py-1.5 transition-colors ${lang === code ? "bg-white text-[#b45309] shadow-sm" : "text-white/90 hover:text-white"}`}>
                  {label}
                </a>
              ))}
            </nav>
          )}
          <span className="relative mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/40 backdrop-blur-sm">
            <Icon name="sunrise" className="h-8 w-8" />
          </span>
          <p className="relative text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-white/85">Illumin8 Chiropractic</p>
          <h1 className="relative mx-auto mt-2 max-w-xs break-words text-[1.55rem] font-bold leading-[1.15] tracking-tight">{title}</h1>
          <p className="relative mx-auto mt-2.5 max-w-xs break-words text-sm text-white/90">{sub}</p>
          {isBundle ? (
            // The two choices, up front. Each jumps to its own section below.
            <div className="relative mx-auto mt-5 grid max-w-xs grid-cols-2 gap-2">
              <a href="#book" className="rounded-full bg-white px-3 py-2.5 text-sm font-semibold text-[#b45309] shadow-sm transition-transform active:scale-[0.98]">
                Book now · ${BUNDLE_OFFER.price}
              </a>
              <a href="#learn" className="rounded-full bg-white/15 px-3 py-2.5 text-sm font-semibold text-white ring-1 ring-white/40 transition-transform active:scale-[0.98]">
                Learn more first
              </a>
            </div>
          ) : (
            <div className="relative mt-4 flex flex-wrap justify-center gap-1.5">
              {chips.map((c) => (
                <span key={c} className="rounded-full bg-white/15 px-2.5 py-1 text-[0.7rem] font-medium ring-1 ring-white/25">{c}</span>
              ))}
            </div>
          )}
        </div>

        {/* Screening forms show what the screening is before asking for a yes. */}
        {isScreening && !screening?.closed && <NeckScanPreview lang={lang} />}

        {/* Option 1: book the bundle now — pay through Stripe, then schedule. */}
        {isBundle && (
          <section id="book" className="scroll-mt-4 px-5 pt-6 sm:px-6">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-[#b45309]">Option 1 · Book now</p>
            <h2 className="mt-1 text-[1.15rem] font-bold leading-snug tracking-tight text-neutral-900">
              Take advantage of the ${BUNDLE_OFFER.price} two-visit bundle
            </h2>
            <p className="mt-1.5 text-[0.9rem] leading-relaxed text-neutral-600">
              Our ${BUNDLE_OFFER.regularPrice} new-patient chiropractic bundle, for ${BUNDLE_OFFER.price}: {BUNDLE_OFFER.summary}
            </p>
            <div className="mt-3"><BundleGraphic /></div>
            <a href={BUNDLE_OFFER.bookingUrl}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-[#d97706] py-3.5 text-[0.95rem] font-semibold text-white shadow-sm transition-all hover:bg-[#b45309] active:scale-[0.99]">
              Book my ${BUNDLE_OFFER.price} bundle <span aria-hidden>→</span>
            </a>
            <p className="mt-2 text-center text-xs text-neutral-500">
              Secure checkout with Stripe. After you pay, you&rsquo;ll choose your location and a time.
            </p>
          </section>
        )}

        {/* Option 2: not ready to book — what we do, then the contact form. */}
        {isBundle && (
          <>
            <div className="mx-5 mt-7 flex items-center gap-3 text-xs font-medium uppercase tracking-[0.14em] text-neutral-400 sm:mx-6">
              <span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" />
            </div>
            <LearnMoreIntro />
          </>
        )}

        {screening?.closed ? (
          <div className="px-6 pb-10 pt-8 text-center">
            <p className="text-base font-semibold text-neutral-900">
              {screening.closed === "canceled" ? tx.closedCanceled : tx.closedPast}
            </p>
            <p className="mt-1.5 text-sm text-neutral-500">{tx.closedBody}</p>
          </div>
        ) : (
        /* Form */
        <form action={submitPublicLead} className={`space-y-3.5 px-5 pb-8 sm:px-6 sm:pb-7 ${isBundle ? "pt-3" : "pt-6"}`}>
          <input type="hidden" name="token" value={token} />
          {isScreening && <input type="hidden" name="lang" value={lang} />}
          {/* honeypot — hidden from humans */}
          <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden
            className="absolute -left-[9999px] h-0 w-0 opacity-0" />

          {/* Screening forms open with the yes they're giving. Required. */}
          {isScreening && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 transition-colors has-checked:border-[#d97706] has-checked:bg-[#fdf3e3]">
              <input type="checkbox" name="confirm" value="yes" required className="mt-0.5 h-5 w-5 shrink-0 accent-[#d97706]" />
              <span className="text-[0.95rem] text-neutral-800">
                {tx.confirmLead}
                {eventName ? <> {tx.confirmAt} <strong className="font-semibold">{eventName}</strong></> : tx.confirmNoEvent}.
              </span>
            </label>
          )}

          {isBusiness && (
            <label className="block">
              <span className={labelCls}>Business name *</span>
              <input name="businessName" required className={inputCls} autoComplete="organization" placeholder="e.g. Zia Title & Escrow" />
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>{isBusiness ? "Your first name *" : isScreening ? tx.firstName : "First name *"}</span>
              <input name="firstName" required className={inputCls} autoComplete="given-name" />
            </label>
            <label className="block">
              <span className={labelCls}>{isScreening ? tx.lastName : "Last name"}</span>
              <input name="lastName" required={isScreening} className={inputCls} autoComplete="family-name" />
            </label>
          </div>

          {isBusiness && (
            <label className="block">
              <span className={labelCls}>Your role</span>
              <input name="role" className={inputCls} placeholder="Owner, HR, office manager…" autoComplete="organization-title" />
            </label>
          )}

          {/* Stacked on a phone: side by side, an email address has ~140px. */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-3">
            <label className="block">
              <span className={labelCls}>{isScreening ? tx.phone : contactLike ? "Phone *" : "Phone"}</span>
              <input name="phone" type="tel" required={contactLike || isScreening} inputMode="tel"
                className={inputCls} autoComplete="tel" placeholder="(505) 555-0123" />
            </label>
            <label className="block">
              <span className={labelCls}>{isScreening ? tx.email : "Email"}</span>
              <input name="email" type="email" inputMode="email" className={inputCls} autoComplete="email" />
            </label>
          </div>

          {/* The whole row is the tap target, not just the 20px box. */}
          {isContact && (
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 transition-colors has-checked:border-[#d97706] has-checked:bg-[#fdf3e3]">
              <input type="checkbox" name="existingPatient" value="yes" className="h-5 w-5 shrink-0 accent-[#d97706]" />
              <span className="text-[0.95rem] text-neutral-800">I&rsquo;m already an Illumin8 patient</span>
            </label>
          )}

          {isBundle && cityLocations.length > 0 && (
            <label className="block">
              <span className={labelCls}>Closest location (optional)</span>
              <select name="preferredLocationId" defaultValue="" className={inputCls}>
                <option value="">Not sure yet</option>
                {cityLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}

          {contactLike && (
            <label className="block">
              <span className={labelCls}>{isBundle ? "Anything you'd like to know? (optional)" : "Questions or comments (optional)"}</span>
              <textarea name="message" rows={3} maxLength={1000} className={inputCls}
                placeholder={isBundle ? "e.g. Does insurance cover it? What happens at the first visit?" : "Anything you'd like us to know?"} />
            </label>
          )}

          {isScreening && (
            <fieldset>
              <legend className={labelCls}>{tx.symptomsLegend}</legend>
              <div className="flex flex-wrap gap-2">
                {SCREENING_SYMPTOMS.map((sym) => (
                  <label key={sym} className="cursor-pointer">
                    <input type="checkbox" name="symptom" value={sym} className="peer sr-only" />
                    <span className="block rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-sm text-neutral-700 transition-colors peer-checked:border-[#d97706] peer-checked:bg-[#fdf3e3] peer-checked:text-[#b45309] peer-focus-visible:ring-2 peer-focus-visible:ring-[#fdf3e3]">
                      {symptomLabel(sym, lang)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {formType === "screening_slots" && windows.length > 0 && (waitlist ? (
            <p className="rounded-xl bg-[#fef7e8] px-3.5 py-2.5 text-sm text-[#b45309]">
              {tx.waitlistNote}
            </p>
          ) : (
            <fieldset>
              <legend className={labelCls}>{tx.pickLegend}</legend>
              <p className="-mt-0.5 mb-2 text-xs text-neutral-500">
                {screening?.date ? `${fmtDateFor(screening.date, lang)} · ` : ""}{tx.openCount(openWindows, windows.length)}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {windows.map((w) => (
                  <label key={w.start} className={w.full ? "cursor-not-allowed" : "cursor-pointer"}>
                    <input type="radio" name="slot" value={w.start} required disabled={w.full} className="peer sr-only" />
                    <span className="block rounded-xl border border-neutral-200 bg-white px-1 py-2 text-center text-sm font-medium text-neutral-800 transition-colors peer-checked:border-[#d97706] peer-checked:bg-[#fdf3e3] peer-checked:text-[#b45309] peer-focus-visible:ring-2 peer-focus-visible:ring-[#fdf3e3] peer-disabled:border-neutral-100 peer-disabled:bg-neutral-50 peer-disabled:text-neutral-400">
                      {timeFor(fmtSlotTime(w.start), lang)}
                      {w.full && <span className="block text-[0.65rem] font-normal">{tx.full}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          {formType === "patient" && (
            <label className="block">
              <span className={labelCls}>Preferred location</span>
              <select name="preferredLocationId" defaultValue="" className={inputCls}>
                <option value="">No preference</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}

          {formType === "partnership" && (
            <>
              <div>
                <span className={labelCls}>What kind of partnership interests you?</span>
                <div className="flex flex-wrap gap-2">
                  {PARTNERSHIP_INTERESTS.map((i) => (
                    <label key={i} className="cursor-pointer">
                      <input type="checkbox" name="interest" value={i} className="peer sr-only" />
                      <span className="block rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-sm text-neutral-700 transition-colors peer-checked:border-[#d97706] peer-checked:bg-[#fdf3e3] peer-checked:text-[#b45309] peer-focus-visible:ring-2 peer-focus-visible:ring-[#fdf3e3]">
                        {i}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className={labelCls}>Anything else? (optional)</span>
                <textarea name="message" rows={2} className={inputCls} placeholder="Tell us a bit about what you have in mind…" />
              </label>
            </>
          )}

          {formType === "lunch" && (
            <>
              <label className="block">
                <span className={labelCls}>How many people on your team?</span>
                <select name="employees" defaultValue="" className={inputCls}>
                  <option value="">Select…</option>
                  {EMPLOYEE_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelCls}>Room for a catered session? (break / conference room)</span>
                <select name="meetingSpace" defaultValue="" className={inputCls}>
                  <option value="">Select…</option>
                  <option>Yes</option>
                  <option>No</option>
                  <option>Not sure</option>
                </select>
              </label>
              <label className="block">
                <span className={labelCls}>When works? (optional)</span>
                <select name="timeframe" defaultValue="" className={inputCls}>
                  <option value="">Select…</option>
                  {TIMEFRAMES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
            </>
          )}

          {error && (
            <p className="rounded-xl bg-[#fef1f1] px-3.5 py-2.5 text-sm font-medium text-[#dc2626]">{errorText}</p>
          )}

          <button type="submit"
            className="w-full rounded-full bg-[#d97706] py-3.5 text-[0.95rem] font-semibold text-white shadow-sm transition-all hover:bg-[#b45309] active:scale-[0.99]">
            {cta}
          </button>
          <p className="pt-0.5 text-center text-xs text-neutral-400">{isScreening ? tx.privacy : cfg.privacy}</p>
        </form>
        )}
      </div>
    </div>
  );
}
