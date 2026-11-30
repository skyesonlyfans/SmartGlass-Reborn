# SmartGlass Reborn — top-level tasks
.PHONY: test sim serve package

test: ## host C tests + JS protocol tests + simulator smoke test
	sh xex/run_host_tests.sh
	node --test tests/web/*.test.js
	python3 tests/smoke_simulator.py

sim: ## run the mock console + web app on :3600
	python3 tools/simulator.py

serve: ## serve only the static web app (demo mode works offline)
	python3 -m http.server 8080 --directory web

package: ## build the release zip in dist/
	sh tools/package.sh
