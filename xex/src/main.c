/* SmartGlass Reborn — Xbox 360 module.
 * Boots the HTTP/WebSocket companion server and draws the console-side
 * dashboard: name, IP, pairing PIN, connected companions, the signed-in
 * profile, and a background colour driven live by companion input
 * (the same colour the web app mirrors). Back on the physical pad exits. */
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "sg_http.h"
#include "sg_state.h"

#include "xsdk/gpu.h"
#include "xsdk/kernel.h"
#include "xsdk/log.h"
#include "xsdk/net.h"
#include "xsdk/present.h"
#include "xsdk/splash.h"
#include "xsdk/text.h"
#include "xsdk/thread.h"
#include "xsdk/xam.h"

#include <arpa/inet.h>

enum {
    PORT = 3600,
    SPLASH_MS = 1500,
    BEGIN_TIMEOUT_MS = 5000,
    RUMBLE_SPEED = 0x8000,
};

static void *server_thread(void *unused)
{
    (void)unused;
    sg_http_run(PORT);
    return NULL;
}

/* Optional sgr.cfg beside the XEX: key=value lines.
 *   avatar.skin=light  avatar.hair=bob  avatar.hairColor=#23202a
 *   avatar.topColor=#7ac74f  avatar.bottomColor=#33507a  avatar.accessory=cap
 *   gamerscore=12480
 * This is how the mirrored avatar's descriptor is personalised until a
 * title-side avatar asset API exists; the gamertag itself comes from XAM. */
static void load_config(void)
{
    const char *paths[] = { "sgr.cfg", "game:\\sgr.cfg", "Hdd1:\\sgr.cfg" };
    FILE *f = NULL;
    for (size_t i = 0; i < sizeof(paths) / sizeof(paths[0]) && !f; i++) f = fopen(paths[i], "r");
    if (!f) { xsdk_log_write("sgr: no sgr.cfg found (defaults in use)"); return; }
    char line[256];
    while (fgets(line, sizeof(line), f)) {
        char *eq = strchr(line, '=');
        if (!eq) continue;
        *eq = 0;
        char *key = line, *value = eq + 1;
        value[strcspn(value, "\r\n")] = 0;
        if (strncmp(key, "avatar.", 7) == 0) sg_state_set_avatar_field(key + 7, value);
        else if (strcmp(key, "gamerscore") == 0) sg_state_set_profile(NULL, atol(value));
        else if (strcmp(key, "gamertag") == 0) sg_state_set_profile(value, -1);
    }
    fclose(f);
    xsdk_log_write("sgr: sgr.cfg loaded");
}

static void set_rumble(bool on)
{
    const INPUT_VIBRATION vibration = { on ? RUMBLE_SPEED : 0, on ? RUMBLE_SPEED : 0 };
    XamInputSetState(0, 0, &vibration);
}

int main(void)
{
    xsdk_log_write("sgr: SmartGlass Reborn starting");
    xsdk_splash_show(SPLASH_MS);

    /* Network + address (starting a socket stack is implicit in xsdk_net_address). */
    struct in_addr addr = { 0 };
    char ip[24] = "0.0.0.0";
    int net_result = xsdk_net_address(&addr);
    if (net_result == 0 && !inet_ntop(AF_INET, &addr, ip, sizeof(ip))) snprintf(ip, sizeof(ip), "0.0.0.0");
    else xsdk_log_write("sgr: xsdk_net_address returned %d (server will still bind)", net_result);

    sg_state_init(ip, (unsigned)(time(NULL) ^ (uintptr_t)&addr));

    /* Signed-in profile for the avatar mirror: the real gamertag from XAM. */
    uint32_t user_index = 0;
    char gamertag[XSDK_XAM_GAMERTAG_BYTES] = "";
    uint32_t user_result = xsdk_xam_signed_in_user(&user_index, gamertag);
    if (user_result == ERROR_SUCCESS && gamertag[0]) {
        sg_state_set_profile(gamertag, 0);
        xsdk_log_write("sgr: signed in as %s", gamertag);
    } else {
        xsdk_log_write("sgr: no signed-in user (0x%08X); avatar mirror uses defaults", (unsigned)user_result);
    }
    load_config();

    pthread_t server;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 128 * 1024);
    if (pthread_create(&server, &attr, server_thread, NULL) != 0)
        xsdk_log_write("sgr: failed to start server thread");
    pthread_attr_destroy(&attr);

    xsdk_log_write("sgr: pair at http://%s:%d with PIN %s", ip, PORT, sg_state_pin());

    NTSTATUS status = xsdk_gpu_open();
    if (!NT_SUCCESS(status)) { xsdk_log_write("sgr: xsdk_gpu_open failed: 0x%08X", (unsigned)status); return 1; }
    uint32_t width = 0, height = 0;
    status = xsdk_present_open(XSDK_DISPLAY_720P, 2, 1, &width, &height);
    if (!NT_SUCCESS(status)) { xsdk_log_write("sgr: xsdk_present_open failed: 0x%08X", (unsigned)status); return 1; }
    bool text_ok = NT_SUCCESS(xsdk_text_open());
    if (!text_ok) xsdk_log_write("sgr: text renderer unavailable; dashboard text skipped");

    bool rumbling = false;
    for (;;) {
        INPUT_STATE input = { 0 };
        uint32_t result = XamInputGetState(0, 0, &input);
        SgPad local = { 0 };
        if (result == ERROR_SUCCESS) {
            local.connected = 1;
            local.buttons = input.gamepad.buttons;
            local.lx = input.gamepad.thumb_lx; local.ly = input.gamepad.thumb_ly;
            local.rx = input.gamepad.thumb_rx; local.ry = input.gamepad.thumb_ry;
            local.lt = input.gamepad.left_trigger; local.rt = input.gamepad.right_trigger;
            if (input.gamepad.buttons & INPUT_GAMEPAD_BACK) break;
        }
        sg_state_set_local_pad(&local);

        /* Companion A rumbles the physical pad — tiny, unmistakable proof of sync. */
        SgPad remote;
        sg_state_remote_pad_snapshot(&remote);
        bool want_rumble = remote.connected && (remote.buttons & SG_BTN_A) != 0;
        if (want_rumble != rumbling) { set_rumble(want_rumble); rumbling = want_rumble; }

        uint32_t address;
        status = xsdk_present_begin(&address, BEGIN_TIMEOUT_MS);
        if (!NT_SUCCESS(status)) { xsdk_log_write("sgr: present_begin failed: 0x%08X", (unsigned)status); break; }
        xsdk_gpu_resolve(address, width, height, sg_state_screen_argb());
        if (text_ok) {
            char line1[96], line2[96], line3[96], event[128], line4[160];
            snprintf(line1, sizeof(line1), "SmartGlass Reborn");
            snprintf(line2, sizeof(line2), "http://%s:%d   PIN %s", ip, PORT, sg_state_pin());
            snprintf(line3, sizeof(line3), "Companions connected: %d", sg_state_clients());
            sg_state_last_event(event, sizeof(event));
            snprintf(line4, sizeof(line4), "%s%s", event[0] ? "Last event: " : "Waiting for a companion...", event);
            xsdk_text_draw(48, 48, 2, 0xFFFFFFFF, line1);
            xsdk_text_draw(48, 96, 2, 0xFFBFE3FF, line2);
            xsdk_text_draw(48, 144, 2, 0xFFFFFFFF, line3);
            xsdk_text_draw(48, 192, 1, 0xFFD8D8D8, line4);
            xsdk_text_draw(48, (int32_t)height - 64, 1, 0xFF9DB3A2, "Companion sticks/triggers paint this screen. Back exits.");
        }
        xsdk_present_end();
    }
    if (rumbling) set_rumble(false);
    if (text_ok) xsdk_text_close();
    xsdk_present_close();
    xsdk_log_write("sgr: exiting");
    return 0;
}
