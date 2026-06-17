// models/paymentModel.js
const db = require("../services/db");

const Payment = {
  async create(paymentData) {
    const sql = `
      INSERT INTO paiement (
        client_id,
        event_id,
        stripe_session_id,
        stripe_payment_intent_id,
        stripe_subscription_id,
        montant,
        devise,
        statut,
        payment_method_type,
        customer_email,
        description,
        type_paiement,
        plan_code,
        abonnement_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const values = [
      paymentData.client_id || null,
      paymentData.event_id || null,
      paymentData.stripe_session_id || null,
      paymentData.stripe_payment_intent_id || null,
      paymentData.stripe_subscription_id || null,
      paymentData.montant || 0,
      paymentData.devise || "eur",
      paymentData.statut || "pending",
      paymentData.payment_method_type || null,
      paymentData.customer_email || null,
      paymentData.description || null,
      paymentData.type_paiement || "event_ticket",
      paymentData.plan_code || null,
      paymentData.abonnement_status || null,
    ];

    const [result] = await db.query(sql, values);
    return result;
  },

  async findBySessionId(sessionId) {
    const sql = `SELECT * FROM paiement WHERE stripe_session_id = ? LIMIT 1`;
    const [rows] = await db.query(sql, [sessionId]);
    return rows;
  },

  async updateStatusBySessionId(sessionId, statut) {
    const sql = `
      UPDATE paiement
      SET statut = ?, updated_at = CURRENT_TIMESTAMP
      WHERE stripe_session_id = ?
    `;
    const [result] = await db.query(sql, [statut, sessionId]);
    return result;
  },

  async updateClientSubscription({
    clientId,
    planCode,
    subscriptionStatus,
    stripeCustomerId,
    stripeSubscriptionId,
  }) {
    const sql = `
      UPDATE client
      SET 
        subscription_plan = ?,
        subscription_status = ?,
        stripe_customer_id = ?,
        stripe_subscription_id = ?
      WHERE Id = ?
    `;

    const [result] = await db.query(sql, [
      planCode,
      subscriptionStatus,
      stripeCustomerId,
      stripeSubscriptionId,
      clientId,
    ]);

    return result;
  },

  async cancelClientSubscriptionByStripeSubscriptionId(stripeSubscriptionId) {
    const sql = `
      UPDATE client
      SET 
        subscription_status = 'canceled',
        subscription_plan = 'free'
      WHERE stripe_subscription_id = ?
    `;

    const [result] = await db.query(sql, [stripeSubscriptionId]);
    return result;
  },

  async updateSubscriptionPaymentStatus(stripeSubscriptionId, status) {
    const sql = `
      UPDATE paiement
      SET 
        abonnement_status = ?,
        statut = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE stripe_subscription_id = ?
    `;

    const [result] = await db.query(sql, [
      status,
      status === "active" ? "paid" : status,
      stripeSubscriptionId,
    ]);

    return result;
  },

  async getAll() {
    const sql = `
      SELECT 
        p.*,
        c.nom AS client_nom,
        c.mail AS client_mail,
        e.title AS event_title,
        e.date_event,
        e.time_event,
        e.location
      FROM paiement p
      LEFT JOIN client c ON p.client_id = c.Id
      LEFT JOIN event e ON p.event_id = e.id
      ORDER BY p.created_at DESC
    `;
    const [rows] = await db.query(sql);
    return rows;
  },

  async getById(id) {
    const sql = `
      SELECT 
        p.*,
        c.nom AS client_nom,
        c.mail AS client_mail,
        e.title AS event_title,
        e.date_event,
        e.time_event,
        e.location
      FROM paiement p
      LEFT JOIN client c ON p.client_id = c.Id
      LEFT JOIN event e ON p.event_id = e.id
      WHERE p.id = ?
      LIMIT 1
    `;
    const [rows] = await db.query(sql, [id]);
    return rows;
  },

  async getByClientId(clientId) {
    const sql = `
      SELECT 
        p.*,
        e.title AS event_title,
        e.date_event,
        e.time_event,
        e.location
      FROM paiement p
      LEFT JOIN event e ON p.event_id = e.id
      WHERE p.client_id = ?
      ORDER BY p.created_at DESC
    `;
    const [rows] = await db.query(sql, [clientId]);
    return rows;
  },
};

module.exports = Payment;