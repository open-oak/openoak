import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { Agent, setGlobalDispatcher } from "undici";

// The pinned CLI has no bearer-token option. Its probes use both undici
// (including fetch) and node:http. Add auth only for the loopback fixture.
const fixtureOrigin = "http://127.0.0.1:3962";
const token = "Bearer openoak-conformance";

function withFixtureToken(headers = {}) {
  const names = Array.isArray(headers) ? headers.filter((_, index) => index % 2 === 0) : Object.keys(headers);
  if (names.some((name) => name.toLowerCase() === "authorization")) return headers;
  return Array.isArray(headers) ? [...headers, "Authorization", token] : { ...headers, Authorization: token };
}

class FixtureAgent extends Agent {
  dispatch(options, handler) {
    if (String(options.origin) === fixtureOrigin) {
      options = { ...options, headers: withFixtureToken(options.headers) };
    }
    return super.dispatch(options, handler);
  }
}

setGlobalDispatcher(new FixtureAgent());

const request = http.request;
http.request = function (options, ...args) {
  if (options?.hostname === "127.0.0.1" && Number(options.port) === 3962) {
    options = { ...options, headers: withFixtureToken(options.headers) };
  }
  return request.call(this, options, ...args);
};
syncBuiltinESMExports();
