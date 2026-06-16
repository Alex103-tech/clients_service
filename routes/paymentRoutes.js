// routes/paymentRoutes.js
const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");

// ✅ créer session Stripe
router.post("/create-checkout-session", paymentController.createCheckoutSession);

// ✅ pages de retour Stripe
router.get("/payment-success", paymentController.paymentSuccessPage);
router.get("/payment-cancel", paymentController.paymentCancelPage);

// ✅ consulter les paiements
router.get("/client/:clientId", paymentController.getPaymentsByClient);
router.get("/:id", paymentController.getPaymentById);
router.get("/", paymentController.getAllPayments);

module.exports = router;