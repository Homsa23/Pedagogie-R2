import { useState } from "react";
import { CalendarCheck, CalendarDays, Download, FileUp, ListChecks, Scale } from "lucide-react";
import { downloadProtected, editionUrl, r2 } from "./api";
import {
  Badge,
  Card,
  DAY_LABELS,
  Empty,
  Field,
  Loadable,
  Message,
  PageTitle,
  Progress,
  SessionChip,
  StatusBadge,
  SubNav,
  Table,
  WeekGrid,
  addDaysIso,
  formatDate,
  inputClasses,
  isoToday,
  primaryButtonClasses,
  secondaryButtonClasses,
  useAction,
  useApi,
  weekStart,
} from "./ui";

export const A1_SECTIONS = [
  { id: "edt", label: "Emploi du temps", icon: CalendarDays },
  { id: "absences", label: "Absences", icon: ListChecks },
  { id: "emd", label: "EMD", icon: CalendarCheck },
];

/* ------------------------------ EDT + dettes (E-07, E-10) ------------------ */

function DebtChoices({ onChange }) {
  const debts = useApi(() => r2.debts.mine(), []);
  const action = useAction();
  const choose = async (debt, overlap, choice) => {
    if (await action.run(() => r2.debts.choose(debt.id, overlap.key, choice), "Choix enregistré : votre EDT et les listes d'appel sont mis à jour.")) {
      debts.reload();
      onChange();
    }
  };
  if (!debts.data?.length) return null;
  return (
    <Card title="E-10 — Matières en dette" icon={Scale}>
      <ul className="space-y-3">
        {debts.data.map((debt) => (
          <li key={debt.id} className="rounded-lg border border-line p-3 text-xs">
            <p className="font-semibold text-night">{debt.courseName} <span className="font-normal text-slate-600">— suivie avec {debt.groupLabel}</span></p>
            {debt.overlaps.length === 0 && <p className="mt-1 text-slate-600">Aucun chevauchement avec votre groupe d'origine.</p>}
            {debt.overlaps.map((o) => (
              <div key={o.key} className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                <p className="text-amber-800">
                  Chevauchement le {DAY_LABELS[o.day]} (C{o.slot}) : <strong>{o.debtSession.courseName} {o.debtSession.type}</strong> (dette) et <strong>{o.homeSession.courseName} {o.homeSession.type}</strong> (groupe d'origine).
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" aria-pressed={o.choice === "dette"} className={o.choice === "dette" ? primaryButtonClasses : secondaryButtonClasses} disabled={action.busy} onClick={() => choose(debt, o, "dette")}>Suivre la dette</button>
                  <button type="button" aria-pressed={o.choice === "origine"} className={o.choice === "origine" ? primaryButtonClasses : secondaryButtonClasses} disabled={action.busy} onClick={() => choose(debt, o, "origine")}>Suivre mon groupe</button>
                </div>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <div className="mt-3"><Message message={action.message} /></div>
    </Card>
  );
}

function StudentTimetable() {
  const tt = useApi(() => r2.timetable.list(), []);
  const clock = useApi(() => r2.clock.get(), []);
  const [offset, setOffset] = useState(0);
  const base = clock.data ? weekStart(isoToday(new Date(clock.data.now))) : null;
  const from = base ? addDaysIso(base, offset * 7) : null;
  const week = useApi(() => (from ? r2.dated.list({ from, to: addDaysIso(from, 4) }) : Promise.resolve(null)), [from]);
  const action = useAction();
  const published = tt.data?.status?.status === "publie";
  return (
    <div className="space-y-4">
      <DebtChoices onChange={() => { tt.reload(); week.reload(); }} />
      <Card
        title="Semaine en cours (séances datées)"
        icon={CalendarCheck}
        actions={
          <>
            <button type="button" className={secondaryButtonClasses} onClick={() => setOffset((o) => o - 1)}>Semaine précédente</button>
            <button type="button" className={secondaryButtonClasses} onClick={() => setOffset((o) => o + 1)}>Semaine suivante</button>
            <button type="button" className={secondaryButtonClasses} onClick={() => action.run(() => downloadProtected(editionUrl.ical(), "edt.ics"))}><Download aria-hidden="true" className="h-3.5 w-3.5" />iCal</button>
          </>
        }
      >
        <Message message={action.message} />
        <Loadable state={week}>
          {(data) =>
            data.sessions.length ? (
              <ul className="divide-y divide-line">
                {data.sessions.map((s) => (
                  <li key={s.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${s.followed === false ? "opacity-50" : ""}`}>
                    <div className="min-w-0 text-xs">
                      <p className="text-sm font-medium text-night">{s.courseName} <span className="text-slate-500">{s.type}</span></p>
                      <p className="text-slate-600">{formatDate(s.date)} · {s.start}–{s.end} · {s.roomCode} · {s.teacherName}</p>
                      {s.originalTeacherName && <p className="text-amber-800">Remplace {s.originalTeacherName}</p>}
                    </div>
                    <span className="flex flex-wrap gap-1.5">
                      {s.followed === false && <Badge>non suivie (choix)</Badge>}
                      {s.grid === "ramadan" && <Badge tone="amber">Horaire Ramadan</Badge>}
                      <StatusBadge status={s.status} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Aucune séance cette semaine (vacances, jours fériés ou EDT non publié).</Empty>
            )
          }
        </Loadable>
      </Card>
      <Card title="Semaine type" icon={CalendarDays}>
        {!published && tt.data && <Message message={{ tone: "info", text: "L'emploi du temps n'est pas encore publié par le département." }} />}
        <Loadable state={tt}>
          {(data) => (
            <WeekGrid
              grid={data.grid}
              renderCell={(day, slot) => {
                const items = data.sessions.filter((s) => s.day === day && Number(s.slot) === slot);
                return items.length ? (
                  <div className="space-y-1">
                    {items.map((s) => (
                      <SessionChip key={s.id} session={s} dimmed={s.followed === false} extra={s.role === "dette" ? <span className="mt-0.5 block font-semibold text-amber-800">Dette</span> : null} />
                    ))}
                  </div>
                ) : null;
              }}
            />
          )}
        </Loadable>
      </Card>
    </div>
  );
}

/* ------------------------------ Compteurs + justificatifs (P-05, P-07) ----- */

const JUSTIF_TYPES = ["application/pdf", "image/jpeg", "image/png"];

function StudentAbsences() {
  const state = useApi(() => r2.absences.mine(), []);
  const justifs = useApi(() => r2.justifications.list(), []);
  const [selected, setSelected] = useState([]);
  const [note, setNote] = useState("");
  const [file, setFile] = useState(null);
  const action = useAction();
  const submit = async (e) => {
    e.preventDefault();
    if (!file) return;
    if (!JUSTIF_TYPES.includes(file.type) || file.size > 10 * 1024 * 1024) {
      action.setMessage({ tone: "error", text: "Fichier refusé : PDF, JPG ou PNG de 10 Mo maximum." });
      return;
    }
    if (await action.run(() => r2.justifications.submit(selected, note, file), "Justificatif déposé : le chef de département est notifié.")) {
      setSelected([]);
      setNote("");
      setFile(null);
      state.reload();
      justifs.reload();
    }
  };
  return (
    <Loadable state={state}>
      {(data) => {
        const justifiable = data.absences.filter((a) => a.canJustify);
        return (
          <div className="space-y-4">
            <Card title={`P-05 — Mes compteurs (seuil : ${data.threshold})`} icon={ListChecks}>
              {data.counters.length ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {data.counters.map((c) => (
                    <li key={c.courseId} className="rounded-lg border border-line p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-night">{c.courseName}</span>
                        {c.state === "depasse" ? <Badge tone="red">Seuil dépassé</Badge> : c.state === "preavis" ? <Badge tone="amber">Préavis</Badge> : !c.courseCounted ? <Badge>non comptée</Badge> : <Badge tone="green">Normal</Badge>}
                      </div>
                      <p className="mt-1 text-slate-600">Justifiées : {c.justified} · Non justifiées : {c.unjustified} · <strong className="text-night">Comptées : {c.counted}</strong></p>
                      <div className="mt-1.5"><Progress value={(c.counted / data.threshold) * 100} tone={c.state === "depasse" ? "red" : c.state === "preavis" ? "amber" : "green"} /></div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Aucune absence enregistrée.</Empty>
              )}
            </Card>
            <Card title="P-07 — Déposer un justificatif" icon={FileUp}>
              {justifiable.length ? (
                <form onSubmit={submit} className="space-y-3">
                  <ul className="space-y-1">
                    {justifiable.map((a) => (
                      <li key={a.id}>
                        <label className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs text-night">
                          <input type="checkbox" className="accent-[#006633]" checked={selected.includes(a.id)} onChange={() => setSelected((l) => (l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id]))} />
                          {formatDate(a.date)} — {a.courseName} {a.type}
                          <span className="text-slate-500">(avant le {formatDate(a.deadline)})</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <Field label="Motif" htmlFor="j-note"><input id="j-note" value={note} onChange={(e) => setNote(e.target.value)} className={inputClasses} placeholder="Ex. : certificat médical" /></Field>
                  <Field label="Pièce justificative (PDF, JPG, PNG — 10 Mo max.)" htmlFor="j-file">
                    <input id="j-file" type="file" required accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={inputClasses} />
                  </Field>
                  <button type="submit" className={primaryButtonClasses} disabled={action.busy || !selected.length || !file}>Déposer</button>
                </form>
              ) : (
                <Empty>Aucune absence justifiable (délai de {3} jours ouvrés, RG-13).</Empty>
              )}
              <div className="mt-3"><Message message={action.message} /></div>
            </Card>
            <Card title="Historique" icon={ListChecks}>
              <Table
                dense
                empty="Aucune absence."
                columns={[
                  { key: "date", label: "Date", render: (a) => formatDate(a.date) },
                  { key: "courseName", label: "Matière", render: (a) => `${a.courseName} ${a.type}` },
                  { key: "status", label: "Statut", render: (a) => <Badge tone={a.status === "justifiee" ? "green" : "red"}>{a.status === "justifiee" ? "Justifiée" : "Non justifiée"}</Badge> },
                  { key: "justif", label: "Justificatif", render: (a) => a.justificationStatus ? <Badge tone={{ acceptee: "green", refusee: "red", en_attente: "amber" }[a.justificationStatus]}>{{ acceptee: "Accepté", refusee: `Refusé${a.justificationReason ? ` : ${a.justificationReason}` : ""}`, en_attente: "En attente" }[a.justificationStatus]}</Badge> : "—" },
                ]}
                rows={data.absences.map((a) => ({ ...a, key: a.id }))}
              />
            </Card>
          </div>
        );
      }}
    </Loadable>
  );
}

function StudentExams() {
  const state = useApi(() => r2.exams.list(), []);
  return (
    <Card title="Calendrier des EMD" icon={CalendarCheck}>
      <Loadable state={state}>
        {(data) => (
          <Table
            empty="Le planning des EMD n'est pas encore publié."
            columns={[
              { key: "date", label: "Date", render: (e) => formatDate(e.date) },
              { key: "time", label: "Horaire", render: (e) => `${e.start}–${e.end}` },
              { key: "courseName", label: "Matière" },
              { key: "rooms", label: "Salle(s)", render: (e) => e.rooms.join(", ") },
            ]}
            rows={data.exams.map((e) => ({ ...e, key: e.id }))}
          />
        )}
      </Loadable>
    </Card>
  );
}

/* ------------------------------ Accueil ------------------------------------ */

/** Accueil étudiant : séances du jour (datées), compteurs, scanner QR fourni par le parent. */
export function StudentHome({ scanner, onOpen }) {
  const clock = useApi(() => r2.clock.get(), []);
  const today = clock.data ? isoToday(new Date(clock.data.now)) : null;
  const day = useApi(() => (today ? r2.dated.list({ from: today, to: addDaysIso(today, 6) }) : Promise.resolve(null)), [today]);
  const absences = useApi(() => r2.absences.mine(), []);
  const nowIso = clock.data?.now;
  const upcoming = (day.data?.sessions ?? []).filter((s) => s.followed !== false && !["annulee"].includes(s.status));
  const todays = (day.data?.sessions ?? []).filter((s) => s.date === today);
  const next = upcoming.find((s) => new Date(`${s.date}T${s.end}:00`) > new Date(nowIso ?? 0));
  const watch = (absences.data?.counters ?? []).filter((c) => c.state !== "normal" && c.courseCounted);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Aujourd'hui" icon={CalendarDays}>
          <Loadable state={day}>
            {() =>
              todays.length ? (
                <ul className="divide-y divide-line">
                  {todays.map((s) => (
                    <li key={s.id} className={`flex items-center justify-between gap-2 py-2 ${s.followed === false ? "opacity-50" : ""}`}>
                      <div className="min-w-0 text-xs">
                        <p className="text-sm font-medium text-night">{s.courseName} <span className="text-slate-500">{s.type}</span></p>
                        <p className="text-slate-600">{s.start}–{s.end} · {s.roomCode} · {s.teacherName}</p>
                      </div>
                      <StatusBadge status={s.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Aucune séance aujourd'hui.</Empty>
              )
            }
          </Loadable>
          {next && (
            <p className="mt-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-700">
              Prochaine séance : <strong>{next.courseName} {next.type}</strong> — {formatDate(next.date)} à {next.start}, {next.roomCode}.
            </p>
          )}
          <button type="button" className={`${secondaryButtonClasses} mt-3`} onClick={() => onOpen("edt")}>Voir mon emploi du temps</button>
        </Card>
        <Card title="Mes absences" icon={ListChecks}>
          <Loadable state={absences}>
            {(data) => (
              <div className="space-y-2 text-xs">
                {watch.length ? (
                  watch.map((c) => (
                    <p key={c.courseId} className="flex items-center justify-between gap-2">
                      <span className="text-night">{c.courseName}</span>
                      <Badge tone={c.state === "depasse" ? "red" : "amber"}>{c.counted} / {data.threshold} — {c.state === "depasse" ? "seuil dépassé" : "préavis"}</Badge>
                    </p>
                  ))
                ) : (
                  <p className="text-slate-600">Aucune matière en préavis ni au-delà du seuil.</p>
                )}
                {data.absences.some((a) => a.canJustify) && <Message message={{ tone: "warning", text: "Des absences peuvent encore être justifiées (délai RG-13)." }} />}
                <button type="button" className={secondaryButtonClasses} onClick={() => onOpen("absences")}>Compteurs et justificatifs</button>
              </div>
            )}
          </Loadable>
        </Card>
      </div>
      {scanner}
    </div>
  );
}

export function StudentPedagogy({ section, onSection }) {
  return (
    <div>
      <PageTitle eyebrow="Étudiant" title="R2 Pédagogie" subtitle="Emploi du temps publié, absences et justificatifs, calendrier des EMD. Pour pointer votre présence, utilisez le scanner QR de l'accueil." />
      <SubNav items={A1_SECTIONS} value={section} onChange={onSection} />
      {section === "edt" && <StudentTimetable />}
      {section === "absences" && <StudentAbsences />}
      {section === "emd" && <StudentExams />}
    </div>
  );
}
