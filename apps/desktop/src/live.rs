//! The Live tab: what every agent is doing now (team, current run, last tool call, open tickets), a worker's
//! internal message bus (assignments from the Lead, questions, answers, reports, reviews) and the trace of an agent's
//! current or last run. Read-only: talking to a team goes through its Lead (workers are watched, not chatted with).

use std::collections::HashMap;

use agenium_core::*;
use agenium_store::core::{comments, runs, tickets};
use serde_json::{json, Value};
use tauri::State;

use crate::api::{aid, blocking, names, run_json};
use crate::state::{err, Desktop, Opened, R};

/// The tool calls the shell view shows as terminal blocks (API `shell`, and the CLIs' own shells).
const SHELL: [&str; 5] = [
    "shell",
    "cli:Bash",
    "cli:PowerShell",
    "cli:run_command",
    "cli:shell",
];

fn ticket_key(o: &Opened, t: Option<TicketId>) -> Option<TicketKey> {
    let t = t?;
    o.app
        .store()
        .read(|c| tickets::find(c, t))
        .ok()
        .flatten()
        .map(|t| t.key)
}

/// What kind of run this is for the agent: its own ticket (work), a ticket it reviews as Lead (review), or Lead
/// work without a ticket (chat, inbox, plan).
fn run_kind(o: &Opened, r: &runs::Run) -> &'static str {
    match r.ticket {
        Some(t) => match o.app.store().read(|c| tickets::find(c, t)).ok().flatten() {
            Some(t) if t.assignee == Some(r.agent) => "work",
            Some(_) => "review",
            None => "work",
        },
        None => "lead",
    }
}

/// Every agent now: team and role in it, live run (with its last tool call), open tickets; teams; totals.
#[tauri::command]
pub async fn live(d: State<'_, Desktop>) -> R<Value> {
    let o = d.opened()?;
    // Polled every few seconds: off the window's thread.
    blocking(move || live_now(&o)).await
}

fn live_now(o: &Opened) -> R<Value> {
    let projects = o.app.projects().map_err(err)?;
    let teams = o.app.teams().map_err(err)?;
    let unfinished = o.app.store().read(runs::unfinished).map_err(err)?;
    let names = names(o)?;
    let tokens_today: u64 = crate::api::runs_today(o)?
        .iter()
        .map(|r| r.usage.tokens_in + r.usage.tokens_out)
        .sum();
    let mut by_agent: HashMap<AgentId, &runs::Run> = HashMap::new();
    for r in &unfinished {
        by_agent.insert(r.agent, r);
    }
    let mut agents = Vec::new();
    for a in o.app.agents().map_err(err)? {
        let team = a
            .team
            .and_then(|t| teams.iter().find(|(x, _)| x.id == t).map(|(x, _)| x));
        let project = team.and_then(|t| t.project);
        let run = by_agent.get(&a.id).map(|r| {
            // The count and the last call only: the whole log was read every 3 s (audit M-27).
            let (tools, last) = o
                .app
                .store()
                .read(|c| runs::tool_summary(c, r.id))
                .unwrap_or_default();
            let last_tool = last.map(|e| {
                json!({ "tool": e.data["tool"], "args": e.data["args"], "ok": e.data["ok"], "at": e.at,
                        "ms": e.data["ms"] })
            });
            json!({ "run": run_json(r, &names), "kind": run_kind(o, r), "ticket_key": ticket_key(o, r.ticket),
                    "last_tool": last_tool, "tools": tools })
        });
        let open: Vec<Value> = o
            .app
            .store()
            .read(|c| tickets::open_for_agent(c, a.id))
            .map_err(err)?
            .into_iter()
            .map(|t| json!({ "key": t.key, "title": t.title, "status": t.status, "project": t.project }))
            .collect();
        agents.push(json!({
            "agent": a,
            "team": team.map(|t| t.id),
            "team_name": team.map(|t| t.name.clone()),
            "solo": team.is_some_and(|t| t.solo),
            "is_lead": team.is_some_and(|t| t.lead == Some(a.id)),
            "is_planner": team.is_some_and(|t| !t.solo) && o.app.is_planner_role(&a.role),
            "project": project,
            "project_name": project.and_then(|p| projects.iter().find(|x| x.id == p)).map(|p| p.name.clone()),
            "run": run,
            "open_tickets": open,
        }));
    }
    let teams: Vec<Value> = teams
        .iter()
        .map(|(t, members)| {
            json!({ "id": t.id, "name": t.name, "solo": t.solo, "lead": t.lead, "project": t.project,
                    "project_name": t.project.and_then(|p| projects.iter().find(|x| x.id == p)).map(|p| p.name.clone()),
                    "members": members.iter().map(|m| m.id).collect::<Vec<_>>() })
        })
        .collect();
    Ok(json!({
        "agents": agents,
        "teams": teams,
        "totals": { "live_runs": unfinished.len(), "tokens_today": tokens_today,
                    "working": by_agent.len() },
    }))
}

/// A worker's internal message bus: for each ticket it holds or held, the assignment (what the Lead handed over)
/// and every comment on it (questions, answers, progress, reports, reviews, permissions, System notes), oldest first.
#[tauri::command]
pub async fn agent_bus(d: State<'_, Desktop>, agent: String, limit: Option<usize>) -> R<Value> {
    let o = d.opened()?;
    blocking(move || agent_bus_now(&o, &agent, limit)).await
}

fn agent_bus_now(o: &Opened, agent: &str, limit: Option<usize>) -> R<Value> {
    let id = aid(agent)?;
    let names = names(o)?;
    let author = |a: &Author| match a {
        Author::Agent(id) => names.get(id).cloned().unwrap_or_else(|| id.to_string()),
        other => other.to_string(),
    };
    let mut items: Vec<(String, Value)> = Vec::new();
    // Only the tickets it is in, found in one query (every ticket of every project was read).
    for t in o
        .app
        .store()
        .read(|c| tickets::involving_agent(c, id))
        .map_err(err)?
    {
        let cs = o
            .app
            .store()
            .read(|c| comments::for_ticket(c, t.id))
            .map_err(err)?;
        items.push((
            t.created_at.clone(),
            json!({ "type": "assignment", "ticket": t.key, "project": t.project, "title": t.title,
                    "description": t.description, "acceptance": t.acceptance, "status": t.status,
                    "scope_paths": t.scope_paths, "at": t.created_at }),
        ));
        for c in cs {
            items.push((
                c.created_at.clone(),
                json!({ "type": "comment", "ticket": t.key, "project": t.project, "id": c.id, "kind": c.kind,
                        "author": author(&c.author), "mine": c.author == Author::Agent(id),
                        "body": c.body, "resolved": c.resolved, "at": c.created_at }),
            ));
        }
    }
    items.sort_by(|a, b| a.0.cmp(&b.0));
    let n = limit.unwrap_or(300);
    let skip = items.len().saturating_sub(n);
    Ok(json!(items
        .into_iter()
        .skip(skip)
        .map(|(_, v)| v)
        .collect::<Vec<_>>()))
}

/// The agent's current run (or its last one, or `run` when given): steps as the trace shows them (tool calls with
/// arguments, result preview, duration; retries; errors) and the shell commands for the terminal view. With `after`,
/// only the lines after that one (the view has the earlier ones: it polls a live run every 1.5 s).
#[tauri::command]
pub async fn agent_trace(
    d: State<'_, Desktop>,
    agent: String,
    run: Option<String>,
    after: Option<u32>,
) -> R<Value> {
    let o = d.opened()?;
    blocking(move || agent_trace_now(&o, &agent, run, after.unwrap_or(0))).await
}

/// Earlier runs of the agent on the same ticket shown with its latest one.
const EARLIER_RUNS: usize = 3;

fn agent_trace_now(o: &Opened, agent: &str, run: Option<String>, after: u32) -> R<Value> {
    let id = aid(agent)?;
    let names = names(o)?;
    let r = match run {
        Some(r) => {
            let rid: RunId = r.parse().map_err(|e: IdParseError| e.to_string())?;
            Some(o.app.store().read(|c| runs::get(c, rid)).map_err(err)?)
        }
        // The agent's latest run of its own: the memory pipeline's runs after each piece of work (no calls, their own
        // usage) are not it (2026-11-19: an idle agent's tab showed nothing).
        None => o
            .app
            .store()
            .read(|c| runs::for_agent(c, id, 10))
            .map_err(err)?
            .into_iter()
            .find(|r| r.outcome.as_deref() != Some("Memory")),
    };
    let Some(r) = r else {
        return Ok(json!({ "run": null, "steps": [], "terminal": [] }));
    };
    // The agent's earlier runs on the same ticket, newest first (a run the user's pause or a restart cut, then the one
    // that went on): their calls are shown after this run's, the work did not start over (2026-11-19).
    let earlier: Vec<runs::Run> = match r.ticket {
        Some(t) => o
            .app
            .store()
            .read(|c| runs::for_ticket(c, t))
            .map_err(err)?
            .into_iter()
            .filter(|e| e.agent == id && e.id != r.id && e.started_at < r.started_at)
            .filter(|e| e.outcome.as_deref() != Some("Memory"))
            .rev()
            .take(EARLIER_RUNS)
            .collect(),
        None => vec![],
    };
    let log = o
        .app
        .store()
        .read(|c| runs::log_since(c, r.id, after))
        .map_err(err)?;
    let terminal: Vec<Value> = log
        .iter()
        .filter(|e| e.kind == "tool" && e.data["tool"].as_str().is_some_and(|t| SHELL.contains(&t)))
        .map(|e| {
            let cmd = e.data["args"]["command"]
                .as_str()
                .or_else(|| e.data["args"]["cmd"].as_str())
                .map(str::to_owned)
                .unwrap_or_else(|| e.data["args"].to_string());
            json!({ "n": e.n, "command": cmd, "ok": e.data["ok"], "output": e.data["result"], "ms": e.data["ms"],
                    "at": e.at })
        })
        .collect();
    let mut run = run_json(&r, &names);
    // A run that went on has no context of its own until its first request: the one it went on from shows it.
    if r.usage.context_used == 0 {
        if let Some(e) = earlier.iter().find(|e| e.usage.context_used > 0) {
            run["usage"]["context_used"] = json!(e.usage.context_used);
            run["usage"]["context_window"] = json!(e.usage.context_window);
        }
    }
    // Read whole once (`after` 0); the view keeps them while it reads this run's newer lines.
    let earlier: Vec<Value> = if after == 0 {
        earlier
            .iter()
            .map(|e| {
                let steps: Vec<_> = o
                    .app
                    .store()
                    .read(|c| runs::log_since(c, e.id, 0))
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|l| l.kind == "tool" || l.kind == "judge")
                    .collect();
                json!({ "run": run_json(e, &names), "steps": steps })
            })
            .collect()
    } else {
        vec![]
    };
    Ok(json!({
        "earlier": earlier,
        "run": run,
        "kind": run_kind(o, &r),
        "ticket_key": ticket_key(o, r.ticket),
        "live": r.ended_at.is_none(),
        "steps": log,
        "terminal": terminal,
    }))
}
