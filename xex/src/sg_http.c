/* SmartGlass Reborn — HTTP + WebSocket server (TCP 3600).
 * REST for pairing/state/command, WebSocket for live sync, CORS throughout
 * because the companion may be served from another origin (GitHub Pages).
 * One accept thread; each WebSocket client gets its own detached thread
 * (max 4). Plain HTTP requests are handled inline — they are tiny. */
#include "sg_http.h"
#include "sg_json.h"
#include "sg_state.h"
#include "sg_util.h"
#include "sg_ws.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#ifdef __XSDK__
#include "xsdk/log.h"
#define SG_LOG(...) xsdk_log_write(__VA_ARGS__)
#else
#define SG_LOG(...) do { fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); } while (0)
#endif

enum { MAX_WS_CLIENTS = 4, REQ_CAP = 16384, BODY_CAP = 8192, STATE_CAP = 8192 };

static const char LANDING[] =
    "<!DOCTYPE html><title>SmartGlass Reborn</title>"
    "<body style=\"font-family:system-ui;background:#0b0f0c;color:#eef4ee;padding:2rem\">"
    "<h1>SmartGlass <span style=\"color:#7ac74f\">Reborn</span></h1>"
    "<p>This Xbox 360 is running SmartGlass Reborn. Open the full companion app "
    "from GitHub Pages or your LAN host, and pair with the PIN on the TV.</p>"
    "<p>API status: <a style=\"color:#4dc3ff\" href=\"/api/v1/status\">/api/v1/status</a></p></body>";

static int write_all(int fd, const char *buf, size_t len)
{
    while (len) {
        ssize_t n = send(fd, buf, len, 0);
        if (n <= 0) return 0;
        buf += n; len -= (size_t)n;
    }
    return 1;
}

static void respond(int fd, int status, const char *status_text, const char *content_type, const char *body)
{
    char hdr[512];
    int n = snprintf(hdr, sizeof(hdr),
        "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\n"
        "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\n"
        "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\nConnection: close\r\n\r\n",
        status, status_text, content_type, strlen(body));
    write_all(fd, hdr, (size_t)n);
    write_all(fd, body, strlen(body));
}

static void respond_json(int fd, int status, const char *body)
{
    respond(fd, status, status == 200 ? "OK" : "Error", "application/json", body);
}

static int authorized(const char *headers, const char *path)
{
    char auth[128];
    if (sg_header_value(headers, "Authorization", auth, sizeof(auth))) {
        if (strncmp(auth, "Bearer ", 7) == 0) return sg_state_token_ok(auth + 7);
    }
    char token[64];
    if (sg_query_param(path, "token", token, sizeof(token))) return sg_state_token_ok(token);
    return 0;
}

/* ---------------- WebSocket client thread ---------------- */
typedef struct { int fd; } WsClient;

static void *ws_client_thread(void *arg)
{
    WsClient *client = (WsClient *)arg;
    int fd = client->fd;
    free(client);
    sg_state_client_delta(1);

    struct timeval tv = { 0, 500 * 1000 }; /* 500 ms tick for state push */
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));

    char state[STATE_CAP];
    int len = sg_state_build_json(state, sizeof(state));
    if (len > 0) {
        char hello[STATE_CAP + 64];
        int hn = snprintf(hello, sizeof(hello), "{\"v\":1,\"type\":\"hello\",\"state\":%s}", state);
        sg_ws_send_text(fd, hello, (size_t)hn);
    }
    long last_rev = sg_state_rev();
    long last_event = sg_state_event_seq();

    char msg[REQ_CAP];
    for (;;) {
        long n = sg_ws_recv(fd, msg, sizeof(msg));
        if (n == 0) break; /* close frame */
        if (n < 0) {
            if (errno != EAGAIN && errno != EWOULDBLOCK) {
                /* A timeout tick falls through to the push below; any other
                 * error with no partial frame is also treated as a tick the
                 * first times — a dead socket fails its next send instead. */
            }
        } else {
            char type[32] = "";
            sg_json_string(msg, "type", type, sizeof(type));
            if (strcmp(type, "ping") == 0) {
                sg_ws_send_text(fd, "{\"v\":1,\"type\":\"pong\"}", 21);
            } else if (sg_state_apply_command(msg)) {
                char ack[96];
                int an = snprintf(ack, sizeof(ack), "{\"v\":1,\"type\":\"ack\",\"rev\":%ld,\"for\":\"%s\"}", sg_state_rev(), type);
                if (!sg_ws_send_text(fd, ack, (size_t)an)) break;
            }
        }
        long rev = sg_state_rev();
        if (rev != last_rev) {
            last_rev = rev;
            len = sg_state_build_json(state, sizeof(state));
            if (len > 0) {
                char frame[STATE_CAP + 64];
                int fn = snprintf(frame, sizeof(frame), "{\"v\":1,\"type\":\"state\",\"state\":%s}", state);
                if (!sg_ws_send_text(fd, frame, (size_t)fn)) break;
            }
        }
        long ev = sg_state_event_seq();
        if (ev != last_event) {
            last_event = ev;
            char text[128], esc[192], frame[320];
            sg_state_last_event(text, sizeof(text));
            sg_json_escape(text, esc, sizeof(esc));
            int fn = snprintf(frame, sizeof(frame), "{\"v\":1,\"type\":\"event\",\"text\":\"%s\"}", esc);
            if (!sg_ws_send_text(fd, frame, (size_t)fn)) break;
        }
    }
    close(fd);
    sg_state_client_delta(-1);
    return NULL;
}

static void handle_ws_upgrade(int fd, const char *headers, const char *path)
{
    if (!authorized(headers, path)) { respond_json(fd, 403, "{\"ok\":false,\"error\":\"unauthorized\"}"); close(fd); return; }
    if (sg_state_clients() >= MAX_WS_CLIENTS) { respond_json(fd, 503, "{\"ok\":false,\"error\":\"too_many_clients\"}"); close(fd); return; }
    char key[128];
    if (!sg_header_value(headers, "Sec-WebSocket-Key", key, sizeof(key))) { respond_json(fd, 400, "{\"ok\":false,\"error\":\"no_ws_key\"}"); close(fd); return; }
    char accept[29];
    sg_ws_accept_key(key, accept);
    char resp[256];
    int n = snprintf(resp, sizeof(resp),
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", accept);
    write_all(fd, resp, (size_t)n);

    WsClient *client = (WsClient *)malloc(sizeof(*client));
    if (!client) { close(fd); return; }
    client->fd = fd;
    pthread_t thread;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&attr, 256 * 1024); /* sg_ws_recv has a 64 KB frame buffer */
    if (pthread_create(&thread, &attr, ws_client_thread, client) != 0) {
        free(client); close(fd);
    }
    pthread_attr_destroy(&attr);
}

/* ---------------- HTTP handling ---------------- */
static void handle_conn(int fd)
{
    static char req[REQ_CAP];
    size_t used = 0;
    while (used + 1 < sizeof(req)) {
        ssize_t n = recv(fd, req + used, sizeof(req) - used - 1, 0);
        if (n <= 0) { close(fd); return; }
        used += (size_t)n;
        req[used] = 0;
        if (strstr(req, "\r\n\r\n")) break;
    }
    char method[8] = "", path[512] = "";
    sscanf(req, "%7s %511s", method, path);
    char *headers = strstr(req, "\r\n");
    headers = headers ? headers + 2 : req;
    char *body = strstr(req, "\r\n\r\n");
    body = body ? body + 4 : (char *)"";
    /* Read any remaining body bytes up to Content-Length. */
    char cl[16];
    long content_length = sg_header_value(headers, "Content-Length", cl, sizeof(cl)) ? atol(cl) : 0;
    size_t have_body = strlen(body);
    size_t body_room = (size_t)((req + sizeof(req) - 1) - body);
    while ((long)have_body < content_length && have_body < body_room) {
        ssize_t n = recv(fd, body + have_body, body_room - have_body, 0);
        if (n <= 0) break;
        have_body += (size_t)n;
        body[have_body] = 0;
    }

    if (strcmp(method, "OPTIONS") == 0) { respond(fd, 204, "No Content", "text/plain", ""); close(fd); return; }

    char upgrade[32] = "";
    sg_header_value(headers, "Upgrade", upgrade, sizeof(upgrade));
    if (strcmp(path, "/ws") == 0 || strncmp(path, "/ws?", 4) == 0) {
        if (strstr(upgrade, "websocket")) { handle_ws_upgrade(fd, headers, path); return; }
    }

    if (strcmp(method, "GET") == 0 && strcmp(path, "/") == 0) {
        respond(fd, 200, "OK", "text/html", LANDING);
    } else if (strcmp(method, "GET") == 0 && strcmp(path, "/api/v1/status") == 0) {
        char buf[256];
        snprintf(buf, sizeof(buf), "{\"ok\":true,\"name\":\"SmartGlass Reborn\",\"protocol\":1,\"clients\":%d,\"pairing\":\"pin\"}", sg_state_clients());
        respond_json(fd, 200, buf);
    } else if (strcmp(method, "POST") == 0 && strcmp(path, "/api/v1/pair") == 0) {
        char pin[16] = "";
        sg_json_string(body, "pin", pin, sizeof(pin));
        char token[33];
        if (sg_state_pair(pin, token)) {
            /* Token only — the client connects its WebSocket (or polls
             * /api/v1/state) for the full state right after pairing. */
            char buf[128];
            snprintf(buf, sizeof(buf), "{\"ok\":true,\"token\":\"%s\"}", token);
            respond_json(fd, 200, buf);
            SG_LOG("sgr: companion paired");
        } else {
            respond_json(fd, 403, "{\"ok\":false,\"error\":\"bad_pin\"}");
        }
    } else if (strcmp(method, "GET") == 0 && strcmp(path, "/api/v1/state") == 0) {
        if (!authorized(headers, path)) respond_json(fd, 403, "{\"ok\":false,\"error\":\"unauthorized\"}");
        else {
            static char state[STATE_CAP];
            int slen = sg_state_build_json(state, sizeof(state));
            if (slen > 0) respond_json(fd, 200, state);
            else respond_json(fd, 500, "{\"ok\":false,\"error\":\"state_too_large\"}");
        }
    } else if (strcmp(method, "POST") == 0 && strcmp(path, "/api/v1/command") == 0) {
        if (!authorized(headers, path)) respond_json(fd, 403, "{\"ok\":false,\"error\":\"unauthorized\"}");
        else if (sg_state_apply_command(body)) {
            char buf[96];
            snprintf(buf, sizeof(buf), "{\"ok\":true,\"rev\":%ld}", sg_state_rev());
            respond_json(fd, 200, buf);
        } else respond_json(fd, 400, "{\"ok\":false,\"error\":\"unknown_command\"}");
    } else {
        respond_json(fd, 404, "{\"ok\":false,\"error\":\"not_found\"}");
    }
    close(fd);
}

void sg_http_run(int port)
{
    int listener = socket(AF_INET, SOCK_STREAM, 0);
    if (listener < 0) { SG_LOG("sgr: socket failed: %d", errno); return; }
    int one = 1;
    setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons((uint16_t)port);
    addr.sin_addr.s_addr = INADDR_ANY;
    if (bind(listener, (struct sockaddr *)&addr, sizeof(addr)) != 0) { SG_LOG("sgr: bind %d failed: %d", port, errno); close(listener); return; }
    if (listen(listener, 8) != 0) { SG_LOG("sgr: listen failed: %d", errno); close(listener); return; }
    SG_LOG("sgr: listening on port %d", port);
    for (;;) {
        int fd = accept(listener, NULL, NULL);
        if (fd < 0) continue;
        handle_conn(fd); /* WS connections hand their fd to a thread inside */
    }
}
