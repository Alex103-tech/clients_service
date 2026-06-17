// routes/eventRoutes.js
const express = require("express");
const router = express.Router();

const eventController = require("../controllers/eventController");
const upload = require("../middlewares/uploadEventImage");

const authenticateToken = require("../middlewares/authMiddleware");
const { requireAdmin } = require("../middlewares/authMiddleware");

// ======================================================
// ✅ ROUTES PUBLIQUES : accessibles sans compte
// ======================================================

// Events proches par coordonnées
// GET /api/events/nearby/by-coords?lat=...&lng=...&radiusKm=25
router.get("/nearby/by-coords", eventController.getNearbyEventsByCoords);

// Nouveaux events depuis une date
// GET /api/events/updates?since=ISO_DATE&limit=50
router.get("/updates", eventController.getNewEventsSince);

// Liste de tous les events
// GET /api/events
router.get("/", eventController.getAllEvents);

// Détail d'un event
// GET /api/events/:id
router.get("/:id", eventController.getEventById);

// ======================================================
// ✅ ROUTES PROTÉGÉES UTILISATEUR CONNECTÉ
// ======================================================

// Events proches par user mail
// GET /api/events/nearby/by-user?mail=...&radiusKm=25
router.get(
  "/nearby/by-user",
  authenticateToken,
  eventController.getNearbyEventsForUser
);

// Plus tard, tu pourras ajouter ici :
// router.post("/:id/favorite", authenticateToken, eventController.toggleFavorite);
// router.post("/:id/participate", authenticateToken, eventController.participateToEvent);

// ======================================================
// ✅ ROUTES ADMIN : création/modification/suppression
// ======================================================

router.post(
  "/",
  authenticateToken,
  requireAdmin,
  upload.single("image"),
  eventController.createEvent
);

router.put(
  "/:id",
  authenticateToken,
  requireAdmin,
  upload.single("image"),
  eventController.updateEvent
);

router.delete(
  "/:id",
  authenticateToken,
  requireAdmin,
  eventController.deleteEvent
);

module.exports = router;