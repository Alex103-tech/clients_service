// routes/paymentRoutes.js
const express = require("express");
const router = express.Router();

const paymentController = require("../controllers/paymentController");
const authenticateToken = require("../middlewares/authMiddleware");

// ✅ créer session Stripe pour billet événement
router.post(
  "/create-checkout-session",
  authenticateToken,
  paymentController.createCheckoutSession
);

// ✅ créer session Stripe pour abonnement
router.post(
  "/create-subscription-session",
  authenticateToken,
  paymentController.createSubscriptionCheckoutSession
);

// ✅ pages de retour Stripe
router.get("/payment-success", paymentController.paymentSuccessPage);
router.get("/payment-cancel", paymentController.paymentCancelPage);

// ✅ consulter les paiements
router.get("/client/:clientId", authenticateToken, paymentController.getPaymentsByClient);
router.get("/:id", authenticateToken, paymentController.getPaymentById);
router.get("/", authenticateToken, paymentController.getAllPayments);

module.exports = router;