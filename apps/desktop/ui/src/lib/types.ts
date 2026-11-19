// JSON shapes of the desktop IPC commands (apps/desktop/src/api.rs) and of the orchestrator types they return.
// Hand-written (ADR-48); keep in step with the Rust side.

export type TicketStatus =
  | "New"
  | "Assigned"
  | "InProgress"
  | "Pending"
  | "Resolved"
  | "Reopened"
  | "Closed"
  | "Cancelled";
export type AgentStatus = "Idle" | "Working" | "Waiting" | "QuotaExhausted" | "Offline";
type RoleKind = "lead" | "worker";
export type BackendKind = "Api" | "Cli";
/** A reasoning-effort level by the vendor's own name ("low", "high", "max", Codex's "ultra", ...); each model has its own (ADR-114). */
export type Effort = string;
type TicketKind = "Epic" | "Story" | "Task" | "Bug" | "Requirement";

export interface Usage {
  tokens_in: number;
  tokens_out: number;
  cache_read: number;
  cache_write: number;
  estimated_cost_usd: number;
  elapsed_ms: number;
  /** Tokens the model read at the run's last request (ADR-155). */
  context_used?: number;
  /** The model's context window the run worked with (0 = not known). */
  context_window?: number;
}

export interface ModelBinding {
  provider: string;
  model: string;
  effort: Effort;
  max_tokens?: number | null;
}

export interface Status {
  root: string;
  ready: boolean;
  version: string;
  ui_language?: string | null;
  /** Ticket runs at once per project (`runtime.max_parallel_agents`). */
  max_parallel_agents?: number | null;
  /** Linux and macOS, first start: the default work folder, asked about before anything is written (ADR-154). */
  choose_root?: string | null;
  /** The embedding model's preparation: the app opens once it is ready. */
  model?: ModelPrep;
}

interface ModelPrep {
  phase: "checking" | "installing" | "ready" | "error";
  step: string;
  error?: string | null;
  mb: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  /** Set when the project could not be read (its other fields are then empty). */
  error?: string | null;
  path: string;
  key_prefix: string;
  status: string;
  main_branch: string;
  team: { id: string; name: string; solo: boolean; template: string; lead?: string | null; lead_name?: string | null; members: number; workers?: number } | null;
  tickets: number;
  by_status: Record<string, number>;
  plan_items: number;
  plan_done: number;
  plan_version?: number | null;
  spec_version?: number | null;
  needs_you: number;
  inbox: number;
  /** Handover reports written so far (ADR-147: one each time the project completes). */
  handovers?: number;
  /** Agreeing: Lead and user settle the requirements; Running: the team works on its own; Paused by the user; Done;
   *  Closed by the user once done (ADR-130). */
  run_state?: "Agreeing" | "Running" | "Paused" | "Done" | "Closed";
  /** A closed project: the team that worked on it (reopening offers it first). */
  previous_team?: string | null;
  /** A reopened project waiting for its busy team: the team's name. */
  waits_for?: string | null;
  /** Folders its agents read but never change (ADR-159). */
  references?: Reference[];
}

export interface Reference {
  path: string;
  note: string;
}

/** What making a project in a picked folder does (ADR-159). */
export interface FolderInfo {
  path: string;
  exists: boolean;
  empty: boolean;
  repo: { branch: string | null; changes: boolean } | null;
  inside: string | null;
  files: number;
  bytes: number;
  project: boolean;
}

export type NeedKind =
  | "AgentBlocked"
  | "Escalation"
  | "SpecApproval"
  | "PlanApproval"
  | "Permission"
  | "Question"
  | "MergeReview"
  | "RoleProposal"
  | "SkillProposal"
  | "CancelledWork";

export interface NeedItem {
  kind: NeedKind;
  project: string;
  ticket?: string | null;
  comment?: string | null;
  version?: number | null;
  agent?: string | null;
  /** The agent to resume (`AgentBlocked`). */
  agent_id?: string;
  /** The role or skill proposal to decide (`RoleProposal`, `SkillProposal`). */
  proposal?: string | null;
  /** The item in English. */
  text: string;
  /** The same sentence as a template id (`need.words.<id>`) and its values, for the interface's language. */
  words?: { id: string; args: string[] };
  at: string;
}

/** sandboxed: commands run inside a working sandbox without asking (otherwise you approve them); on-request: you
 *  approve every command not on the project allowlist; never: no asking, refused without a sandbox (ADR-64). */
export type ApprovalPolicy = "sandboxed" | "on-request" | "never";

export interface CommandPolicy {
  approval: ApprovalPolicy;
  /** Run without a sandbox, without asking, where this machine has none (ADR-117). */
  unsandboxed: boolean;
  /** Full YOLO: the sandbox is turned off on this computer even where one works (ADR-160). */
  off: boolean;
  /** A command the sandbox blocks runs outside it without asking (ADR-161). */
  auto_escalate: boolean;
  backend: string | null;
  reason: string;
  /** The sandbox the OS offers, whether or not it is turned off. */
  os_backend: string | null;
}

export interface CommandApproval {
  id: number;
  project: string;
  ticket?: string | null;
  agent: string;
  command: string;
  cwd: string;
  at: string;
  /** An MCP tool call rather than a shell command (ADR-143). */
  tool?: { server: string; tool: string; arguments: string; destructive: boolean } | null;
  /** A command to run outside the sandbox (ADR-161): what the sandbox blocked, or why the agent asks. */
  outside?: string | null;
}

export interface RunRow {
  id: string;
  ticket?: string | null;
  /** The ticket's key and its project (the runs list only). */
  ticket_key?: string | null;
  project_name?: string | null;
  agent: string;
  agent_name?: string | null;
  provider: string;
  model: string;
  started_at: string;
  ended_at?: string | null;
  outcome?: string | null;
  steps: number;
  usage: Usage;
  /** Run through a provider's API (not a vendor CLI). */
  api?: boolean;
  /** Share of input tokens served from the provider's prompt cache (API runs only). */
  cache_hit?: number | null;
  /** A memory run (the runs list): what it learned from, `ticket:<KEY>` or `chat:<project>`. */
  source?: string | null;
}

interface AgentRow {
  id: string;
  name: string;
  role: string;
  role_kind: RoleKind;
  status: AgentStatus;
  backend: BackendKind;
  model: ModelBinding;
  /** The ticket the agent works on: its project's name and id, its key and title. */
  current?: { project: string; project_id: string; ticket: string; title: string } | null;
}

export interface Overview {
  needs: { project_name: string; item: NeedItem }[];
  agents: AgentRow[];
  live_runs: RunRow[];
  recent_runs: RunRow[];
  usage_today: Usage;
  runs_today: number;
  command_approvals: CommandApproval[];
}

export interface Card {
  key: string;
  title: string;
  kind: TicketKind;
  priority: number;
  plan_item: string;
  assignee?: string | null;
  blocked_by: string[];
  open_questions: number;
  approved: boolean;
  merged: boolean;
  escalated: boolean;
  reopen_count: number;
}

export interface Column {
  status: TicketStatus;
  cards: Card[];
}

export interface Criterion {
  id: string;
  text: string;
}

export interface Ticket {
  id: string;
  key: string;
  project: string;
  parent?: string | null;
  kind: TicketKind;
  title: string;
  description: string;
  acceptance: Criterion[];
  status: TicketStatus;
  assignee?: string | null;
  plan_item: string;
  priority: number;
  depends_on: string[];
  reopen_count: number;
  escalated: boolean;
  required_role?: string | null;
  required_tags: string[];
  scope_paths: string[];
  report_template: string;
  approved: boolean;
  merged: boolean;
  has_code: boolean;
  close_reason?: string | null;
  usage: Usage;
  created_at: string;
  updated_at: string;
}

type CommentKind =
  | "Question"
  | "Answer"
  | "Progress"
  | "Report"
  | "Review"
  | "Permission"
  | "Handoff"
  | "System"
  | "User";

export interface CommentRow {
  id: string;
  kind: CommentKind;
  author: string;
  reply_to?: string | null;
  body: { type: string; data: any };
  resolved: boolean;
  created_at: string;
}

export interface AuditEntry {
  at: string;
  actor: string;
  ticket?: string | null;
  action: string;
  intent_id?: string | null;
  accepted: boolean;
  detail: any;
}

export interface TicketDetail {
  ticket: Ticket;
  assignee_name?: string | null;
  comments: CommentRow[];
  runs: RunRow[];
  workspace?: { worktree: string; branch: string; base_sha: string; head_sha?: string | null; removed: boolean } | null;
  /** Links to other tickets of the project; `out` = this ticket is the link's source. */
  links?: { kind: string; out: boolean; key: string; title: string; proposed_by: string; confirmed: boolean; note?: string | null }[];
  /** Tickets whose depends_on names this one: they start once it is done. */
  dependents?: string[];
  /** Cancelled, and no ticket carries its work on: its plan item waits for the user's waiver (ADR-147). */
  waivable?: boolean;
  audit: AuditEntry[];
}

interface PlanItem {
  id: string;
  milestone: string;
  title: string;
  done: boolean;
  tickets: [string, TicketStatus][];
}

export interface PlanView {
  spec?: { version: number; body: { goals: string[]; requirements: { id: string; text: string }[] }; approved_by?: string | null; locked_at?: string | null } | null;
  plan?: { version: number; spec_version: number; reason?: string | null; approved_by?: string | null; proposed_by: string; body: { milestones: { id: string; title: string }[] } } | null;
  current_plan_version?: number | null;
  items: PlanItem[];
}

export interface InboxItem {
  kind: "BlockingQuestion" | "Permission" | "Planning" | "Plan" | "Assign" | "Blocked" | "Question";
  ticket?: string | null;
  comment?: string | null;
  created_at: string;
  text: string;
}

export interface AgentEntry {
  agent: {
    id: string;
    name: string;
    /** `null`: in the pool (no team yet). */
    team: string | null;
    role: string;
    role_kind: RoleKind;
    tags: string[];
    status: AgentStatus;
    backend: BackendKind;
    model: ModelBinding;
    skills: string[];
    /** MCP servers the agent may use, with the tools it is limited to (none = all). */
    mcp?: { server: string; tools?: string[] }[];
    created_at: string;
  };
  project: string | null;
  project_name: string | null;
  team: string | null;
  team_id?: string | null;
  /** Skills the agent uses (library, role, its own); of them learned by itself; MCP servers. */
  skill_count?: number;
  learned_skills?: number;
  mcp_count?: number;
  /** The fields the agent's skills cover (their tags): pentest, coding, research, finance… */
  skill_domains?: string[];
  solo: boolean;
  is_lead: boolean;
  is_planner: boolean;
  /** No team yet. */
  pool?: boolean;
}

export interface LogEntry {
  n: number;
  kind: string;
  data: any;
  at: string;
}

export interface RunDetail {
  run: RunRow;
  ticket_key?: string | null;
  /** The ticket's project. */
  ticket_project?: string | null;
  log: LogEntry[];
}

export interface EventRecord {
  seq: number;
  intent_id?: string | null;
  kind: string;
  ticket?: string | null;
  actor: string;
  payload: any;
  at: string;
}

export interface RoleSpec {
  id: string;
  kind: RoleKind;
  tags: string[];
  prompt: string;
  skills: string[];
  allowed_paths: string[];
  default_model?: string | null;
  count: number;
  planner: boolean;
}

export interface TeamTemplate {
  id: string;
  version: string;
  name: string;
  description: string;
  report_template: string;
  /** Command run in the worktree by the merge queue before merge (empty = none). */
  pre_merge?: string;
  roles: RoleSpec[];
  /** Built in (or overriding a built-in when `custom` too). */
  builtin?: boolean;
  /** Saved by the user under the root. */
  custom?: boolean;
}

interface CliInfo {
  kind: string;
  path?: string | null;
  version?: string | null;
  login: any;
  compatible: boolean;
  note?: string | null;
}

export interface Capabilities {
  providers: {
    id: string;
    kind: string;
    base_url?: string | null;
    has_key: boolean;
    models: string[];
    max_concurrency: number;
    /** Extra headers; a secret one comes by name only. */
    headers?: { name: string; secret: boolean; value: string }[];
    /** Per-model settings set by hand. */
    model_caps?: ModelCapsRow[];
    /** Extra request body fields and where the effort level goes. */
    body?: { path: string; value: string; model?: string | null }[];
    effort_field?: string | null;
  }[];
  clis: CliInfo[];
  /** The CLIs were left out of this answer (asked for without them). */
  clis_pending?: boolean;
  templates: TeamTemplate[];
  cli_fallback: { provider: string; model: string };
  /** Models a CLI backend can run that Agenium knows of (opencode: OpenCode's free models), with their effort levels. */
  cli_models?: Record<string, ModelInfo[]>;
  /** When each source's models were last listed and its last failure (`api:<id>`, `cli:<program>`). */
  models_at?: Record<string, { at?: string | null; error?: string | null }>;
  /** When the agent CLIs were last found. */
  clis_at?: string | null;
}

export interface Fact {
  id: number;
  text: string;
  kind: "fact" | "preference" | "lesson";
  project?: string | null;
  scope: any;
  cue?: string | null;
  evidence?: string | null;
  source: string;
  untrusted: boolean;
  confidence: number;
  weight: number;
  created_at: string;
  used_at?: string | null;
  /** Contexts a lesson held in (decision 35). */
  validated?: string[];
}

/** An agent's own version of a skill (decision 35). */
/** The helper's merge of an agent's copy onto its skill's updated base (ADR-157). */
export interface OverlayMergeDraft {
  skill: string;
  old_base: string;
  new_base: string;
  overlay: string;
  merged: string;
  diff: string;
}

interface OverlayView {
  skill: string;
  base_version: string;
  diff: string;
  changelog: { at?: string; reason?: string; lesson?: number; lesson_text?: string; rebased_onto?: string }[];
  /** `role`, `library` or `plugin:<name>` (a plugin's skill: its vendor's copy is never replaced). */
  base: string;
  /** The base SKILL.md changed since this overlay was built; it can be rebased onto the new base. */
  stale: boolean;
}

/** A skill the agent created itself from a validated lesson (ADR-91). */
interface CreatedSkill {
  lesson: number;
  lesson_text: string;
  reason: string;
  at: string;
  /** Set when the lesson stopped holding: why, and when. */
  flagged?: string | null;
  /** Later lessons written into it (ADR-146). */
  revisions?: { lesson: number; lesson_text: string; reason: string; at: string }[];
}

/** Two memories that may contradict each other, for the user to decide (ADR-145). */
export interface MemoryConflict {
  a: Fact;
  b: Fact;
  similarity: number;
  /** Who found it: `figures` (the same words, other numbers or names), `judge`. */
  by: string;
}

export interface MemoryData {
  facts: Fact[];
  conflicts?: MemoryConflict[];
  overlays: OverlayView[];
  /** Skill name -> what the agent created and why. */
  created: Record<string, CreatedSkill>;
  hide_below: number;
}

/** One part of a project's map (ADR-166), as its agents added it and Agenium checked it. */
export interface MapNodeView {
  key: string;
  kind: string;
  name: string;
  file?: string | null;
  lines?: [number, number] | null;
  summary: string;
  status: string;
  ticket?: string | null;
  agent: string;
  evidence: string;
  added_at: string;
  checked_at: string;
  degree: number;
}

export interface MapLinkView {
  id: number;
  src: string;
  kind: string;
  dst: string;
  status: string;
  evidence: string;
  ticket?: string | null;
  agent: string;
  added_at: string;
}

export interface MapGraph {
  nodes: MapNodeView[];
  links: MapLinkView[];
  more: number;
}

export interface MapStats {
  nodes: number;
  links: number;
  stale: number;
  tentative: number;
  kinds: [string, number][];
}

export interface AgentDetail {
  agent: AgentEntry["agent"] & { mcp: any };
  planner: boolean;
  runs: RunRow[];
  facts: Fact[];
  facts_total: number;
  skills: { name: string; description: string; version?: string | null; tags?: string[]; origin: string }[];
  mcp: any;
  /** Prompt cache over the agent's recent API runs (absent for CLI agents). */
  cache?: { hit: number; runs: number; input: number; cached: number } | null;
}

export interface ChatLine {
  /** `memory`: what the agent recalled for the user's message (the agent's own, not the user's words); `tool`: a call
   * the agent made in its turn (`text` its name, `args`, `ok` false when it failed). */
  role: "user" | "assistant" | "system" | "memory" | "tool" | "plugin" | "update";
  /** Role `update`: the ticket a Lead's review was about (`text` is the run's kind: `inbox`, `review`). */
  ticket?: string | null;
  text: string;
  args?: unknown;
  ok?: boolean;
  /** The plugin a call's skill or server comes from, or (role `plugin`) whose hook ran (ADR-157). */
  plugin?: string;
  /** Role `plugin`: the hook's event (`SessionStart`, `UserPromptSubmit`). */
  event?: string;
}

/** A message waiting for the busy Lead (ADR-149): the user can change or take it back until its next turn reads it. */
export interface QueuedMessage {
  id: number;
  text: string;
  created_at: string;
}

// ---------------------------------------------------------------- registry (ADR-61)

export interface RoleInfo {
  id: string;
  prompt: string;
  tags: string[];
  allowed_paths: string[];
  planner: boolean;
  lead: boolean;
  /** `<template>@<version>`; empty for the user's own role. */
  template: string;
  exists: boolean;
  agents: number;
  /** Advice about the ROLE.md text: missing or empty sections, too long, nearly the same as another role. */
  lint: string[];
}

export type AgentRecord = AgentEntry["agent"] & { mcp: any };

export interface TeamRecord {
  id: string;
  name: string;
  template: string;
  project?: string | null;
  lead?: string | null;
  solo: boolean;
  created_at: string;
}

export interface TeamsData {
  /** `past_projects`: what the team worked on before its current project, newest first (one project at a time). */
  teams: { team: TeamRecord; project_name?: string | null; past_projects?: string[]; members: AgentRecord[]; planner?: string | null }[];
  pool: AgentRecord[];
}

export interface LeadSuggestion {
  agent: string;
  reasons: string[];
}

export interface LibrarySkill {
  name: string;
  description: string;
  version?: string | null;
  /** Free-form domain tags from the SKILL.md frontmatter (no fixed vocabulary): pentest, web, finance, legal… */
  tags?: string[];
  files: number;
  users: string[];
  dir: string;
  /** A plugin's skill (ADR-157): the plugin, read-only here. */
  plugin?: string;
  /** How an agent is given it alone: `plugin:<plugin>/<skill>` (a library skill is given by its name). */
  entry?: string;
}

/** Which MCP tool calls wait for the user (ADR-143): the server's destructive tools, every tool not read-only, none. */
export type McpApproval = "destructive" | "writes" | "never";

export interface McpApprovalSettings {
  default: McpApproval;
  /** server id -> its own setting (`null`: the default) */
  servers: Record<string, McpApproval | null>;
}

export interface McpServerConfig {
  id: string;
  command?: string | null;
  args?: string[];
  env?: Record<string, string>;
  url?: string | null;
  headers?: Record<string, string>;
  timeout_secs: number;
  oauth?: { client_id?: string | null; client_secret?: string | null; scopes?: string[]; callback_port?: number | null } | null;
}

/** `[tool_search]` (ADR-139): past `over_tools` MCP tools (or `over_tokens` of their definitions) an agent finds them
 *  with tool_search instead of getting them all listed; `keep_used` it used most stay listed; the judge reads a
 *  search's candidates `unsure` (words and meaning disagree, or the agent searches again), `always` or `off`. */
export interface ToolSearchSettings {
  mode: "auto" | "always" | "never";
  over_tools: number;
  over_tokens: number;
  keep_used: number;
  judge: "unsure" | "always" | "off";
}

/** An imported plugin (ADR-157): the vendor's skills and MCP servers, on or off whole per agent, read-only. */
export interface Plugin {
  name: string;
  description: string;
  version?: string | null;
  /** `owner/repo` or a folder. */
  source: string;
  /** The ref an update follows. */
  reference: string;
  entry?: string | null;
  /** The commit installed (`local` for a folder). */
  commit: string;
  /** Each skill and a digest of its files. */
  skills: Record<string, string>;
  mcp: McpServerConfig[];
  /** Its hooks Agenium runs in the sandbox: `event: command`. */
  hooks: string[];
  /** What was not taken, and why. */
  skipped: string[];
  installed_at: string;
  /** From a private repository: an update reads it with the token kept for it, or asks for one. */
  private?: boolean;
  /** A GitHub token is kept (in the OS keyring or the encrypted vault) for its repository. */
  token_kept?: boolean;
  /** On the answer to an update only: the agents' copies of its skills rebased, waiting for a merge, or given a
   *  skill the vendor dropped (`agent: skill`). */
  refreshed?: { rebased: string[]; conflicts: string[]; dropped: string[] } | null;
}

export interface PluginPreview {
  plugin: Plugin;
  installed?: Plugin | null;
  skills_added: string[];
  skills_changed: string[];
  skills_removed: string[];
  mcp_added: string[];
  mcp_changed: string[];
  mcp_removed: string[];
  agents: string[];
}

export interface McpServerRow {
  config: McpServerConfig;
  users: string[];
  /** OAuth tokens are kept for this server's URL (ADR-97). */
  signed_in: boolean;
}

interface UsageWindow {
  window: "5h" | "day" | "week" | "month";
  used_percent: number;
  resets_at?: string | null;
}

/** A vendor's subscription usage (`claude`, `codex`, `agy`, `opencode-go:<provider>`). */
export interface VendorUsage {
  vendor: string;
  plan?: string | null;
  windows: UsageWindow[];
  note?: string | null;
  error?: string | null;
  updated_at: string;
}

/** USD per million tokens. */
export interface Price {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

export interface PriceView {
  source?: string | null;
  fetched_at?: string | null;
  /** provider id -> model -> price */
  providers: Record<string, Record<string, Price>>;
  /** provider id or vendor CLI -> models the catalogue marks deprecated -> a served model of its family, if any */
  deprecated?: Record<string, Record<string, string | null>>;
}

/** The TypeSafe Jev judge's settings as the app shows them (the key itself never leaves the vault). */
export interface JudgeUses {
  review_assist: boolean;
  skill_hint: boolean;
  memory_gate: boolean;
  memory_settle: boolean;
  skill_quality: boolean;
  done_check: boolean;
  trim_output: boolean;
  find_code: boolean;
  shadow: boolean;
}

/** A judge key as the app shows it: its name, whether a value is stored (never the value), and whether it is set aside:
 *  out of quota (until the user re-enables it) or failing (resting until `until`, then tried again by itself). */
export interface JudgeKeyState {
  name: string;
  has_value: boolean;
  off?: { quota: boolean; reason: string; at: string; until?: string | null; failures?: number } | null;
}

export interface JudgeConfig extends JudgeUses {
  base_url: string;
  model: string;
  has_key: boolean;
  keys: JudgeKeyState[];
  configured: boolean;
  disabled: boolean;
  reason?: string | null;
}

/** One time the judge was asked. */
export interface JudgeActivity {
  at: string;
  use: string;
  ticket?: string | null;
  outcome: string;
  ok: boolean;
  ms: number;
  key?: string | null;
}

export interface JudgeForm extends JudgeUses {
  base_url: string;
  model: string;
  api_key?: string | null;
  clear_key?: boolean;
}

/** A model's settings set by hand on a provider (`[[providers.model_caps]]`). */
export interface ModelCapsRow {
  model: string;
  tools?: boolean | null;
  vision?: boolean | null;
  context_window?: number | null;
  efforts?: string[] | null;
  default_effort?: string | null;
}

export interface ModelInfo {
  id: string;
  display_name?: string | null;
  context_window?: number | null;
  supports_tools?: boolean | null;
  supports_vision?: boolean | null;
  /** The model's effort levels, lowest first (reported by its vendor or known per model); [] = no effort setting, null = unknown. */
  efforts?: Effort[] | null;
  /** The level the vendor uses when none is sent. */
  default_effort?: Effort | null;
}

export interface LocalServer {
  kind: string;
  base_url: string;
  models: string[];
}

// ---------------------------------------------------------------- live tab

export interface LiveRun {
  run: RunRow;
  /** `work` (its own ticket), `review` (a ticket it reviews as Lead), `lead` (chat, inbox, plan). */
  kind: "work" | "review" | "lead";
  ticket_key?: string | null;
  last_tool?: { tool: string; args: any; ok?: boolean | null; at: string; ms?: number | null } | null;
  tools: number;
}

/** One key of an MCP server an agent uses: the server's (system) value and the agent's own key. */
export interface AgentMcpKey {
  server: string;
  name: string;
  system?: string | null;
  own?: string | null;
}

export interface LiveAgent {
  agent: AgentRecord;
  team?: string | null;
  team_name?: string | null;
  solo: boolean;
  is_lead: boolean;
  is_planner: boolean;
  project?: string | null;
  project_name?: string | null;
  run?: LiveRun | null;
  open_tickets: { key: string; title: string; status: TicketStatus; project: string }[];
}

interface LiveTeam {
  id: string;
  name: string;
  solo: boolean;
  lead?: string | null;
  project?: string | null;
  project_name?: string | null;
  members: string[];
}

export interface LiveData {
  agents: LiveAgent[];
  teams: LiveTeam[];
  totals: { live_runs: number; tokens_today: number; working: number };
}

export type BusItem =
  | { type: "assignment"; ticket: string; project: string; title: string; description: string; acceptance: Criterion[]; status: TicketStatus; scope_paths: string[]; at: string }
  | { type: "comment"; ticket: string; project: string; id: string; kind: CommentKind; author: string; mine: boolean; body: { type: string; data: any }; resolved: boolean; at: string };

export interface AgentTrace {
  run: RunRow | null;
  /** The agent's earlier runs on the same ticket, newest first (a run cut by a pause or a restart): read whole once. */
  earlier?: { run: RunRow; steps: LogEntry[] }[];
  kind?: LiveRun["kind"];
  ticket_key?: string | null;
  live?: boolean;
  steps: LogEntry[];
  terminal: { n: number; command: string; ok?: boolean | null; output?: string | null; ms?: number | null; at: string }[];
}
