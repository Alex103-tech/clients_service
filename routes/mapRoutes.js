// routes/mapRoutes.js
const express = require("express");
const router = express.Router();

const mapController = require("../controllers/mapController");

// GET /api/maps/event-route?originLat=...&originLng=...&destLat=...&destLng=...&travelMode=DRIVE
router.get("/event-route", mapController.getEventRoute);

// GET /api/maps/event-surroundings?lat=...&lng=...&category=all&radius=900
router.get("/event-surroundings", mapController.getEventSurroundings);

module.exports = router;