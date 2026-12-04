import jwt from "jsonwebtoken";
import { find } from "./db.js";

const DEFAULT_SECRET = "pui-r2-demo-secret-change-me";
const SECRET = process.env.JWT_SECRET || DEFAULT_SECRET;
if (process.env.NODE_ENV === "production" && SECRET === DEFAULT_SECRET) {
  throw new Error(
    "JWT_SECRET doit être défini en production (le secret de démonstration est refusé).",
  );
}
const EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.matricule,
      role: user.role,
      name: user.name,
      group: user.group,
      promo: user.promo,
    },
    SECRET,
    { expiresIn: EXPIRES_IN },
  );
}

export function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

export function verifyToken(token) {
  return jwt.verify(token, SECRET);
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: "Authentification requise." });
  }
  try {
    const payload = verifyToken(token);
    const user = find("users", (item) => item.matricule === payload.sub);
    if (!user) {
      return res.status(401).json({ error: "Compte introuvable." });
    }
    req.user = user;
    req.tokenPayload = payload;
    return next();
  } catch {
    return res
      .status(401)
      .json({ error: "Jeton invalide ou expiré. Veuillez vous reconnecter." });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentification requise." });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Accès refusé : rôle ${req.user.role} non autorisé pour cette action.`,
      });
    }
    return next();
  };
}

/** Rôles connus de la plateforme (RBAC explicite sur chaque route). */
export const ALL_ROLES = ["A1", "A2", "N1", "N2", "N3"];
export const STAFF_ROLES = ["A2", "N1", "N2", "N3"];
export const SUPERVISION_ROLES = ["N1", "N2", "N3"];

export const jwtSecret = SECRET;
