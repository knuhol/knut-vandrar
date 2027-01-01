"""Reconcile routine maintenance reminders for one Stockholm calendar month."""

import calendar
import http.client
import json
import os
import re
from dataclasses import dataclass
from datetime import date, datetime
from hashlib import sha256
from urllib.parse import urlencode
from uuid import UUID
from zoneinfo import ZoneInfo

RUNBOOKS = "https://github.com/knuhol/knut-vandrar/blob/main/docs/"
FIRST_CYCLE = date(2027, 1, 1)


@dataclass(frozen=True)
class Reminder:
    """Identify a reminder by its family and canonical runbook."""

    key: str
    name: str
    runbook: str
    quarterly: bool = False

    @property
    def title_prefix(self):
        return f"{self.name} — "

    @property
    def marker_prefix(self):
        return f"Maintenance reminder: {self.key} "

    def title(self, cycle):
        if self.quarterly:
            period = f"Q{(cycle.month - 1) // 3 + 1} {cycle.year}"
        else:
            period = f"{calendar.month_name[cycle.month]} {cycle.year}"

        return self.title_prefix + period

    def cycle_of(self, issue):
        marker = re.search(
            rf"^{re.escape(self.marker_prefix)}([0-9]{{4}}-[0-9]{{2}})$",
            issue["description"] or "",
            re.MULTILINE,
        )
        if marker:
            cycle = date.fromisoformat(f"{marker[1]}-01")
            if self.quarterly and (cycle.month - 1) % 3:
                raise RuntimeError("A quarterly reminder has an invalid cycle marker.")

            return cycle

        if issue["title"].startswith(self.title_prefix):
            period = issue["title"].removeprefix(self.title_prefix)
            step = 1
            if self.quarterly:
                step = 3
            for month in range(1, 13, step):
                prefix = f"{calendar.month_name[month]} "
                if self.quarterly:
                    prefix = f"Q{(month - 1) // 3 + 1} "
                year = period.removeprefix(prefix)
                if period.startswith(prefix) and re.fullmatch(r"[1-9][0-9]{3}", year):
                    return date(int(year), month, 1)

        return None


REMINDERS = (
    Reminder("repository", "Repository dependency maintenance", "dependency-maintenance.md"),
    Reminder("vps", "VPS maintenance", "vps-maintenance.md"),
    Reminder(
        "public",
        "Public-facing maintenance",
        "dependency-maintenance.md#quarterly-public-facing-maintenance",
        quarterly=True,
    ),
)


def due_cycle(today, requested_month):
    if not requested_month:
        if today.day == 1 and today >= FIRST_CYCLE:
            return today
        return None

    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}", requested_month):
        raise RuntimeError("Enter a cycle start month in YYYY-MM format.")

    cycle = date.fromisoformat(f"{requested_month}-01")
    if not FIRST_CYCLE <= cycle <= today:
        raise RuntimeError("Choose a cycle from January 2027 through the current Stockholm month.")

    return cycle


def post(path, body, headers):
    connection = http.client.HTTPSConnection("api.linear.app", timeout=20)
    try:
        connection.request("POST", path, body, headers)
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Linear request failed (HTTP {response.status}).")

        return json.loads(response.read())
    finally:
        connection.close()


def linear_client():
    token = post(
        "/oauth/token",
        urlencode(
            {
                "grant_type": "client_credentials",
                "scope": "read,issues:create",
                "client_id": os.environ["LINEAR_CLIENT_ID"],
                "client_secret": os.environ["LINEAR_CLIENT_SECRET"],
            }
        ),
        {"Content-Type": "application/x-www-form-urlencoded"},
    )["access_token"]

    def linear(query, **variables):
        result = post(
            "/graphql",
            json.dumps({"query": query, "variables": variables}),
            {"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        if result.get("errors"):
            operation = query.split()[1].split("(")[0]
            raise RuntimeError(f"Linear rejected {operation}. Check access, settings and quota.")

        return result["data"]

    return linear


def validate_context(linear, team, todo, label_ids):
    context = linear(
        """
        query ReminderContext($todo: String!, $labels: IssueLabelFilter!) {
            viewer { app }
            workflowState(id: $todo) { name type team { id } }
            issueLabels(filter: $labels) {
                nodes { id name archivedAt isGroup team { id } parent { groupType } }
            }
        }
    """,
        todo=todo,
        labels={"id": {"in": label_ids}},
    )
    if not context["viewer"]["app"]:
        raise RuntimeError("The Linear credential must use a dedicated app actor.")
    if context["workflowState"] != {"name": "Todo", "type": "unstarted", "team": {"id": team}}:
        raise RuntimeError("LINEAR_TODO_ID must identify Todo in the configured team.")

    labels = {label["id"]: label for label in context["issueLabels"]["nodes"]}
    for label_id, name, teams in (
        (label_ids[0], "Tech/Infra", (None, {"id": team})),
        (label_ids[1], "Maintenance", ({"id": team},)),
    ):
        label = labels.get(label_id)
        if (
            not label
            or label["name"] != name
            or label["archivedAt"] is not None
            or label["isGroup"]
            or label["team"] not in teams
            or (label["parent"] and label["parent"]["groupType"] != "multiSelect")
        ):
            raise RuntimeError(f"Configure an active, assignable {name} label for the Linear team.")


def reminder_issues(linear, team, reminder, issue_id):
    issue_filter = {
        "team": {"id": {"eq": team}},
        "or": [
            {"id": {"eq": issue_id}},
            {"title": {"startsWith": reminder.title_prefix}},
            {"description": {"contains": reminder.marker_prefix}},
        ],
    }
    cursor = None
    while True:
        page = linear(
            """
            query ReminderIssues($filter: IssueFilter!, $cursor: String) {
                issues(filter: $filter, includeArchived: true, first: 50, after: $cursor) {
                    nodes { id title description archivedAt state { id } }
                    pageInfo { hasNextPage endCursor }
                }
            }
        """,
            filter=issue_filter,
            cursor=cursor,
        )["issues"]
        yield from page["nodes"]
        if not page["pageInfo"]["hasNextPage"]:
            return
        cursor = page["pageInfo"]["endCursor"]


def still_untouched(linear, issue, todo):
    if issue["archivedAt"] is not None or issue["state"]["id"] != todo:
        return False

    cursor = None
    while True:
        page = linear(
            """
            query ReminderHistory($id: String!, $cursor: String) {
                issue(id: $id) {
                    archivedAt state { id }
                    history(includeArchived: true, first: 50, after: $cursor) {
                        nodes { fromStateId toStateId }
                        pageInfo { hasNextPage endCursor }
                    }
                }
            }
        """,
            id=issue["id"],
            cursor=cursor,
        )["issue"]
        if page["archivedAt"] is not None or page["state"]["id"] != todo:
            return False

        history = page["history"]
        if any(
            change["fromStateId"] == todo and change["toStateId"] != todo
            for change in history["nodes"]
        ):
            return False
        if not history["pageInfo"]["hasNextPage"]:
            return True
        cursor = history["pageInfo"]["endCursor"]


def reconcile_reminder(linear, team, todo, label_ids, reminder, cycle):
    title = reminder.title(cycle)
    marker = f"{reminder.marker_prefix}{cycle:%Y-%m}"
    # Linear accepts a client-supplied UUID. Reuse it even if a create response was lost.
    digest = sha256(f"knut-vandrar/{team}/{marker}".encode()).digest()
    issue_id = str(UUID(bytes=digest[:16], version=4))
    predecessors = {}
    for issue in reminder_issues(linear, team, reminder, issue_id):
        previous_cycle = reminder.cycle_of(issue)
        if issue["id"] == issue_id or previous_cycle == cycle:
            print(f"{title} already exists.")
            return
        if previous_cycle is not None:
            predecessors.setdefault(previous_cycle, []).append(issue)

    if predecessors:
        latest = max(predecessors)
        if latest > cycle:
            print(f"Skipped {title} because a newer reminder exists.")
            return
        if any(still_untouched(linear, issue, todo) for issue in predecessors[latest]):
            print(f"Skipped {title} because the previous reminder is still untouched in Todo.")
            return

    result = linear(
        """
        mutation CreateReminder($input: IssueCreateInput!) {
            issueCreate(input: $input) {
                success
                issue { id team { id } state { id } labelIds assignee { id } delegate { id } }
            }
        }
    """,
        input={
            "id": issue_id,
            "teamId": team,
            "stateId": todo,
            "labelIds": label_ids,
            "assigneeId": None,
            "subscriberIds": [],
            "title": title,
            "description": f"Follow the [maintenance runbook]({RUNBOOKS}{reminder.runbook}).\n\n{marker}",
        },
    )["issueCreate"]
    if not result["success"]:
        raise RuntimeError(
            "Linear did not confirm creation. Check the issue before replaying the cycle."
        )

    created = result["issue"]
    if (
        created["id"] != issue_id
        or created["team"]["id"] != team
        or created["state"]["id"] != todo
        or set(created["labelIds"]) != set(label_ids)
        or created["assignee"] is not None
        or created["delegate"] is not None
    ):
        raise RuntimeError(
            "Unexpected reminder fields. Check the created issue and Linear team rules."
        )
    print(f"Created {title}.")


def error_reason(error):
    # Public workflow logs must not include request bodies or credential values.
    if type(error) is RuntimeError:
        return str(error)
    return type(error).__name__


def reconcile(linear, team, todo, label_ids, cycle):
    validate_context(linear, team, todo, label_ids)
    failed = []
    for reminder in REMINDERS:
        if reminder.quarterly and (cycle.month - 1) % 3:
            continue
        try:
            reconcile_reminder(linear, team, todo, label_ids, reminder, cycle)
        except (
            RuntimeError,
            ValueError,
            KeyError,
            TypeError,
            OSError,
            http.client.HTTPException,
        ) as error:
            print(f"{reminder.name} failed. {error_reason(error)}")
            failed.append(reminder.name)
    if failed:
        raise RuntimeError("Check the failed reminders in Linear and replay the same cycle.")


def main():
    today = datetime.now(ZoneInfo("Europe/Stockholm")).date()
    cycle = due_cycle(today, os.environ.get("REMINDER_MONTH", ""))
    if cycle is None:
        print("No reminders due on this Stockholm date.")
        return

    team = os.environ["LINEAR_TEAM_ID"]
    todo = os.environ["LINEAR_TODO_ID"]
    label_ids = [
        os.environ["LINEAR_TECH_INFRA_LABEL_ID"],
        os.environ["LINEAR_MAINTENANCE_LABEL_ID"],
    ]
    if not team or not todo or not all(label_ids) or len(set(label_ids)) != len(label_ids):
        raise RuntimeError(
            "Configure the Linear team, Todo state and two distinct reminder labels."
        )

    reconcile(linear_client(), team, todo, label_ids, cycle)


if __name__ == "__main__":
    try:
        main()
    except (
        RuntimeError,
        ValueError,
        KeyError,
        TypeError,
        OSError,
        http.client.HTTPException,
    ) as error:
        raise SystemExit(f"Maintenance reminders failed. {error_reason(error)}") from None
