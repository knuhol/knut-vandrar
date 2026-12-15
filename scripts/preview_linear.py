"""Read the Linear issue and advance a ready ticket for the local launcher."""

import json
from urllib.request import Request, urlopen

ISSUE_QUERY = """
query PreviewIssue($id: String!) {
  issue(id: $id) {
    id identifier title description url branchName archivedAt state { name type }
    team {
      states(filter: {name: {eq: "In Progress"}}) { nodes { id } }
    }
    inverseRelations(first: 250) {
      nodes { type issue { identifier state { type } } }
      pageInfo { hasNextPage }
    }
  }
}
"""

START_MUTATION = """
mutation StartPreviewIssue($id: String!, $state: String!) {
  issueUpdate(id: $id, input: {stateId: $state}) { success }
}
"""


def linear(query, key, **variables):
    if not key:
        raise ValueError("Set LINEAR_API_KEY in this terminal. See docs/local-previews.md.")
    request = Request(
        "https://api.linear.app/graphql",
        data=json.dumps({"query": query, "variables": variables}).encode(),
        headers={"Content-Type": "application/json"},
    )
    request.add_unredirected_header("Authorization", key)
    try:
        with urlopen(request, timeout=20) as response:
            result = json.load(response)
    except (OSError, ValueError):
        raise ValueError(
            "Could not read the Linear API. Check authentication and connectivity."
        ) from None
    if result.get("errors") or not result.get("data"):
        raise ValueError("The Linear API rejected the request. Check the key's issue permissions.")

    return result["data"]


def ready_issue(identifier, key, *, existing=False):
    issue = linear(ISSUE_QUERY, key, id=identifier)["issue"]
    if not issue or issue["identifier"] != identifier or issue["archivedAt"]:
        raise ValueError(f"{identifier} is unavailable in Linear.")
    state = issue["state"]
    ready = state["name"] in {"Todo", "In Progress"} or (existing and state["type"] == "started")
    if not issue["description"] or not ready:
        raise ValueError(f"{identifier} needs a description and a ready or active workflow state.")
    relations = issue["inverseRelations"]
    if relations["pageInfo"]["hasNextPage"]:
        raise ValueError(f"Too many issue relations to confirm that {identifier} is ready.")
    blockers = [
        relation["issue"]["identifier"]
        for relation in relations["nodes"]
        if relation["type"] == "blocks" and relation["issue"]["state"]["type"] != "completed"
    ]
    if blockers:
        raise ValueError(f"{identifier} is blocked by {', '.join(blockers)}.")

    return issue


def start_issue(issue, key):
    if issue["state"]["name"] == "Todo":
        states = issue["team"]["states"]["nodes"]
        if len(states) != 1:
            raise ValueError("Could not identify the team's In Progress state.")
        if not linear(START_MUTATION, key, id=issue["id"], state=states[0]["id"])["issueUpdate"][
            "success"
        ]:
            raise ValueError("Linear did not move the issue to In Progress.")
