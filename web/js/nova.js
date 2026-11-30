/*
 * nova.js — SmartGlass Reborn v2
 *
 * A faithful JavaScript port of NovaClient from xbox360-nova (MIT License,
 * © Hudson Brendon, https://pypi.org/project/xbox360-nova/), the Python client
 * for the Aurora NOVA REST API on Xbox 360. Endpoint paths, the multipart
 * form authentication flow, the Bearer JWT handling and the single re-auth
 * on HTTP 401 are copied from that implementation.
 *
 * API shape and JSON schemas follow the Aurora developer documentation by
 * jrobiche (Unlicense) — "NOVA 0.7b.2 r1622 Documentation",
 * https://github.com/jrobiche/xbox360-aurora-developer-documentation
 *
 * One deliberate deviation from the Python client: it surfaces non-401 HTTP
 * errors as its connection error type; here they are a distinct NovaHttpError
 * (with .status) so the UI can tell "console answered with an error" apart
 * from "console could not be reached at all".
 *
 * The JWT is kept in memory and in sessionStorage only (never localStorage),
 * mirroring the Python client's in-memory token.
 */
(function (global) {
  "use strict";

  class NovaError extends Error {
    constructor(message) {
      super(message);
      this.name = "NovaError";
    }
  }

  class NovaAuthError extends NovaError {
    constructor(message) {
      super(message);
      this.name = "NovaAuthError";
    }
  }

  class NovaConnectionError extends NovaError {
    constructor(message) {
      super(message);
      this.name = "NovaConnectionError";
    }
  }

  class NovaHttpError extends NovaError {
    constructor(status, message) {
      super(message || ("HTTP " + status));
      this.name = "NovaHttpError";
      this.status = status;
    }
  }

  var TOKEN_KEY = "smartglass-reborn.nova.token";

  function sessionStore() {
    try {
      return global.sessionStorage || null;
    } catch (e) {
      return null;
    }
  }

  class NovaClient {
    /**
     * @param {string} host      Console host/IP, e.g. "192.168.1.50"
     * @param {number} port      NOVA port (documented default 9999)
     * @param {string} username  NOVA WebUI username (default "xboxhttp")
     * @param {string} password  NOVA WebUI password (default "xboxhttp")
     * @param {object} [options] { fetchImpl } — injectable fetch for tests.
     */
    constructor(host, port, username, password, options) {
      options = options || {};
      this._base = "http://" + host + ":" + port;
      this.host = host;
      this.port = port;
      this._username = username;
      this._password = password;
      this._fetch = options.fetchImpl || global.fetch.bind(global);
      this._token = null;
      var store = sessionStore();
      if (store) {
        try {
          this._token = store.getItem(TOKEN_KEY) || null;
        } catch (e) {
          this._token = null;
        }
      }
    }

    get token() {
      return this._token;
    }

    _setToken(token) {
      this._token = token;
      var store = sessionStore();
      if (store) {
        try {
          if (token) store.setItem(TOKEN_KEY, token);
          else store.removeItem(TOKEN_KEY);
        } catch (e) {
          /* storage unavailable — token stays in memory */
        }
      }
    }

    /** Request a fresh JWT and store it. Returns the token. */
    async authenticate() {
      var form = new FormData();
      form.append("username", this._username);
      form.append("password", this._password);
      var resp;
      try {
        resp = await this._fetch(this._base + "/authenticate", {
          method: "POST",
          body: form,
        });
      } catch (err) {
        throw new NovaConnectionError("Could not reach NOVA: " + err.message);
      }
      if (resp.status === 401) {
        throw new NovaAuthError("Invalid NOVA credentials");
      }
      if (!resp.ok) {
        throw new NovaHttpError(resp.status);
      }
      var payload;
      try {
        payload = await resp.json();
      } catch (err) {
        throw new NovaHttpError(resp.status, "Authentication response was not JSON");
      }
      var token = payload && payload.token;
      if (!token) {
        throw new NovaAuthError("No token in authentication response");
      }
      this._setToken(token);
      return token;
    }

    /**
     * Authenticated request, re-authenticating once on a 401.
     * Returns parsed JSON for JSON responses, otherwise null
     * (204 No Content and non-JSON 2xx responses return null).
     */
    async _request(method, path, form) {
      if (this._token === null) {
        await this.authenticate();
      }
      var url = this._base + path;
      for (var attempt = 0; attempt < 2; attempt++) {
        var resp;
        try {
          resp = await this._fetch(url, {
            method: method,
            headers: { Authorization: "Bearer " + this._token },
            body: form || undefined,
          });
        } catch (err) {
          throw new NovaConnectionError("Could not reach NOVA: " + err.message);
        }
        if (resp.status === 401) {
          if (attempt === 0) {
            await this.authenticate();
            continue;
          }
          throw new NovaAuthError("Authentication failed after retry");
        }
        if (!resp.ok) {
          throw new NovaHttpError(resp.status);
        }
        if (resp.status === 204) {
          return null;
        }
        var contentType = resp.headers.get("content-type") || "";
        if (contentType.indexOf("application/json") !== -1) {
          var text = await resp.text();
          if (!text) return null;
          return JSON.parse(text);
        }
        return null;
      }
      return null;
    }

    /** Authenticated binary GET (image endpoints). 404 returns null. */
    async _requestBytes(path, params) {
      if (this._token === null) {
        await this.authenticate();
      }
      var url = this._base + path + "?" + new URLSearchParams(params).toString();
      for (var attempt = 0; attempt < 2; attempt++) {
        var resp;
        try {
          resp = await this._fetch(url, {
            method: "GET",
            headers: { Authorization: "Bearer " + this._token },
          });
        } catch (err) {
          throw new NovaConnectionError("Could not reach NOVA: " + err.message);
        }
        if (resp.status === 401) {
          if (attempt === 0) {
            await this.authenticate();
            continue;
          }
          throw new NovaAuthError("Authentication failed after retry");
        }
        if (resp.status === 404) {
          return null;
        }
        if (!resp.ok) {
          throw new NovaHttpError(resp.status);
        }
        return await resp.arrayBuffer();
      }
      return null;
    }

    /** Get information about the running title. GET /title */
    async getTitle() {
      return this._request("GET", "/title");
    }

    /** Get console component temperatures. GET /temperature */
    async getTemperature() {
      return this._request("GET", "/temperature");
    }

    /** Get free/used/total RAM in bytes. GET /memory */
    async getMemory() {
      return this._request("GET", "/memory");
    }

    /** Get general console information. GET /system */
    async getSystem() {
      return this._request("GET", "/system");
    }

    /** Get System Management Controller info. GET /smc */
    async getSmc() {
      return this._request("GET", "/smc");
    }

    /** Get the list of signed-in profiles. GET /profile */
    async getProfile() {
      return this._request("GET", "/profile");
    }

    /** Get LiNK network bandwidth usage. GET /systemlink/bandwidth */
    async getSystemlinkBandwidth() {
      return this._request("GET", "/systemlink/bandwidth");
    }

    /** Suspend (pause) or resume the running title's main thread. POST /thread/state */
    async setThreadState(suspend) {
      var form = new FormData();
      form.append("suspend", suspend ? "1" : "0");
      await this._request("POST", "/thread/state", form);
    }

    /**
     * Launch an executable on the console. POST /title/launch
     * exec: filename, e.g. "default.xex".
     * path: device path, e.g. "\\Device\\Harddisk0\\Partition1\\Games\\MyGame".
     * type: -1 none, 0 xex, 1 xbe, 2 xex container, 3 xbe container, 4 XNA.
     */
    async launchTitle(exec, path, type) {
      var form = new FormData();
      form.append("exec", exec);
      form.append("path", path);
      form.append("type", String(type));
      await this._request("POST", "/title/launch", form);
    }

    /** Get the running title's achievement definitions (null if none). GET /achievement */
    async getAchievement() {
      return this._request("GET", "/achievement");
    }

    /** Get per-player unlock status (null if none). GET /achievement/player */
    async getAchievementPlayer() {
      return this._request("GET", "/achievement/player");
    }

    /** Download a profile's gamerpic (BMP bytes) by its ProfileEntry index. GET /image/profile */
    async getProfileImage(index) {
      return this._requestBytes("/image/profile", { uuid: String(index) });
    }

    /** Trigger a screen capture of the running title; returns its metadata. GET /screencapture/meta */
    async takeScreencapture() {
      return this._request("GET", "/screencapture/meta");
    }

    /** List stored screen captures for the running title (null if none). GET /screencapture/meta/list */
    async listScreencaptures() {
      return this._request("GET", "/screencapture/meta/list");
    }

    /** Download a stored screen capture (BMP bytes) by filename. GET /image/screencapture */
    async getScreencaptureImage(filename) {
      return this._requestBytes("/image/screencapture", { uuid: filename });
    }

    /** Delete a stored screen capture by filename. DELETE /screencapture */
    async deleteScreencapture(filename) {
      if (this._token === null) {
        await this.authenticate();
      }
      var url =
        this._base + "/screencapture?" +
        new URLSearchParams({ uuid: filename }).toString();
      for (var attempt = 0; attempt < 2; attempt++) {
        var resp;
        try {
          resp = await this._fetch(url, {
            method: "DELETE",
            headers: { Authorization: "Bearer " + this._token },
          });
        } catch (err) {
          throw new NovaConnectionError("Could not reach NOVA: " + err.message);
        }
        if (resp.status === 401) {
          if (attempt === 0) {
            await this.authenticate();
            continue;
          }
          throw new NovaAuthError("Authentication failed after retry");
        }
        if (!resp.ok) {
          throw new NovaHttpError(resp.status);
        }
        return;
      }
    }

    /** Get session activity counters. GET /update/notification */
    async getUpdateNotification() {
      return this._request("GET", "/update/notification");
    }

    /** Get NOVA plugin info (version, features, paths). GET /plugin */
    async getPlugin() {
      return this._request("GET", "/plugin");
    }

    /** Get DashLaunch settings and version (including kernel). GET /dashlaunch */
    async getDashlaunch() {
      return this._request("GET", "/dashlaunch");
    }
  }

  var api = {
    NovaClient: NovaClient,
    NovaError: NovaError,
    NovaAuthError: NovaAuthError,
    NovaConnectionError: NovaConnectionError,
    NovaHttpError: NovaHttpError,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.Nova = api;
})(typeof window !== "undefined" ? window : globalThis);
