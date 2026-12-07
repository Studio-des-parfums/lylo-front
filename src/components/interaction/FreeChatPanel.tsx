"use client";

import { useEffect, useRef, useState } from "react";
import MaterialIcon from "@/components/ui/MaterialIcon";
import { useSession } from "@/context/SessionContext";
import { useTranslation } from "@/i18n/LanguageContext";

/** Texte qui s'écrit lettre par lettre ; remonté (key) à chaque nouveau texte pour rejouer l'animation. */
function Typewriter({ text, speed = 70 }: { text: string; speed?: number }) {
  return <TypewriterRun key={text} text={text} speed={speed} />;
}

function TypewriterRun({ text, speed }: { text: string; speed: number }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      setCount((c) => {
        if (c + 1 >= text.length) clearInterval(id);
        return Math.min(c + 1, text.length);
      });
    }, speed);
    return () => clearInterval(id);
  }, [text, speed]);
  const typing = count < text.length;
  return (
    <span>
      {text.slice(0, count)}
      {typing && <span className="inline-block w-[2px] h-[1em] align-[-0.15em] ml-0.5 bg-primary/60 animate-pulse" />}
    </span>
  );
}

/** Anneau d'avancement : quelle part des informations nécessaires est déjà connue. */
function ProgressRing({ value, label }: { value: number; label: string }) {
  const size = 88;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - Math.max(0, Math.min(100, value)) / 100);
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-primary/10" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            className="stroke-primary transition-[stroke-dashoffset] duration-700 ease-out"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-primary tabular-nums">
          {value}%
        </span>
      </div>
      <span className="text-[10px] uppercase tracking-[0.2em] text-primary/60 font-bold">{label}</span>
    </div>
  );
}

function Card({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-primary/15 bg-white/70 backdrop-blur-sm shadow-[0_8px_30px_rgba(0,0,0,0.06)] p-4 sm:p-5 flex flex-col min-h-0">
      <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary mb-3 shrink-0">
        <MaterialIcon name={icon} className="text-base" />
        {title}
      </h4>
      {children}
    </section>
  );
}

export default function FreeChatPanel() {
  const { t } = useTranslation();
  const { profile, freeNotes, freeProgress } = useSession();
  const notesEndRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    notesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [freeNotes.length]);

  const yesNo = (v?: string) => (v === "oui" ? t("freeChat.yes") : v === "non" ? t("freeChat.no") : "");
  const detail = (flag?: string, value?: string) =>
    flag === "non" ? t("freeChat.none") : flag === "oui" ? value || "" : "";
  const isFeminine = profile.gender === "féminin";

  const rows: { key: string; label: string; value: string }[] = [
    { key: "first_name", label: t("freeChat.firstName"), value: profile.first_name || "" },
    {
      key: "gender",
      label: t("freeChat.gender"),
      value: profile.gender ? (isFeminine ? t("freeChat.feminine") : t("freeChat.masculine")) : "",
    },
    { key: "age", label: t("freeChat.age"), value: profile.age ? t("freeChat.years").replace("{age}", profile.age) : "" },
    ...(isFeminine ? [{ key: "pregnant", label: t("freeChat.pregnant"), value: yesNo(profile.pregnant) }] : []),
    { key: "dislikes", label: t("freeChat.dislikes"), value: detail(profile.has_disliked_notes, profile.disliked_notes) },
    { key: "allergies", label: t("freeChat.allergies"), value: detail(profile.has_allergies, profile.allergies) },
  ];

  return (
    <div className="w-full max-w-5xl flex-1 min-h-0 flex flex-col items-center gap-4 py-2">
      <ProgressRing value={freeProgress} label={t("freeChat.progressLabel")} />

      <div className="w-full grid grid-cols-1 md:grid-cols-[2fr_3fr] gap-4 flex-1 min-h-0">
        <Card icon="person" title={t("freeChat.profileTitle")}>
          <dl className="flex flex-col divide-y divide-primary/10">
            {rows.map((row) => (
              <div key={row.key} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-[11px] uppercase tracking-wider text-primary/50 font-semibold shrink-0">{row.label}</dt>
                <dd className="text-sm text-primary text-right">
                  {row.value ? <Typewriter text={row.value} /> : <span className="text-primary/25">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card icon="edit_note" title={t("freeChat.notesTitle")}>
          {freeNotes.length === 0 ? (
            <p className="text-sm text-primary/40 italic">{t("freeChat.notesEmpty")}</p>
          ) : (
            <ul className="flex flex-col gap-2.5 overflow-y-auto min-h-0 pr-1">
              {freeNotes.map((note, i) => (
                <li
                  key={i}
                  ref={i === freeNotes.length - 1 ? notesEndRef : undefined}
                  className="flex gap-2.5 text-sm leading-relaxed text-primary animate-[fadeIn_0.4s_ease-out]"
                >
                  <span className="mt-[0.55em] size-1.5 rounded-full bg-primary/50 shrink-0" />
                  <Typewriter text={note} speed={55} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
