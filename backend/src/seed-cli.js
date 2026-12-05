import "dotenv/config";
import { flush, initStore, list } from "./db.js";
import { seedData, seedIfEmpty } from "./seed.js";

// npm run seed        → amorce la base seulement si elle est vide ;
// npm run seed:reset  → remplace TOUTES les données par le jeu de démonstration
//                        (arrêter le serveur avant : il réécrit la base au prochain changement).
const reset = process.argv.includes("--reset");

await initStore();
let created;
if (reset) {
  seedData();
  created = true;
} else {
  created = seedIfEmpty();
}
await flush();
console.log(
  created
    ? `[seed] Base ${reset ? "réinitialisée" : "amorcée"} : ${list("users").length} comptes, ${list("sessions").length} séances, ${list("rooms").length} salles.`
    : "[seed] Base déjà peuplée — aucune action (utilisez « npm run seed:reset » pour repartir du jeu de démonstration).",
);
process.exit(0);
