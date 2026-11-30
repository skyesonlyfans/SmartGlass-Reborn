# SmartGlass Reborn v2 — top-level tasks
.PHONY: test mock serve package

test: ## NOVA client tests against the documented-API test double
	node tests/nova.test.js

mock: ## run the NOVA test double on :9999 (NOT a console)
	python3 tools/mock_nova.py

serve: ## serve the static web app locally
	python3 -m http.server 8080 --directory web

package: ## build the release zip in dist/
	sh tools/package_v2.sh
