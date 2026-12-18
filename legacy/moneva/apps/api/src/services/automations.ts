import type {
  Automation,
  AutomationChannel,
  AutomationDoc,
  AutomationInput,
  AutomationStep,
  AutomationTrigger,
} from '@moneva/shared';
import { AUTOMATION_CHANNEL_LABELS, AUTOMATION_TRIGGER_LABELS } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { newId } from '../lib/security.js';

/* ───────────────────────────── Trigger and channel copy ───────────────────── */

const TRIGGER_DETAIL: Record<AutomationTrigger, string> = {
  new_order:
    'Listen for the order event in your store or marketplace. The trigger should carry the buyer name, the item and the amount so later steps never have to guess.',
  new_lead:
    'Connect the form, inbox or DM where enquiries arrive. Capture the name, contact detail and the one line describing what the person wants.',
  new_signup:
    'Fire on the account-created event. Include the plan, the signup source and whether the address was verified, so you can welcome people differently.',
  schedule:
    'Pick a fixed time that suits your timezone — a daily digest at 08:00 beats a vague "every few hours". The trigger carries the list of items collected since the last run.',
  manual:
    'Add a button or command you press when you are ready. Useful for jobs that need a human decision before anything is sent.',
};

const CHANNEL_DETAIL: Record<AutomationChannel, string> = {
  email: 'Send from your own domain so replies reach you, and keep the first message short enough to read on a phone.',
  whatsapp: 'Use an approved template for the first message. Anything longer than a few lines belongs in an email.',
  slack: 'Post into one channel per automation, with a clear title, so people can mute it without losing other alerts.',
  sheets: 'Append one row per run with a timestamp, the trigger payload and the outcome. This becomes your audit trail.',
  notion: 'Create one page per run inside a database with a status property, so nothing is lost between runs.',
  webhook: 'POST a small JSON body to your own endpoint and expect a 2xx response. Log the response body when it is not a success.',
};

const CHANNEL_STEP: Record<AutomationChannel, string> = {
  email: 'Prepare the subject line and body, attach anything the buyer needs, then send. Record the message id the provider returns.',
  whatsapp: 'Fill the approved template placeholders, send, and store the message id against the run.',
  slack: 'Format one message with the key facts and post it to the chosen channel. Mention a person only when action is required.',
  sheets: 'Append the row with the timestamp, source and result. Fail the run loudly if the append fails.',
  notion: 'Create the page, set its status to "new", and link back to the original record.',
  webhook: 'POST the payload, check the status code, and retry twice with a short delay before marking the run as failed.',
};

/* ──────────────────────────────── Small helpers ───────────────────────────── */

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

/* ──────────────────────────────── Generation ──────────────────────────────── */

export function buildAutomation(input: AutomationInput): AutomationDoc {
  const goal = clean(input.goal);
  const triggerLabel = AUTOMATION_TRIGGER_LABELS[input.trigger];
  const channelLabel = AUTOMATION_CHANNEL_LABELS[input.channel];

  const steps: AutomationStep[] = [
    { title: 'Catch the trigger', detail: TRIGGER_DETAIL[input.trigger], minutes: 5 },
    {
      title: 'Filter out the noise',
      detail:
        'Drop test entries, duplicates from the same person within an hour, and anything created by your own workspace. A quiet filter is what keeps an automation trustworthy.',
      minutes: 5,
    },
    {
      title: 'Prepare the message',
      detail: `Write the copy once and reuse it: ${goal}. Keep one clear next step in the message so the reader knows what to do.`,
      minutes: 10,
    },
    { title: `Deliver through ${channelLabel}`, detail: CHANNEL_STEP[input.channel], minutes: 10 },
    {
      title: 'Log the run and follow up',
      detail:
        'Store what was sent, to whom and when. After a week, read the log and delete the step nobody acted on — shorter automations survive longer.',
      minutes: 5,
    },
  ];

  const totalMinutes = steps.reduce((sum, step) => sum + step.minutes, 0);

  return {
    summary: `When ${lowerFirst(triggerLabel)}, MONEVA prepares and sends "${goal}" through ${channelLabel}, then records the run so you can see what happened.`,
    triggerLabel,
    channelLabel,
    steps,
    safeguards: [
      'Every outgoing message carries a way to opt out, and opt-outs are honoured immediately.',
      'Only store the fields you actually use — no extra personal data "just in case".',
      'Guard against duplicates so one person never receives the same message twice.',
      'Alert yourself when a run fails twice in a row instead of silently dropping it.',
    ],
    setupChecklist: [
      `Create the ${channelLabel} connection and confirm a test message reaches you.`,
      'Write the message copy and read it aloud once before switching the automation on.',
      'Run it in draft mode against one real record and check the result.',
      'Note who owns this automation, so it does not become nobody’s job.',
    ],
    weeklyMinutesSaved: totalMinutes * 3,
  };
}

/* ──────────────────────────────── Persistence ─────────────────────────────── */

type AutomationRow = {
  id: string;
  goal: string;
  trigger: string;
  channel: string;
  active: number;
  doc_json: string;
  created_at: string;
};

const AUTOMATION_COLUMNS = `id, goal, trigger, channel, active, doc_json, created_at`;

function mapAutomation(row: AutomationRow): Automation {
  return {
    id: row.id,
    goal: row.goal,
    trigger: row.trigger as AutomationTrigger,
    channel: row.channel as AutomationChannel,
    active: Number(row.active) === 1,
    doc: JSON.parse(row.doc_json) as AutomationDoc,
    createdAt: row.created_at,
  };
}

export async function countAutomations(db: Database, orgId: string): Promise<number> {
  const row = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM automations WHERE org_id = ?`, [orgId]);
  return Number(row?.n ?? 0);
}

export async function saveAutomation(
  db: Database,
  input: AutomationInput,
  userId: string,
  orgId: string,
): Promise<Automation> {
  const doc = buildAutomation(input);
  const id = newId();
  const now = new Date().toISOString();
  const goal = clean(input.goal);

  await db.run(
    `INSERT INTO automations (id, org_id, user_id, goal, trigger, channel, active, doc_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    [id, orgId, userId, goal, input.trigger, input.channel, JSON.stringify(doc), now, now],
  );

  return {
    id,
    goal,
    trigger: input.trigger,
    channel: input.channel,
    active: true,
    doc,
    createdAt: now,
  };
}

export async function listAutomations(db: Database, orgId: string): Promise<Automation[]> {
  const rows = await db.all<AutomationRow>(
    `SELECT ${AUTOMATION_COLUMNS} FROM automations WHERE org_id = ? ORDER BY created_at DESC LIMIT 25`,
    [orgId],
  );
  return rows.map(mapAutomation);
}

export async function getAutomation(
  db: Database,
  orgId: string,
  automationId: string,
): Promise<Automation | null> {
  const row = await db.get<AutomationRow>(
    `SELECT ${AUTOMATION_COLUMNS} FROM automations WHERE id = ? AND org_id = ?`,
    [automationId, orgId],
  );
  return row ? mapAutomation(row) : null;
}

export async function setAutomationActive(
  db: Database,
  orgId: string,
  automationId: string,
  active: boolean,
): Promise<Automation> {
  const existing = await getAutomation(db, orgId, automationId);
  if (!existing) throw ApiError.notFound('That automation could not be found in this workspace.');

  await db.run(`UPDATE automations SET active = ?, updated_at = ? WHERE id = ? AND org_id = ?`, [
    active ? 1 : 0,
    new Date().toISOString(),
    automationId,
    orgId,
  ]);

  return { ...existing, active };
}

export async function deleteAutomation(
  db: Database,
  orgId: string,
  automationId: string,
): Promise<boolean> {
  const result = await db.run(`DELETE FROM automations WHERE id = ? AND org_id = ?`, [automationId, orgId]);
  return result.changes > 0;
}
