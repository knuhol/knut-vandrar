"""Verify reminder scheduling and recovery with a synthetic Linear service."""

import contextlib
import io
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from threading import Barrier, Lock
from unittest import mock
from urllib.parse import parse_qs

import yaml

from scripts import maintenance_reminders as reminders

TEAM = "team"
TODO = "todo"
LABELS = ["tech", "maintenance"]
JANUARY = date(2027, 1, 1)
FEBRUARY = date(2027, 2, 1)
APRIL = date(2027, 4, 1)
REPOSITORY, VPS, PUBLIC = reminders.REMINDERS


def ticket(title, state=TODO, issue_id="manual", archived=None):
    return {
        "id": issue_id,
        "title": title,
        "description": None,
        "archivedAt": archived,
        "state": {"id": state},
    }


def page(nodes, next_cursor=None):
    return {
        "nodes": nodes,
        "pageInfo": {"hasNextPage": next_cursor is not None, "endCursor": next_cursor},
    }


class Linear:
    """Simulate Linear pagination and enforce uniqueness of the issue ID."""

    def __init__(self):
        self.issues = []
        self.moves = {}
        self.creates = []
        self.lose_response = False
        self.lock = Lock()
        self.before_create = None
        self.context = {
            "viewer": {"app": True},
            "workflowState": {"name": "Todo", "type": "unstarted", "team": {"id": TEAM}},
            "issueLabels": {
                "nodes": [
                    {
                        "id": LABELS[0],
                        "name": "Tech/Infra",
                        "archivedAt": None,
                        "isGroup": False,
                        "team": None,
                        "parent": None,
                    },
                    {
                        "id": LABELS[1],
                        "name": "Maintenance",
                        "archivedAt": None,
                        "isGroup": False,
                        "team": {"id": TEAM},
                        "parent": None,
                    },
                ]
            },
        }

    def __call__(self, query, **variables):
        operation = query.split()[1].split("(")[0]
        if operation == "ReminderContext":
            return self.context
        if operation == "ReminderIssues":
            return self.list_issues(variables)
        if operation == "ReminderHistory":
            issue = next(issue for issue in self.issues if issue["id"] == variables["id"])
            history = self.moves.get(issue["id"], [])

            return {"issue": {**issue, "history": page(history)}}
        if operation == "CreateReminder":
            return self.create(variables["input"])

        raise AssertionError(f"Unexpected operation {operation}")

    def list_issues(self, variables):
        by_id, by_title, by_marker = variables["filter"]["or"]
        matches = [
            issue
            for issue in self.issues
            if issue["id"] == by_id["id"]["eq"]
            or issue["title"].startswith(by_title["title"]["startsWith"])
            or by_marker["description"]["contains"] in (issue["description"] or "")
        ]
        index = int(variables["cursor"] or 0)
        next_cursor = None
        if len(matches) > index + 1:
            next_cursor = str(index + 1)

        return {"issues": page(matches[index : index + 1], next_cursor)}

    def create(self, fields):
        if self.before_create is not None:
            self.before_create.wait(timeout=5)

        with self.lock:
            self.creates.append(fields)
            if any(issue["id"] == fields["id"] for issue in self.issues):
                return {"issueCreate": {"success": False}}

            issue = ticket(fields["title"], issue_id=fields["id"])
            issue["description"] = fields["description"]
            self.issues.append(issue)
            if self.lose_response:
                self.lose_response = False
                raise TimeoutError

        return {
            "issueCreate": {
                "success": True,
                "issue": {
                    **issue,
                    "team": {"id": TEAM},
                    "labelIds": fields["labelIds"],
                    "assignee": None,
                    "delegate": None,
                },
            }
        }


class MaintenanceReminders(unittest.TestCase):
    def setUp(self):
        self.linear = Linear()
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))

    def reconcile(self, cycle):
        reminders.reconcile(self.linear, TEAM, TODO, LABELS, cycle)

    def test_schedule_and_recovery(self):
        self.assertEqual(reminders.due_cycle(FEBRUARY, ""), FEBRUARY)
        self.assertEqual(reminders.due_cycle(APRIL, ""), APRIL)
        self.assertIsNone(reminders.due_cycle(date(2027, 4, 2), ""))
        self.assertEqual(reminders.due_cycle(date(2027, 6, 8), "2027-04"), APRIL)
        for month in ("2027-7", "2027-07", "2026-12", "2027-13", "2027-04-01"):
            with self.subTest(month=month), self.assertRaises((ValueError, RuntimeError)):
                reminders.due_cycle(date(2027, 6, 8), month)

    def test_replay_and_next_cycle_recognize_renamed_reminders(self):
        self.reconcile(FEBRUARY)
        self.linear.issues[0]["title"] = "Renamed reminder"
        self.reconcile(FEBRUARY)
        self.reconcile(date(2027, 3, 1))
        self.assertEqual(
            [item["title"] for item in self.linear.creates],
            [
                "Repository dependency maintenance — February 2027",
                "VPS maintenance — February 2027",
            ],
        )

    def test_quarter_payloads_have_only_routine_fields(self):
        self.reconcile(APRIL)
        self.assertEqual(
            [item["title"] for item in self.linear.creates],
            [
                REPOSITORY.title(APRIL),
                VPS.title(APRIL),
                "Public-facing maintenance — Q2 2027",
            ],
        )
        for reminder, fields in zip(reminders.REMINDERS, self.linear.creates, strict=True):
            self.assertEqual(
                set(fields),
                {
                    "id",
                    "teamId",
                    "stateId",
                    "labelIds",
                    "assigneeId",
                    "subscriberIds",
                    "title",
                    "description",
                },
            )
            self.assertEqual(fields["stateId"], TODO)
            self.assertEqual(fields["labelIds"], LABELS)
            self.assertIsNone(fields["assigneeId"])
            self.assertEqual(fields["subscriberIds"], [])
            self.assertIn(reminders.RUNBOOKS + reminder.runbook, fields["description"])
            self.assertNotIn("@", fields["description"])

    def january_baseline(self):
        self.linear.issues.extend(
            [
                ticket("Repository dependency maintenance — January 2027", "started", "KV-108"),
                ticket("VPS maintenance — January 2027", "started", "KV-109"),
                ticket("Public-facing maintenance — Q1 2027", TODO, "KV-110"),
            ]
        )

    def test_january_manual_baseline_and_independent_skips(self):
        self.january_baseline()
        self.reconcile(JANUARY)
        self.assertEqual(self.linear.creates, [])
        self.linear.issues[1]["state"]["id"] = TODO
        self.reconcile(APRIL)
        self.assertEqual([item["title"] for item in self.linear.creates], [REPOSITORY.title(APRIL)])

    def test_most_recent_predecessor_and_paginated_results(self):
        self.linear.issues.extend(
            [
                ticket(REPOSITORY.title(JANUARY)),
                ticket(REPOSITORY.title(FEBRUARY), "done", "later"),
                ticket(f"{REPOSITORY.title(APRIL)} critical update", issue_id="security"),
            ]
        )
        self.reconcile(APRIL)
        self.assertIn(REPOSITORY.title(APRIL), [item["title"] for item in self.linear.creates])
        self.assertEqual(len(self.linear.creates), 3)

    def test_archived_same_cycle_and_newer_cycle_prevent_backfill(self):
        self.linear.issues.extend(
            [
                ticket(REPOSITORY.title(APRIL)),
                ticket(VPS.title(JANUARY), archived="2027-02-01"),
            ]
        )
        self.reconcile(JANUARY)
        self.assertEqual([item["title"] for item in self.linear.creates], [PUBLIC.title(JANUARY)])

    def test_return_to_todo_counts_as_progress(self):
        self.january_baseline()
        self.linear.moves["KV-110"] = [
            {"fromStateId": "started", "toStateId": TODO},
            {"fromStateId": TODO, "toStateId": "started"},
        ]
        self.reconcile(APRIL)
        self.assertEqual(len(self.linear.creates), 3)

    def test_invalid_context_fails_before_writing(self):
        for key, value in (
            ("workflowState", {"name": "Todo", "type": "unstarted", "team": {"id": "other"}}),
            ("viewer", {"app": False}),
            ("issueLabels", {"nodes": []}),
        ):
            with self.subTest(key=key):
                linear = Linear()
                linear.context[key] = value
                with self.assertRaises(RuntimeError):
                    reminders.reconcile(linear, TEAM, TODO, LABELS, APRIL)
                self.assertEqual(linear.creates, [])

    def test_lost_create_response_does_not_repeat_write_or_block_other_families(self):
        self.linear.lose_response = True
        with self.assertRaisesRegex(RuntimeError, "replay the same cycle"):
            self.reconcile(APRIL)
        self.assertEqual(len(self.linear.creates), 3)
        self.reconcile(APRIL)
        self.assertEqual(len(self.linear.creates), 3)

    def test_duplicate_uuid_prevents_a_second_creation_if_reads_overlap(self):
        self.linear.before_create = Barrier(2)

        def create():
            reminders.reconcile_reminder(self.linear, TEAM, TODO, LABELS, REPOSITORY, APRIL)

        with ThreadPoolExecutor(2) as pool:
            attempts = [pool.submit(create) for _ in range(2)]
            errors = [attempt.exception(timeout=10) for attempt in attempts]

        self.assertEqual(errors.count(None), 1)
        self.assertEqual(len(self.linear.issues), 1)
        self.assertEqual(len(self.linear.creates), 2)
        self.assertEqual(self.linear.creates[0]["id"], self.linear.creates[1]["id"])
        self.assertTrue(any(isinstance(error, RuntimeError) for error in errors))

    def test_app_token_requests_only_read_and_issue_creation(self):
        with (
            mock.patch.dict(
                "os.environ", {"LINEAR_CLIENT_ID": "id", "LINEAR_CLIENT_SECRET": "secret"}
            ),
            mock.patch.object(reminders, "post", return_value={"access_token": "fixture"}) as post,
        ):
            reminders.linear_client()

        self.assertEqual(parse_qs(post.call_args.args[1])["scope"], ["read,issues:create"])

    def test_workflow_queues_behind_critical_alerts_with_a_separate_activation_gate(self):
        workflows = Path(__file__).resolve().parents[2] / ".github/workflows"
        workflow = yaml.load(
            (workflows / "maintenance-reminders.yml").read_text(), Loader=yaml.BaseLoader
        )
        critical = yaml.load(
            (workflows / "dependency-security.yml").read_text(), Loader=yaml.BaseLoader
        )
        self.assertEqual(
            workflow["on"]["schedule"], [{"cron": "17 8 1 * *", "timezone": "Europe/Stockholm"}]
        )
        job = workflow["jobs"]["reconcile"]
        self.assertEqual(job["concurrency"], critical["concurrency"])
        self.assertEqual(job["concurrency"]["queue"], "max")
        self.assertEqual(job["concurrency"].get("cancel-in-progress", "false"), "false")
        self.assertIn("github.ref == 'refs/heads/main'", job["if"])
        self.assertIn("vars.MAINTENANCE_REMINDERS_ENABLED == 'true'", job["if"])
        self.assertEqual(workflow["permissions"], {"contents": "read"})
        self.assertEqual(job["environment"], "dependency-security")
        self.assertNotIn("LINEAR_OWNER_PROFILE_URL", job["steps"][-1]["env"])
