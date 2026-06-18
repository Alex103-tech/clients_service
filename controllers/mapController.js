// controllers/mapController.js

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatTravelMode(raw) {
  const mode = String(raw || "DRIVE").toUpperCase();

  const allowedModes = ["DRIVE", "WALK", "BICYCLE", "TWO_WHEELER"];

  if (allowedModes.includes(mode)) {
    return mode;
  }

  return "DRIVE";
}

function formatDuration(durationStr) {
  if (!durationStr) return null;

  const seconds = Number(String(durationStr).replace("s", ""));

  if (!Number.isFinite(seconds)) return durationStr;

  const minutes = Math.round(seconds / 60);

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return `${hours} h ${remainingMinutes} min`;
}

function formatDistance(distanceMeters) {
  if (distanceMeters === null || distanceMeters === undefined) return null;

  const meters = Number(distanceMeters);

  if (!Number.isFinite(meters)) return null;

  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }

  return `${(meters / 1000).toFixed(1)} km`;
}

// ======================================================
// ✅ ROUTE 1 : Calculer un itinéraire vers l'évènement
// GET /api/maps/event-route
// ======================================================
exports.getEventRoute = async (req, res) => {
  try {
    if (!GOOGLE_MAPS_API_KEY) {
      return res.status(500).json({
        success: false,
        message: "GOOGLE_MAPS_API_KEY manquant dans le fichier .env",
      });
    }

    const originLat = toNumber(req.query.originLat);
    const originLng = toNumber(req.query.originLng);
    const destLat = toNumber(req.query.destLat);
    const destLng = toNumber(req.query.destLng);
    const travelMode = formatTravelMode(req.query.travelMode);

    if (
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Paramètres requis : originLat, originLng, destLat, destLng.",
      });
    }

    const payload = {
      origin: {
        location: {
          latLng: {
            latitude: originLat,
            longitude: originLng,
          },
        },
      },
      destination: {
        location: {
          latLng: {
            latitude: destLat,
            longitude: destLng,
          },
        },
      },
      travelMode,
      computeAlternativeRoutes: false,
      languageCode: "fr-FR",
      units: "METRIC",
    };

    if (travelMode === "DRIVE") {
      payload.routingPreference = "TRAFFIC_AWARE";
    }

    const response = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify(payload),
      }
    );

    const data = await response.json();

    if (!response.ok || !data.routes || !data.routes[0]) {
      return res.status(500).json({
        success: false,
        message: "Erreur Routes API",
        googleResponse: data,
      });
    }

    const route = data.routes[0];

    return res.status(200).json({
      success: true,
      distanceMeters: route.distanceMeters ?? null,
      distanceText: formatDistance(route.distanceMeters),
      duration: route.duration ?? null,
      durationText: formatDuration(route.duration),
      encodedPolyline: route.polyline?.encodedPolyline ?? null,
    });
  } catch (error) {
    console.error("Erreur getEventRoute :", error);

    return res.status(500).json({
      success: false,
      message: "Erreur serveur lors du calcul de l’itinéraire.",
    });
  }
};

// ======================================================
// ✅ CONFIG DES CATÉGORIES AUTOUR DE L'ÉVÈNEMENT
// ======================================================
const PLACE_CATEGORIES = {
  all: [
    "parking",
    "restaurant",
    "cafe",
    "bar",
    "lodging",
    "bus_station",
    "train_station",
    "subway_station",
  ],
  parking: ["parking"],
  food: ["restaurant", "cafe", "bar"],
  hotel: ["lodging"],
  transport: ["bus_station", "train_station", "subway_station"],
};

function normalizePlaceCategory(raw) {
  const category = String(raw || "all").toLowerCase().trim();

  if (PLACE_CATEGORIES[category]) {
    return category;
  }

  return "all";
}

function getPlaceCategory(types = []) {
  if (!Array.isArray(types)) return "other";

  if (types.includes("parking")) return "parking";

  if (
    types.includes("restaurant") ||
    types.includes("cafe") ||
    types.includes("bar")
  ) {
    return "food";
  }

  if (types.includes("lodging")) return "hotel";

  if (
    types.includes("bus_station") ||
    types.includes("train_station") ||
    types.includes("subway_station") ||
    types.includes("transit_station")
  ) {
    return "transport";
  }

  return "other";
}

// ======================================================
// ✅ ROUTE 2 : Récupérer les lieux autour de l'évènement
// GET /api/maps/event-surroundings?lat=...&lng=...&category=all&radius=900
// ======================================================
exports.getEventSurroundings = async (req, res) => {
  try {
    if (!GOOGLE_MAPS_API_KEY) {
      return res.status(500).json({
        success: false,
        message: "GOOGLE_MAPS_API_KEY manquant dans le fichier .env",
      });
    }

    const lat = toNumber(req.query.lat);
    const lng = toNumber(req.query.lng);
    const radius = toNumber(req.query.radius) || 900;
    const category = normalizePlaceCategory(req.query.category);

    if (lat === null || lng === null) {
      return res.status(400).json({
        success: false,
        message: "lat et lng sont requis.",
      });
    }

    const payload = {
      includedTypes: PLACE_CATEGORIES[category],
      maxResultCount: 15,
      languageCode: "fr",
      locationRestriction: {
        circle: {
          center: {
            latitude: lat,
            longitude: lng,
          },
          radius,
        },
      },
    };

    const response = await fetch(
      "https://places.googleapis.com/v1/places:searchNearby",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask":
            "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.rating,places.googleMapsUri",
        },
        body: JSON.stringify(payload),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(500).json({
        success: false,
        message: "Erreur Places API",
        googleResponse: data,
      });
    }

    const places = (data.places || [])
      .map((place) => {
        const types = place.types || [];
        const placeLat = place.location?.latitude ?? null;
        const placeLng = place.location?.longitude ?? null;

        return {
          id: place.id,
          name: place.displayName?.text || "Lieu sans nom",
          address: place.formattedAddress || "",
          latitude: placeLat,
          longitude: placeLng,
          rating: place.rating || null,
          types,
          category: getPlaceCategory(types),
          googleMapsUri: place.googleMapsUri || null,
        };
      })
      .filter((place) => place.latitude !== null && place.longitude !== null);

    return res.status(200).json({
      success: true,
      category,
      radius,
      count: places.length,
      places,
    });
  } catch (error) {
    console.error("Erreur getEventSurroundings :", error);

    return res.status(500).json({
      success: false,
      message: "Erreur serveur lors de la récupération des lieux proches.",
    });
  }
};