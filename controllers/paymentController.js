// controllers/paymentController.js
const stripe = require("../services/stripe");
const Payment = require("../models/paymentModel");
const db = require("../services/db");

/**
 * Plans d'abonnement disponibles
 * Les montants sont en centimes :
 * 499 = 4,99 €
 * 999 = 9,99 €
 */
const SUBSCRIPTION_PLANS = {
  decouverte: {
    name: "Pack Découverte",
    amount: 499,
    currency: "eur",
  },
  premium: {
    name: "Pack Premium +",
    amount: 999,
    currency: "eur",
  },
};

function getClientUrl() {
  return (process.env.CLIENT_URL || process.env.APP_URL || "")
    .trim()
    .replace(/\/$/, "");
}

/**
 * =========================================================
 * 1. CRÉER UNE SESSION STRIPE POUR ACHETER UN BILLET EVENT
 * =========================================================
 */
exports.createCheckoutSession = async (req, res) => {
  try {
    // Si tu protèges la route avec le middleware JWT,
    // req.user.userId sera utilisé.
    // Sinon, on garde clientId depuis le body pour ne pas casser ton ancien code.
    const clientId = req.user?.userId || req.body.clientId;
    const { eventId } = req.body;

    if (!clientId || !eventId) {
      return res.status(400).json({
        error: "clientId et eventId sont requis.",
      });
    }

    // Vérifier que le client existe
    const [clientRows] = await db.query(
      `SELECT * FROM client WHERE Id = ? LIMIT 1`,
      [clientId]
    );

    if (!clientRows.length) {
      return res.status(404).json({
        error: "Client introuvable.",
      });
    }

    const client = clientRows[0];

    // Vérifier que l'événement existe
    const [eventRows] = await db.query(
      `SELECT * FROM event WHERE id = ? LIMIT 1`,
      [eventId]
    );

    if (!eventRows.length) {
      return res.status(404).json({
        error: "Événement introuvable.",
      });
    }

    const eventData = eventRows[0];

    const montant = Number(eventData.prix);
    const devise = String(eventData.devise || "eur").toLowerCase();

    if (isNaN(montant) || montant <= 0) {
      return res.status(400).json({
        error: "Prix de l'événement invalide ou manquant.",
      });
    }

    const clientUrl = getClientUrl();

    if (!clientUrl) {
      return res.status(500).json({
        error: "CLIENT_URL ou APP_URL manquant dans les variables d'environnement.",
      });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],

      line_items: [
        {
          price_data: {
            currency: devise,
            product_data: {
              name: eventData.title || eventData.titre || "Billet événement",
              description: eventData.description || "Paiement EventGo",
            },
            unit_amount: Math.round(montant * 100),
          },
          quantity: 1,
        },
      ],

      metadata: {
        clientId: String(clientId),
        eventId: String(eventId),
        type: "event_ticket",
      },

      customer_email: client.mail || undefined,

      success_url: `${clientUrl}/api/payments/payment-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/api/payments/payment-cancel`,
    });

    return res.status(200).json({
      message: "Session Stripe créée avec succès.",
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    console.error("Erreur createCheckoutSession :", error);
    return res.status(500).json({
      error: "Impossible de créer la session Stripe.",
    });
  }
};

/**
 * =========================================================
 * 2. CRÉER UNE SESSION STRIPE POUR UN ABONNEMENT
 * =========================================================
 */
exports.createSubscriptionCheckoutSession = async (req, res) => {
  try {
    const { planCode } = req.body;

    // Ici on récupère l'utilisateur connecté grâce au middleware JWT
    const clientId = req.user?.userId;

    if (!clientId) {
      return res.status(401).json({
        error: "Utilisateur non connecté.",
      });
    }

    if (!planCode || !SUBSCRIPTION_PLANS[planCode]) {
      return res.status(400).json({
        error: "Plan d'abonnement invalide.",
      });
    }

    const plan = SUBSCRIPTION_PLANS[planCode];

    // Vérifier que le client existe
    const [clientRows] = await db.query(
      `SELECT * FROM client WHERE Id = ? LIMIT 1`,
      [clientId]
    );

    if (!clientRows.length) {
      return res.status(404).json({
        error: "Client introuvable.",
      });
    }

    const client = clientRows[0];

    const clientUrl = getClientUrl();

    if (!clientUrl) {
      return res.status(500).json({
        error: "CLIENT_URL ou APP_URL manquant dans les variables d'environnement.",
      });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],

      customer_email: client.mail || undefined,
      client_reference_id: String(clientId),

      line_items: [
        {
          price_data: {
            currency: plan.currency,
            unit_amount: plan.amount,
            recurring: {
              interval: "month",
            },
            product_data: {
              name: plan.name,
              description: `Abonnement mensuel ${plan.name} - EventGo`,
            },
          },
          quantity: 1,
        },
      ],

      metadata: {
        type: "subscription",
        clientId: String(clientId),
        planCode: planCode,
      },

      subscription_data: {
        metadata: {
          type: "subscription",
          clientId: String(clientId),
          planCode: planCode,
        },
      },

      success_url: `${clientUrl}/api/payments/payment-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/api/payments/payment-cancel`,
    });

    return res.status(200).json({
      message: "Session d'abonnement Stripe créée avec succès.",
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    console.error("Erreur createSubscriptionCheckoutSession :", error);
    return res.status(500).json({
      error: "Impossible de créer la session d'abonnement Stripe.",
    });
  }
};

/**
 * =========================================================
 * 3. WEBHOOK STRIPE
 * =========================================================
 */
exports.stripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("Signature webhook invalide :", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      /**
       * Paiement ou abonnement terminé avec succès
       */
      case "checkout.session.completed": {
        const session = event.data.object;

        const type = session.metadata?.type || null;
        const clientId = session.metadata?.clientId || null;
        const eventId = session.metadata?.eventId || null;
        const planCode = session.metadata?.planCode || null;

        const paymentIntentId = session.payment_intent || null;
        const subscriptionId = session.subscription || null;
        const stripeCustomerId = session.customer || null;

        const amountTotal = session.amount_total || 0;
        const currency = session.currency || "eur";
        const customerEmail = session.customer_details?.email || null;

        let paymentMethodType = null;

        if (
          Array.isArray(session.payment_method_types) &&
          session.payment_method_types.length > 0
        ) {
          paymentMethodType = session.payment_method_types[0];
        }

        // Éviter les doublons
        const existingPayments = await Payment.findBySessionId(session.id);

        if (existingPayments.length) {
          console.log("Paiement déjà enregistré :", session.id);
          break;
        }

        /**
         * CAS 1 : ABONNEMENT
         */
        if (type === "subscription") {
          await Payment.create({
            client_id: clientId,
            event_id: null,
            stripe_session_id: session.id,
            stripe_payment_intent_id: paymentIntentId,
            stripe_subscription_id: subscriptionId,
            montant: amountTotal,
            devise: currency,
            statut: session.payment_status === "paid" ? "paid" : "pending",
            payment_method_type: paymentMethodType,
            customer_email: customerEmail,
            description: `Abonnement EventGo - ${planCode}`,
            type_paiement: "subscription",
            plan_code: planCode,
            abonnement_status: "active",
          });

          await Payment.updateClientSubscription({
            clientId,
            planCode,
            subscriptionStatus: "active",
            stripeCustomerId,
            stripeSubscriptionId: subscriptionId,
          });

          console.log("Abonnement enregistré avec succès :", session.id);
          break;
        }

        /**
         * CAS 2 : PAIEMENT BILLET EVENT
         */
        await Payment.create({
          client_id: clientId,
          event_id: eventId,
          stripe_session_id: session.id,
          stripe_payment_intent_id: paymentIntentId,
          stripe_subscription_id: null,
          montant: amountTotal,
          devise: currency,
          statut: "paid",
          payment_method_type: paymentMethodType,
          customer_email: customerEmail,
          description: "Paiement billet EventGo",
          type_paiement: "event_ticket",
          plan_code: null,
          abonnement_status: null,
        });

        console.log("Paiement billet enregistré avec succès :", session.id);
        break;
      }

      /**
       * Session expirée
       */
      case "checkout.session.expired": {
        const session = event.data.object;

        const existingPayments = await Payment.findBySessionId(session.id);

        if (existingPayments.length) {
          await Payment.updateStatusBySessionId(session.id, "expired");
        }

        console.log("Session expirée :", session.id);
        break;
      }

      /**
       * Abonnement mis à jour
       */
      case "customer.subscription.updated": {
        const subscription = event.data.object;

        const subscriptionId = subscription.id;
        const status = subscription.status;
        const clientId = subscription.metadata?.clientId || null;
        const planCode = subscription.metadata?.planCode || null;

        if (subscriptionId) {
          await Payment.updateSubscriptionPaymentStatus(
            subscriptionId,
            status
          );
        }

        if (clientId && planCode) {
          await Payment.updateClientSubscription({
            clientId,
            planCode,
            subscriptionStatus: status,
            stripeCustomerId: subscription.customer || null,
            stripeSubscriptionId: subscriptionId,
          });
        }

        console.log("Abonnement mis à jour :", subscriptionId, status);
        break;
      }

      /**
       * Abonnement annulé
       */
      case "customer.subscription.deleted": {
        const subscription = event.data.object;

        if (subscription.id) {
          await Payment.cancelClientSubscriptionByStripeSubscriptionId(
            subscription.id
          );
        }

        console.log("Abonnement annulé :", subscription.id);
        break;
      }

      /**
       * Paiement échoué
       */
      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object;
        console.log("Paiement échoué :", paymentIntent.id);
        break;
      }

      default:
        console.log("Événement Stripe non géré :", event.type);
    }

    return res.json({ received: true });
  } catch (error) {
    console.error("Erreur traitement webhook :", error);
    return res.status(500).json({
      error: "Erreur serveur webhook",
    });
  }
};

/**
 * =========================================================
 * 4. RÉCUPÉRER TOUS LES PAIEMENTS
 * =========================================================
 */
exports.getAllPayments = async (req, res) => {
  try {
    const results = await Payment.getAll();
    return res.json(results);
  } catch (err) {
    return res.status(500).json({
      error: err.message,
    });
  }
};

/**
 * =========================================================
 * 5. RÉCUPÉRER UN PAIEMENT PAR ID
 * =========================================================
 */
exports.getPaymentById = async (req, res) => {
  try {
    const { id } = req.params;
    const results = await Payment.getById(id);

    if (!results.length) {
      return res.status(404).json({
        error: "Paiement introuvable.",
      });
    }

    return res.json(results[0]);
  } catch (err) {
    return res.status(500).json({
      error: err.message,
    });
  }
};

/**
 * =========================================================
 * 6. RÉCUPÉRER LES PAIEMENTS D'UN CLIENT
 * =========================================================
 */
exports.getPaymentsByClient = async (req, res) => {
  try {
    const { clientId } = req.params;

    const results = await Payment.getByClientId(clientId);

    return res.json(results);
  } catch (err) {
    return res.status(500).json({
      error: err.message,
    });
  }
};

/**
 * =========================================================
 * 7. PAGE SUCCÈS STRIPE
 * =========================================================
 */
exports.paymentSuccessPage = async (req, res) => {
  return res.status(200).send(`
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Paiement réussi</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          background: #f5f6fa;
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 100vh;
          margin: 0;
        }

        .card {
          background: white;
          padding: 30px;
          max-width: 420px;
          width: 90%;
          border-radius: 14px;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1);
          text-align: center;
        }

        h1 {
          color: #15803d;
        }

        p {
          color: #333;
          line-height: 1.5;
        }

        .small {
          font-size: 13px;
          color: #777;
          margin-top: 14px;
        }
      </style>
    </head>

    <body>
      <div class="card">
        <h1>Paiement réussi ✅</h1>
        <p>Votre paiement a bien été effectué.</p>
        <p>Vous pouvez maintenant revenir dans l'application EventGo.</p>
        <p class="small">Si votre abonnement n'apparaît pas immédiatement, patientez quelques secondes puis actualisez votre profil.</p>
      </div>
    </body>
    </html>
  `);
};

/**
 * =========================================================
 * 8. PAGE ANNULATION STRIPE
 * =========================================================
 */
exports.paymentCancelPage = async (req, res) => {
  return res.status(200).send(`
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Paiement annulé</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          background: #f5f6fa;
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 100vh;
          margin: 0;
        }

        .card {
          background: white;
          padding: 30px;
          max-width: 420px;
          width: 90%;
          border-radius: 14px;
          box-shadow: 0 10px 30px rgba(0,0,0,0.1);
          text-align: center;
        }

        h1 {
          color: #b91c1c;
        }

        p {
          color: #333;
          line-height: 1.5;
        }
      </style>
    </head>

    <body>
      <div class="card">
        <h1>Paiement annulé ❌</h1>
        <p>Le paiement a été annulé.</p>
        <p>Vous pouvez revenir dans l'application et réessayer.</p>
      </div>
    </body>
    </html>
  `);
};