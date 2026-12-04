import { detectMissedRollCalls } from "./routes/teacherAbsences.js";
import { maybeSendScheduledReport } from "./routes/reports.js";

/**
 * Tâches périodiques (appelées chaque minute par le serveur) :
 *  - absence enseignant présumée si l'appel n'est pas ouvert à +15 min ;
 *  - rapport hebdomadaire envoyé à N1 le jeudi soir (sans doublon).
 */
export function runScheduledTasks(now = new Date()) {
  const detected = detectMissedRollCalls(now);
  const report = maybeSendScheduledReport(now);
  return { detected: detected.length, report: report && !report.skipped ? report.report.week : null };
}
