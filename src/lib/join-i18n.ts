// English / Spanish copy for the public screening sign-up forms (/join/[token],
// screening and screening_slots) and their thank-you page.
//
// One form, two languages: the language is only a ?lang=es on the same link,
// so both views read and book the same campaign, the same 10-minute windows
// and the same capacity. Anything stored stays in English (symptom values,
// lead notes) so the CRM reads the same whichever language someone picked;
// only what people see is translated.
//
// Spanish uses "usted": it's a clinic talking to someone it hasn't met.
import { SCREENING_SYMPTOMS } from "./taxonomy";
import { SCREENING_SLOT_MINUTES } from "./screening";
import { fmtDate } from "./dates";

export type Lang = "en" | "es";

/** Only "es" switches; anything else (missing, junk) is English. */
export const parseLang = (v: unknown): Lang => (v === "es" ? "es" : "en");

/** "&lang=es" / "?lang=es" to carry Spanish through a redirect; empty for English. */
export const langQuery = (lang: Lang, first: "?" | "&") => (lang === "es" ? `${first}lang=es` : "");

type Symptom = (typeof SCREENING_SYMPTOMS)[number];

const SYMPTOMS_ES: Record<Symptom, string> = {
  "Back pain": "Dolor de espalda",
  "Neck pain": "Dolor de cuello",
  "Headaches or migraines": "Dolores de cabeza o migrañas",
  "Shoulder pain": "Dolor de hombro",
  "Sciatica or leg pain": "Ciática o dolor de pierna",
  "Numbness or tingling": "Entumecimiento u hormigueo",
  "Stiffness or limited movement": "Rigidez o movimiento limitado",
  "Posture concerns": "Problemas de postura",
  "Hip or knee pain": "Dolor de cadera o rodilla",
  "Jaw (TMJ) pain": "Dolor de mandíbula (ATM)",
};

export function symptomLabel(sym: Symptom, lang: Lang): string {
  return lang === "es" ? SYMPTOMS_ES[sym] : sym;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "Fri, Dec 18" / "viernes 18 de diciembre". */
export function fmtDateFor(iso: string | null | undefined, lang: Lang): string {
  if (lang === "en") return fmtDate(iso);
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d.getTime())) return "—";
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}

/** "9:00 AM" → "9:00 a.m." — works on fmtSlotTime / fmtSlotRange output. */
export function timeFor(label: string, lang: Lang): string {
  return lang === "es" ? label.replace(/AM/g, "a.m.").replace(/PM/g, "p.m.") : label;
}

export const SCREENING_COPY = {
  en: {
    headline: "Spinal Health Screening",
    subInterest: "Sign up for our upcoming screening — it takes a minute.",
    subSlots: "Pick a time for your screening — it takes a minute.",
    atEvent: (name: string) => `at ${name}`,
    chipSlots: `${SCREENING_SLOT_MINUTES}-minute times`,
    chipQuick: "Takes 1 minute",
    ctaInterest: "Count me in",
    ctaSlots: "Reserve my time",
    ctaWaitlist: "Join the waitlist",
    privacy: "We'll only use this to plan your screening and follow up. No spam.",
    errSlot: "Sorry — that time was just taken. Please pick another.",
    errPick: "Please pick a time for your screening.",
    errMissing: "Please confirm you'd like to take part, and add your first and last name and a phone number.",
    closedCanceled: "This screening was canceled.",
    closedPast: "This screening has already taken place.",
    closedBody: "Sign-ups are closed. Thanks for your interest!",
    confirmLead: "Yes — I’d like to take part in the spinal health screening",
    confirmAt: "at",
    confirmNoEvent: " you're holding",
    firstName: "First name *",
    lastName: "Last name *",
    phone: "Phone *",
    email: "Email",
    symptomsLegend: "Are you dealing with any of these right now? (optional)",
    waitlistNote: "Every time is taken right now. Leave your details and we’ll add you to the waitlist.",
    pickLegend: `Pick a ${SCREENING_SLOT_MINUTES}-minute time *`,
    openCount: (open: number, total: number) => `${open} of ${total} times open`,
    full: "Full",
  },
  es: {
    headline: "Evaluación de salud de la columna",
    subInterest: "Inscríbase para nuestra próxima evaluación. Solo toma un minuto.",
    subSlots: "Elija un horario para su evaluación. Solo toma un minuto.",
    atEvent: (name: string) => `en ${name}`,
    chipSlots: `Horarios de ${SCREENING_SLOT_MINUTES} minutos`,
    chipQuick: "Toma 1 minuto",
    ctaInterest: "Quiero participar",
    ctaSlots: "Reservar mi horario",
    ctaWaitlist: "Unirme a la lista de espera",
    privacy: "Solo usaremos estos datos para organizar su evaluación y darle seguimiento. Nada de spam.",
    errSlot: "Lo sentimos, alguien acaba de tomar ese horario. Por favor elija otro.",
    errPick: "Por favor elija un horario para su evaluación.",
    errMissing: "Por favor confirme que desea participar y escriba su nombre, su apellido y un número de teléfono.",
    closedCanceled: "Esta evaluación fue cancelada.",
    closedPast: "Esta evaluación ya se realizó.",
    closedBody: "Las inscripciones están cerradas. ¡Gracias por su interés!",
    confirmLead: "Sí, quiero participar en la evaluación de salud de la columna",
    confirmAt: "en",
    confirmNoEvent: " que están organizando",
    firstName: "Nombre *",
    lastName: "Apellido *",
    phone: "Teléfono *",
    email: "Correo electrónico",
    symptomsLegend: "¿Tiene alguna de estas molestias en este momento? (opcional)",
    waitlistNote: "Por ahora todos los horarios están ocupados. Deje sus datos y lo anotaremos en la lista de espera.",
    pickLegend: `Elija un horario de ${SCREENING_SLOT_MINUTES} minutos *`,
    openCount: (open: number, total: number) => `${open} de ${total} horarios disponibles`,
    full: "Lleno",
  },
} as const;

export const SCAN_COPY = {
  en: {
    kicker: "What you’ll get",
    title: "A neck scan, vertebra by vertebra",
    sample: "Sample read-out",
    aria: "Sample neck EMG read-out: a bar on the left and right of each vertebra from C1 to C7, coloured normal, mild, moderate or high.",
    levels: ["Normal", "Mild", "Moderate", "High"],
    body: [
      "Surface EMG sensors rest lightly on the skin — no needles — and measure muscle tension on each side of your neck, at every vertebra from ",
      "C1 to C7",
      ". You’ll see your own results right there, and we’ll walk you through them.",
    ],
  },
  es: {
    kicker: "Lo que recibirá",
    title: "Un escaneo del cuello, vértebra por vértebra",
    sample: "Resultado de ejemplo",
    aria: "Resultado de ejemplo de una EMG del cuello: una barra a la izquierda y otra a la derecha de cada vértebra, de la C1 a la C7, en colores para normal, leve, moderado o alto.",
    levels: ["Normal", "Leve", "Moderado", "Alto"],
    body: [
      "Unos sensores de EMG de superficie se colocan suavemente sobre la piel, sin agujas, y miden la tensión muscular en cada lado del cuello, en cada vértebra de la ",
      "C1 a la C7",
      ". Verá sus resultados ahí mismo y se los explicaremos paso a paso.",
    ],
  },
} as const;

export const THANKS_COPY = {
  en: {
    signup: { title: "You're on the list!", body: "Thanks for signing up — someone from Illumin8 Chiropractic will reach out shortly to get you scheduled." },
    contact: { title: "Thanks — we got it!", body: "Someone from Illumin8 Chiropractic will be in touch soon." },
    screening: { title: "You're signed up!", body: "Thanks — someone from Illumin8 Chiropractic will be in touch with your screening details." },
    waitlist: { title: "You're on the waitlist", body: "Every screening time was taken, so we've added you to the waitlist. We'll reach out if a spot opens up." },
    slotLead: "Your screening time is",
    slotTail: "We’ll see you there!",
  },
  es: {
    signup: { title: "¡Listo, ya quedó inscrito!", body: "Gracias por inscribirse. Alguien de Illumin8 Chiropractic se comunicará con usted pronto para darle una cita." },
    contact: { title: "¡Gracias, recibimos su mensaje!", body: "Alguien de Illumin8 Chiropractic se comunicará con usted pronto." },
    screening: { title: "¡Su inscripción está confirmada!", body: "Gracias. Alguien de Illumin8 Chiropractic se comunicará con usted con los detalles de su evaluación." },
    waitlist: { title: "Quedó en la lista de espera", body: "Todos los horarios de la evaluación estaban ocupados, así que lo anotamos en la lista de espera. Le avisaremos si se libera un lugar." },
    slotLead: "Su horario para la evaluación es",
    slotTail: "¡Nos vemos ahí!",
  },
} as const;
