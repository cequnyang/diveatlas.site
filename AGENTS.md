# Agent notes for DiveAtlas

## Local web server: port 8765 only

- Port **8765** is the only port used to serve this website locally:
  `node tools/serve_test_site.js --port=8765`, run from this checkout (`D:/Project/diveatlas.site`).
- The latest local version must always be reachable at http://localhost:8765/. After merging or
  pulling changes, update this checkout so 8765 serves the newest code. If the server is not
  running, start it again on 8765.
- Do not start this site on any other port, and do not keep other local web servers for it.
  Stop any you find, apart from 8765.
- What 8765 serves can be switched. To check or test a branch or worktree, stop the 8765 server
  and start that checkout's `tools/serve_test_site.js --port=8765`. When done, point 8765 back at
  the newest local version.
- To run Playwright against the local server, use `PLAYWRIGHT_PORT=8765`. With
  `reuseExistingServer`, Playwright then uses the 8765 server instead of starting its own on the
  default 8766.
