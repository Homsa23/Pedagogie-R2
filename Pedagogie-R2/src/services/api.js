/* -------------------------------------------------------------------------- */
/*  Client HTTP centralisé — PUI R2 Pédagogie                                 */
/* -------------------------------------------------------------------------- */

// En dev, chaîne vide = même origine : les appels passent par le proxy Vite
// (/api → backend), ce qui fonctionne en HTTPS et depuis un téléphone du réseau.
const BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ??
  (import.meta.env.DEV ? "" : "http://localhost:8000")
).replace(/\/$/, "");

const TOKEN_KEY = "pui-r2-token";
const USER_KEY = "pui-r2-user";

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Vrai lorsque l'utilisateur est authentifié auprès du backend (hors démo hors ligne). */
export function isBackendConnected() {
  const token = getToken();
  return Boolean(token) && token !== "offline-demo";
}

export function getCurrentUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    /* stockage indisponible */
  }
  window.dispatchEvent(new CustomEvent("pui:auth", { detail: { user } }));
}

export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    /* stockage indisponible */
  }
  window.dispatchEvent(new CustomEvent("pui:auth", { detail: { user: null } }));
}

async function parseResponse(response) {
  const type = response.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    return response.json();
  }
  if (type.includes("application/pdf") || type.includes("octet-stream")) {
    return response.blob();
  }
  return response.text();
}

export async function request(path, options = {}) {
  const { method = "GET", body, headers = {}, isForm = false } = options;
  const token = getToken();
  const finalHeaders = { ...headers };
  if (token) finalHeaders.Authorization = `Bearer ${token}`;
  if (!isForm && body !== undefined) {
    finalHeaders["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: finalHeaders,
      body:
        body === undefined
          ? undefined
          : isForm
            ? body
            : JSON.stringify(body),
    });
  } catch (networkError) {
    throw new ApiError(
      "API indisponible. Vérifiez que le serveur tourne sur le port 8000.",
      0,
      null,
    );
  }

  const payload = await parseResponse(response).catch(() => null);
  if (!response.ok) {
    const message =
      (payload && typeof payload === "object" && (payload.error || payload.message)) ||
      `Erreur HTTP ${response.status}`;
    throw new ApiError(message, response.status, payload);
  }
  return payload;
}

/** Exécute une synchronisation sans bloquer l'interface. */
export function sync(promiseFactory) {
  try {
    const result = promiseFactory();
    if (result && typeof result.catch === "function") {
      result.catch((error) => {
        if (import.meta.env.DEV && error?.status !== 0) {
          console.warn("[api:sync]", error.message);
        }
      });
    }
    return result;
  } catch (error) {
    if (import.meta.env.DEV) console.warn("[api:sync]", error.message);
    return null;
  }
}

async function login(matricule, password) {
  const data = await request("/api/auth/login", {
    method: "POST",
    body: { matricule, password },
  });
  setSession(data.token, data.user);
  return data.user;
}

async function me() {
  const data = await request("/api/auth/me");
  if (data?.user) {
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    } catch {
      /* ignore */
    }
  }
  return data.user;
}

async function demoAccounts() {
  return request("/api/auth/demo-accounts");
}

async function notificationsList() {
  return request("/api/notifications");
}

async function notificationsReadAll() {
  return request("/api/notifications/read-all", { method: "POST" });
}

async function download(path, fallbackName = "document") {
  const token = getToken();
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload.error || message;
    } catch {
      /* ignore */
    }
    throw new ApiError(message, response.status, null);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") || "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match ? match[1] : fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { ok: true, filename };
}

/** Récupère un fichier protégé sous forme de Blob (aperçu dans l'interface). */
async function fetchBlob(path) {
  const token = getToken();
  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError("API indisponible.", 0, null);
  }
  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload.error || message;
    } catch {
      /* ignore */
    }
    throw new ApiError(message, response.status, null);
  }
  return response.blob();
}

/** Vérifie l'accès M3 sans conserver le fichier téléchargé. */
async function checkResourceAccess(resourceId) {
  const token = getToken();
  try {
    const response = await fetch(
      `${BASE_URL}/api/resources/${resourceId}/download`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        message: "Téléchargement autorisé — contrôle M3 validé.",
      };
    }
    let message = `Erreur HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload.error || message;
    } catch {
      /* ignore */
    }
    return { ok: false, status: response.status, message };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "API indisponible : démarrez le backend sur le port 8000.",
    };
  }
}

export const api = {
  baseUrl: BASE_URL,
  login,
  me,
  demoAccounts,
  logout: clearSession,
  notifications: {
    list: notificationsList,
    readAll: notificationsReadAll,
  },
  sessions: {
    list: (params = "") => request(`/api/sessions${params}`),
    create: (payload) =>
      request("/api/sessions", { method: "POST", body: payload }),
    update: (id, payload) =>
      request(`/api/sessions/${id}`, { method: "PUT", body: payload }),
    remove: (id) => request(`/api/sessions/${id}`, { method: "DELETE" }),
    validate: (payload) =>
      request("/api/sessions/validate", { method: "POST", body: payload }),
    saveLevel: (payload) =>
      request("/api/sessions/bulk", { method: "POST", body: payload }),
    publish: (payload) =>
      request("/api/sessions/publish", { method: "POST", body: payload }),
  },
  levels: {
    list: () => request("/api/levels"),
    create: (payload) =>
      request("/api/levels", { method: "POST", body: payload }),
    addGroup: (id, group) =>
      request(`/api/levels/${id}/groups`, { method: "POST", body: { group } }),
  },
  faculty: {
    coverage: () => request("/api/faculty/coverage"),
  },
  rooms: {
    list: () => request("/api/rooms"),
    availability: ({ day, slot, exclude, date } = {}) => {
      const params = new URLSearchParams({ day, slot });
      if (exclude) params.set("exclude", exclude);
      if (date) params.set("date", date);
      return request(`/api/rooms/availability?${params}`);
    },
    create: (room) => request("/api/rooms", { method: "POST", body: room }),
    setDepartments: (code, departments) =>
      request(`/api/rooms/${encodeURIComponent(code)}/departments`, { method: "PATCH", body: { departments } }),
    toggle: (code, status) =>
      request(`/api/rooms/${encodeURIComponent(code)}`, {
        method: "PATCH",
        body: { status },
      }),
  },
  attendance: {
    issueQr: (sessionId) =>
      request(`/api/attendance/sessions/${sessionId}/qr`, { method: "POST" }),
    scan: (code) =>
      request("/api/attendance/scan", { method: "POST", body: { code } }),
    getSession: (sessionId) =>
      request(`/api/attendance/sessions/${encodeURIComponent(sessionId)}`),
    mark: (sessionId, studentId, status) =>
      request(
        `/api/attendance/sessions/${encodeURIComponent(sessionId)}/mark`,
        { method: "POST", body: { studentId, status } },
      ),
    close: (sessionId, records) =>
      request(`/api/attendance/sessions/${sessionId}/close`, {
        method: "POST",
        body: { records },
      }),
  },
  absences: {
    list: () => request("/api/absences"),
  },
  justificatifs: {
    submit: (absenceId, file, note) => {
      const form = new FormData();
      if (file) form.append("file", file);
      form.append("note", note ?? "");
      return request(`/api/absences/${absenceId}/justificatif`, {
        method: "POST",
        body: form,
        isForm: true,
      });
    },
    review: (absenceId, decision, reason) =>
      request(`/api/absences/${absenceId}/review`, {
        method: "POST",
        body: { decision, reason },
      }),
  },
  resources: {
    list: (params = "") => request(`/api/resources${params}`),
    publish: (payload) => {
      const form = new FormData();
      Object.entries(payload).forEach(([key, value]) => {
        if (value !== undefined && value !== null) form.append(key, value);
      });
      return request("/api/resources", {
        method: "POST",
        body: form,
        isForm: true,
      });
    },
    addVersion: (id, file) => {
      const form = new FormData();
      if (file) form.append("file", file);
      return request(`/api/resources/${id}/versions`, {
        method: "POST",
        body: form,
        isForm: true,
      });
    },
    download: (id, fallbackName) =>
      download(`/api/resources/${id}/download`, fallbackName),
    checkAccess: checkResourceAccess,
  },
  announcements: {
    list: () => request("/api/announcements"),
    publish: (payload) =>
      request("/api/announcements", { method: "POST", body: payload }),
  },
  makeups: {
    list: () => request("/api/makeups"),
    submit: (payload) =>
      request("/api/makeups", { method: "POST", body: payload }),
    review: async (id, decision, context) => {
      try {
        return await request(`/api/makeups/${id}/review`, {
          method: "POST",
          body: { decision, room: context?.room, note: context?.note },
        });
      } catch (error) {
        if (error.status !== 404 || !context) throw error;
        const all = await request("/api/makeups");
        const match = (all || []).find(
          (item) =>
            item.id === id ||
            (item.module === context.module &&
              item.group === context.group &&
              item.date === context.date &&
              item.slot === context.slot),
        );
        if (!match) throw error;
        return request(`/api/makeups/${match.id}/review`, {
          method: "POST",
          body: { decision, room: context?.room, note: context?.note },
        });
      }
    },
  },
  wishes: {
    list: () => request("/api/wishes"),
    modulesByYear: (year) =>
      request(`/api/wishes/modules-by-year${year ? `?year=${encodeURIComponent(year)}` : ""}`),
    submit: (payload) => request("/api/wishes", { method: "POST", body: payload }),
    decide: (id, payload) =>
      request(`/api/wishes/${id}/decision`, { method: "POST", body: payload }),
    autoAssign: (payload = {}) =>
      request("/api/wishes/auto-assign", { method: "POST", body: payload }),
    assign: (payload) => request("/api/wishes/assign", { method: "POST", body: payload }),
  },
  exclusions: {
    list: () => request("/api/exclusions"),
    propose: (payload) =>
      request("/api/exclusions", { method: "POST", body: payload }),
    decide: async (id, decision, note, verificationCode) => {
      try {
        return await request(`/api/exclusions/${id}/decision`, {
          method: "POST",
          body: { decision, note },
        });
      } catch (error) {
        if (error.status !== 404) throw error;
        const all = await request("/api/exclusions");
        const match = (all || []).find(
          (item) =>
            item.id === id || item.verificationCode === verificationCode,
        );
        if (!match) throw error;
        return request(`/api/exclusions/${match.id}/decision`, {
          method: "POST",
          body: { decision, note },
        });
      }
    },
    downloadPdf: async (id, context) => {
      const verificationCode =
        typeof context === "string" ? context : context?.verificationCode;
      try {
        return await download(
          `/api/exports/exclusions/${id}.pdf`,
          `exclusion-${id}.pdf`,
        );
      } catch (error) {
        if (error.status !== 404) throw error;
        const all = await request("/api/exclusions");
        const match = (all || []).find(
          (item) =>
            item.id === id ||
            item.verificationCode === verificationCode ||
            (context?.studentMatricule &&
              item.studentMatricule === context.studentMatricule &&
              item.module === context.module),
        );
        if (!match) throw error;
        return download(
          `/api/exports/exclusions/${match.id}.pdf`,
          `exclusion-${match.id}.pdf`,
        );
      }
    },
  },
  progres: {
    /** Notes PROGRES — lecture seule, périmètre filtré côté serveur. */
    grades: (params = {}) => {
      const query = new URLSearchParams(
        Object.entries(params).filter(([, value]) => Boolean(value)),
      ).toString();
      return request(`/api/progres/grades${query ? `?${query}` : ""}`);
    },
    transmit: (key) =>
      request("/api/progres/transmissions", {
        method: "POST",
        headers: { "Idempotency-Key": key },
      }),
  },
  exports: {
    edtPdf: (params = "") =>
      download(`/api/exports/edt.pdf${params}`, "pui-r2-edt.pdf"),
    edtIcs: (params = "") =>
      download(`/api/exports/edt.ics${params}`, "pui-r2-edt.ics"),
    emdPdf: (params = "") =>
      download(`/api/exports/emd.pdf${params}`, "pui-r2-planning-emd.pdf"),
    roomsPdf: () =>
      download("/api/exports/rooms-occupancy.pdf", "pui-r2-salles-occupation.pdf"),
    teacherLoadPdf: (params = "") =>
      download(`/api/exports/teacher-load.pdf${params}`, "pui-r2-volume-horaire.pdf"),
    weeklyReportPdf: (week, department = null) =>
      download(
        `/api/exports/weekly-report.pdf?week=${encodeURIComponent(week)}${department ? `&department=${encodeURIComponent(department)}` : ""}`,
        `pui-r2-rapport-hebdo-${week}${department ? `-${department.replace(/^Département /, "").toLowerCase()}` : ""}.pdf`,
      ),
    statsPdf: () => download("/api/exports/stats.pdf", "pui-r2-statistiques.pdf"),
    statsCsv: () => download("/api/exports/stats.csv", "pui-r2-statistiques.csv"),
  },
  reports: {
    weekly: (week) =>
      request(`/api/reports/weekly${week ? `?week=${encodeURIComponent(week)}` : ""}`),
    // A2 → N1 : l'enseignant envoie son rapport ; N1 → N2 : le chef le transmet au doyen.
    submit: ({ week, department, note } = {}) =>
      request("/api/reports/weekly/submit", { method: "POST", body: { week, department, note } }),
    forward: ({ week, note } = {}) =>
      request("/api/reports/weekly/forward", { method: "POST", body: { week, note } }),
  },
  stats: {
    overview: () => request("/api/stats/overview"),
  },
  settings: {
    get: (department) =>
      request(
        `/api/settings${department ? `?department=${encodeURIComponent(department)}` : ""}`,
      ),
    update: (payload) =>
      request("/api/settings", { method: "PUT", body: payload }),
  },
  suggestedEdts: {
    list: () => request("/api/suggested-edts"),
    create: (payload) => request("/api/suggested-edts", { method: "POST", body: payload }),
    update: (id, payload) => request(`/api/suggested-edts/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  },
  users: {
    list: () => request("/api/auth/users"),
  },
  exams: {
    list: () => request("/api/exams"),
    create: (payload) => request("/api/exams", { method: "POST", body: payload }),
    update: (id, payload) => request(`/api/exams/${id}`, { method: "PUT", body: payload }),
    remove: (id, reason) =>
      request(`/api/exams/${id}`, { method: "DELETE", body: reason ? { reason } : undefined }),
    publish: (promo) =>
      request("/api/exams/publish", { method: "POST", body: promo ? { promo } : {} }),
  },
  teacherAbsences: {
    list: (week) =>
      request(`/api/teacher-absences${week ? `?week=${encodeURIComponent(week)}` : ""}`),
    declare: (payload) => request("/api/teacher-absences", { method: "POST", body: payload }),
    regularize: (id, payload) =>
      request(`/api/teacher-absences/${id}/regularize`, { method: "POST", body: payload }),
    decide: (id, decision) =>
      request(`/api/teacher-absences/${id}/decision`, { method: "POST", body: { decision } }),
    detect: (at) =>
      request("/api/teacher-absences/detect", { method: "POST", body: at ? { at } : {} }),
  },
  audit: {
    list: (limit = 50) => request(`/api/audit?limit=${limit}`),
  },
  messages: {
    list: () => request("/api/messages"),
    send: ({ recipientRole, recipientMatricule, subject, body, parentId, file }) => {
      const form = new FormData();
      if (recipientRole) form.append("recipientRole", recipientRole);
      if (recipientMatricule) form.append("recipientMatricule", recipientMatricule);
      if (parentId) form.append("parentId", parentId);
      form.append("subject", subject);
      form.append("body", body);
      if (file) form.append("attachment", file);
      return request("/api/messages", { method: "POST", body: form, isForm: true });
    },
    download: (id, fileName) =>
      download(`/api/messages/${encodeURIComponent(id)}/attachment`, fileName),
    attachmentBlob: (id) =>
      fetchBlob(`/api/messages/${encodeURIComponent(id)}/attachment`),
  },
  health: () => request("/api/health"),
};

export default api;
