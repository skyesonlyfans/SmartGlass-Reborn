/* Host tests for the protocol-critical C: SHA-1 (FIPS vectors), Base64,
 * the RFC 6455 accept-key example, the JSON reader, pairing/token flow,
 * command application, and the screen-colour contract with protocol.js. */
#include <stdio.h>
#include <string.h>

#include "sg_json.h"
#include "sg_sha1.h"
#include "sg_state.h"
#include "sg_util.h"

static int failures = 0;
#define CHECK(cond) do { if (!(cond)) { printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); failures++; } } while (0)

static void hex20(const uint8_t *in, char *out)
{
    static const char *h = "0123456789abcdef";
    for (int i = 0; i < 20; i++) { out[i * 2] = h[in[i] >> 4]; out[i * 2 + 1] = h[in[i] & 15]; }
    out[40] = 0;
}

int main(void)
{
    /* SHA-1 FIPS 180-1 vectors */
    uint8_t digest[20]; char hex[41];
    sg_sha1("abc", 3, digest); hex20(digest, hex);
    CHECK(strcmp(hex, "a9993e364706816aba3e25717850c26c9cd0d89d") == 0);
    const char *million = "a";
    SgSha1 ctx; sg_sha1_init(&ctx);
    for (int i = 0; i < 1000000; i++) sg_sha1_update(&ctx, million, 1);
    sg_sha1_final(&ctx, digest); hex20(digest, hex);
    CHECK(strcmp(hex, "34aa973cd4c4daa4f61eeb2bdbad27316534016f") == 0);

    /* Base64 */
    char b64[64];
    sg_base64_encode("foobar", 6, b64); CHECK(strcmp(b64, "Zm9vYmFy") == 0);
    sg_base64_encode("f", 1, b64); CHECK(strcmp(b64, "Zg==") == 0);

    /* RFC 6455 §1.3 worked example */
    char accept[29];
    sg_ws_accept_key("dGhlIHNhbXBsZSBub25jZQ==", accept);
    CHECK(strcmp(accept, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=") == 0);

    /* JSON reader */
    const char *cmd = "{\"v\":1,\"type\":\"input.axis\",\"axis\":\"LX\",\"value\":-12345,\"pressed\":true,\"name\":\"Pay \\\"n\\\" Spray\"}";
    char sbuf[64]; long lval = 0; int bval = 0;
    CHECK(sg_json_string(cmd, "axis", sbuf, sizeof(sbuf)) && strcmp(sbuf, "LX") == 0);
    CHECK(sg_json_long(cmd, "value", &lval) && lval == -12345);
    CHECK(sg_json_bool(cmd, "pressed", &bval) && bval == 1);
    CHECK(sg_json_string(cmd, "name", sbuf, sizeof(sbuf)) && strcmp(sbuf, "Pay \"n\" Spray") == 0);
    CHECK(!sg_json_string(cmd, "missing", sbuf, sizeof(sbuf)));

    /* Query + header helpers */
    char qbuf[64];
    CHECK(sg_query_param("/ws?token=abc%20123&x=1", "token", qbuf, sizeof(qbuf)) && strcmp(qbuf, "abc 123") == 0);
    const char *hdrs = "Host: x\r\nAuthorization: Bearer tok123\r\nSec-WebSocket-Key: dGhl\r\n";
    CHECK(sg_header_value(hdrs, "authorization", qbuf, sizeof(qbuf)) && strcmp(qbuf, "Bearer tok123") == 0);
    CHECK(sg_header_value(hdrs, "Sec-WebSocket-Key", qbuf, sizeof(qbuf)) && strcmp(qbuf, "dGhl") == 0);

    /* State: pairing, commands, colour contract */
    sg_state_init("192.168.1.42", 42);
    const char *pin = sg_state_pin();
    CHECK(strlen(pin) == 6);
    char token[33];
    CHECK(!sg_state_pair("999999", token) || strcmp(pin, "999999") == 0);
    CHECK(sg_state_pair(pin, token));
    CHECK(strlen(token) == 32);
    CHECK(sg_state_token_ok(token));
    CHECK(!sg_state_token_ok("deadbeef"));

    /* Idle pad: LX=-32768 → red 0; RY=-32768 → green 0; RT=0 → blue 0... but
     * protocol.js colorForPad(emptyPad) = #000000? (0+32768)>>8 = 128 for a
     * centred stick; an all-zero pad struct means lx=0 → (32768)>>8 = 128. */
    char color[8];
    sg_state_screen_color(color);
    CHECK(strcmp(color, "#808000") == 0); /* lx=0 → r=128, ry=0 → g=128, rt=0 → b=0 */

    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"input.axis\",\"axis\":\"RT\",\"value\":255}"));
    sg_state_screen_color(color);
    CHECK(strcmp(color, "#8080ff") == 0);
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"input.axis\",\"axis\":\"LT\",\"value\":255}"));
    sg_state_screen_color(color);
    CHECK(strcmp(color, "#000000") == 0); /* LT fully dims */
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"input.axis\",\"axis\":\"LT\",\"value\":0}"));
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"input.button\",\"button\":\"A\",\"pressed\":true}"));
    SgPad remote; sg_state_remote_pad_snapshot(&remote);
    CHECK(remote.buttons & SG_BTN_A);
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"launch\",\"titleId\":\"gta5\"}"));
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"game.action\",\"game\":\"gta\",\"action\":\"setWaypoint\",\"x\":0.25,\"y\":0.5,\"name\":\"Home\"}"));
    CHECK(sg_state_apply_command("{\"v\":1,\"type\":\"ghost.action\",\"action\":\"toggleStealth\"}"));
    CHECK(!sg_state_apply_command("{\"v\":1,\"type\":\"nonsense\"}"));
    CHECK(!sg_state_apply_command("not json"));

    char state[8192];
    int n = sg_state_build_json(state, sizeof(state));
    CHECK(n > 0);
    CHECK(strstr(state, "\"gamertag\"") != NULL);
    CHECK(strstr(state, "\"waypoint\":{\"x\":0.250,\"y\":0.500") != NULL);
    CHECK(strstr(state, "\"screen\":\"#8080ff\"") != NULL);
    CHECK(strstr(state, "\"stealth\":false") != NULL); /* toggled once above */

    if (failures) { printf("%d FAILURES\n", failures); return 1; }
    printf("all host tests passed\n");
    return 0;
}
