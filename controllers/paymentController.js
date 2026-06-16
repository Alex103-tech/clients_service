// controllers/paymentController.js
const stripe = require("../services/stripe");
const Payment = require("../models/paymentModel");
const db = require("../services/db");

function getClientUrl() {
  return (process.env.CLIENT_URL || "").trim().replace(/\/$/, "");
}

exports.createCheckoutSession = async (req, res) => {
  try {
    const { clientId, eventId } = req.body;

    if (!clientId || !eventId) {
      return res.status(400).json({
        error: "clientId et eventId sont requis.",
      });
    }

    //  Vérifier que le client existe
    const [clientRows] = await db.query(
      `SELECT * FROM client WHERE Id = ? LIMIT 1`,
      [clientId]
    );

    if (!clientRows.length) {
      return res.status(404).json({ error: "Client introuvable." });
    }

    const client = clientRows[0];

    //  Vérifier que l'événement existe
    const [eventRows] = await db.query(
      `SELECT * FROM event WHERE id = ? LIMIT 1`,
      [eventId]
    );

    if (!eventRows.length) {
      return res.status(404).json({ error: "Événement introuvable." });
    }

    const eventData = eventRows[0];

    //  suppose que tu as bien ajouté prix et devise dans la table event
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
        error: "CLIENT_URL manquant dans les variables d'environnement.",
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
              name: eventData.title || "Billet événement",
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
      success_url: `${clientUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/payment-cancel`,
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
      case "checkout.session.completed": {
        const session = event.data.object;

        const clientId = session.metadata?.clientId || null;
        const eventId = session.metadata?.eventId || null;
        const paymentIntentId = session.payment_intent || null;
        const amountTotal = session.amount_total || 0; // en centimes
        const currency = session.currency || "eur";
        const customerEmail = session.customer_details?.email || null;

        let paymentMethodType = null;
        if (
          Array.isArray(session.payment_method_types) &&
          session.payment_method_types.length > 0
        ) {
          paymentMethodType = session.payment_method_types[0];
        }

        // ✅ éviter les doublons
        const existingPayments = await Payment.findBySessionId(session.id);

        if (existingPayments.length) {
          console.log("Paiement déjà enregistré :", session.id);
          break;
        }

        await Payment.create({
          client_id: clientId,
          event_id: eventId,
          stripe_session_id: session.id,
          stripe_payment_intent_id: paymentIntentId,
          montant: amountTotal,
          devise: currency,
          statut: "paid",
          payment_method_type: paymentMethodType,
          customer_email: customerEmail,
          description: "Paiement billet EventGo",
        });

        console.log("Paiement enregistré avec succès :", session.id);
        break;
      }

      case "checkout.session.expired": {
        const session = event.data.object;

        const existingPayments = await Payment.findBySessionId(session.id);

        if (existingPayments.length) {
          await Payment.updateStatusBySessionId(session.id, "expired");
        }

        console.log("Session expirée :", session.id);
        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object;
        console.log("Paiement échoué :", paymentIntent.id);
        break;
      }

      default:
        console.log("Événement non géré :", event.type);
    }

    return res.json({ received: true });
  } catch (error) {
    console.error("Erreur traitement webhook :", error);
    return res.status(500).json({ error: "Erreur serveur webhook" });
  }
};

exports.getAllPayments = async (req, res) => {
  try {
    const results = await Payment.getAll();
    return res.json(results);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.getPaymentById = async (req, res) => {
  try {
    const { id } = req.params;
    const results = await Payment.getById(id);

    if (!results.length) {
      return res.status(404).json({ error: "Paiement introuvable." });
    }

    return res.json(results[0]);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.getPaymentsByClient = async (req, res) => {
  try {
    const { clientId } = req.params;
    const results = await Payment.getByClientId(clientId);
    return res.json(results);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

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
        h1 { color: #15803d; }
        p { color: #333; }
      </style>
    </head>
    <body>
      <div class="card">
        <h1>Paiement réussi ✅</h1>
        <p>Votre paiement a bien été effectué.</p>
        <p>Vous pouvez maintenant revenir dans l'application EventGo.</p>
      </div>
    </body>
    </html>
  `);
};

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
        h1 { color: #b91c1c; }
        p { color: #333; }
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