# @project/log

The shared logger, a thin wrapper around pino. Every app and package imports
`log` from here, so there's one log format and one place to set the level.

`log` is a pino logger: call `log.info(...)`, `log.warn(...)`, `log.error(...)`
or `log.debug(...)`. Pass the structured fields first and the message second:

```ts
log.info({ itemId, userId }, "item created");
```

It writes JSON to stdout everywhere and adds the active OpenTelemetry trace id
when there is one. Set the level with:

```env
LOG_LEVEL=debug       # default: debug in dev, info in production
```

It depends only on `pino` and the OpenTelemetry API, so any package can use
it without pulling in anything else. A new package that needs logging adds
`@project/log` as a workspace dependency.
