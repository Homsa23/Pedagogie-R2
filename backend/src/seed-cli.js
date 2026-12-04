import "dotenv/config";
import { flush, initStore, list } from "./db.js";
import { seedIfEmpty } from "./seed.js";

await initStore();
const created = seedIfEmpty();
flush();
console.log(
  created
    ? `[seed] Base amorcée : ${list("users").length} comptes, ${list("sessions").length} séances, ${list("rooms").length} salles.`
    : "[seed] Base déjà peuplée — aucune action.",
);
process.exit(0);
