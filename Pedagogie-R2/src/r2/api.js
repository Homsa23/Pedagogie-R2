import { getToken, request } from "../services/api";

/* Client des modules CDC v2.0 (préfixe /api/r2). */

const q = (params = {}) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : "";
};

const get = (path, params) => request(`/api/r2${path}${q(params)}`);
const post = (path, body) => request(`/api/r2${path}`, { method: "POST", body: body ?? {} });
const put = (path, body) => request(`/api/r2${path}`, { method: "PUT", body: body ?? {} });
const del = (path, body) => request(`/api/r2${path}`, { method: "DELETE", body: body ?? {} });
const form = (path, data) => request(`/api/r2${path}`, { method: "POST", body: data, isForm: true });

export const r2 = {
  context: () => get("/context"),
  clock: {
    get: () => get("/clock"),
    advance: (minutes) => post("/clock", { advanceMinutes: minutes }),
    set: (iso) => post("/clock", { setTo: iso }),
    reset: () => post("/clock", { reset: true }),
  },
  calendar: { get: () => get("/calendar"), save: (body) => put("/calendar", body) },
  rooms: {
    list: (params) => get("/rooms", params),
    allocate: (departmentId, roomIds, reason) => put("/rooms/allocations", { departmentId, roomIds, reason }),
    suggested: () => post("/rooms/allocations/suggested"),
  },
  settings: {
    get: (departmentId) => get("/settings", { departmentId }),
    save: (body) => put("/settings", body),
    saveGrid: (kind, grid) => put(`/settings/grid/${kind}`, grid),
  },
  campaigns: {
    list: () => get("/campaigns"),
    create: (body) => post("/campaigns", body),
    update: (id, body) => put(`/campaigns/${id}`, body),
    close: (id) => post(`/campaigns/${id}/close`),
    remind: (id) => post(`/campaigns/${id}/remind`),
    tracking: (id) => get(`/campaigns/${id}/tracking`),
    wishes: (id) => get(`/campaigns/${id}/wishes`),
    assignments: (id) => get(`/campaigns/${id}/assignments`),
    propose: (id) => post(`/campaigns/${id}/propose`),
    validate: (id) => post(`/campaigns/${id}/validate`),
  },
  assignments: {
    save: (body) => post("/assignments", body),
    remove: (id, reason) => del(`/assignments/${id}`, { reason }),
  },
  wishes: { mine: () => get("/wishes/mine"), save: (campaignId, body) => put(`/wishes/${campaignId}`, body) },
  workload: { mine: () => get("/workload/mine") },
  timetable: {
    list: (params) => get("/timetable", params),
    check: (body) => post("/timetable/check", body),
    create: (body) => post("/timetable", body),
    update: (id, body) => put(`/timetable/${id}`, body),
    remove: (id, motif) => del(`/timetable/${id}`, { motif }),
    conflicts: (departmentId) => get("/timetable/conflicts", { departmentId }),
    publish: () => post("/timetable/publish"),
  },
  dated: {
    list: (params) => get("/dated-sessions", params),
    summary: (departmentId) => get("/dated-sessions/summary", { departmentId }),
  },
  debts: { mine: () => get("/debts/mine"), choose: (id, key, choice) => post(`/debts/${id}/choice`, { key, choice }) },
  exams: {
    list: (params) => get("/exams", params),
    create: (body) => post("/exams", body),
    remove: (id, motif) => del(`/exams/${id}`, { motif }),
    publish: () => post("/exams/publish"),
  },
  teacher: {
    sessions: (from, to) => get("/teacher/sessions", { from, to }),
    next: () => get("/teacher/next-session"),
  },
  rollcall: {
    get: (id) => get(`/rollcall/${id}`),
    open: (id) => post(`/rollcall/${id}/open`),
    qr: (id) => get(`/rollcall/${id}/qr`),
    mark: (id, studentId, status, reason) => post(`/rollcall/${id}/mark`, { studentId, status, reason }),
    close: (id) => post(`/rollcall/${id}/close`),
    scan: (code) => post("/rollcall/scan", { code }),
  },
  absences: {
    mine: () => get("/absences/mine"),
    department: (departmentId) => get("/absences/department", { departmentId }),
  },
  justifications: {
    list: () => get("/justifications"),
    submit: (absenceIds, note, file) => {
      const data = new FormData();
      data.append("absenceIds", absenceIds.join(","));
      data.append("note", note ?? "");
      data.append("file", file);
      return form("/justifications", data);
    },
    decide: (id, decision, reason) => post(`/justifications/${id}/decide`, { decision, reason }),
    fileUrl: (id) => `/api/r2/justifications/${id}/file`,
  },
  teacherAbsences: {
    list: (params) => get("/teacher-absences", params),
    declare: (datedSessionIds, reason, file) => {
      const data = new FormData();
      data.append("datedSessionIds", datedSessionIds.join(","));
      data.append("reason", reason);
      if (file) data.append("file", file);
      return form("/teacher-absences", data);
    },
    regularize: (id, kind, reason) => post(`/teacher-absences/${id}/regularize`, { kind, reason }),
    decide: (id, decision, reason) => post(`/teacher-absences/${id}/decide`, { decision, reason }),
    replacements: (id) => get(`/teacher-absences/${id}/replacements`),
    replace: (id, teacherId) => post(`/teacher-absences/${id}/replace`, { teacherId }),
  },
  dashboard: {
    department: (departmentId) => get("/dashboard/department", { departmentId }),
    faculty: (facultyId) => get("/dashboard/faculty", { facultyId }),
    university: () => get("/dashboard/university"),
  },
};

/** Télécharge un fichier protégé (PDF, iCal, justificatif) avec le jeton. */
export async function downloadProtected(path, filename) {
  const base = (import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? "" : "http://localhost:8000")).replace(/\/$/, "");
  const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      message = (await response.json()).error ?? message;
    } catch {
      /* réponse non JSON */
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const editionUrl = {
  specialtyTimetable: (id) => `/api/r2/editions/specialty/${id}/timetable.pdf`,
  specialtyExams: (id) => `/api/r2/editions/specialty/${id}/exams.pdf`,
  teacherTimetable: (id) => `/api/r2/editions/teacher/${id}/timetable.pdf`,
  roomOccupation: (id) => `/api/r2/editions/room/${id}/occupation.pdf`,
  teacherLoad: (id) => `/api/r2/editions/teacher/${id}/load.pdf`,
  workload: (departmentId) => `/api/r2/editions/workload.pdf${departmentId ? `?departmentId=${departmentId}` : ""}`,
  ical: () => "/api/r2/editions/ical",
};
