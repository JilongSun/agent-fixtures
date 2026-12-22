.PHONY: build build-deepagents start stop

build:
	pnpm build:v1:inspector
	pnpm build:v2:inspector
	pnpm build:console
	$(MAKE) build-deepagents

build-deepagents:
	pnpm build:deepagents

start:
	pnpm console

stop:
	pnpm console:stop
