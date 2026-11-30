#include "sg_state.h"
#include "sg_json.h"
#include "sg_util.h"
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { const char *id, *name, *kind; } SgTitle;

static const SgTitle LIBRARY[] = {
    { "gta5", "Grand Theft Auto V", "game" },
    { "gta-online", "GTA Online (Refi)", "game" },
    { "minecraft", "Minecraft: Xbox 360 Edition", "game" },
    { "forza-horizon", "Forza Horizon", "game" },
    { "halo4", "Halo 4", "game" },
    { "skyrim", "The Elder Scrolls V: Skyrim", "game" },
    { "dashboard", "Dashboard", "system" },
    { "app-netflix", "Netflix", "app" },
    { "app-youtube", "YouTube", "app" },
    { "app-viu", "Viu", "app" },
    { "app-twitch", "Twitch", "app" },
    { "app-spotify", "Spotify", "app" },
    { "app-ie", "Internet Explorer", "app" },
    { "app-media", "Media Player", "app" },
    { "app-settings", "Settings", "system" },
};
#define LIBRARY_COUNT (sizeof(LIBRARY) / sizeof(LIBRARY[0]))

static const struct { const char *name; uint16_t bit; } BUTTON_MAP[] = {
    { "A", SG_BTN_A }, { "B", SG_BTN_B }, { "X", SG_BTN_X }, { "Y", SG_BTN_Y },
    { "LB", SG_BTN_LB }, { "RB", SG_BTN_RB }, { "LS", SG_BTN_LS }, { "RS", SG_BTN_RS },
    { "BACK", SG_BTN_BACK }, { "START", SG_BTN_START }, { "GUIDE", SG_BTN_GUIDE },
    { "DPAD_UP", SG_BTN_DPAD_UP }, { "DPAD_DOWN", SG_BTN_DPAD_DOWN },
    { "DPAD_LEFT", SG_BTN_DPAD_LEFT }, { "DPAD_RIGHT", SG_BTN_DPAD_RIGHT },
};
#define BUTTON_COUNT (sizeof(BUTTON_MAP) / sizeof(BUTTON_MAP[0]))

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static char g_ip[24] = "0.0.0.0";
static char g_pin[8] = "000000";
static char g_token[33] = "";
static SgProfile g_profile;
static SgPad g_local_pad, g_remote_pad;
static char g_title_id[32] = "dashboard";
static char g_title_name[64] = "SmartGlass Reborn";
static char g_title_kind[16] = "homebrew";
static int g_clients = 0;
static long g_rev = 1;
static long g_event_seq = 0;
static char g_last_event[128] = "";
/* GTA companion (live fields a title plugin could feed; v1 holds the
 * companion-side session state the phone sets and reads back). */
static char g_gta_mode[12] = "story";
static double g_gta_wx = -1, g_gta_wy = -1;
static char g_gta_waypoint_name[48] = "";
static int g_ghost_stealth = 1, g_ghost_spoof = 0;
static long g_aurora_scan_rev = 0;

static void bump_event(const char *text)
{
    snprintf(g_last_event, sizeof(g_last_event), "%s", text);
    g_event_seq++;
    g_rev++;
}

static void avatar_defaults(SgAvatar *a)
{
    snprintf(a->skin, sizeof(a->skin), "light");
    snprintf(a->hair, sizeof(a->hair), "short");
    snprintf(a->hair_color, sizeof(a->hair_color), "#2b2b30");
    snprintf(a->top, sizeof(a->top), "tee");
    snprintf(a->top_color, sizeof(a->top_color), "#7ac74f");
    snprintf(a->bottom, sizeof(a->bottom), "jeans");
    snprintf(a->bottom_color, sizeof(a->bottom_color), "#33507a");
    snprintf(a->shoes, sizeof(a->shoes), "sneakers");
    snprintf(a->accessory, sizeof(a->accessory), "none");
}

void sg_state_init(const char *console_ip, unsigned rng_seed)
{
    pthread_mutex_lock(&g_lock);
    snprintf(g_ip, sizeof(g_ip), "%s", console_ip ? console_ip : "0.0.0.0");
    srand(rng_seed ? rng_seed : 12345);
    snprintf(g_pin, sizeof(g_pin), "%06d", rand() % 1000000);
    snprintf(g_profile.gamertag, sizeof(g_profile.gamertag), "Player");
    g_profile.gamerscore = 0;
    snprintf(g_profile.presence, sizeof(g_profile.presence), "Online — SmartGlass Reborn");
    avatar_defaults(&g_profile.avatar);
    memset(&g_local_pad, 0, sizeof(g_local_pad));
    memset(&g_remote_pad, 0, sizeof(g_remote_pad));
    pthread_mutex_unlock(&g_lock);
}

void sg_state_set_profile(const char *gamertag, long gamerscore)
{
    pthread_mutex_lock(&g_lock);
    if (gamertag && *gamertag) snprintf(g_profile.gamertag, sizeof(g_profile.gamertag), "%s", gamertag);
    if (gamerscore >= 0) g_profile.gamerscore = gamerscore;
    pthread_mutex_unlock(&g_lock);
}

void sg_state_set_avatar_field(const char *key, const char *value)
{
    SgAvatar *a = &g_profile.avatar;
    struct { const char *key; char *field; size_t size; } fields[] = {
        { "skin", a->skin, sizeof(a->skin) }, { "hair", a->hair, sizeof(a->hair) },
        { "hairColor", a->hair_color, sizeof(a->hair_color) }, { "top", a->top, sizeof(a->top) },
        { "topColor", a->top_color, sizeof(a->top_color) }, { "bottom", a->bottom, sizeof(a->bottom) },
        { "bottomColor", a->bottom_color, sizeof(a->bottom_color) }, { "shoes", a->shoes, sizeof(a->shoes) },
        { "accessory", a->accessory, sizeof(a->accessory) },
    };
    pthread_mutex_lock(&g_lock);
    for (size_t i = 0; i < sizeof(fields) / sizeof(fields[0]); i++)
        if (strcmp(key, fields[i].key) == 0) snprintf(fields[i].field, fields[i].size, "%s", value);
    pthread_mutex_unlock(&g_lock);
}

void sg_state_set_local_pad(const SgPad *pad)
{
    pthread_mutex_lock(&g_lock);
    if (memcmp(&g_local_pad, pad, sizeof(*pad)) != 0) { g_local_pad = *pad; g_rev++; }
    pthread_mutex_unlock(&g_lock);
}

void sg_state_client_delta(int delta)
{
    pthread_mutex_lock(&g_lock);
    g_clients += delta;
    if (g_clients < 0) g_clients = 0;
    g_rev++;
    pthread_mutex_unlock(&g_lock);
}

int sg_state_clients(void) { pthread_mutex_lock(&g_lock); int c = g_clients; pthread_mutex_unlock(&g_lock); return c; }
long sg_state_rev(void) { pthread_mutex_lock(&g_lock); long r = g_rev; pthread_mutex_unlock(&g_lock); return r; }
const char *sg_state_pin(void) { return g_pin; }

int sg_state_pair(const char *pin, char token_out[33])
{
    pthread_mutex_lock(&g_lock);
    int ok = pin && sg_ct_equal(pin, g_pin);
    if (ok) {
        static const char hex[] = "0123456789abcdef";
        for (int i = 0; i < 32; i++) g_token[i] = hex[rand() % 16];
        g_token[32] = 0;
        memcpy(token_out, g_token, 33);
        char ev[96]; snprintf(ev, sizeof(ev), "Companion paired");
        bump_event(ev);
    }
    pthread_mutex_unlock(&g_lock);
    return ok;
}

int sg_state_token_ok(const char *token)
{
    if (!token || !*g_token) return 0;
    pthread_mutex_lock(&g_lock);
    int ok = sg_ct_equal(token, g_token);
    pthread_mutex_unlock(&g_lock);
    return ok;
}

/* Must match protocol.js colorForPad() exactly. Caller holds no lock. */
static void color_locked(char out[8])
{
    int dim = 255 - g_remote_pad.lt;
    int r = (int)(((g_remote_pad.lx + 32768) >> 8) * dim / 255);
    int g = (int)(((g_remote_pad.ry + 32768) >> 8) * dim / 255);
    int b = (int)(g_remote_pad.rt * dim / 255);
    snprintf(out, 8, "#%02x%02x%02x", r & 0xff, g & 0xff, b & 0xff);
}

void sg_state_screen_color(char out[8])
{
    pthread_mutex_lock(&g_lock); color_locked(out); pthread_mutex_unlock(&g_lock);
}

uint32_t sg_state_screen_argb(void)
{
    char hex[8]; sg_state_screen_color(hex);
    unsigned r = 0, g = 0, b = 0;
    sscanf(hex, "#%02x%02x%02x", &r, &g, &b);
    return 0xFF000000u | (r << 16) | (g << 8) | b;
}

static uint16_t button_bit(const char *name)
{
    for (size_t i = 0; i < BUTTON_COUNT; i++)
        if (strcmp(name, BUTTON_MAP[i].name) == 0) return BUTTON_MAP[i].bit;
    return 0;
}

int sg_state_apply_command(const char *json)
{
    char type[32];
    if (!sg_json_string(json, "type", type, sizeof(type))) return 0;
    pthread_mutex_lock(&g_lock);
    int handled = 1;
    if (strcmp(type, "input.button") == 0) {
        char name[16]; int pressed = 0;
        if (sg_json_string(json, "button", name, sizeof(name)) && sg_json_bool(json, "pressed", &pressed)) {
            uint16_t bit = button_bit(name);
            if (!bit) handled = 0;
            else {
                g_remote_pad.connected = 1;
                if (pressed) g_remote_pad.buttons |= bit; else g_remote_pad.buttons &= (uint16_t)~bit;
                g_rev++;
            }
        } else handled = 0;
    } else if (strcmp(type, "input.axis") == 0) {
        char axis[8]; long value = 0;
        if (sg_json_string(json, "axis", axis, sizeof(axis)) && sg_json_long(json, "value", &value)) {
            g_remote_pad.connected = 1;
            if (strcmp(axis, "LX") == 0) g_remote_pad.lx = (int16_t)value;
            else if (strcmp(axis, "LY") == 0) g_remote_pad.ly = (int16_t)value;
            else if (strcmp(axis, "RX") == 0) g_remote_pad.rx = (int16_t)value;
            else if (strcmp(axis, "RY") == 0) g_remote_pad.ry = (int16_t)value;
            else if (strcmp(axis, "LT") == 0) g_remote_pad.lt = (uint8_t)value;
            else if (strcmp(axis, "RT") == 0) g_remote_pad.rt = (uint8_t)value;
            else handled = 0;
            if (handled) g_rev++;
        } else handled = 0;
    } else if (strcmp(type, "launch") == 0) {
        char id[32];
        if (sg_json_string(json, "titleId", id, sizeof(id))) {
            const SgTitle *found = NULL;
            for (size_t i = 0; i < LIBRARY_COUNT; i++) if (strcmp(id, LIBRARY[i].id) == 0) found = &LIBRARY[i];
            if (found) {
                snprintf(g_title_id, sizeof(g_title_id), "%s", found->id);
                snprintf(g_title_name, sizeof(g_title_name), "%s", found->name);
                snprintf(g_title_kind, sizeof(g_title_kind), "%s", found->kind);
                snprintf(g_profile.presence, sizeof(g_profile.presence), "Playing %s", found->name);
                char ev[96]; snprintf(ev, sizeof(ev), "Launch requested: %s", found->name); bump_event(ev);
            } else handled = 0;
        } else handled = 0;
    } else if (strcmp(type, "media") == 0) {
        char action[16];
        if (sg_json_string(json, "action", action, sizeof(action))) { char ev[64]; snprintf(ev, sizeof(ev), "Media: %s", action); bump_event(ev); }
        else handled = 0;
    } else if (strcmp(type, "text") == 0) {
        char text[257];
        if (sg_json_string(json, "text", text, sizeof(text))) { char ev[128]; snprintf(ev, sizeof(ev), "Text received (%zu chars)", strlen(text)); bump_event(ev); }
        else handled = 0;
    } else if (strcmp(type, "power") == 0) {
        char action[16];
        if (sg_json_string(json, "action", action, sizeof(action))) { char ev[64]; snprintf(ev, sizeof(ev), "Power: %s (at-console confirm in v1)", action); bump_event(ev); }
        else handled = 0;
    } else if (strcmp(type, "game.action") == 0) {
        char game[24], action[32];
        if (sg_json_string(json, "game", game, sizeof(game)) && sg_json_string(json, "action", action, sizeof(action))) {
            if (strcmp(game, "gta") == 0 && strcmp(action, "setWaypoint") == 0) {
                sg_json_double(json, "x", &g_gta_wx); sg_json_double(json, "y", &g_gta_wy);
                sg_json_string(json, "name", g_gta_waypoint_name, sizeof(g_gta_waypoint_name));
            }
            if (strcmp(game, "gta") == 0 && strcmp(action, "joinOnline") == 0) snprintf(g_gta_mode, sizeof(g_gta_mode), "online");
            if (strcmp(game, "gta") == 0 && strcmp(action, "leaveOnline") == 0) snprintf(g_gta_mode, sizeof(g_gta_mode), "story");
            char ev[96]; snprintf(ev, sizeof(ev), "Game companion %s: %s", game, action); bump_event(ev);
        } else handled = 0;
    } else if (strcmp(type, "aurora.action") == 0) {
        char action[32];
        if (sg_json_string(json, "action", action, sizeof(action))) {
            if (strcmp(action, "scan") == 0) g_aurora_scan_rev++;
            char ev[80]; snprintf(ev, sizeof(ev), "Aurora: %s", action); bump_event(ev);
        } else handled = 0;
    } else if (strcmp(type, "ghost.action") == 0) {
        char action[32];
        if (sg_json_string(json, "action", action, sizeof(action))) {
            if (strcmp(action, "toggleStealth") == 0) g_ghost_stealth = !g_ghost_stealth;
            if (strcmp(action, "toggleSpoofGold") == 0) g_ghost_spoof = !g_ghost_spoof;
            char ev[80]; snprintf(ev, sizeof(ev), "XBLGhost: %s", action); bump_event(ev);
        } else handled = 0;
    } else if (strcmp(type, "ping") == 0) {
        /* heartbeat: no state change */
    } else handled = 0;
    pthread_mutex_unlock(&g_lock);
    return handled;
}

long sg_state_event_seq(void) { pthread_mutex_lock(&g_lock); long s = g_event_seq; pthread_mutex_unlock(&g_lock); return s; }
void sg_state_last_event(char *out, size_t out_size) { pthread_mutex_lock(&g_lock); snprintf(out, out_size, "%s", g_last_event); pthread_mutex_unlock(&g_lock); }
void sg_state_local_pad_snapshot(SgPad *out) { pthread_mutex_lock(&g_lock); *out = g_local_pad; pthread_mutex_unlock(&g_lock); }
void sg_state_remote_pad_snapshot(SgPad *out) { pthread_mutex_lock(&g_lock); *out = g_remote_pad; pthread_mutex_unlock(&g_lock); }

static int pad_json(char *out, size_t size, const SgPad *pad)
{
    char names[256] = "";
    for (size_t i = 0; i < BUTTON_COUNT; i++) {
        if (pad->buttons & BUTTON_MAP[i].bit) {
            if (*names) strncat(names, ",", sizeof(names) - strlen(names) - 1);
            char q[24]; snprintf(q, sizeof(q), "\"%s\"", BUTTON_MAP[i].name);
            strncat(names, q, sizeof(names) - strlen(names) - 1);
        }
    }
    return snprintf(out, size,
        "{\"connected\":%s,\"buttons\":[%s],\"lx\":%d,\"ly\":%d,\"rx\":%d,\"ry\":%d,\"lt\":%u,\"rt\":%u}",
        pad->connected ? "true" : "false", names, pad->lx, pad->ly, pad->rx, pad->ry, pad->lt, pad->rt);
}

int sg_state_build_json(char *out, size_t out_size)
{
    pthread_mutex_lock(&g_lock);
    char color[8]; color_locked(color);
    char local[512], remote[512];
    pad_json(local, sizeof(local), &g_local_pad);
    pad_json(remote, sizeof(remote), &g_remote_pad);
    char tag[64], presence[160];
    sg_json_escape(g_profile.gamertag, tag, sizeof(tag));
    sg_json_escape(g_profile.presence, presence, sizeof(presence));
    char library[1024]; size_t lo = 0;
    lo += (size_t)snprintf(library + lo, sizeof(library) - lo, "[");
    for (size_t i = 0; i < LIBRARY_COUNT && lo < sizeof(library) - 80; i++)
        lo += (size_t)snprintf(library + lo, sizeof(library) - lo, "%s{\"id\":\"%s\",\"name\":\"%s\",\"kind\":\"%s\"}",
                               i ? "," : "", LIBRARY[i].id, LIBRARY[i].name, LIBRARY[i].kind);
    snprintf(library + lo, sizeof(library) - lo, "]");
    char waypoint[128];
    if (g_gta_wx >= 0) {
        char wname[64]; sg_json_escape(g_gta_waypoint_name, wname, sizeof(wname));
        snprintf(waypoint, sizeof(waypoint), "{\"x\":%.3f,\"y\":%.3f,\"name\":\"%s\"}", g_gta_wx, g_gta_wy, wname);
    } else snprintf(waypoint, sizeof(waypoint), "null");
    int n = snprintf(out, out_size,
        "{\"console\":{\"name\":\"Living Room 360\",\"model\":\"Xbox 360 (JTAG/RGH)\",\"ip\":\"%s\",\"dash\":\"17559\"},"
        "\"power\":\"on\",\"title\":{\"id\":\"%s\",\"name\":\"%s\",\"kind\":\"%s\"},\"screen\":\"%s\","
        "\"profile\":{\"gamertag\":\"%s\",\"gamerscore\":%ld,\"presence\":\"%s\",\"avatar\":{"
        "\"skin\":\"%s\",\"hair\":\"%s\",\"hairColor\":\"%s\",\"top\":\"%s\",\"topColor\":\"%s\","
        "\"bottom\":\"%s\",\"bottomColor\":\"%s\",\"shoes\":\"%s\",\"accessory\":\"%s\"}},"
        "\"localPad\":%s,\"remotePad\":%s,\"clients\":%d,\"library\":%s,"
        "\"gameCompanion\":{\"gta\":{\"mode\":\"%s\",\"character\":\"Franklin\",\"cash\":45210,\"bank\":1289000,"
        "\"wanted\":0,\"player\":{\"x\":0.52,\"y\":0.60},\"waypoint\":%s,\"radio\":\"Radio Mirror Park\",\"session\":%s}},"
        "\"aurora\":{\"installed\":true,\"version\":\"1.3.0\",\"theme\":\"Default\",\"games\":["
        "{\"id\":\"gta5\",\"name\":\"Grand Theft Auto V\",\"trainers\":2},"
        "{\"id\":\"minecraft\",\"name\":\"Minecraft: Xbox 360 Edition\",\"trainers\":0},"
        "{\"id\":\"halo4\",\"name\":\"Halo 4\",\"trainers\":1}],\"updates\":0,\"lastScan\":\"scan %ld\"},"
        "\"ghost\":{\"loaded\":true,\"stealth\":%s,\"server\":\"Refi (GTA Online revival)\","
        "\"kvStatus\":\"Reported by console plugin\",\"spoofGold\":%s,\"lastConnect\":\"this session\"},"
        "\"rev\":%ld}",
        g_ip, g_title_id, g_title_name, g_title_kind, color,
        tag, g_profile.gamerscore, presence,
        g_profile.avatar.skin, g_profile.avatar.hair, g_profile.avatar.hair_color,
        g_profile.avatar.top, g_profile.avatar.top_color, g_profile.avatar.bottom,
        g_profile.avatar.bottom_color, g_profile.avatar.shoes, g_profile.avatar.accessory,
        local, remote, g_clients, library,
        g_gta_mode,
        waypoint,
        strcmp(g_gta_mode, "online") == 0 ? "{\"server\":\"Refi\",\"players\":9,\"rank\":5}" : "null",
        g_aurora_scan_rev, g_ghost_stealth ? "true" : "false", g_ghost_spoof ? "true" : "false",
        g_rev);
    pthread_mutex_unlock(&g_lock);
    if (n < 0 || (size_t)n >= out_size) return -1;
    return n;
}
