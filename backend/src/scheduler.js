import { detectMissedRollCalls } from "./routes/teacherAbsences.js";
import { remindWeeklyReports } from "./routes/reports.js";

/**
 * Tâches périodiques (appelées chaque minute par le serveur) :
 *  - absence enseignant présumée si l'appel n'est pas ouvert à +15 min ;
 *  - rappel aux enseignants qui n'ont pas envoyé leur rapport hebdomadaire (jeudi soir, une fois).
 */
export function runScheduledTasks(now = new Date()) {
  const detected = detectMissedRollCalls(now);
  const reminder = remindWeeklyReports(now);
  return { detected: detected.length, reminded: reminder && !reminder.skipped ? reminder.reminded : 0 };
}
