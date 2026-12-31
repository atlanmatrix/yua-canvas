// Pure domain types shared across data, core, and feature layers.
// Must remain type-only with zero imports from data/shared/features and zero DOM globals.

export type Point = { x: number; y: number };

export type Side = "n" | "e" | "s" | "w";

export type Endpoint = {
  card: string;
  side: Side;
  task?: string;
  anchor?: string;
};

export type MagneticTarget = Endpoint & {
  pullX: number;
  pullY: number;
  strength: number;
};

export type ConnectionRouting = "curve" | "elbow";
export type ConnectionArrowheads = "none" | "end" | "both";
export type ConnectionSelectionEffect = "highlight" | "flow";

export type ConnectionStyle = {
  routing?: ConnectionRouting;
  arrowheads?: ConnectionArrowheads;
  selectionEffect?: ConnectionSelectionEffect;
  alwaysFlow?: boolean;
};

export type Connection = ConnectionStyle & {
  id: string;
  from: Endpoint;
  to: Endpoint;
  label?: string;
  labelPosition?: number;
  waypoints?: Point[];
  updatedAt?: number;
};

export type Reconnect = { id: string; end: "from" | "to" };

export type DisplayMode = "small" | "medium" | "large" | "custom";

export type TextStyle = {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  backgroundColor?: string;
};

export type TextRun = { from: number; to: number; style: TextStyle };

export type Stroke = {
  id: string;
  color: string;
  width: number;
  points: Point[];
};

export type CardStroke = Stroke & {
  page?: number;
  refWidth?: number;
};

export type ImageAnchor = { id: string; x: number; y: number };

export type ContactEntry = {
  id: string;
  organization?: string;
  name: string;
  englishName?: string;
  title?: string;
  email?: string;
  remark?: string;
  updatedAt?: number;
};

export type MeetingMeta = {
  scheduleItemId?: string;
  topic: string;
  attendees: string[];
  attendeeIds?: string[];
  date: string;
  time: string;
};

export type MeetingTodoLink = {
  meetingCardId: string;
  groupIndex: number;
  offsetX?: number;
  offsetY?: number;
};

export type SchedulePeriod = "morning" | "lunch" | "afternoon";
export type ScheduleTone = "normal" | "info" | "danger" | "muted" | "note";
export type ScheduleRepeat =
  | "none"
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly"
  | "yearly";
export type ScheduleReminderUnit = "minute" | "hour" | "day";

export type ScheduleReminderRules = {
  enabled: boolean;
  advanceValue: number;
  advanceUnit: ScheduleReminderUnit;
  once?: boolean;
};

export type SchedulePresetKind =
  | "trip"
  | "comp-leave"
  | "leave"
  | "overtime"
  | "reimbursement";

export type ScheduleItemKind =
  | "reminder"
  | "record"
  | "todo"
  | "overtime"
  | "leave"
  | "comp-leave"
  | "meeting"
  | "reimbursement"
  | "trip";

export type ScheduleHalfDaySlot = "am" | "pm";

export type ReimbursementType = "general" | "trip";

export type ReimbursementAmountEntry = {
  id: string;
  label?: string;
  amount: number;
};

export type ReimbursementStatus =
  | "unsubmitted"
  | "submitted"
  | "revision"
  | "paid";

export type ReimbursementStatusChange = {
  date: string; // YYYY-MM-DD
  status: ReimbursementStatus;
};

export type ScheduleReimbursement = {
  reimbursementType?: ReimbursementType;
  linkedTripId?: string;
  amounts?: ReimbursementAmountEntry[];
  amount?: number;
  status: ReimbursementStatus;
  history: ReimbursementStatusChange[];
  paidDate?: string; // YYYY-MM-DD when marked paid
};

export type ScheduleItem = {
  id: string;
  kind?: ScheduleItemKind; // Typed schedule item category
  date: string; // YYYY-MM-DD (start date)
  endDate?: string; // Optional inclusive YYYY-MM-DD end date for multi-day items (> date)
  startHalf?: ScheduleHalfDaySlot; // Optional AM/PM start slot for half-day kinds
  endHalf?: ScheduleHalfDaySlot; // Optional AM/PM end slot for half-day kinds
  location?: string; // Optional location (used by trip)
  time: string; // Time range, e.g. "08:30-12:00", "全天", ""
  title: string;
  details?: string;
  tone?: ScheduleTone;
  period?: SchedulePeriod; // Optional legacy field kept for backwards compatibility
  repeat?: ScheduleRepeat;
  repeatWeekdays?: number[]; // 0 = Sun .. 6 = Sat, optional custom weekdays when repeat === "weekly"
  repeatUntil?: string; // Optional inclusive YYYY-MM-DD end date for recurring items
  checkable?: boolean; // Whether the schedule item can be checked off as completed
  completedDates?: string[]; // YYYY-MM-DD occurrence start dates marked completed
  reminder?: ScheduleReminderRules; // Per-item advance reminder policy
  sortOrder?: number; // Manual intra-day ordering index
  meetingCardId?: string; // Linked meeting minutes file card ID
  presetKind?: SchedulePresetKind; // Quick-add preset category
  reimbursement?: ScheduleReimbursement; // Reimbursement workflow state & history
  updatedAt?: number;
};

export type ScheduleState = {
  version: 1;
  month: string; // YYYY-MM
  selectedDate: string; // YYYY-MM-DD
  baseDate?: string;
  items: ScheduleItem[];
  reminderRules?: ScheduleReminderRules; // Legacy board-level fallback only
};
