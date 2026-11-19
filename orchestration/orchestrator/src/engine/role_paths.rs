//! set_role_paths: the Lead keeps a role of its team to its part of the worktree (2026-11-19: only the user could, in
//! the app, and a role proposed before `allowed_paths` existed could not be bounded by the Lead at all).

use super::*;
use agenium_core::protocol::SetRolePaths;

impl App {
    pub(super) fn set_role_paths(&self, ctx: &CallCtx, a: SetRolePaths) -> Result<Outcome> {
        let pid = ctx.project;
        let role = a.role.trim().to_owned();
        if let Some(bad) = a
            .allowed_paths
            .iter()
            .find(|p| p.starts_with('/') || p.split('/').any(|s| s == ".."))
        {
            return Err(invalid(format!(
                "allowed path {bad:?} must stay inside the worktree (no leading / and no ..)"
            )));
        }
        let out = self.commit(ctx, |w| {
            let team = require_lead(w, pid, &ctx.actor)?
                .ok_or_else(|| invalid("the project has no team"))?;
            if !matches!(ctx.actor, Actor::Lead(_)) {
                return Err(denied(
                    "set_role_paths is the Lead's tool; the user edits a role in the app",
                ));
            }
            let holders: Vec<agents::Agent> = agents::agents(w.tx)?
                .into_iter()
                .filter(|x| x.role == role)
                .collect();
            if !holders.iter().any(|x| x.team == Some(team.id)) {
                return Err(invalid(format!(
                    "no member of your team has the role {role}"
                )));
            }
            if let Some(other) = holders
                .iter()
                .find(|x| x.team.is_some() && x.team != Some(team.id))
            {
                return Err(invalid(format!(
                    "{} of another team also has the role {role}: a role is shared, so ask the user to change it in the app",
                    other.name
                )));
            }
            Ok(Outcome::ok(
                serde_json::json!({ "role": role, "allowed_paths": a.allowed_paths }),
            ))
        })?;
        // A member's role may have no files of its own yet (made by name only): it gets them now.
        let info = self.role(&role).ok();
        let prompt = info
            .as_ref()
            .map(|i| i.prompt.clone())
            .filter(|p| !p.trim().is_empty())
            .unwrap_or_else(|| format!("# {role}\n\nThe team's {role} role."));
        self.put_role(&crate::registry::RoleDef {
            id: role,
            prompt,
            tags: info.as_ref().map(|i| i.tags.clone()).unwrap_or_default(),
            allowed_paths: a.allowed_paths,
            planner: info.as_ref().is_some_and(|i| i.planner),
            lead: info.as_ref().is_some_and(|i| i.lead),
        })?;
        Ok(out)
    }
}
