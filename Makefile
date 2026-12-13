.DEFAULT_GOAL := help
BACKEND_PYTHON ?= .venv/bin/python
PYTHON := $(if $(filter /%,$(BACKEND_PYTHON)),$(BACKEND_PYTHON),$(abspath backend/$(BACKEND_PYTHON)))
CONFIG := $(abspath scripts/config.py)
NATIVE_INPUTS := -u TEST_POSTGRES_URL -u REQUIRE_NATIVE_POSTGRES_TESTS
BACKEND_TEST := env $(NATIVE_INPUTS) python3 "$(CONFIG)" run test backend --
FRONTEND_TEST := python3 "$(CONFIG)" run test frontend-build --
COMPOSE := ./scripts/compose.sh
export DECISIONS BASE CANDIDATE VISUAL_OUTPUT SERVICE MODEL AUTHORIZED_COUNT CONFIRM_PAID
BASE_ARG := $(if $(BASE),--base "$$BASE")

##@ Local development
help: ## Show commands, prerequisites and effects.
	@awk '/^##@ / {print "\n" substr($$0,5)} /^[a-z][a-z-]*:.* ## / {split($$0,a,":"); sub(/^.* ## /,""); printf "  %-24s %s\n",a[1],$$0}' $(MAKEFILE_LIST)

setup: setup-prerequisites ## Check prerequisites and prepare this checkout's local stores.
	@python3 scripts/local_storage.py setup

setup-new: setup-prerequisites ## Create separate empty stores or resume this checkout's fresh binding.
	@python3 scripts/local_storage.py setup --new

setup-prerequisites:
	@python3 scripts/check_runtimes.py --docker

host-tools: ## Install locked host tools and generate Next.js types for the editor.
	@python3 scripts/check_runtimes.py
	npm ci
	@test -x backend/.venv/bin/python || python3 -m venv backend/.venv
	@backend/.venv/bin/python scripts/check_runtimes.py
	cd backend && .venv/bin/python -I -m pip install -c constraints.txt -e '.[dev]'
	$(FRONTEND_TEST) npm --workspace frontend run typegen

build: ## Build the local service images without starting services.
	$(COMPOSE) build

up: ## Start the local stack in the background, building missing images.
	$(COMPOSE) up --detach --wait

rebuild: ## Build images and recreate the local containers in the background.
	$(COMPOSE) up --build --force-recreate --detach --wait

dev: ## Build and start in the foreground with mounted code reload (npm run dev).
	$(COMPOSE) up --build

restart: ## Restart existing local containers without a build.
	$(COMPOSE) restart

down: ## Stop and remove local containers while preserving persistent data.
	$(COMPOSE) down

logs: ## Show recent sanitized local service events. SERVICE optionally selects one service.
	@if [ -n "$$SERVICE" ]; then python3 scripts/local_logs.py "$$SERVICE"; else python3 scripts/local_logs.py; fi

status: ## Show the local target, service state, health and published ports.
	@echo 'Target: local'
	@$(COMPOSE) ps --all --format 'table {{.Service}}\t{{.State}}\t{{.Health}}\t{{.ExitCode}}\t{{.Ports}}'

##@ Quality checks
format: ## Apply Prettier formatting and Ruff formatting and fixes.
	npm --workspace frontend run format:fix
	"$(PYTHON)" -I tools/check_readability.py --ruff fix
	"$(PYTHON)" -I tools/check_readability.py --ruff format

format-fix: format

format-check: ## Check formatting without modifying source.
	npm --workspace frontend run format:check
	"$(PYTHON)" -I tools/check_readability.py --ruff format-check

lint: ## Check frontend, stylesheet and Python source against the repository rules.
	"$(PYTHON)" -I tools/check_readability.py
	"$(PYTHON)" -I tools/check_policy.py
	node tools/check_web_policy.mjs
	$(FRONTEND_TEST) python3 scripts/frontend_check.py lint
	"$(PYTHON)" -I tools/check_readability.py --ruff lint

typecheck: ## Generate Next route types, run TypeScript, and check strict mypy.
	$(FRONTEND_TEST) python3 scripts/frontend_check.py typecheck
	cd backend && "$(PYTHON)" -I -m mypy

test: ## Run isolated Jest, pytest and repository Node/Python tests. Native coverage is separate.
	$(FRONTEND_TEST) npm --workspace frontend run test:ci
	cd backend && $(BACKEND_TEST) "$(PYTHON)" -I -m pytest -c pyproject.toml --no-cov
	"$(PYTHON)" -I -m unittest discover -s tools/tests -t .
	node --test tools/tests/*.test.mjs

test-postgres: ## Require a disposable loopback PostgreSQL cluster on local Docker for the native suite.
	$(BACKEND_TEST) "$(PYTHON)" scripts/test_postgres.py

coverage: ## Record backend and frontend coverage under coverage/<current commit>.
	@set -eu; git diff --quiet HEAD && test -z "$$(git ls-files --others --exclude-standard)" || { echo "Coverage evidence requires a clean checkout at the measured commit." >&2; exit 1; }; \
	sha=$$(git rev-parse --verify HEAD); out="$(CURDIR)/coverage/$$sha"; mkdir -p "$$out"; \
	(cd backend && $(BACKEND_TEST) "$(PYTHON)" -I -m pytest -c pyproject.toml --cov-report="json:$$out/backend.json"); \
	$(FRONTEND_TEST) npm --workspace frontend run test:ci -- --coverage --coverageReporters=json-summary --coverageDirectory="$$out/frontend"

check-backup-artifacts: ## Scan tracked paths for private backup artifacts.
	"$(PYTHON)" scripts/check-backup-artifacts.py $(BASE_ARG)

check-secrets: ## Scan working and staged changes with Gitleaks. Set BASE for committed changes.
	"$(PYTHON)" scripts/check-secrets.py $(BASE_ARG)

check-secrets-history: ## Scan all reachable Git history before public release.
	"$(PYTHON)" scripts/check-secrets.py --full-history

check-visual: ## Compare production screenshots on one runner. BASE defaults to origin/dev.
	@set -eu; base=$$(git rev-parse --verify --end-of-options "$${BASE:-origin/dev}^{commit}"); \
	candidate=$$(git rev-parse --verify --end-of-options "$${CANDIDATE:-HEAD}^{commit}"); \
	out=$${VISUAL_OUTPUT:-$$(mktemp -d "$${TMPDIR:-/tmp}/kv-visual-evidence.XXXXXXXX")/comparison}; \
	"$(PYTHON)" tools/tests/visual/compare.py --base "$$base" --candidate "$$candidate" --output "$$out"

check: format-check lint typecheck test check-api check-backup-artifacts check-secrets ## Run everyday nonmutating checks with synthetic settings.

check-all: check test-postgres check-visual ## Add native integration, visual comparison, image builds, browser navigation and extension packaging.
	$(FRONTEND_TEST) python3 scripts/frontend_check.py browser
	python3 scripts/check_builds.py

analyze: ## Report advisory complexity, coverage and duplication evidence.
	python3 scripts/analyze.py

analyze-changes: ## Compare changes to an explicit reviewed merge base (BASE=<ref>).
	@test -n "$$BASE" || { echo 'Set BASE to the reviewed merge base.' >&2; exit 2; }
	@python3 scripts/analyze.py --base "$$BASE"
	@"$(PYTHON)" -I tools/structure.py --base "$$BASE" --head "$${CANDIDATE:-HEAD}"

review-preflight: ## Check the independent review record against the proposed base and head.
	@test -n "$$BASE" && test -n "$$CANDIDATE" && test -n "$$DECISIONS"
	@"$(PYTHON)" -I tools/structure.py --base "$$BASE" --head "$$CANDIDATE" --decisions "$$DECISIONS"

##@ Contracts and operations
generate-api: ## Regenerate the tracked feTS schema from FastAPI.
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py

check-api: ## Check the tracked API schema without changing it.
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py --check

generate-api-docker: ## Regenerate the schema using the bound, running backend.
	@set -eu; temp=$$(mktemp frontend/src/generated/openapi.ts.XXXXXX); \
	trap 'rm -f "$$temp"' EXIT; \
	$(COMPOSE) exec -T backend python scripts/export_openapi.py --stdout > "$$temp"; \
	chmod 644 "$$temp"; mv "$$temp" frontend/src/generated/openapi.ts

operations-help: ## List backup, restore, sync and media operations and their individual help.
	@./scripts/operations.sh --help

translations-retranslate: ## Show paid submission options. To submit, set MODEL, AUTHORIZED_COUNT and CONFIRM_PAID=yes.
	@if [ -z "$$MODEL$$AUTHORIZED_COUNT$$CONFIRM_PAID" ]; then ./scripts/translations-retranslate.sh --help; \
	elif [ "$$CONFIRM_PAID" = yes ] && [ -n "$$MODEL" ] && [ -n "$$AUTHORIZED_COUNT" ]; then \
	  ./scripts/translations-retranslate.sh --model "$$MODEL" --authorized-count "$$AUTHORIZED_COUNT" --confirm-paid; \
	else echo 'Set MODEL, AUTHORIZED_COUNT and explicit CONFIRM_PAID=yes.' >&2; exit 2; fi

.PHONY: review-preflight help setup setup-new setup-prerequisites host-tools build up rebuild dev restart down logs status format format-fix format-check lint typecheck test test-postgres coverage check-backup-artifacts check-secrets check-secrets-history check-visual check check-all analyze analyze-changes generate-api check-api generate-api-docker operations-help translations-retranslate
