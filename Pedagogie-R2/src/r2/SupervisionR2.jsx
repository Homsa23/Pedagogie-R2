import { useState } from "react";
import { BarChart3, Building2, CalendarCheck, CalendarDays, FileText, Plus, Trash2 } from "lucide-react";
import { r2 } from "./api";
import { CalendarSummary, DashboardBody, EditionsView } from "./DepartmentR2";
import {
  Badge,
  Card,
  Empty,
  Field,
  Loadable,
  Message,
  PageTitle,
  SessionChip,
  Stat,
  SubNav,
  Table,
  WeekGrid,
  inputClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
  selectClasses,
  useAction,
  useApi,
} from "./ui";

/* ========================================================================== */
/*  N2 — Attribution des salles (C-02) et tableau de bord faculté (TB-05)      */
/* ========================================================================== */

export function FacultyRooms() {
  const ctx = useApi(() => r2.context(), []);
  const rooms = useApi(() => r2.rooms.list(), []);
  const action = useAction();
  const [draft, setDraft] = useState(null);
  const departments = (ctx.data?.departments ?? []).filter((d) => d.facultyId === ctx.data?.user.facultyId && d.detailed);
  const current = (depId) => (draft?.[depId] ?? (rooms.data ?? []).filter((r) => r.departments.includes(depId)).map((r) => r.id));
  const toggle = (depId, roomId) => {
    const list = current(depId);
    setDraft((d) => ({ ...d, [depId]: list.includes(roomId) ? list.filter((x) => x !== roomId) : [...list, roomId] }));
  };
  const save = async (depId) => {
    if (await action.run(() => r2.rooms.allocate(depId, current(depId)), "Attribution enregistrée : le chef de département est notifié.")) {
      setDraft((d) => ({ ...d, [depId]: undefined }));
      rooms.reload();
    }
  };
  return (
    <Card
      title="C-02 — Attribution des salles et amphis aux départements"
      icon={Building2}
      actions={<button type="button" className={secondaryButtonClasses} disabled={action.busy} onClick={async () => { if (await action.run(() => r2.rooms.suggested(), "Attribution du kit appliquée.")) { setDraft(null); rooms.reload(); } }}>Appliquer l'attribution du kit</button>}
    >
      <Message message={action.message} />
      <Loadable state={rooms}>
        {(items) => (
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {departments.map((d) => (
              <div key={d.id} className="rounded-lg border border-line p-3">
                <p className="text-sm font-semibold text-night">{d.name}</p>
                <ul className="mt-2 space-y-1">
                  {items.map((r) => {
                    const mine = current(d.id).includes(r.id);
                    const elsewhere = r.departments.filter((x) => x !== d.id);
                    return (
                      <li key={r.id}>
                        <label className="flex flex-wrap items-center gap-2 text-xs text-night">
                          <input type="checkbox" className="accent-[#006633]" checked={mine} onChange={() => toggle(d.id, r.id)} />
                          {r.code} <span className="text-slate-500">({r.capacity} pl. · {r.type})</span>
                          {!r.r13.available && <Badge tone="red">Maintenance R13</Badge>}
                          {elsewhere.length > 0 && <Badge>aussi : {elsewhere.map((x) => departments.find((y) => y.id === x)?.short ?? x).join(", ")}</Badge>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <button type="button" className={`${primaryButtonClasses} mt-3`} disabled={action.busy || !draft?.[d.id]} onClick={() => save(d.id)}>Enregistrer</button>
              </div>
            ))}
          </div>
        )}
      </Loadable>
    </Card>
  );
}

export function FacultyDashboard({ facultyId }) {
  const state = useApi(() => r2.dashboard.faculty(facultyId), [facultyId]);
  const [selected, setSelected] = useState(null);
  return (
    <Loadable state={state}>
      {(f) => {
        const current = f.comparison.find((d) => d.department.id === selected) ?? null;
        return (
          <div className="space-y-4">
            <Card title={`TB-05 — Comparaison des départements · ${f.faculty?.name ?? ""}`} icon={BarChart3}>
              <Table
                columns={[
                  { key: "name", label: "Département", render: (d) => <span className="font-medium text-night">{d.department.name}</span> },
                  { key: "students", label: "Étudiants", align: "end" },
                  { key: "abs", label: "Absentéisme", align: "end", render: (d) => `${d.absenteeism.rate} %` },
                  { key: "beyond", label: "Au-delà du seuil", align: "end", render: (d) => <Badge tone={d.absenteeism.beyond.length ? "red" : "green"}>{d.absenteeism.beyond.length}</Badge> },
                  { key: "ta", label: "Abs. enseignants", align: "end", render: (d) => d.teacherAbsences.total },
                  { key: "cov", label: "Couverture", align: "end", render: (d) => (d.workload.coverage ? `${d.workload.coverage.rate} %` : "—") },
                  { key: "rooms", label: "Occupation salles", align: "end", render: (d) => `${d.rooms.rate} %` },
                  { key: "open", label: "", render: (d) => <button type="button" className={secondaryButtonClasses} onClick={() => setSelected(d.department.id)}>Détail</button> },
                ]}
                rows={f.comparison.map((d) => ({ ...d, key: d.department.id }))}
              />
              <p className="mt-2 text-[11px] text-slate-500">{f.departments.length} département(s) dans la faculté, dont {f.comparison.length} avec données détaillées. Indicateurs agrégés : le détail nominatif reste au chef de département (loi 18-07).</p>
            </Card>
            {current && (
              <div>
                <h2 className="mb-3 text-sm font-semibold text-night">{current.department.name}</h2>
                <DashboardBody d={current} />
              </div>
            )}
          </div>
        );
      }}
    </Loadable>
  );
}

/* ========================================================================== */
/*  N3 — Calendrier universitaire (C-01) et tableau de bord (TB-06)            */
/* ========================================================================== */

function DateRows({ label, rows, onChange, withLabel = true, single = false }) {
  const set = (i, field, value) => onChange(rows.map((r, j) => (j === i ? { ...r, [field]: value } : r)));
  return (
    <fieldset className="space-y-2">
      <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</legend>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          {withLabel && <input aria-label="Libellé" value={r.label ?? ""} onChange={(e) => set(i, "label", e.target.value)} className={`${inputClasses} mt-0 min-w-[140px] flex-1`} />}
          {single ? (
            <input aria-label="Date" type="date" value={r.date ?? ""} onChange={(e) => set(i, "date", e.target.value)} className={`${inputClasses} mt-0 w-40`} />
          ) : (
            <>
              <input aria-label="Début" type="date" value={r.start ?? ""} onChange={(e) => set(i, "start", e.target.value)} className={`${inputClasses} mt-0 w-40`} />
              <input aria-label="Fin" type="date" value={r.end ?? ""} onChange={(e) => set(i, "end", e.target.value)} className={`${inputClasses} mt-0 w-40`} />
            </>
          )}
          <button type="button" title="Retirer" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="rounded-lg border border-line p-2 text-slate-500 hover:bg-slate-50">
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button type="button" className={secondaryButtonClasses} onClick={() => onChange([...rows, single ? { label: "", date: "" } : { label: "", start: "", end: "" }])}>
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />Ajouter
      </button>
    </fieldset>
  );
}

export function CalendarEditor() {
  const state = useApi(() => r2.calendar.get(), []);
  return <Loadable state={state}>{(cal) => <CalendarForm key={cal.updatedAt ?? "initial"} cal={cal} onSaved={(c) => state.setData(c)} />}</Loadable>;
}

function CalendarForm({ cal, onSaved }) {
  const [form, setForm] = useState(() => structuredClone(cal));
  const [reason, setReason] = useState("");
  const action = useAction();
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const save = async (e) => {
    e.preventDefault();
    const res = await action.run(() => r2.calendar.save({ ...form, reason }), "Calendrier publié : il s'impose à tous les départements.");
    if (res) onSaved(res);
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <Card title={`C-01 — Calendrier universitaire ${form.year}`} icon={CalendarDays} actions={<button type="submit" className={primaryButtonClasses} disabled={action.busy}>Enregistrer et publier</button>}>
        <div className="grid gap-5 lg:grid-cols-2">
          <fieldset className="space-y-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Semestres</legend>
            {form.semesters.map((s, i) => (
              <div key={s.key} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="w-10 font-semibold text-night">{s.key}</span>
                <input aria-label={`Début ${s.key}`} type="date" value={s.start} onChange={(e) => set("semesters", form.semesters.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} className={`${inputClasses} mt-0 w-40`} />
                <input aria-label={`Fin ${s.key}`} type="date" value={s.end} onChange={(e) => set("semesters", form.semesters.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} className={`${inputClasses} mt-0 w-40`} />
              </div>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Ramadan (grille Ramadan des départements)</legend>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Début du Ramadan" type="date" value={form.ramadan?.start ?? ""} onChange={(e) => set("ramadan", { ...form.ramadan, start: e.target.value })} className={`${inputClasses} mt-0 w-40`} />
              <input aria-label="Fin du Ramadan" type="date" value={form.ramadan?.end ?? ""} onChange={(e) => set("ramadan", { ...form.ramadan, end: e.target.value })} className={`${inputClasses} mt-0 w-40`} />
            </div>
          </fieldset>
          <DateRows label="Jours fériés" rows={form.holidays} single onChange={(v) => set("holidays", v)} />
          <DateRows label="Vacances" rows={form.vacations} onChange={(v) => set("vacations", v)} />
          <fieldset className="space-y-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Périodes d'EMD</legend>
            {form.emdPeriods.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="w-10 font-semibold text-night">{p.semester}</span>
                <input aria-label="Début" type="date" value={p.start} onChange={(e) => set("emdPeriods", form.emdPeriods.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} className={`${inputClasses} mt-0 w-40`} />
                <input aria-label="Fin" type="date" value={p.end} onChange={(e) => set("emdPeriods", form.emdPeriods.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} className={`${inputClasses} mt-0 w-40`} />
              </div>
            ))}
          </fieldset>
          <Field label="Motif de la modification (RG-16)" htmlFor="cal-reason">
            <input id="cal-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClasses} />
          </Field>
        </div>
        <div className="mt-4"><Message message={action.message} /></div>
      </Card>
    </form>
  );
}

export function UniversityDashboard() {
  const state = useApi(() => r2.dashboard.university(), []);
  const [facultyId, setFacultyId] = useState("fac-1");
  return (
    <div className="space-y-4">
      <Loadable state={state}>
        {(u) => {
          const totals = u.faculties.reduce((t, f) => ({ students: t.students + f.students, beyond: t.beyond + f.beyond, ta: t.ta + f.teacherAbsences }), { students: 0, beyond: 0, ta: 0 });
          return (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Stat label="Facultés" value={u.faculties.length} />
                <Stat label="Étudiants suivis" value={totals.students} />
                <Stat label="Au-delà du seuil" value={totals.beyond} tone={totals.beyond ? "red" : "green"} />
                <Stat label="Absences enseignants" value={totals.ta} />
              </div>
              <Card title="TB-06 — Indicateurs consolidés des 8 facultés" icon={BarChart3}>
                <Table
                  columns={[
                    { key: "name", label: "Faculté", render: (f) => <span className="font-medium text-night">{f.name}</span> },
                    { key: "departments", label: "Départements", align: "end", render: (f) => `${f.departmentsWithData} / ${f.departments}` },
                    { key: "students", label: "Étudiants", align: "end" },
                    { key: "absenteeismRate", label: "Absentéisme", align: "end", render: (f) => (f.departmentsWithData ? `${f.absenteeismRate} %` : "—") },
                    { key: "beyond", label: "Seuil dépassé", align: "end" },
                    { key: "teacherAbsences", label: "Abs. ens.", align: "end" },
                    { key: "coverage", label: "Couverture", align: "end", render: (f) => (f.coverageUnits ? `${Math.round((f.coveredUnits / f.coverageUnits) * 100)} %` : "—") },
                  ]}
                  rows={u.faculties.map((f) => ({ ...f, key: f.id }))}
                />
                <p className="mt-2 text-[11px] text-slate-500">Les facultés sans département détaillé dans le kit affichent « — ».</p>
              </Card>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="fac-select" className="text-xs font-medium text-night">Détail d'une faculté :</label>
                <select id="fac-select" value={facultyId} onChange={(e) => setFacultyId(e.target.value)} className={`${selectClasses} mt-0 w-auto`}>
                  {u.faculties.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
              <FacultyDashboard facultyId={facultyId} />
            </>
          );
        }}
      </Loadable>
    </div>
  );
}

/* ========================================================================== */
/*  Espaces N2, N3 et A3                                                       */
/* ========================================================================== */

const N2_SECTIONS = [
  { id: "tableau", label: "Tableau de bord", icon: BarChart3 },
  { id: "salles", label: "Salles", icon: Building2 },
  { id: "calendrier", label: "Calendrier", icon: CalendarCheck },
];

export function DeanPedagogy() {
  const [section, setSection] = useState("tableau");
  const ctx = useApi(() => r2.context(), []);
  return (
    <div>
      <PageTitle eyebrow="Faculté" title="R2 Pédagogie" subtitle="Attribution des salles aux départements et comparaison des indicateurs (TB-05)." />
      <SubNav items={N2_SECTIONS} value={section} onChange={setSection} />
      {section === "tableau" && ctx.data && <FacultyDashboard facultyId={ctx.data.user.facultyId} />}
      {section === "salles" && <FacultyRooms />}
      {section === "calendrier" && <Card title="C-01 — Calendrier universitaire" icon={CalendarCheck}><CalendarSummary calendar={ctx.data?.calendar} /></Card>}
    </div>
  );
}

const N3_SECTIONS = [
  { id: "tableau", label: "Tableau de bord", icon: BarChart3 },
  { id: "calendrier", label: "Calendrier", icon: CalendarDays },
];

export function RectorPedagogy() {
  const [section, setSection] = useState("tableau");
  return (
    <div>
      <PageTitle eyebrow="Rectorat" title="R2 Pédagogie" subtitle="Calendrier universitaire (seule saisie du rectorat) et indicateurs consolidés des 8 facultés." />
      <SubNav items={N3_SECTIONS} value={section} onChange={setSection} />
      {section === "tableau" && <UniversityDashboard />}
      {section === "calendrier" && <CalendarEditor />}
    </div>
  );
}

const A3_SECTIONS = [
  { id: "edt", label: "EDT publiés", icon: CalendarDays },
  { id: "editions", label: "Éditions", icon: FileText },
];

export function StaffPedagogy() {
  const [section, setSection] = useState("edt");
  const ctx = useApi(() => r2.context(), []);
  return (
    <div>
      <PageTitle eyebrow="Personnel administratif" title="R2 Pédagogie" subtitle="Consultation des emplois du temps publiés et téléchargement des éditions (lecture seule)." />
      <SubNav items={A3_SECTIONS} value={section} onChange={setSection} />
      <Loadable state={ctx}>
        {(c) => (
          <>
            {section === "edt" && <PublishedTimetables ctx={c} />}
            {section === "editions" && <EditionsView ctx={c} allowWorkload={false} />}
          </>
        )}
      </Loadable>
    </div>
  );
}

function PublishedTimetables({ ctx }) {
  const [groupId, setGroupId] = useState(ctx.groups[0]?.id ?? "");
  const group = ctx.groups.find((g) => g.id === groupId);
  const tt = useApi(() => (group ? r2.timetable.list({ departmentId: group.departmentId, groupId }) : Promise.resolve(null)), [groupId]);
  return (
    <Card title="Emploi du temps publié par groupe" icon={CalendarDays}>
      <select aria-label="Groupe" value={groupId} onChange={(e) => setGroupId(e.target.value)} className={`${selectClasses} mb-3 mt-0 sm:w-auto`}>
        {ctx.groups.map((g) => <option key={g.id} value={g.id}>{ctx.sections.find((s) => s.id === g.sectionId)?.label} · {g.name}</option>)}
      </select>
      <Loadable state={tt}>
        {(data) =>
          data.sessions.length ? (
            <WeekGrid
              grid={data.grid}
              renderCell={(day, slot) => {
                const items = data.sessions.filter((s) => s.day === day && Number(s.slot) === slot);
                return items.length ? <div className="space-y-1">{items.map((s) => <SessionChip key={s.id} session={s} />)}</div> : null;
              }}
            />
          ) : (
            <Empty>Emploi du temps non publié pour ce département.</Empty>
          )
        }
      </Loadable>
    </Card>
  );
}
