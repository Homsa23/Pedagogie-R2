import { useMemo, useState } from "react";
import {
  AlarmClock,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  GraduationCap,
  ListChecks,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  UserX,
  Users,
  Wand2,
} from "lucide-react";
import { downloadProtected, editionUrl, r2 } from "./api";
import {
  Badge,
  Card,
  DAYS,
  DAY_LABELS,
  Empty,
  Field,
  Loadable,
  Message,
  Modal,
  PageTitle,
  Progress,
  RuleChip,
  SessionChip,
  Stat,
  StatusBadge,
  SubNav,
  Table,
  WeekGrid,
  dangerButtonClasses,
  formatDate,
  formatDateTime,
  inputClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
  selectClasses,
  useAction,
  useApi,
  useReasonPrompt,
} from "./ui";

export const N1_SECTIONS = [
  { id: "parametres", label: "Paramètres", icon: Settings2 },
  { id: "voeux", label: "Vœux & charges", icon: ClipboardList },
  { id: "edt", label: "EDT", icon: CalendarDays },
  { id: "emd", label: "EMD", icon: CalendarCheck },
  { id: "presences", label: "Présences", icon: ListChecks },
  { id: "absences-enseignants", label: "Absences enseignants", icon: UserX },
  { id: "editions", label: "Éditions", icon: FileText },
];

const LOAD_STATUS = {
  sous_charge: { label: "Sous-charge", tone: "amber" },
  surcharge: { label: "Surcharge", tone: "red" },
  equilibre: { label: "Équilibre", tone: "green" },
  vacataire: { label: "Vacataire", tone: "slate" },
  non_defini: { label: "Référence non saisie", tone: "slate" },
};

const GRADES = ["Pr", "MCA", "MCB", "MAA", "MAB"];

/* ========================================================================== */
/*  Horloge de démo (CDC : « un bouton avancer l'horloge est autorisé »)        */
/* ========================================================================== */

export function DemoClock({ onChange }) {
  const clock = useApi(() => r2.clock.get(), []);
  const action = useAction();
  const shift = async (minutes) => {
    const res = await action.run(() => r2.clock.advance(minutes));
    if (res) {
      clock.setData(res);
      onChange?.(res);
    }
  };
  const reset = async () => {
    const res = await action.run(() => r2.clock.reset());
    if (res) {
      clock.setData(res);
      onChange?.(res);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-xs">
      <AlarmClock aria-hidden="true" className="h-4 w-4 text-brand" strokeWidth={1.8} />
      <span className="font-medium text-night">Horloge de démo :</span>
      <span className="text-slate-600">{clock.data ? formatDateTime(clock.data.now) : "…"}</span>
      {clock.data?.offsetMs ? <Badge tone="amber">décalée</Badge> : null}
      <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => shift(15)}>
        +15 min
      </button>
      <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => shift(60 * 24)}>
        +1 jour
      </button>
      {clock.data?.offsetMs ? (
        <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={reset}>
          Heure réelle
        </button>
      ) : null}
      <Message message={action.message?.tone === "error" ? action.message : null} />
    </div>
  );
}

/* ========================================================================== */
/*  M6 — Tableau de bord du département                                        */
/* ========================================================================== */

export function DepartmentDashboardView({ departmentId, compact = false }) {
  const state = useApi(() => r2.dashboard.department(departmentId), [departmentId]);
  return (
    <Loadable state={state}>
      {(d) => <DashboardBody d={d} compact={compact} onRefresh={state.reload} />}
    </Loadable>
  );
}

export function DashboardBody({ d, compact, onRefresh }) {
  const w = d.workload;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Absentéisme" value={`${d.absenteeism.rate} %`} hint={`${d.absenteeism.rollCalls} appels clôturés`} />
        <Stat label="Au-delà du seuil" value={d.absenteeism.beyond.length} tone={d.absenteeism.beyond.length ? "red" : "green"} hint="matières comptées" />
        <Stat label="Absences enseignants" value={d.teacherAbsences.total} hint={`${d.teacherAbsences.toMakeUp.length} séance(s) à rattraper`} />
        <Stat label="Occupation des salles" value={`${d.rooms.rate} %`} hint={`${d.rooms.rooms.length} salle(s) attribuée(s)`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="TB-01 — Absentéisme par matière" icon={BarChart3} actions={onRefresh && <button type="button" className={secondaryButtonClasses} onClick={onRefresh}><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />Actualiser</button>}>
          <ul className="space-y-2.5">
            {d.absenteeism.byCourse.map((c) => (
              <li key={c.courseId}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-night">
                    {c.courseName} {!c.counted && <Badge>non comptée</Badge>}
                  </span>
                  <span className="shrink-0 font-semibold text-night">{c.rate} %</span>
                </div>
                <Progress value={c.rate * 5} tone={c.rate > 8 ? "red" : "green"} />
              </li>
            ))}
            {d.absenteeism.byCourse.length === 0 && <Empty>Aucun appel clôturé.</Empty>}
          </ul>
        </Card>
        <Card title="TB-01 — Taux par groupe" icon={Users}>
          <Table
            dense
            columns={[{ key: "label", label: "Groupe" }, { key: "absences", label: "Absences", align: "end" }, { key: "rate", label: "Taux", align: "end", render: (r) => `${r.rate} %` }]}
            rows={d.absenteeism.byGroup.map((g) => ({ ...g, key: g.groupId }))}
          />
        </Card>
      </div>
      <Card title="Étudiants au-delà du seuil" icon={ShieldAlert}>
        <Table
          empty="Aucun étudiant au-delà du seuil."
          columns={[
            { key: "name", label: "Étudiant", render: (r) => (r.anonymous ? <span className="text-slate-500">Anonymisé (loi 18-07)</span> : <span className="font-medium text-night">{r.name}</span>) },
            { key: "matricule", label: "Matricule", render: (r) => <span className="font-mono">{r.matricule ?? "—"}</span> },
            { key: "group", label: "Groupe" },
            { key: "courseName", label: "Matière" },
            { key: "counted", label: "Comptées", align: "end", render: (r) => <Badge tone="red">{r.counted} / {r.threshold}</Badge> },
          ]}
          rows={d.absenteeism.beyond.map((b, i) => ({ ...b, key: `${b.studentId ?? i}-${b.courseId}` }))}
        />
      </Card>
      {!compact && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="TB-02 — Absences des enseignants" icon={UserX}>
            <Table
              dense
              empty="Aucune absence d'enseignant."
              columns={[{ key: "name", label: "Enseignant" }, { key: "total", label: "Total", align: "end" }, { key: "confirmed", label: "Confirmées", align: "end" }, { key: "lifted", label: "Levées", align: "end" }]}
              rows={d.teacherAbsences.byTeacher.map((t) => ({ ...t, key: t.teacherId }))}
            />
            {d.teacherAbsences.toMakeUp.length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Séances à remplacer ou rattraper</p>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                  {d.teacherAbsences.toMakeUp.map((m) => (
                    <li key={m.id}>
                      {formatDate(m.date)} {m.start} — {m.courseName} {m.type} ({m.target}) · {m.teacherName}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <Card title="TB-03 — Vœux et charges" icon={ClipboardList}>
            {w.campaign ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-slate-500">Taux de soumission</p>
                    <p className="text-lg font-semibold text-night">{w.submission.submitted} / {w.submission.total} ({w.submission.rate} %)</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Couverture des besoins</p>
                    <p className="text-lg font-semibold text-night">{w.coverage.covered} / {w.coverage.units} ({w.coverage.rate} %)</p>
                  </div>
                </div>
                <p>
                  <Badge tone={w.overload ? "red" : "slate"}>{w.overload} surcharge(s)</Badge> <Badge tone={w.underload ? "amber" : "slate"}>{w.underload} sous-charge(s)</Badge>
                </p>
                {w.coverage.uncovered.length > 0 && (
                  <p className="text-[#991B1B]">
                    {w.coverage.uncovered.length} besoin(s) non couvert(s) : {w.coverage.uncovered.slice(0, 4).join(" ; ")}
                    {w.coverage.uncovered.length > 4 ? " …" : ""}
                  </p>
                )}
              </div>
            ) : (
              <Empty>Aucune campagne de vœux.</Empty>
            )}
          </Card>
        </div>
      )}
      {!compact && (
        <Card title="TB-04 — Occupation des salles attribuées" icon={CalendarCheck}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {d.rooms.rooms.map((r) => (
              <li key={r.roomId}>
                <div className="flex justify-between text-xs">
                  <span className="text-night">{r.roomCode}</span>
                  <span className="font-semibold text-night">{r.rate} % · {r.occupied}/{r.total}</span>
                </div>
                <Progress value={r.rate} />
              </li>
            ))}
            {d.rooms.rooms.length === 0 && <Empty>Aucune salle attribuée par la faculté.</Empty>}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ========================================================================== */
/*  P-00 / E-00 — Paramètres du département                                   */
/* ========================================================================== */

function GridEditor({ kind, grid, onSaved }) {
  const [slots, setSlots] = useState(() => (grid?.slots?.length ? grid.slots.map((s) => ({ ...s })) : []));
  const [pause, setPause] = useState(() => grid?.pause ?? { start: "12:50", duration: 10 });
  const action = useAction();
  const update = (i, field, value) => setSlots((list) => list.map((s, j) => (j === i ? { ...s, [field]: value } : s)));
  const save = async () => {
    const res = await action.run(() => r2.settings.saveGrid(kind, { slots, pause: pause?.start ? pause : null }), "Grille enregistrée.");
    if (res) onSaved(res);
  };
  return (
    <div className="space-y-3">
      {slots.length === 0 && <Empty>Aucune grille {kind === "ramadan" ? "Ramadan" : ""} saisie.</Empty>}
      <ul className="space-y-2">
        {slots.map((slot, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="w-8 font-semibold text-slate-600">C{i + 1}</span>
            <input aria-label={`Début du créneau ${i + 1}`} type="time" value={slot.start} onChange={(e) => update(i, "start", e.target.value)} className={`${inputClasses} mt-0 w-28`} data-ltr />
            <span aria-hidden="true">→</span>
            <input aria-label={`Fin du créneau ${i + 1}`} type="time" value={slot.end} onChange={(e) => update(i, "end", e.target.value)} className={`${inputClasses} mt-0 w-28`} data-ltr />
            <button type="button" className={secondaryButtonClasses} onClick={() => setSlots((l) => l.filter((_, j) => j !== i))}>
              Retirer
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" className={secondaryButtonClasses} onClick={() => setSlots((l) => [...l, { start: "08:00", end: "09:30" }])}>
          Ajouter un créneau
        </button>
        {kind === "ramadan" && slots.length === 0 && (
          <button
            type="button"
            className={secondaryButtonClasses}
            onClick={() => {
              setSlots([["09:00", "10:15"], ["10:25", "11:40"], ["11:50", "13:05"], ["13:20", "14:35"], ["14:45", "16:00"], ["16:10", "17:25"]].map(([start, end]) => ({ start, end })));
              setPause({ start: "13:05", duration: 15 });
            }}
          >
            Pré-remplir (6 × 1 h 15)
          </button>
        )}
        <Field label="Pause — début" htmlFor={`pause-${kind}`}>
          <input id={`pause-${kind}`} type="time" value={pause?.start ?? ""} onChange={(e) => setPause((p) => ({ ...p, start: e.target.value }))} className={`${inputClasses} w-28`} data-ltr />
        </Field>
        <Field label="Durée (min)" htmlFor={`pause-d-${kind}`}>
          <input id={`pause-d-${kind}`} type="number" min={0} max={90} value={pause?.duration ?? 0} onChange={(e) => setPause((p) => ({ ...p, duration: Number(e.target.value) }))} className={`${inputClasses} w-24`} />
        </Field>
        <button type="button" className={primaryButtonClasses} disabled={action.busy} onClick={save}>
          Enregistrer la grille
        </button>
      </div>
      <Message message={action.message} />
    </div>
  );
}

export function SettingsView({ ctx, departmentId, onChange }) {
  const settingsState = useApi(() => r2.settings.get(departmentId), [departmentId]);
  const roomsState = useApi(() => r2.rooms.list(), []);
  return (
    <div className="space-y-4">
      <Loadable state={settingsState}>
        {(s) => <SettingsForm key={JSON.stringify(s)} ctx={ctx} settings={s} onSaved={(next) => { settingsState.setData(next); onChange?.(); }} />}
      </Loadable>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="E-00 — Grille horaire normale" icon={CalendarDays}>
          <Loadable state={settingsState}>
            {(s) => <GridEditor key={`n-${JSON.stringify(s.gridNormal)}`} kind="normale" grid={s.gridNormal} onSaved={(next) => settingsState.setData(next)} />}
          </Loadable>
        </Card>
        <Card title="E-00 — Grille Ramadan" icon={CalendarDays}>
          <Loadable state={settingsState}>
            {(s) => <GridEditor key={`r-${JSON.stringify(s.gridRamadan)}`} kind="ramadan" grid={s.gridRamadan} onSaved={(next) => settingsState.setData(next)} />}
          </Loadable>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="C-01 — Calendrier universitaire (hérité du rectorat)" icon={CalendarCheck}>
          <CalendarSummary calendar={ctx.calendar} />
        </Card>
        <Card title="C-02 — Salles attribuées par la faculté" icon={GraduationCap}>
          <Loadable state={roomsState}>
            {(rooms) =>
              rooms.length ? (
                <ul className="divide-y divide-line text-xs">
                  {rooms.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="text-night">{r.code} <span className="text-slate-500">· {r.capacity} places</span></span>
                      {r.r13.available ? <Badge tone="green">Disponible (R13)</Badge> : <Badge tone="red">Maintenance (R13)</Badge>}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Aucune salle attribuée : la faculté (N2) doit d'abord attribuer les salles.</Empty>
              )
            }
          </Loadable>
        </Card>
      </div>
    </div>
  );
}

export function CalendarSummary({ calendar }) {
  if (!calendar) return <Empty>Calendrier non publié.</Empty>;
  return (
    <dl className="grid gap-2 text-xs sm:grid-cols-2">
      {calendar.semesters.map((s) => (
        <div key={s.key}>
          <dt className="text-slate-500">{s.label}</dt>
          <dd className="text-night">{formatDate(s.start, { day: "2-digit", month: "short", year: "numeric" })} → {formatDate(s.end, { day: "2-digit", month: "short", year: "numeric" })}</dd>
        </div>
      ))}
      <div>
        <dt className="text-slate-500">Ramadan</dt>
        <dd className="text-night">{formatDate(calendar.ramadan?.start, { day: "2-digit", month: "short", year: "numeric" })} → {formatDate(calendar.ramadan?.end, { day: "2-digit", month: "short", year: "numeric" })}</dd>
      </div>
      <div>
        <dt className="text-slate-500">Vacances</dt>
        <dd className="text-night">{calendar.vacations.map((v) => `${v.label} (${formatDate(v.start, { day: "2-digit", month: "short" })} → ${formatDate(v.end, { day: "2-digit", month: "short" })})`).join(" ; ")}</dd>
      </div>
      <div className="sm:col-span-2">
        <dt className="text-slate-500">Jours fériés</dt>
        <dd className="text-night">{calendar.holidays.map((h) => `${formatDate(h.date, { day: "2-digit", month: "short", year: "numeric" })} — ${h.label}`).join(" ; ")}</dd>
      </div>
    </dl>
  );
}

function SettingsForm({ ctx, settings, onSaved }) {
  const courses = ctx.courses.filter((c) => c.departmentId === settings.departmentId);
  const [form, setForm] = useState({
    countedCourses: { ...settings.countedCourses },
    countCM: settings.countCM,
    absenceThreshold: settings.absenceThreshold,
    weightTD: settings.weightTD ?? "",
    weightTP: settings.weightTP ?? "",
    referenceLoads: { ...settings.referenceLoads },
    justificationDays: settings.justificationDays,
    callWindowMinutes: settings.callWindowMinutes,
    teacherAbsenceDelayMinutes: settings.teacherAbsenceDelayMinutes,
  });
  const action = useAction();
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const save = async (event) => {
    event.preventDefault();
    const res = await action.run(
      () => r2.settings.save({ ...form, weightTD: form.weightTD === "" ? null : form.weightTD, weightTP: form.weightTP === "" ? null : form.weightTP }),
      (r) => `Paramètres enregistrés. Compteurs recalculés${r.alertsEmitted ? ` — ${r.alertsEmitted} préavis/alerte(s) émis` : ""}.`,
    );
    if (res) onSaved(res.settings);
  };
  return (
    <form onSubmit={save}>
      <Card title="P-00 — Comptage des absences et charges" icon={Settings2} actions={<button type="submit" className={primaryButtonClasses} disabled={action.busy}>Enregistrer</button>}>
        <div className="grid gap-5 lg:grid-cols-2">
          <fieldset>
            <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">RG-11 — Matières dont les absences sont comptées</legend>
            <ul className="mt-2 space-y-1.5">
              {courses.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-2 text-sm text-night">
                    <input type="checkbox" className="h-4 w-4 accent-[#006633]" checked={Boolean(form.countedCourses[c.id])} onChange={(e) => set("countedCourses", { ...form.countedCourses, [c.id]: e.target.checked })} />
                    {c.name}
                  </label>
                </li>
              ))}
            </ul>
            <label className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-sm text-night">
              <input type="checkbox" className="h-4 w-4 accent-[#006633]" checked={form.countCM} onChange={(e) => set("countCM", e.target.checked)} />
              Compter les absences en CM
            </label>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label="RG-12 — Seuil d'absences" htmlFor="threshold">
              <input id="threshold" type="number" min={1} max={50} value={form.absenceThreshold} onChange={(e) => set("absenceThreshold", Number(e.target.value))} className={inputClasses} />
            </Field>
            <Field label="RG-13 — Délai (jours ouvrés)" htmlFor="justif-days">
              <input id="justif-days" type="number" min={1} max={15} value={form.justificationDays} onChange={(e) => set("justificationDays", Number(e.target.value))} className={inputClasses} />
            </Field>
            <Field label="RG-09 — Fenêtre de scan (min)" htmlFor="call-window">
              <input id="call-window" type="number" min={5} max={60} value={form.callWindowMinutes} onChange={(e) => set("callWindowMinutes", Number(e.target.value))} className={inputClasses} />
            </Field>
            <Field label="RG-14 — Détection absence (min)" htmlFor="abs-delay">
              <input id="abs-delay" type="number" min={5} max={60} value={form.teacherAbsenceDelayMinutes} onChange={(e) => set("teacherAbsenceDelayMinutes", Number(e.target.value))} className={inputClasses} />
            </Field>
            <Field label="RG-15 — Pondération TD" htmlFor="w-td">
              <input id="w-td" type="number" step="0.05" min={0} max={5} placeholder="à saisir" value={form.weightTD} onChange={(e) => set("weightTD", e.target.value)} className={inputClasses} />
            </Field>
            <Field label="RG-15 — Pondération TP" htmlFor="w-tp">
              <input id="w-tp" type="number" step="0.05" min={0} max={5} placeholder="à saisir" value={form.weightTP} onChange={(e) => set("weightTP", e.target.value)} className={inputClasses} />
            </Field>
          </div>
        </div>
        <fieldset className="mt-5 border-t border-line pt-4">
          <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">RG-18 — Charge de référence hebdomadaire par grade (heures)</legend>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {GRADES.map((g) => (
              <Field key={g} label={g} htmlFor={`ref-${g}`}>
                <input id={`ref-${g}`} type="number" step="0.5" min={0} max={40} placeholder="—" value={form.referenceLoads[g] ?? ""} onChange={(e) => set("referenceLoads", { ...form.referenceLoads, [g]: e.target.value })} className={inputClasses} />
              </Field>
            ))}
          </div>
        </fieldset>
        <div className="mt-4">
          <Message message={action.message} />
        </div>
      </Card>
    </form>
  );
}

/* ========================================================================== */
/*  M0 — Vœux, affectation des charges, vacataires                             */
/* ========================================================================== */

function NewCampaignForm({ ctx, departmentId, onCreated }) {
  const courses = ctx.courses.filter((c) => c.departmentId === departmentId);
  const [openAt, setOpenAt] = useState(new Date().toISOString().slice(0, 10));
  const [closeAt, setCloseAt] = useState("");
  const [needs, setNeeds] = useState(() => courses.flatMap((c) => c.types.map((type) => ({ courseId: c.id, type, count: type === "CM" ? 1 : 3 }))));
  const action = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const res = await action.run(() => r2.campaigns.create({ semester: ctx.semester, openAt, closeAt, needs }), "Campagne ouverte : les enseignants permanents sont notifiés.");
    if (res) onCreated();
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ouverture" htmlFor="c-open"><input id="c-open" type="date" required value={openAt} onChange={(e) => setOpenAt(e.target.value)} className={inputClasses} /></Field>
        <Field label="Clôture" htmlFor="c-close"><input id="c-close" type="date" required value={closeAt} onChange={(e) => setCloseAt(e.target.value)} className={inputClasses} /></Field>
      </div>
      <Table
        dense
        columns={[
          { key: "course", label: "Matière", render: (n) => ctx.courses.find((c) => c.id === n.courseId)?.name },
          { key: "type", label: "Type" },
          { key: "count", label: "Sections / groupes", align: "end", render: (n) => (
            <input type="number" min={0} max={12} aria-label="Nombre" value={n.count} onChange={(e) => setNeeds((list) => list.map((x) => (x === n ? { ...x, count: Number(e.target.value) } : x)))} className={`${inputClasses} mt-0 w-20`} />
          ) },
        ]}
        rows={needs.map((n) => ({ ...n, key: `${n.courseId}-${n.type}` }))}
      />
      <button type="submit" className={primaryButtonClasses} disabled={action.busy}>Ouvrir la campagne</button>
      <Message message={action.message} />
    </form>
  );
}

export function WorkloadView({ ctx, departmentId }) {
  const campaigns = useApi(() => r2.campaigns.list(), []);
  const campaign = campaigns.data?.find((c) => c.departmentId === departmentId);
  if (campaigns.loading && !campaigns.data) return <Loadable state={campaigns}>{() => null}</Loadable>;
  if (!campaign) {
    return (
      <Card title="V-01 — Ouvrir la campagne de vœux" icon={ClipboardList}>
        <NewCampaignForm ctx={ctx} departmentId={departmentId} onCreated={campaigns.reload} />
      </Card>
    );
  }
  return <CampaignDetail key={campaign.id} ctx={ctx} campaignId={campaign.id} onChange={campaigns.reload} />;
}

function CampaignDetail({ ctx, campaignId, onChange }) {
  const view = useApi(() => r2.campaigns.assignments(campaignId), [campaignId]);
  const tracking = useApi(() => r2.campaigns.tracking(campaignId), [campaignId]);
  const action = useAction();
  const reason = useReasonPrompt();
  const refresh = () => {
    view.reload();
    tracking.reload();
    onChange?.();
  };
  const run = async (fn, success) => {
    const res = await action.run(fn, success);
    if (res) refresh();
    return res;
  };
  const c = view.data?.campaign;
  const assign = async (unit, teacherId) => {
    let motif;
    if (c.validatedAt) {
      motif = await reason.ask("Modifier une affectation validée");
      if (!motif) return;
    }
    await run(() => r2.assignments.save({ campaignId, courseId: unit.courseId, type: unit.type, targetId: unit.targetId, teacherId, reason: motif }), c.validatedAt ? "Affectation modifiée, tracée et notifiée." : "Affectation mise à jour.");
  };
  const teachers = ctx.teachers.filter((t) => t.departmentIds.includes(c?.departmentId ?? ctx.user.departmentId));
  return (
    <div className="space-y-4">
      {reason.element}
      <Loadable state={view}>
        {(v) => (
          <>
            <Card
              title={`Campagne de vœux ${v.campaign.semester}`}
              icon={ClipboardList}
              actions={
                <>
                  {v.campaign.status === "ouverte" && (
                    <>
                      <button type="button" className={secondaryButtonClasses} disabled={action.busy || !v.campaign.tracking.late.length} onClick={() => run(() => r2.campaigns.remind(campaignId), (r) => `Relance envoyée à ${r.reminded.length} retardataire(s).`)}>
                        <Send aria-hidden="true" className="h-3.5 w-3.5" />Relancer les retardataires
                      </button>
                      <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => run(() => r2.campaigns.close(campaignId), "Campagne clôturée : fiches verrouillées.")}>
                        Clôturer la campagne
                      </button>
                    </>
                  )}
                  {!v.campaign.validatedAt && (
                    <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => run(() => r2.campaigns.propose(campaignId), "Proposition automatique générée (premiers choix, charges équilibrées).")}>
                      <Wand2 aria-hidden="true" className="h-3.5 w-3.5" />Proposer l'affectation
                    </button>
                  )}
                  {!v.campaign.validatedAt && (
                    <button type="button" className={primaryButtonClasses} disabled={action.busy || v.campaign.coverageStats.covered === 0} onClick={() => run(() => r2.campaigns.validate(campaignId), "Affectation validée : chaque enseignant est notifié de sa charge définitive.")}>
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />Valider l'affectation
                    </button>
                  )}
                </>
              }
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Statut</p>
                  <p className="mt-1 flex flex-wrap gap-1.5">
                    <Badge tone={v.campaign.status === "ouverte" ? "green" : "slate"}>{v.campaign.status === "ouverte" ? "Ouverte" : "Clôturée"}</Badge>
                    {v.campaign.validatedAt && <Badge tone="solid">Affectation validée</Badge>}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{formatDate(v.campaign.openAt)} → {formatDate(v.campaign.closeAt)}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">V-03 — Soumission</p>
                  <p className="mt-1 text-lg font-semibold text-night">{v.campaign.tracking.submitted} / {v.campaign.tracking.total}</p>
                  <Progress value={v.campaign.tracking.rate} />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Couverture des besoins</p>
                  <p className="mt-1 text-lg font-semibold text-night">{v.campaign.coverageStats.covered} / {v.campaign.coverageStats.units}</p>
                  <Progress value={v.campaign.coverageStats.units ? (v.campaign.coverageStats.covered / v.campaign.coverageStats.units) * 100 : 0} tone={v.campaign.coverageStats.uncovered ? "amber" : "green"} />
                </div>
              </div>
              {v.campaign.tracking.late.length > 0 && (
                <p className="mt-3 text-xs text-[#991B1B]">
                  Retardataires : {v.campaign.tracking.late.map((t) => t.name).join(", ")}
                  {tracking.data?.reminderSentAt && <span className="text-slate-500"> · relance envoyée le {formatDateTime(tracking.data.reminderSentAt)}</span>}
                </p>
              )}
              <div className="mt-3">
                <Message message={action.message} />
              </div>
            </Card>

            <Card title="V-04 / RG-15 — Charges par enseignant" icon={Users} actions={<button type="button" className={secondaryButtonClasses} onClick={() => downloadProtected(editionUrl.workload(), "recapitulatif-charges.pdf").catch((e) => action.setMessage({ tone: "error", text: e.message }))}><Download aria-hidden="true" className="h-3.5 w-3.5" />Récapitulatif PDF (V-08)</button>}>
              <Table
                columns={[
                  { key: "name", label: "Enseignant", render: (t) => <span className="font-medium text-night">{t.name}</span> },
                  { key: "grade", label: "Grade" },
                  { key: "counts", label: "CM / TD / TP", render: (t) => `${t.counts.CM} / ${t.counts.TD} / ${t.counts.TP}` },
                  { key: "hours", label: "Volume", align: "end", render: (t) => `${t.hours} h` },
                  { key: "reference", label: "Référence", align: "end", render: (t) => (t.reference != null ? `${t.reference} h` : "—") },
                  { key: "status", label: "État", render: (t) => <Badge tone={LOAD_STATUS[t.status]?.tone}>{LOAD_STATUS[t.status]?.label}{t.delta ? ` (${t.delta > 0 ? "+" : ""}${t.delta} h)` : ""}</Badge> },
                ]}
                rows={v.teachers.map((t) => ({ ...t, key: t.id }))}
              />
              {!v.teachers[0]?.weightsSet && <p className="mt-2 text-xs text-amber-800">Pondérations TD/TP non saisies : 1 appliqué par défaut (Paramètres).</p>}
            </Card>

            <Card title="V-04 / V-05 — Besoins × vœux" icon={ListChecks}>
              <Table
                columns={[
                  { key: "course", label: "Besoin", render: (u) => <span className="text-night">{u.courseName} <span className="text-slate-500">{u.type}</span></span> },
                  { key: "targetLabel", label: "Section / groupe" },
                  { key: "candidates", label: "Vœux", render: (u) => u.candidates.length ? u.candidates.sort((a, b) => a.rank - b.rank).map((x) => `${x.name} (n° ${x.rank})`).join(", ") : <span className="text-[#991B1B]">aucun vœu</span> },
                  { key: "teacher", label: "Affectation", render: (u) => (
                    <select aria-label={`Affecter ${u.courseName} ${u.type}`} value={u.assignment?.teacherId ?? ""} onChange={(e) => e.target.value && assign(u, e.target.value)} className={`${selectClasses} mt-0 min-w-[170px]`}>
                      <option value="">— Non couvert —</option>
                      {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.type === "vacataire" ? " (vacataire)" : ""}</option>)}
                    </select>
                  ) },
                  { key: "covered", label: "", render: (u) => (u.covered ? <Badge tone={u.assignment?.origin === "vacataire" ? "amber" : "green"}>{u.assignment?.origin === "vacataire" ? "Vacataire" : "Couvert"}</Badge> : <Badge tone="red">Non couvert</Badge>) },
                ]}
                rows={v.units.map((u) => ({ ...u, key: `${u.courseId}-${u.type}-${u.targetId}` }))}
              />
            </Card>
          </>
        )}
      </Loadable>
    </div>
  );
}

/* ========================================================================== */
/*  M1 — EDT : saisie, conflits, propositions, publication                     */
/* ========================================================================== */

function SessionEditor({ ctx, departmentId, initial, published, onClose, onSaved }) {
  const courses = ctx.courses.filter((c) => c.departmentId === departmentId);
  const [form, setForm] = useState(() => ({
    courseId: initial.courseId ?? courses[0]?.id ?? "",
    type: initial.type ?? "CM",
    sectionId: initial.sectionId ?? "",
    groupId: initial.groupId ?? "",
    teacherId: initial.teacherId ?? "",
    roomId: initial.roomId ?? "",
    day: initial.day ?? "dimanche",
    slot: initial.slot ?? 1,
    motif: "",
  }));
  const [result, setResult] = useState(null);
  const action = useAction();
  const course = courses.find((c) => c.id === form.courseId);
  const sections = ctx.sections.filter((s) => s.specialtyId === course?.specialtyId);
  const groups = ctx.groups.filter((g) => sections.some((s) => s.id === g.sectionId));
  const set = (field, value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setResult(null);
  };
  const payload = () => ({
    ...(initial.id ? { id: initial.id } : {}),
    courseId: form.courseId,
    type: form.type,
    sectionId: form.type === "CM" ? form.sectionId || sections[0]?.id : undefined,
    groupId: form.type === "CM" ? undefined : form.groupId || groups[0]?.id,
    teacherId: form.teacherId,
    roomId: form.roomId,
    day: form.day,
    slot: Number(form.slot),
    motif: form.motif || undefined,
  });
  const check = async () => {
    const res = await action.run(() => r2.timetable.check(payload()));
    if (res) setResult(res);
  };
  const save = async (override = {}) => {
    const body = { ...payload(), ...override };
    const res = await action.run(() => (initial.id ? r2.timetable.update(initial.id, body) : r2.timetable.create(body)));
    if (res) onSaved(res);
    else if (action.message?.payload) setResult(null);
  };
  const conflictPayload = action.message?.payload?.conflicts ? action.message.payload : null;
  const shown = result ?? (conflictPayload ? { blocking: conflictPayload.conflicts, warnings: conflictPayload.warnings ?? [], proposals: conflictPayload.proposals ?? [] } : null);
  const remove = async () => {
    const res = await action.run(() => r2.timetable.remove(initial.id, form.motif || undefined));
    if (res) onSaved(res);
  };
  return (
    <Modal
      open
      title={initial.id ? "Modifier la séance" : "Nouvelle séance (semaine type)"}
      onClose={onClose}
      footer={
        <>
          {initial.id && <button type="button" className={dangerButtonClasses} disabled={action.busy || (published && !form.motif.trim())} onClick={remove}>Supprimer</button>}
          <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={check}>Vérifier les conflits</button>
          <button type="button" className={primaryButtonClasses} disabled={action.busy || (published && !form.motif.trim())} onClick={() => save()}>Enregistrer</button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Matière" htmlFor="se-course" className="col-span-2">
          <select id="se-course" value={form.courseId} onChange={(e) => set("courseId", e.target.value)} className={selectClasses}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Type" htmlFor="se-type">
          <select id="se-type" value={form.type} onChange={(e) => set("type", e.target.value)} className={selectClasses}>
            {(course?.types ?? ["CM", "TD", "TP"]).map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        {form.type === "CM" ? (
          <Field label="Section" htmlFor="se-section">
            <select id="se-section" value={form.sectionId} onChange={(e) => set("sectionId", e.target.value)} className={selectClasses}>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Groupe" htmlFor="se-group">
            <select id="se-group" value={form.groupId || groups[0]?.id} onChange={(e) => set("groupId", e.target.value)} className={selectClasses}>
              {groups.map((g) => <option key={g.id} value={g.id}>{sections.find((s) => s.id === g.sectionId)?.label.replace(/^L3 /, "")} · {g.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Enseignant affecté (V-07)" htmlFor="se-teacher" className="col-span-2">
          <select id="se-teacher" value={form.teacherId} onChange={(e) => set("teacherId", e.target.value)} className={selectClasses}>
            <option value="">— Choisir —</option>
            {ctx.teachers.filter((t) => t.departmentIds.includes(departmentId)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Salle attribuée" htmlFor="se-room" className="col-span-2">
          <select id="se-room" value={form.roomId} onChange={(e) => set("roomId", e.target.value)} className={selectClasses}>
            <option value="">— Choisir —</option>
            {ctx.rooms.map((r) => <option key={r.id} value={r.id}>{r.code} ({r.capacity} pl.){r.r13?.available === false ? " — maintenance" : ""}</option>)}
          </select>
        </Field>
        <Field label="Jour" htmlFor="se-day">
          <select id="se-day" value={form.day} onChange={(e) => set("day", e.target.value)} className={selectClasses}>
            {DAYS.map((d) => <option key={d} value={d}>{DAY_LABELS[d]}</option>)}
          </select>
        </Field>
        <Field label="Créneau" htmlFor="se-slot">
          <select id="se-slot" value={form.slot} onChange={(e) => set("slot", Number(e.target.value))} className={selectClasses}>
            {(ctx.grid?.slots ?? []).map((s) => <option key={s.n} value={s.n}>C{s.n} · {s.start}–{s.end}</option>)}
          </select>
        </Field>
        {published && (
          <Field label="Motif (EDT publié — E-08)" htmlFor="se-motif" className="col-span-2">
            <input id="se-motif" value={form.motif} onChange={(e) => set("motif", e.target.value)} className={inputClasses} placeholder="Ex. : salle indisponible" />
          </Field>
        )}
      </div>
      <Message message={action.message?.payload?.conflicts ? null : action.message} />
      {shown && <ConflictPanel result={shown} onApply={(p) => save({ day: p.day, slot: p.slot, roomId: p.roomId })} busy={action.busy} assignment={result?.assignment} elapsed={result?.elapsedMs} />}
    </Modal>
  );
}

function ConflictPanel({ result, onApply, busy, assignment, elapsed }) {
  return (
    <div className="space-y-2">
      {assignment && <Message message={{ tone: "error", text: assignment }} />}
      {result.blocking.length === 0 && !assignment ? (
        <Message message={{ tone: "success", text: `Aucun conflit bloquant${elapsed !== undefined ? ` (contrôle en ${elapsed} ms)` : ""}.` }} />
      ) : (
        <ul className="space-y-1.5">
          {result.blocking.map((c, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEE2E2] px-2.5 py-2 text-xs text-[#991B1B]">
              <RuleChip rule={c.rule} />
              <span>{c.message}</span>
            </li>
          ))}
        </ul>
      )}
      {result.warnings.map((w, i) => <Message key={i} message={{ tone: "warning", text: w.message }} />)}
      {result.proposals?.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">E-04 — Propositions de résolution</p>
          <ul className="mt-1.5 space-y-1.5">
            {result.proposals.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs">
                <span className="text-night">{p.reason}</span>
                <button type="button" className={primaryButtonClasses} disabled={busy} onClick={() => onApply(p)}>Appliquer</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function TimetableView({ ctx, departmentId }) {
  const [filters, setFilters] = useState({ specialtyId: "", groupId: "", teacherId: "", roomId: "" });
  const tt = useApi(() => r2.timetable.list({ departmentId, ...filters }), [departmentId, JSON.stringify(filters)]);
  const report = useApi(() => r2.timetable.conflicts(departmentId), [departmentId]);
  const [editing, setEditing] = useState(null);
  const action = useAction();
  const published = tt.data?.status?.status === "publie";
  const refresh = () => {
    tt.reload();
    report.reload();
  };
  const conflictIds = new Set((report.data?.blocking ?? []).map((c) => c.sessionId));
  const grid = tt.data?.grid;
  const groups = ctx.groups.filter((g) => !filters.specialtyId || ctx.sections.find((s) => s.id === g.sectionId)?.specialtyId === filters.specialtyId);
  return (
    <div className="space-y-4">
      {editing && (
        <SessionEditor
          ctx={{ ...ctx, grid }}
          departmentId={departmentId}
          initial={editing}
          published={published}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <Card
        title="E-05 — Rapport de conflits"
        icon={ShieldAlert}
        actions={
          <>
            <Badge tone={published ? "solid" : "slate"}>{published ? `Publié (v${tt.data?.status?.version ?? 1})` : "Brouillon"}</Badge>
            <button type="button" className={secondaryButtonClasses} onClick={refresh}><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />Actualiser</button>
            <button
              type="button"
              className={primaryButtonClasses}
              disabled={action.busy || (report.data?.blocking.length ?? 1) > 0}
              onClick={async () => {
                const res = await action.run(() => r2.timetable.publish(), (r) => `EDT publié : ${r.sessions} séances types, ${r.generated} séances datées générées (hors fériés et vacances).`);
                if (res) refresh();
              }}
            >
              <Send aria-hidden="true" className="h-3.5 w-3.5" />Publier l'EDT
            </button>
          </>
        }
      >
        <Loadable state={report}>
          {(r) => (
            <div className="space-y-2">
              <p className="text-xs text-slate-600">
                {r.total} séances · <strong className={r.blocking.length ? "text-[#991B1B]" : "text-brand"}>{r.blocking.length} conflit(s) bloquant(s)</strong> · {r.warnings.length} avertissement(s) · contrôle en {r.elapsedMs} ms
              </p>
              <ul className="space-y-1.5">
                {r.blocking.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEE2E2] px-2.5 py-2 text-xs text-[#991B1B]">
                    <span className="flex min-w-0 items-start gap-2"><RuleChip rule={c.rule} /><span>{c.message}</span></span>
                    <button type="button" className={secondaryButtonClasses} onClick={() => setEditing(tt.data.sessions.find((s) => s.id === c.sessionId) ?? { id: c.sessionId })}>Résoudre</button>
                  </li>
                ))}
              </ul>
              {r.warnings.map((w, i) => <Message key={i} message={{ tone: "warning", text: w.message }} />)}
            </div>
          )}
        </Loadable>
        <div className="mt-3"><Message message={action.message} /></div>
      </Card>

      <Card
        title="E-01 / E-07 — Semaine type"
        icon={CalendarDays}
        actions={<button type="button" className={primaryButtonClasses} onClick={() => setEditing({})}>Nouvelle séance</button>}
      >
        <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <select aria-label="Spécialité" value={filters.specialtyId} onChange={(e) => setFilters({ ...filters, specialtyId: e.target.value, groupId: "" })} className={`${selectClasses} mt-0`}>
            <option value="">Toutes les spécialités</option>
            {ctx.specialties.filter((s) => s.departmentId === departmentId).map((s) => <option key={s.id} value={s.id}>{s.short}</option>)}
          </select>
          <select aria-label="Groupe" value={filters.groupId} onChange={(e) => setFilters({ ...filters, groupId: e.target.value })} className={`${selectClasses} mt-0`}>
            <option value="">Tous les groupes</option>
            {groups.filter((g) => g.departmentId === departmentId).map((g) => <option key={g.id} value={g.id}>{ctx.sections.find((s) => s.id === g.sectionId)?.label.replace(/^L3 /, "")} · {g.name}</option>)}
          </select>
          <select aria-label="Enseignant" value={filters.teacherId} onChange={(e) => setFilters({ ...filters, teacherId: e.target.value })} className={`${selectClasses} mt-0`}>
            <option value="">Tous les enseignants</option>
            {ctx.teachers.filter((t) => t.departmentIds.includes(departmentId)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select aria-label="Salle" value={filters.roomId} onChange={(e) => setFilters({ ...filters, roomId: e.target.value })} className={`${selectClasses} mt-0`}>
            <option value="">Toutes les salles</option>
            {ctx.rooms.map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}
          </select>
        </div>
        <Loadable state={tt}>
          {(data) => (
            <WeekGrid
              grid={data.grid}
              onEmptyClick={(day, slot) => setEditing({ day, slot })}
              renderCell={(day, slot) => {
                const items = data.sessions.filter((s) => s.day === day && Number(s.slot) === slot);
                if (!items.length) return null;
                return (
                  <div className="space-y-1">
                    {items.map((s) => (
                      <SessionChip key={s.id} session={s} onClick={() => setEditing(s)} extra={conflictIds.has(s.id) ? <span className="mt-0.5 block font-semibold text-[#991B1B]">Conflit</span> : null} />
                    ))}
                  </div>
                );
              }}
            />
          )}
        </Loadable>
      </Card>
      {published && <DatedSummary departmentId={departmentId} />}
    </div>
  );
}

function DatedSummary({ departmentId }) {
  const state = useApi(() => r2.dated.summary(departmentId), [departmentId]);
  return (
    <Card title="RG-20 — Séances datées générées" icon={CalendarCheck}>
      <Loadable state={state}>
        {(s) => (
          <div className="grid gap-4 text-xs sm:grid-cols-2">
            <div>
              <p className="font-semibold text-night">Jours fériés</p>
              <ul className="mt-1 space-y-1">
                {s.holidays.map((h) => (
                  <li key={h.date} className="flex justify-between gap-2">
                    <span>{formatDate(h.date, { day: "2-digit", month: "short", year: "numeric" })} — {h.label}</span>
                    <Badge tone={h.sessions === 0 ? "green" : "red"}>{h.sessions} séance(s)</Badge>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-night">Ramadan : {s.ramadan.sessions} séance(s) en grille Ramadan</p>
              <ul className="mt-1 space-y-1 text-slate-600">
                {s.ramadan.sample.map((d) => <li key={d.id}>{formatDate(d.date)} · {d.start}–{d.end} · {d.courseName} {d.type}</li>)}
              </ul>
              <p className="mt-2 text-slate-500">Total : {s.total} séances datées (historique compris).</p>
            </div>
          </div>
        )}
      </Loadable>
    </Card>
  );
}

/* ========================================================================== */
/*  E-09 — EMD                                                                 */
/* ========================================================================== */

export function ExamsView({ ctx, departmentId }) {
  const state = useApi(() => r2.exams.list({ departmentId }), [departmentId]);
  const action = useAction();
  const courses = ctx.courses.filter((c) => c.departmentId === departmentId);
  const [form, setForm] = useState({ courseId: courses[0]?.id ?? "", date: "", slot: 1, roomIds: [], proctorIds: [] });
  const course = courses.find((c) => c.id === form.courseId);
  const section = ctx.sections.find((s) => s.specialtyId === course?.specialtyId);
  const toggle = (field, id) => setForm((f) => ({ ...f, [field]: f[field].includes(id) ? f[field].filter((x) => x !== id) : [...f[field], id] }));
  const submit = async (override = {}) => {
    const res = await action.run(() => r2.exams.create({ ...form, ...override, sectionId: section?.id }), "EMD programmé.");
    if (res) state.reload();
  };
  const conflict = action.message?.payload?.conflicts ? action.message.payload : null;
  return (
    <div className="space-y-4">
      <Card title="E-09 — Programmer un EMD" icon={CalendarCheck}>
        <Loadable state={state}>
          {(data) => (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
              className="space-y-3"
            >
              <p className="text-xs text-slate-600">Période d'EMD : {formatDate(data.period?.start)} → {formatDate(data.period?.end)}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Matière" htmlFor="ex-course">
                  <select id="ex-course" value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })} className={selectClasses}>
                    {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="Date" htmlFor="ex-date">
                  <input id="ex-date" type="date" required min={data.period?.start} max={data.period?.end} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClasses} />
                </Field>
                <Field label="Créneau" htmlFor="ex-slot">
                  <select id="ex-slot" value={form.slot} onChange={(e) => setForm({ ...form, slot: Number(e.target.value) })} className={selectClasses}>
                    {(ctx.settings.find((s) => s.departmentId === departmentId)?.gridNormal.slots ?? []).map((s) => <option key={s.n} value={s.n}>C{s.n} · {s.start}–{s.end}</option>)}
                  </select>
                </Field>
              </div>
              <p className="text-xs text-slate-600">Section : {section?.label} ({ctx.groups.filter((g) => g.sectionId === section?.id).reduce((n, g) => n + (ctx.groupSizes[g.id] ?? 0), 0)} étudiants)</p>
              <fieldset>
                <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Salle(s) — répartition possible (E-12)</legend>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {ctx.rooms.map((r) => (
                    <label key={r.id} className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${form.roomIds.includes(r.id) ? "border-brand bg-brand-50" : "border-line"}`}>
                      <input type="checkbox" className="accent-[#006633]" checked={form.roomIds.includes(r.id)} onChange={() => toggle("roomIds", r.id)} />
                      {r.code} ({r.capacity})
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Surveillants</legend>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {ctx.teachers.filter((t) => t.departmentIds.includes(departmentId)).map((t) => (
                    <label key={t.id} className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${form.proctorIds.includes(t.id) ? "border-brand bg-brand-50" : "border-line"}`}>
                      <input type="checkbox" className="accent-[#006633]" checked={form.proctorIds.includes(t.id)} onChange={() => toggle("proctorIds", t.id)} />
                      {t.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" className={primaryButtonClasses} disabled={action.busy}>Programmer</button>
              {conflict ? (
                <ConflictPanel result={{ blocking: conflict.conflicts, warnings: [], proposals: (conflict.proposals ?? []).map((p) => ({ ...p, roomId: undefined })) }} busy={action.busy} onApply={(p) => submit({ date: p.date, slot: p.slot })} />
              ) : (
                <Message message={action.message} />
              )}
            </form>
          )}
        </Loadable>
      </Card>
      <Card
        title="Planning des EMD"
        icon={ListChecks}
        actions={<button type="button" className={primaryButtonClasses} disabled={action.busy || !state.data?.exams.length} onClick={async () => { if (await action.run(() => r2.exams.publish(), "Planning des EMD publié et notifié.")) state.reload(); }}><Send aria-hidden="true" className="h-3.5 w-3.5" />Publier les EMD</button>}
      >
        <Loadable state={state}>
          {(data) => (
            <Table
              empty="Aucun EMD programmé."
              columns={[
                { key: "date", label: "Date", render: (e) => formatDate(e.date) },
                { key: "slot", label: "Horaire", render: (e) => `${e.start}–${e.end}` },
                { key: "courseName", label: "Matière" },
                { key: "sectionLabel", label: "Section" },
                { key: "rooms", label: "Salles", render: (e) => e.rooms.join(", ") },
                { key: "proctors", label: "Surveillants", render: (e) => e.proctors.join(", ") },
                { key: "status", label: "Statut", render: (e) => <Badge tone={e.status === "publiee" ? "solid" : "slate"}>{e.status === "publiee" ? "Publié" : "Brouillon"}</Badge> },
                { key: "actions", label: "", render: (e) => e.status !== "publiee" && <button type="button" className={secondaryButtonClasses} onClick={async () => { if (await action.run(() => r2.exams.remove(e.id))) state.reload(); }}>Retirer</button> },
              ]}
              rows={data.exams.map((e) => ({ ...e, key: e.id }))}
            />
          )}
        </Loadable>
      </Card>
    </div>
  );
}

/* ========================================================================== */
/*  M2 — Présences : compteurs, alertes, justificatifs                         */
/* ========================================================================== */

export function PresencesView({ departmentId }) {
  const absences = useApi(() => r2.absences.department(departmentId), [departmentId]);
  const justifs = useApi(() => r2.justifications.list(), []);
  const action = useAction();
  const reason = useReasonPrompt();
  const [search, setSearch] = useState("");
  const decide = async (j, decision) => {
    let motif;
    if (decision === "refusee") {
      motif = await reason.ask("Refuser le justificatif");
      if (!motif) return;
    }
    const res = await action.run(() => r2.justifications.decide(j.id, decision, motif), decision === "acceptee" ? "Justificatif accepté : compteur recalculé." : "Justificatif refusé.");
    if (res) {
      justifs.reload();
      absences.reload();
    }
  };
  const pending = (justifs.data ?? []).filter((j) => j.status === "en_attente");
  return (
    <div className="space-y-4">
      {reason.element}
      <Card title={`P-07 — Justificatifs à traiter (${pending.length})`} icon={FileText}>
        <Message message={action.message} />
        <Loadable state={justifs}>
          {(items) => (
            <Table
              empty="Aucun justificatif."
              columns={[
                { key: "studentName", label: "Étudiant", render: (j) => <span className="font-medium text-night">{j.studentName}<span className="block font-mono text-[10px] text-slate-500">{j.matricule}</span></span> },
                { key: "absences", label: "Absences", render: (j) => j.absences.map((a) => `${formatDate(a.date)} ${a.courseName} ${a.type}`).join(" ; ") },
                { key: "note", label: "Motif", render: (j) => j.note || "—" },
                { key: "file", label: "Pièce", render: (j) => <button type="button" className={secondaryButtonClasses} onClick={() => downloadProtected(r2.justifications.fileUrl(j.id), j.file.fileName).catch((e) => action.setMessage({ tone: "error", text: e.message }))}>Ouvrir</button> },
                { key: "status", label: "Décision", render: (j) => j.status === "en_attente" ? (
                  <span className="flex gap-1.5">
                    <button type="button" className={primaryButtonClasses} disabled={action.busy} onClick={() => decide(j, "acceptee")}>Accepter</button>
                    <button type="button" className={dangerButtonClasses} disabled={action.busy} onClick={() => decide(j, "refusee")}>Refuser</button>
                  </span>
                ) : <Badge tone={j.status === "acceptee" ? "green" : "red"}>{j.status === "acceptee" ? "Accepté" : "Refusé"}</Badge> },
              ]}
              rows={[...items].sort((a, b) => (a.status === "en_attente" ? -1 : 1) - (b.status === "en_attente" ? -1 : 1)).map((j) => ({ ...j, key: j.id }))}
            />
          )}
        </Loadable>
      </Card>
      <Loadable state={absences}>
        {(data) => (
          <>
            <Card title={`P-06 — Au-delà du seuil (${data.beyond.length})`} icon={ShieldAlert}>
              <Table
                empty="Aucun étudiant au-delà du seuil."
                columns={[
                  { key: "name", label: "Étudiant", render: (b) => <span className="font-medium text-night">{b.name}</span> },
                  { key: "group", label: "Groupe" },
                  { key: "courseName", label: "Matière" },
                  { key: "counted", label: "Comptées", align: "end", render: (b) => <Badge tone="red">{b.counted} / {b.threshold}</Badge> },
                ]}
                rows={data.beyond.map((b) => ({ ...b, key: `${b.studentId}-${b.courseId}` }))}
              />
            </Card>
            <Card title="P-04 — Compteurs par étudiant et par matière" icon={ListChecks}>
              <input type="search" aria-label="Rechercher un étudiant" placeholder="Rechercher (nom ou matricule)" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClasses} mb-3 mt-0`} />
              <Table
                dense
                columns={[
                  { key: "name", label: "Étudiant", render: (s) => <span className="text-night">{s.name}<span className="block font-mono text-[10px] text-slate-500">{s.matricule}</span></span> },
                  { key: "group", label: "Groupe" },
                  { key: "counters", label: "Matières (justifiées / non justifiées / comptées)", render: (s) => (
                    <ul className="space-y-0.5">
                      {s.counters.map((c) => (
                        <li key={c.courseId} className="flex flex-wrap items-center gap-1.5">
                          <span>{c.courseName} : {c.justified} / {c.unjustified} / <strong>{c.counted}</strong></span>
                          {c.state === "depasse" && <Badge tone="red">Seuil dépassé</Badge>}
                          {c.state === "preavis" && <Badge tone="amber">Préavis</Badge>}
                          {!c.courseCounted && <Badge>non comptée</Badge>}
                        </li>
                      ))}
                    </ul>
                  ) },
                ]}
                rows={data.students
                  .filter((s) => !search || `${s.name} ${s.matricule}`.toLowerCase().includes(search.toLowerCase()))
                  .sort((a, b) => Math.max(0, ...b.counters.map((c) => c.counted)) - Math.max(0, ...a.counters.map((c) => c.counted)))
                  .slice(0, 60)
                  .map((s) => ({ ...s, key: s.id }))}
              />
            </Card>
          </>
        )}
      </Loadable>
    </div>
  );
}

/* ========================================================================== */
/*  M3 — Absences des enseignants                                              */
/* ========================================================================== */

const TA_STATUS = {
  presumee: { label: "Absent présumé", tone: "red" },
  declaree: { label: "Déclarée", tone: "amber" },
  confirmee: { label: "Confirmée", tone: "red" },
  levee: { label: "Levée", tone: "green" },
};

export function TeacherAbsencesView({ departmentId }) {
  const state = useApi(() => r2.teacherAbsences.list({ departmentId }), [departmentId]);
  const action = useAction();
  const reason = useReasonPrompt();
  const [replacing, setReplacing] = useState(null);
  const decide = async (a, decision) => {
    const motif = await reason.ask(decision === "confirmee" ? "Confirmer l'absence" : "Lever l'absence", { required: false });
    if (motif === null) return;
    if (await action.run(() => r2.teacherAbsences.decide(a.id, decision, motif), decision === "confirmee" ? "Absence confirmée : séance à rattraper." : "Absence levée.")) state.reload();
  };
  return (
    <div className="space-y-4">
      {reason.element}
      {replacing && <ReplacementModal absence={replacing} onClose={() => setReplacing(null)} onDone={() => { setReplacing(null); state.reload(); }} />}
      <Card title="AE-02 / AE-03 — Absences des enseignants" icon={UserX}>
        <Message message={action.message} />
        <Loadable state={state}>
          {(items) => (
            <Table
              empty="Aucune absence d'enseignant."
              columns={[
                { key: "teacherName", label: "Enseignant", render: (a) => <span className="font-medium text-night">{a.teacherName}</span> },
                { key: "session", label: "Séance", render: (a) => a.session ? `${formatDate(a.session.date)} ${a.session.start} — ${a.session.title}` : "—" },
                { key: "origin", label: "Origine", render: (a) => (a.origin === "declaree" ? "Déclarée" : "Détectée (RG-14)") },
                { key: "reason", label: "Motif / régularisation", render: (a) => (
                  <span>
                    {a.reason}
                    {a.regularization && <span className="mt-0.5 block text-brand-700">Régularisation : {a.regularization.reason}</span>}
                  </span>
                ) },
                { key: "status", label: "Statut", render: (a) => (
                  <span className="space-y-0.5">
                    <Badge tone={TA_STATUS[a.status]?.tone}>{TA_STATUS[a.status]?.label}</Badge>
                    {a.decidedByName && <span className="block text-[10px] text-slate-500">par {a.decidedByName}</span>}
                    {a.session?.replacementName && <span className="block text-[10px] text-slate-500">Remplaçant : {a.session.replacementName}</span>}
                  </span>
                ) },
                { key: "actions", label: "", render: (a) => ["presumee", "declaree"].includes(a.status) && (
                  <span className="flex flex-wrap gap-1.5">
                    <button type="button" className={dangerButtonClasses} disabled={action.busy} onClick={() => decide(a, "confirmee")}>Confirmer</button>
                    <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => decide(a, "levee")}>Lever</button>
                    <button type="button" className={secondaryButtonClasses} onClick={() => setReplacing(a)}>Remplaçant</button>
                  </span>
                ) },
              ]}
              rows={items.map((a) => ({ ...a, key: a.id }))}
            />
          )}
        </Loadable>
      </Card>
    </div>
  );
}

function ReplacementModal({ absence, onClose, onDone }) {
  const state = useApi(() => r2.teacherAbsences.replacements(absence.id), [absence.id]);
  const action = useAction();
  return (
    <Modal open title="AE-06 — Désigner un remplaçant" onClose={onClose}>
      <p className="text-xs text-slate-600">{absence.session?.title} — {formatDate(absence.session?.date)} {absence.session?.start}</p>
      <Loadable state={state}>
        {(items) =>
          items.length ? (
            <ul className="space-y-1.5">
              {items.map((t) => (
                <li key={t.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                  <span className="text-night">{t.name} <span className="text-slate-500">({t.grade})</span></span>
                  <button type="button" className={primaryButtonClasses} disabled={action.busy} onClick={async () => { if (await action.run(() => r2.teacherAbsences.replace(absence.id, t.id))) onDone(); }}>Désigner</button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Aucun enseignant de la matière libre sur ce créneau : validez un rattrapage.</Empty>
          )
        }
      </Loadable>
      <Message message={action.message} />
    </Modal>
  );
}

/* ========================================================================== */
/*  M5 — Éditions                                                              */
/* ========================================================================== */

export function EditionsView({ ctx, departmentId, allowWorkload = true }) {
  const action = useAction();
  const specialties = ctx.specialties.filter((s) => !departmentId || s.departmentId === departmentId);
  const teachers = ctx.teachers.filter((t) => !departmentId || t.departmentIds.includes(departmentId));
  const [teacherId, setTeacherId] = useState(teachers[0]?.id ?? "");
  const [roomId, setRoomId] = useState(ctx.rooms[0]?.id ?? "");
  const get = (url, name) => action.run(() => downloadProtected(url, name), `${name} téléchargé.`);
  const rows = useMemo(() => specialties, [specialties]);
  return (
    <div className="space-y-4">
      <Message message={action.message} />
      <Card title="D-01 / D-02 — EDT et EMD par spécialité" icon={FileText}>
        <ul className="divide-y divide-line">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="text-night">{s.name} <span className="text-slate-500">({s.short})</span></span>
              <span className="flex gap-2">
                <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => get(editionUrl.specialtyTimetable(s.id), `edt-${s.short}.pdf`)}><Download aria-hidden="true" className="h-3.5 w-3.5" />EDT</button>
                <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => get(editionUrl.specialtyExams(s.id), `emd-${s.short}.pdf`)}><Download aria-hidden="true" className="h-3.5 w-3.5" />EMD</button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="D-03 / D-05 — Par enseignant" icon={Users}>
          <select aria-label="Enseignant" value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={`${selectClasses} mt-0`}>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => get(editionUrl.teacherTimetable(teacherId), `edt-${teacherId}.pdf`)}><Download aria-hidden="true" className="h-3.5 w-3.5" />EDT de l'enseignant</button>
            {allowWorkload && (<button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => get(editionUrl.teacherLoad(teacherId), `volume-${teacherId}.pdf`)}><Download aria-hidden="true" className="h-3.5 w-3.5" />Volume horaire</button>)}
          </div>
        </Card>
        <Card title="D-04 — Plan d'occupation d'une salle" icon={CalendarCheck}>
          <select aria-label="Salle" value={roomId} onChange={(e) => setRoomId(e.target.value)} className={`${selectClasses} mt-0`}>
            {ctx.rooms.map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}
          </select>
          <div className="mt-3">
            <button type="button" className={secondaryButtonClasses} disabled={action.busy || !roomId} onClick={() => get(editionUrl.roomOccupation(roomId), `occupation-${roomId}.pdf`)}><Download aria-hidden="true" className="h-3.5 w-3.5" />Plan d'occupation</button>
          </div>
        </Card>
      </div>
      {allowWorkload && (
        <Card title="V-08 — Récapitulatif des charges" icon={ClipboardList}>
          <button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={() => get(editionUrl.workload(departmentId), "recapitulatif-charges.pdf")}><Download aria-hidden="true" className="h-3.5 w-3.5" />Télécharger le PDF</button>
        </Card>
      )}
    </div>
  );
}

/* ========================================================================== */
/*  Espace N1                                                                  */
/* ========================================================================== */

export function DepartmentPedagogy({ section, onSection }) {
  const ctx = useApi(() => r2.context(), []);
  return (
    <Loadable state={ctx}>
      {(c) => {
        const departmentId = c.user.departmentId;
        const department = c.departments.find((d) => d.id === departmentId);
        return (
          <div>
            <PageTitle eyebrow={department?.name} title="R2 Pédagogie" subtitle="Paramétrage, vœux et charges, emploi du temps, EMD, présences, absences des enseignants et éditions." actions={<DemoClock onChange={ctx.reload} />} />
            <SubNav items={N1_SECTIONS} value={section} onChange={onSection} />
            {section === "parametres" && <SettingsView ctx={c} departmentId={departmentId} onChange={ctx.reload} />}
            {section === "voeux" && <WorkloadView ctx={c} departmentId={departmentId} />}
            {section === "edt" && <TimetableView ctx={c} departmentId={departmentId} />}
            {section === "emd" && <ExamsView ctx={c} departmentId={departmentId} />}
            {section === "presences" && <PresencesView departmentId={departmentId} />}
            {section === "absences-enseignants" && <TeacherAbsencesView departmentId={departmentId} />}
            {section === "editions" && <EditionsView ctx={c} departmentId={departmentId} />}
          </div>
        );
      }}
    </Loadable>
  );
}

export function DepartmentHome() {
  const ctx = useApi(() => r2.context(), []);
  return (
    <Loadable state={ctx}>
      {(c) => (
        <div>
          <PageTitle eyebrow={c.departments.find((d) => d.id === c.user.departmentId)?.name} title="Tableau de bord du département" subtitle="TB-01 à TB-04 — chiffres calculés sur les données du kit." actions={<DemoClock />} />
          <DepartmentDashboardView departmentId={c.user.departmentId} />
        </div>
      )}
    </Loadable>
  );
}

export { StatusBadge };
