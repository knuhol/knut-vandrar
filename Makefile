.DEFAULT_GOAL := help
BACKEND_PYTHON ?= .venv/bin/python
PYTHON := $(if $(filter /%,$(BACKEND_PYTHON)),$(BACKEND_PYTHON),$(abspath backend/$(BACKEND_PYTHON)))
CONFIG := $(abspath scripts/config.py)
BACKEND_TEST := python3 "$(CONFIG)" run test backend --
FRONTEND_TEST := python3 "$(CONFIG)" run test frontend-build --
COMPOSE := ./scripts/compose.sh
export BASE CANDIDATE VISUAL_OUTPUT SERVICE MODEL AUTHORIZED_COUNT CONFIRM_PAID
export ACTION ISSUE PR DOCS RESUME CODEX_MODEL CODEX_EFFORT
export CODEX_ISSUE := $(filter KV-%,$(MAKECMDGOALS))
BASE_ARG := $(if $(BASE),--base "$$BASE")

##@ Local development
help: ## Show commands, prerequisites and effects.
	@awk '/^##@ / {print "\n" substr($$0,5)} /^[a-z][a-z-]*:.* ## / {split($$0,a,":"); sub(/^.* ## /,""); printf "  %-24s %s\n",a[1],$$0}' $(MAKEFILE_LIST)

setup: ## Create missing local configuration and directories, then validate Compose.
	$(COMPOSE) setup

host-tools: ## Install locked host tools and generate Next.js types for the editor.
	npm ci
	@test -x backend/.venv/bin/python || python3 -m venv backend/.venv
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

##@ Branch previews
codex: ## Launch Codex with a ready Linear issue. Usage: make codex KV-XX
	@set -eu; set -- python3 scripts/preview.py codex "$$CODEX_ISSUE"; \
	if [ "$$DOCS" = 1 ]; then set -- "$$@" --docs; fi; \
	if [ -n "$$RESUME" ]; then \
	  test "$$RESUME" = 1 || { echo 'Set RESUME=1 to continue in the same worktree.' >&2; exit 2; }; \
	  set -- "$$@" --resume; \
	fi; \
	if [ -n "$$CODEX_MODEL" ]; then set -- "$$@" --model "$$CODEX_MODEL"; fi; \
	if [ -n "$$CODEX_EFFORT" ]; then set -- "$$@" --effort "$$CODEX_EFFORT"; fi; \
	exec "$$@"

ifneq ($(filter codex,$(MAKECMDGOALS)),)
KV-%:
	@:
endif

preview: ## List previews or set ACTION=start, stop, remove or refresh. Use ISSUE=KV-XX.
	@python3 scripts/preview.py "$${ACTION:-list}" "$$ISSUE" --pr "$$PR"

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
	$(FRONTEND_TEST) npm --workspace frontend run lint
	"$(PYTHON)" -I tools/check_readability.py --ruff lint

typecheck: ## Generate Next route types, run TypeScript, and check strict mypy.
	$(FRONTEND_TEST) npm --workspace frontend run typecheck
	cd backend && "$(PYTHON)" -I -m mypy

test: test-frontend test-backend test-tools ## Run isolated host tests.

test-frontend: ## Run Jest with synthetic frontend settings.
	$(FRONTEND_TEST) npm --workspace frontend run test:ci

test-backend: ## Run pytest with disposable host fixtures.
	cd backend && $(BACKEND_TEST) "$(PYTHON)" -I -m pytest -c pyproject.toml --no-cov

test-tools: ## Run the repository and extension checks.
	"$(PYTHON)" -I -m unittest discover -s tools/tests -t .
	node --test tools/tests/*.test.mjs

test-postgres: ## Run the backend suite against disposable PostgreSQL. Optionally select PYTEST_ARGS.
	$(BACKEND_TEST) "$(PYTHON)" scripts/test_postgres.py $(PYTEST_ARGS)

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
	"$(PYTHON)" tools/tests/visual/compare.py --base "$$base" --candidate "$$candidate" --output "$$out" $(if $(VISUAL_REVIEW),--report-only)

test-browser: ## Exercise the production browser at the selected commit. CANDIDATE defaults to HEAD.
	@set -eu; candidate=$$(git rev-parse --verify --end-of-options "$${CANDIDATE:-HEAD}^{commit}"); \
	out=$${VISUAL_OUTPUT:-$$(mktemp -d "$${TMPDIR:-/tmp}/kv-browser.XXXXXXXX")/screenshots}; \
	"$(PYTHON)" tools/tests/visual/compare.py --candidate "$$candidate" --output "$$out"

check check-all: format-check lint typecheck test-frontend test-tools check-api check-backup-artifacts check-secrets

check: test-backend ## Run everyday checks with synthetic settings.

check-all: test-postgres check-visual ## Use PostgreSQL and add the production browser, visual comparison and image builds.
	python3 scripts/check_builds.py

analyze: ## Report advisory complexity, coverage and duplication evidence.
	python3 scripts/analyze.py

analyze-changes: ## Compare changes to an explicit reviewed merge base (BASE=<ref>).
	@test -n "$$BASE" || { echo 'Set BASE to the reviewed merge base.' >&2; exit 2; }
	@python3 scripts/analyze.py --base "$$BASE"
	@"$(PYTHON)" -I tools/structure.py --base "$$BASE" --head "$${CANDIDATE:-HEAD}"

##@ Contracts and operations
generate-api: ## Regenerate the tracked feTS schema from FastAPI.
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py

check-api: ## Check the tracked API schema without changing it.
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py --check

generate-api-docker: ## Regenerate the schema using the running local backend.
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

.PHONY: help setup host-tools build up rebuild dev restart down logs status format format-fix format-check lint typecheck test test-frontend test-backend test-tools test-postgres test-browser coverage check-backup-artifacts check-secrets check-secrets-history check-visual check check-all analyze analyze-changes generate-api check-api generate-api-docker operations-help translations-retranslate
.PHONY: codex preview
