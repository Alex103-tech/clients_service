// middlewares/authMiddleware.js
const jwt = require("jsonwebtoken");

const SECRET = process.env.JWT_SECRET;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];

  // Format attendu : Authorization: Bearer TOKEN
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({
      message: "Token manquant",
    });
  }

  // ✅ Token admin utilisé par le dashboard React Admin
  if (ADMIN_TOKEN && token === ADMIN_TOKEN) {
    req.user = {
      role: "admin",
    };
    return next();
  }

  // ✅ Token utilisateur Flutter
  if (!SECRET) {
    return res.status(500).json({
      message: "JWT_SECRET manquant dans les variables d'environnement",
    });
  }

  jwt.verify(token, SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({
        message: "Token invalide",
      });
    }

    req.user = user;
    next();
  });
}

// ✅ Middleware pour protéger les actions admin
function requireAdmin(req, res, next) {
  if (req.user && req.user.role === "admin") {
    return next();
  }

  return res.status(403).json({
    message: "Accès réservé à l'administrateur",
  });
}

module.exports = authenticateToken;
module.exports.requireAdmin = requireAdmin;