'use strict';
// SPEC C「権限の規則」P1..P3 と「状態の変化」から手書きした実装。
// world = {
//   users:   { [id]: { role: 'Customer'|'Agent'|'Admin', team: teamId|null } },
//   teams:   [teamId, ...],
//   tickets: { [id]: { owner, team, status: 'Open'|'InProgress'|'Closed', assignee: userId|null } }
// }

const ACTIONS = Object.freeze(['View', 'Comment', 'Edit', 'Assign', 'Close', 'Reopen', 'Delete']);
const STATUSES = Object.freeze(['Open', 'InProgress', 'Closed']);

class PermissionDenied extends Error {
  constructor(actorId, action, ticketId, targetId) {
    super(`permission denied: ${actorId} ${action} ${ticketId}${targetId == null ? '' : ' -> ' + targetId}`);
    this.name = 'PermissionDenied';
  }
}

function customerCan(actorId, action, ticket) {
  if (ticket.owner !== actorId) return false;
  const notClosed = ticket.status !== 'Closed';
  switch (action) {
    case 'View': return true;
    case 'Comment':
    case 'Close': return notClosed;
    case 'Edit': return ticket.status === 'Open';
    default: return false;
  }
}

function agentCan(world, actor, actorId, action, ticket, target) {
  if (ticket.team !== actor.team) return false;
  const notClosed = ticket.status !== 'Closed';
  switch (action) {
    case 'View': return true;
    case 'Comment': return notClosed;
    case 'Assign': return notClosed && target != null && target.role === 'Agent' && target.team === actor.team;
    case 'Edit':
    case 'Close': return notClosed && ticket.assignee === actorId;
    default: return false;
  }
}

function adminCan(action, ticket, target) {
  const notClosed = ticket.status !== 'Closed';
  switch (action) {
    case 'View':
    case 'Delete': return true;
    case 'Comment':
    case 'Edit':
    case 'Close': return notClosed;
    case 'Assign': return notClosed && target != null && target.role === 'Agent' && target.team === ticket.team;
    case 'Reopen': return ticket.status === 'Closed';
    default: return false;
  }
}

function can(world, actorId, action, ticketId, targetId) {
  const actor = world.users[actorId];
  const ticket = world.tickets[ticketId];
  if (!actor || !ticket || !ACTIONS.includes(action)) return false;
  const hasTarget = targetId !== undefined && targetId !== null;
  if (action === 'Assign') {
    if (!hasTarget || !world.users[targetId]) return false;
  } else if (hasTarget) {
    return false;
  }
  const target = hasTarget ? world.users[targetId] : null;
  switch (actor.role) {
    case 'Customer': return customerCan(actorId, action, ticket);
    case 'Agent': return agentCan(world, actor, actorId, action, ticket, target);
    case 'Admin': return adminCan(action, ticket, target);
    default: return false;
  }
}

// 許可されれば新しい world を返す（引数の world は変更しない）。許可されなければ PermissionDenied。
function apply(world, actorId, action, ticketId, targetId) {
  if (!can(world, actorId, action, ticketId, targetId)) {
    throw new PermissionDenied(actorId, action, ticketId, targetId);
  }
  const tickets = { ...world.tickets };
  const t = { ...tickets[ticketId] };
  switch (action) {
    case 'Assign':
      t.assignee = targetId;
      if (t.status === 'Open') t.status = 'InProgress';
      break;
    case 'Close': t.status = 'Closed'; break;
    case 'Reopen': t.status = 'Open'; break;
    default: break;
  }
  if (action === 'Delete') delete tickets[ticketId];
  else tickets[ticketId] = t;
  return { ...world, tickets };
}

module.exports = { can, apply, PermissionDenied, ACTIONS, STATUSES };
