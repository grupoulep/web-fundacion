import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

// Authenticated Firebase users synchronized with PostgreSQL
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('user'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Payment consultation records indexed by unique cedula
export const paymentQueries = pgTable('payment_queries', {
  id: serial('id').primaryKey(),
  cedula: text('cedula').notNull().unique(),
  reference: text('reference').notNull(),
  amount: text('amount').notNull().default(''),
  concept: text('concept').notNull().default(''),
  isPaid: boolean('is_paid').notNull().default(false),
  hasDueDate: boolean('has_due_date').notNull().default(false),
  dueDate: text('due_date').notNull().default(''),
  updatedBy: text('updated_by').notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Published Paz y Salvo certificates with download link and expandable description
export const pazYSalvos = pgTable('paz_y_salvos', {
  id: serial('id').primaryKey(),
  registrationNumber: text('registration_number').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  downloadUrl: text('download_url').notNull(),
  isPublished: boolean('is_published').notNull().default(true),
  createdBy: text('created_by').notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Optional first-run hashed admin credentials (overridden when env vars are configured)
export const adminCredentials = pgTable('admin_credentials', {
  id: serial('id').primaryKey(),
  slotKey: text('slot_key').notNull().unique(),
  salt: text('salt').notNull(),
  usernameHash: text('username_hash').notNull(),
  passwordHash: text('password_hash').notNull(),
  claimedAt: timestamp('claimed_at').defaultNow().notNull(),
});

// Immutable audit log tracking every create, edit, status change, delete, bulk import, and session event
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  action: text('action').notNull(),
  module: text('module').notNull(),
  targetKey: text('target_key').notNull(),
  actor: text('actor').notNull().default('admin'),
  summary: text('summary').notNull(),
  details: text('details').notNull().default(''),
  ipAddress: text('ip_address').notNull().default(''),
  location: text('location').notNull().default(''),
  deviceInfo: text('device_info').notNull().default(''),
  userAgent: text('user_agent').notNull().default(''),
  timezone: text('timezone').notNull().default(''),
  locale: text('locale').notNull().default(''),
  screenInfo: text('screen_info').notNull().default(''),
  requestMethod: text('request_method').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Bold payment gateway links and webhook-confirmed transactions
export const boldPayments = pgTable('bold_payments', {
  id: serial('id').primaryKey(),
  paymentLinkId: text('payment_link_id').notNull().default(''),
  checkoutUrl: text('checkout_url').notNull().default(''),
  invoiceId: text('invoice_id').notNull().default(''),
  storageMode: text('storage_mode').notNull().default('multi'),
  cedula: text('cedula').notNull().default(''),
  reference: text('reference').notNull().default(''),
  concept: text('concept').notNull().default(''),
  amountDisplay: text('amount_display').notNull().default(''),
  amountCop: text('amount_cop').notNull().default('0'),
  currency: text('currency').notNull().default('COP'),
  status: text('status').notNull().default('PENDING'),
  eventType: text('event_type').notNull().default(''),
  boldPaymentId: text('bold_payment_id').notNull().default(''),
  boldSubject: text('bold_subject').notNull().default(''),
  paymentMethod: text('payment_method').notNull().default(''),
  cardBrand: text('card_brand').notNull().default(''),
  webhookEventId: text('webhook_event_id').notNull().default(''),
  transactionDate: text('transaction_date').notNull().default(''),
  firestoreSynced: boolean('firestore_synced').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Modo Empresa operators with username/password (scrypt-hashed) and granular module permissions
export const empresaChatUsers = pgTable('empresa_chat_users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  salt: text('salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  isOwner: boolean('is_owner').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  permLinea: boolean('perm_linea').notNull().default(false),
  permChat: boolean('perm_chat').notNull().default(true),
  permFlujos: boolean('perm_flujos').notNull().default(false),
  permConfig: boolean('perm_config').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Global public chat line state, WhatsApp fallback config, and automated conversation flow definition
export const empresaChatSettings = pgTable('empresa_chat_settings', {
  id: serial('id').primaryKey(),
  slotKey: text('slot_key').notNull().unique(),
  isChatOnline: boolean('is_chat_online').notNull().default(true),
  whatsappPhone: text('whatsapp_phone').notNull().default('573169008561'),
  whatsappMessage: text('whatsapp_message')
    .notNull()
    .default('Hola La Fundación ULEP, me gustaría recibir información.'),
  welcomeTitle: text('welcome_title').notNull().default('Chat en línea'),
  welcomeSubtitle: text('welcome_subtitle').notNull().default('La Fundación ULEP'),
  flowEnabled: boolean('flow_enabled').notNull().default(true),
  flowJson: text('flow_json').notNull().default('{}'),
  flowsJson: text('flows_json').notNull().default('[]'),
  shortcutsJson: text('shortcuts_json').notNull().default('[]'),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Live visitor chat sessions managed from Modo Empresa
export const empresaChatSessions = pgTable('empresa_chat_sessions', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id').notNull().unique(),
  visitorName: text('visitor_name').notNull(),
  topic: text('topic').notNull().default('Información general'),
  status: text('status').notNull().default('OPEN'),
  lastMessageText: text('last_message_text').notNull().default(''),
  lastMessageSender: text('last_message_sender').notNull().default('visitor'),
  unreadByCompany: integer('unread_by_company').notNull().default(0),
  unreadByVisitor: integer('unread_by_visitor').notNull().default(0),
  contactJson: text('contact_json').notNull().default('{}'),
  internalNotesJson: text('internal_notes_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Immutable messages belonging to a live visitor chat session
export const empresaChatMessages = pgTable('empresa_chat_messages', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => empresaChatSessions.sessionId, { onDelete: 'cascade' }),
  sender: text('sender').notNull(),
  senderName: text('sender_name').notNull(),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
