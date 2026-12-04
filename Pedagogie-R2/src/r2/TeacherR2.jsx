import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ClipboardList,
  Download,
  QrCode,
  StopCircle,
  UserX,
  X,
} from "lucide-react";
import { downloadProtected, editionUrl, r2 } from "./api";
import { DemoClock } from "./DepartmentR2";
import {
  Badge,
  Card,
  DAYS,
  DAY_LABELS,
  Empty,
  Field,
  Loadable,
  Message,
  PageTitle,
  SessionChip,
  StatusBadge,
  SubNav,
  Table,
  WeekGrid,
  addDaysIso,
  dangerButtonClasses,
  formatDate,
  formatDateTime,
  inputClasses,
  isoToday,
  primaryButtonClasses,
  secondaryButtonClasses,
  selectClasses,
  useAction,
  useApi,
} from "./ui";

export const A2_SECTIONS = [
  { id: "appel", label: "Appel QR", icon: QrCode },
  { id: "edt", label: "Mon EDT", icon: CalendarDays },
  { id: "voeux", label: "Vœux & charge", icon: ClipboardList },
  { id: "absences", label: "Mes absences", icon: UserX },
];

/* ========================================================================== */
/*  Appel QR (W2) — rotation 20 s (RG-10), fenêtre +15 min (RG-09)             */
/* ========================================================================== */

function RollCallPanel({ sessionId, onClose }) {
  const state = useApi(() => r2.rollcall.get(sessionId), [sessionId]);
  const [qr, setQr] = useState(null);
  const [left, setLeft] = useState(0);
  const action = useAction();
  const view = state.data;
  const open = Boolean(view?.session.rollCall?.openedAt) && !view?.session.rollCall?.closedAt;
  const scanOpen = open && view?.window.scanOpen;

  // Rotation du QR et rafraîchissement de la liste en direct.
  useEffect(() => {
    if (!scanOpen) {
      setQr(null);
      return undefined;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const next = await r2.rollcall.qr(sessionId);
        if (!cancelled) setQr(next);
      } catch (error) {
        if (!cancelled) {
          setQr(null);
          action.setMessage({ tone: "warning", text: error.message });
        }
      }
    };
    refresh();
    const rotate = setInterval(refresh, 20000);
    const poll = setInterval(() => state.reload(), 4000);
    return () => {
      cancelled = true;
      clearInterval(rotate);
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanOpen, sessionId]);

  useEffect(() => {
    if (!qr) return undefined;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(qr.expiresAt) - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [qr]);

  const run = async (fn, success) => {
    const res = await action.run(fn, success);
    if (res) state.reload();
    return res;
  };
  const present = view?.roster.filter((s) => s.status === "present").length ?? 0;

  return (
    <Card
      title="W2 — Appel de la séance"
      icon={QrCode}
      actions={
        <button type="button" className={secondaryButtonClasses} onClick={onClose}>
          <X aria-hidden="true" className="h-3.5 w-3.5" />Fermer
        </button>
      }
    >
      <Loadable state={state}>
        {(v) => (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-night">{v.session.title}</p>
                <p className="text-xs text-slate-600">
                  {formatDate(v.session.date)} · {v.session.start}–{v.session.end} · {v.session.roomCode} · {v.roster.length} inscrit(s)
                </p>
              </div>
              <StatusBadge status={v.session.status} />
            </div>
            {!v.session.rollCall?.openedAt && (
              <div className="space-y-2">
                {v.window.beforeStart && <Message message={{ tone: "info", text: `L'appel s'ouvre à l'heure de début (${v.session.start}).` }} />}
                {v.window.afterEnd && <Message message={{ tone: "warning", text: "Séance terminée : l'appel ne peut plus être ouvert." }} />}
                <button type="button" className={primaryButtonClasses} disabled={action.busy || !v.window.canOpen || v.session.status !== "prevue"} onClick={() => run(() => r2.rollcall.open(sessionId), "Appel ouvert.")}>
                  <QrCode aria-hidden="true" className="h-4 w-4" />Ouvrir l'appel
                </button>
              </div>
            )}
            {open && (
              <div className="grid gap-4 md:grid-cols-[auto_1fr]">
                <div className="flex flex-col items-center gap-2 rounded-xl border border-line p-4">
                  {scanOpen && qr ? (
                    <>
                      <QRCodeSVG value={qr.code} size={220} level="M" marginSize={2} aria-label="QR code de présence" />
                      <p className="text-xs font-medium text-night" aria-live="polite">Nouveau code dans {left} s</p>
                      <p className="text-[11px] text-slate-500">Scan possible jusqu'à {formatDateTime(qr.scanUntil)}</p>
                    </>
                  ) : (
                    <p className="max-w-[220px] text-center text-xs text-slate-600">Fenêtre de scan terminée (RG-09) : corrigez manuellement si besoin, puis clôturez.</p>
                  )}
                </div>
                <div className="space-y-2">
                  <p className="text-sm text-night">
                    <strong>{present}</strong> présent(s) sur {v.roster.length}
                  </p>
                  <button type="button" className={dangerButtonClasses} disabled={action.busy} onClick={() => run(() => r2.rollcall.close(sessionId), (r) => `Appel clôturé : ${r.absents} absent(s)${r.alerts.length ? `, ${r.alerts.length} préavis/alerte(s) émis` : ""}.`)}>
                    <StopCircle aria-hidden="true" className="h-4 w-4" />Clôturer l'appel
                  </button>
                </div>
              </div>
            )}
            <Message message={action.message} />
            <Table
              dense
              columns={[
                { key: "name", label: "Étudiant", render: (s) => <span className="text-night">{s.name} {s.debt && <Badge tone="amber">dette</Badge>}<span className="block font-mono text-[10px] text-slate-500">{s.matricule}</span></span> },
                { key: "status", label: "Statut", render: (s) => s.status === "present" ? <Badge tone="green">Présent{s.mode === "qr" ? " (QR)" : ""}</Badge> : s.status === "absent" ? <Badge tone="red">Absent</Badge> : <Badge>En attente</Badge> },
                { key: "actions", label: "Correction", render: (s) => v.session.rollCall?.openedAt && (
                  <span className="flex gap-1.5">
                    <button type="button" className={secondaryButtonClasses} disabled={action.busy || s.status === "present"} onClick={async () => {
                      const reason = v.session.rollCall?.closedAt ? window.prompt("Motif de la correction (RG-16)") : undefined;
                      if (v.session.rollCall?.closedAt && !reason) return;
                      run(() => r2.rollcall.mark(sessionId, s.id, "present", reason));
                    }}>Présent</button>
                    <button type="button" className={secondaryButtonClasses} disabled={action.busy || s.status === "absent"} onClick={async () => {
                      const reason = v.session.rollCall?.closedAt ? window.prompt("Motif de la correction (RG-16)") : undefined;
                      if (v.session.rollCall?.closedAt && !reason) return;
                      run(() => r2.rollcall.mark(sessionId, s.id, "absent", reason));
                    }}>Absent</button>
                  </span>
                ) },
              ]}
              rows={v.roster.map((s) => ({ ...s, key: s.id }))}
            />
          </div>
        )}
      </Loadable>
    </Card>
  );
}

function RollCallHome() {
  const [day, setDay] = useState(null);
  const clock = useApi(() => r2.clock.get(), []);
  const today = day ?? (clock.data ? isoToday(new Date(clock.data.now)) : null);
  const sessions = useApi(() => (today ? r2.teacher.sessions(today, addDaysIso(today, 6)) : Promise.resolve([])), [today]);
  const [active, setActive] = useState(null);
  if (active) return <RollCallPanel sessionId={active} onClose={() => { setActive(null); sessions.reload(); }} />;
  return (
    <div className="space-y-4">
      <DemoClock onChange={(c) => { setDay(isoToday(new Date(c.now))); }} />
      <Card title="Mes séances des 7 prochains jours" icon={CalendarDays}>
        <Loadable state={sessions}>
          {(items) =>
            items.length ? (
              <ul className="divide-y divide-line">
                {items.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-night">{s.title}</p>
                      <p className="text-xs text-slate-600">{formatDate(s.date)} · {s.start}–{s.end} · {s.roomCode} · {s.enrolled} inscrit(s)</p>
                    </div>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={s.rollCall?.closedAt ? "effectuee" : s.status} />
                      {["prevue", "en_cours", "effectuee", "remplacee"].includes(s.status) && (
                        <button type="button" className={s.window?.canOpen ? primaryButtonClasses : secondaryButtonClasses} onClick={() => setActive(s.id)}>
                          {s.window?.canOpen ? "Faire l'appel" : "Ouvrir"}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Aucune séance sur cette période.</Empty>
            )
          }
        </Loadable>
      </Card>
    </div>
  );
}

/* ========================================================================== */
/*  EDT personnel (E-07) + iCal (E-15)                                         */
/* ========================================================================== */

function TeacherTimetable() {
  const tt = useApi(() => r2.timetable.list(), []);
  const action = useAction();
  return (
    <Card
      title="Mon emploi du temps (semaine type, tous départements)"
      icon={CalendarDays}
      actions={
        <>
          <button type="button" className={secondaryButtonClasses} onClick={() => action.run(() => downloadProtected(editionUrl.ical(), "edt.ics"))}><Download aria-hidden="true" className="h-3.5 w-3.5" />Export iCal</button>
        </>
      }
    >
      <Message message={action.message} />
      <Loadable state={tt}>
        {(data) => (
          <WeekGrid
            grid={data.grid}
            renderCell={(day, slot) => {
              const items = data.sessions.filter((s) => s.day === day && Number(s.slot) === slot);
              return items.length ? <div className="space-y-1">{items.map((s) => <SessionChip key={s.id} session={s} extra={<span className="block text-slate-500">{s.departmentShort}</span>} />)}</div> : null;
            }}
          />
        )}
      </Loadable>
    </Card>
  );
}

/* ========================================================================== */
/*  M0 — Fiche de vœux et charge                                               */
/* ========================================================================== */

const LOAD_LABEL = { sous_charge: ["Sous-charge", "amber"], surcharge: ["Surcharge", "red"], equilibre: ["Équilibre", "green"], non_defini: ["Référence non saisie", "slate"], vacataire: ["Vacataire", "slate"] };

function SlotPicker({ value, onChange, label, grid }) {
  const toggle = (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  return (
    <fieldset>
      <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</legend>
      <div className="mt-1.5 overflow-x-auto">
        <table className="text-[10px]">
          <thead>
            <tr>
              <th />
              {(grid?.slots ?? []).map((s) => <th key={s.n} className="px-1 font-medium text-slate-500">C{s.n}</th>)}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((d) => (
              <tr key={d}>
                <th scope="row" className="pe-2 text-start font-medium text-slate-600">{DAY_LABELS[d].slice(0, 3)}</th>
                {(grid?.slots ?? []).map((s) => {
                  const key = `${d}|${s.n}`;
                  const on = value.includes(key);
                  return (
                    <td key={s.n} className="p-0.5">
                      <button type="button" aria-pressed={on} aria-label={`${DAY_LABELS[d]} C${s.n}`} onClick={() => toggle(key)} className={`h-6 w-8 rounded border ${on ? "border-brand bg-brand" : "border-line bg-white hover:bg-slate-50"}`} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}

function WishSheet({ item, grid, onSaved }) {
  const { campaign, wish, courses } = item;
  const options = courses.flatMap((c) => c.types.map((type) => ({ key: `${c.id}|${type}`, courseId: c.id, type, label: `${c.name} — ${type}` })));
  const [choices, setChoices] = useState(() => (wish?.choices ?? []).sort((a, b) => a.rank - b.rank).map((c) => `${c.courseId}|${c.type}`));
  const [preferred, setPreferred] = useState(wish?.preferredSlots ?? []);
  const [unavailable, setUnavailable] = useState(wish?.unavailableSlots ?? []);
  const [remarks, setRemarks] = useState(wish?.remarks ?? "");
  const [adding, setAdding] = useState("");
  const action = useAction();
  const locked = campaign.locked;
  const move = (i, delta) => setChoices((list) => {
    const next = [...list];
    const [x] = next.splice(i, 1);
    next.splice(i + delta, 0, x);
    return next;
  });
  const save = async () => {
    const body = { choices: choices.map((k) => ({ courseId: k.split("|")[0], type: k.split("|")[1] })), preferredSlots: preferred, unavailableSlots: unavailable, remarks };
    if (await action.run(() => r2.wishes.save(campaign.id, body), "Fiche de vœux enregistrée : le chef de département est notifié.")) onSaved();
  };
  return (
    <Card
      title={`V-02 — Fiche de vœux · ${campaign.departmentName}`}
      icon={ClipboardList}
      actions={<Badge tone={locked ? "slate" : "green"}>{locked ? "Verrouillée" : `Ouverte jusqu'au ${formatDate(campaign.closeAt)}`}</Badge>}
    >
      <div className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Choix classés (3 minimum)</p>
          <ol className="mt-1.5 space-y-1.5">
            {choices.map((k, i) => (
              <li key={k} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs">
                <span className="text-night"><strong>{i + 1}.</strong> {options.find((o) => o.key === k)?.label}</span>
                {!locked && (
                  <span className="flex gap-1">
                    <button type="button" title="Monter" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30"><ArrowUp aria-hidden="true" className="h-3.5 w-3.5" /></button>
                    <button type="button" title="Descendre" disabled={i === choices.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30"><ArrowDown aria-hidden="true" className="h-3.5 w-3.5" /></button>
                    <button type="button" title="Retirer" onClick={() => setChoices((l) => l.filter((x) => x !== k))} className="rounded p-1 text-slate-500 hover:bg-slate-50"><X aria-hidden="true" className="h-3.5 w-3.5" /></button>
                  </span>
                )}
              </li>
            ))}
            {choices.length === 0 && <Empty>Aucun choix.</Empty>}
          </ol>
          {!locked && (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <select aria-label="Ajouter un choix" value={adding} onChange={(e) => setAdding(e.target.value)} className={`${selectClasses} mt-0 flex-1`}>
                <option value="">— Ajouter une matière / un type —</option>
                {options.filter((o) => !choices.includes(o.key)).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <button type="button" className={secondaryButtonClasses} disabled={!adding} onClick={() => { setChoices((l) => [...l, adding]); setAdding(""); }}>Ajouter</button>
            </div>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <SlotPicker label="Créneaux préférés" value={preferred} onChange={locked ? () => {} : setPreferred} grid={grid} />
          <SlotPicker label="Indisponibilités" value={unavailable} onChange={locked ? () => {} : setUnavailable} grid={grid} />
        </div>
        <Field label="Remarques" htmlFor={`rem-${campaign.id}`}>
          <textarea id={`rem-${campaign.id}`} rows={2} disabled={locked} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputClasses} />
        </Field>
        {!locked && <button type="button" className={primaryButtonClasses} disabled={action.busy} onClick={save}>{wish ? "Mettre à jour ma fiche" : "Soumettre ma fiche"}</button>}
        {wish && <p className="text-[11px] text-slate-500">Dernier envoi : {formatDateTime(wish.updatedAt ?? wish.submittedAt)}</p>}
        <Message message={action.message} />
      </div>
    </Card>
  );
}

function WishesAndLoad() {
  const ctx = useApi(() => r2.context(), []);
  const wishes = useApi(() => r2.wishes.mine(), []);
  const load = useApi(() => r2.workload.mine(), []);
  const action = useAction();
  const isPermanent = ctx.data?.teacher?.type === "permanent";
  return (
    <div className="space-y-4">
      <Loadable state={load}>
        {(items) => (
          <Card title="V-06 — Ma charge horaire (RG-15)" icon={ClipboardList} actions={<button type="button" className={secondaryButtonClasses} onClick={() => action.run(() => downloadProtected(editionUrl.teacherLoad(ctx.data?.teacher?.id), "mon-volume-horaire.pdf"))}><Download aria-hidden="true" className="h-3.5 w-3.5" />Fiche PDF (D-05)</button>}>
            <Message message={action.message} />
            <div className="grid gap-4 md:grid-cols-2">
              {items.map((d) => {
                const [label, tone] = LOAD_LABEL[d.load.status] ?? ["—", "slate"];
                return (
                  <div key={d.departmentId} className="rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-night">{d.departmentName}</p>
                    <p className="mt-1 text-2xl font-semibold text-night">{d.load.hours} h <span className="text-sm font-normal text-slate-500">/ semaine</span></p>
                    <p className="mt-1 flex flex-wrap gap-1.5"><Badge tone={tone}>{label}</Badge>{d.load.reference != null && <Badge>Référence {d.load.reference} h</Badge>}</p>
                    <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                      {d.assignments.map((a) => <li key={a.id}>{a.courseName} {a.type} — {a.targetLabel}</li>)}
                      {d.assignments.length === 0 && <li>Aucune affectation pour l'instant.</li>}
                    </ul>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </Loadable>
      {isPermanent ? (
        <Loadable state={wishes}>
          {(items) =>
            items.length ? (
              items.map((item) => <WishSheet key={item.campaign.id} item={item} grid={ctx.data?.settings.find((s) => s.departmentId === item.campaign.departmentId)?.gridNormal} onSaved={wishes.reload} />)
            ) : (
              <Empty>Aucune campagne de vœux ouverte.</Empty>
            )
          }
        </Loadable>
      ) : (
        ctx.data && <Message message={{ tone: "info", text: "RG-22 : les vacataires ne remplissent pas de fiche de vœux." }} />
      )}
    </div>
  );
}

/* ========================================================================== */
/*  M3 — Déclaration et régularisation d'absence                               */
/* ========================================================================== */

function MyAbsences() {
  const clock = useApi(() => r2.clock.get(), []);
  const today = clock.data ? isoToday(new Date(clock.data.now)) : null;
  const upcoming = useApi(() => (today ? r2.teacher.sessions(today, addDaysIso(today, 21)) : Promise.resolve([])), [today]);
  const absences = useApi(() => r2.teacherAbsences.list(), []);
  const [selected, setSelected] = useState([]);
  const [reason, setReason] = useState("");
  const [file, setFile] = useState(null);
  const action = useAction();
  const declare = async (e) => {
    e.preventDefault();
    if (await action.run(() => r2.teacherAbsences.declare(selected, reason, file), "Absence déclarée : chef de département et étudiants notifiés.")) {
      setSelected([]);
      setReason("");
      setFile(null);
      upcoming.reload();
      absences.reload();
    }
  };
  const regularize = async (a) => {
    const kind = window.prompt("Nature : retard, oubli ou autre", "oubli");
    if (!kind) return;
    const motif = window.prompt("Motif de la régularisation");
    if (!motif) return;
    if (await action.run(() => r2.teacherAbsences.regularize(a.id, kind.trim().toLowerCase(), motif), "Régularisation transmise au chef de département.")) absences.reload();
  };
  return (
    <div className="space-y-4">
      <Card title="AE-01 — Déclarer une absence à l'avance" icon={UserX}>
        <form onSubmit={declare} className="space-y-3">
          <Loadable state={upcoming}>
            {(items) => {
              const open = items.filter((s) => s.status === "prevue" && !s.rollCall?.openedAt);
              return open.length ? (
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {open.map((s) => (
                    <li key={s.id}>
                      <label className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs text-night">
                        <input type="checkbox" className="accent-[#006633]" checked={selected.includes(s.id)} onChange={() => setSelected((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))} />
                        {formatDate(s.date)} · {s.start} — {s.title}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Aucune séance à venir déclarable.</Empty>
              );
            }}
          </Loadable>
          <Field label="Motif" htmlFor="ta-reason">
            <input id="ta-reason" required value={reason} onChange={(e) => setReason(e.target.value)} className={inputClasses} placeholder="Ex. : mission scientifique" />
          </Field>
          <Field label="Pièce jointe (facultative, PDF/JPG/PNG)" htmlFor="ta-file">
            <input id="ta-file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={inputClasses} />
          </Field>
          <button type="submit" className={primaryButtonClasses} disabled={action.busy || !selected.length || !reason.trim()}>Déclarer l'absence</button>
        </form>
      </Card>
      <Message message={action.message} />
      <Card title="Historique de mes absences" icon={ClipboardList}>
        <Loadable state={absences}>
          {(items) => (
            <Table
              empty="Aucune absence enregistrée."
              columns={[
                { key: "session", label: "Séance", render: (a) => (a.session ? `${formatDate(a.session.date)} ${a.session.start} — ${a.session.title}` : "—") },
                { key: "origin", label: "Origine", render: (a) => (a.origin === "declaree" ? "Déclarée" : "Détectée (appel non ouvert)") },
                { key: "status", label: "Statut", render: (a) => <Badge tone={a.status === "levee" ? "green" : a.status === "declaree" ? "amber" : "red"}>{{ presumee: "Absent présumé", declaree: "Déclarée", confirmee: "Confirmée", levee: "Levée" }[a.status]}</Badge> },
                { key: "regularization", label: "Régularisation", render: (a) => a.regularization ? a.regularization.reason : a.status === "presumee" ? <button type="button" className={secondaryButtonClasses} onClick={() => regularize(a)}>Régulariser</button> : "—" },
              ]}
              rows={items.map((a) => ({ ...a, key: a.id }))}
            />
          )}
        </Loadable>
      </Card>
    </div>
  );
}

/** Accueil enseignant : prochaine séance, campagnes de vœux à remplir. */
export function TeacherHome({ onOpen }) {
  const next = useApi(() => r2.teacher.next(), []);
  const wishes = useApi(() => r2.wishes.mine().catch(() => []), []);
  const pending = (wishes.data ?? []).filter((w) => !w.campaign.locked && !w.wish);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Prochaine séance" icon={CalendarDays}>
        <Loadable state={next}>
          {(s) => (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-night">{s.title}</p>
              <p className="text-xs text-slate-600">{formatDate(s.date)} · {s.start}–{s.end} · {s.roomCode ?? ""}</p>
              <button type="button" className={primaryButtonClasses} onClick={() => onOpen("appel")}>
                <QrCode aria-hidden="true" className="h-4 w-4" />Faire l'appel
              </button>
            </div>
          )}
        </Loadable>
        {next.data === null && !next.loading && <Empty>Aucune séance à venir.</Empty>}
      </Card>
      <Card title="Fiche de vœux" icon={ClipboardList}>
        {pending.length ? (
          <div className="space-y-2">
            {pending.map((w) => (
              <Message key={w.campaign.id} message={{ tone: "warning", text: `Campagne ${w.campaign.departmentName} ouverte jusqu'au ${formatDate(w.campaign.closeAt)} : fiche non soumise.` }} />
            ))}
            <button type="button" className={primaryButtonClasses} onClick={() => onOpen("voeux")}>Remplir ma fiche</button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-slate-600">Aucune fiche de vœux en attente.</p>
            <button type="button" className={secondaryButtonClasses} onClick={() => onOpen("voeux")}>Voir ma charge</button>
          </div>
        )}
      </Card>
    </div>
  );
}

export function TeacherPedagogy({ section, onSection }) {
  return (
    <div>
      <PageTitle eyebrow="Enseignant" title="R2 Pédagogie" subtitle="Appel par QR code, emploi du temps, vœux et charge, absences." />
      <SubNav items={A2_SECTIONS} value={section} onChange={onSection} />
      {section === "appel" && <RollCallHome />}
      {section === "edt" && <TeacherTimetable />}
      {section === "voeux" && <WishesAndLoad />}
      {section === "absences" && <MyAbsences />}
    </div>
  );
}
