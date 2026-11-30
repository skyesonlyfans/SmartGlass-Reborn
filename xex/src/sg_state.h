/* SmartGlass Reborn — shared console state.
 * Single source of truth on the console, behind a mutex. The state JSON
 * built here is exactly what web/js/protocol.js + app.js consume, and
 * sg_state_screen_color() mirrors protocol.js colorForPad() bit-for-bit. */
#ifndef SG_STATE_H
#define SG_STATE_H
#include <stddef.h>
#include <stdint.h>

/* Button bits — identical values to XInput's INPUT_GAMEPAD_* so the local
 * pad state from XamInputGetState drops straight in. */
enum {
    SG_BTN_DPAD_UP = 0x0001, SG_BTN_DPAD_DOWN = 0x0002,
    SG_BTN_DPAD_LEFT = 0x0004, SG_BTN_DPAD_RIGHT = 0x0008,
    SG_BTN_START = 0x0010, SG_BTN_BACK = 0x0020,
    SG_BTN_LS = 0x0040, SG_BTN_RS = 0x0080,
    SG_BTN_LB = 0x0100, SG_BTN_RB = 0x0200,
    SG_BTN_GUIDE = 0x0400,
    SG_BTN_A = 0x1000, SG_BTN_B = 0x2000, SG_BTN_X = 0x4000, SG_BTN_Y = 0x8000
};

typedef struct {
    int connected;
    uint16_t buttons;
    int16_t lx, ly, rx, ry;
    uint8_t lt, rt;
} SgPad;

typedef struct {
    char skin[16], hair[16], hair_color[24], top[16], top_color[24];
    char bottom[16], bottom_color[24], shoes[16], accessory[16];
} SgAvatar;

typedef struct {
    char gamertag[32];
    long gamerscore;
    char presence[96];
    SgAvatar avatar;
} SgProfile;

void sg_state_init(const char *console_ip, unsigned rng_seed);
void sg_state_set_profile(const char *gamertag, long gamerscore);
void sg_state_set_avatar_field(const char *key, const char *value);
void sg_state_set_local_pad(const SgPad *pad);
void sg_state_client_delta(int delta);
int  sg_state_clients(void);
long sg_state_rev(void);
const char *sg_state_pin(void);
/* Exchange a PIN for the session token. Returns 1 on success. */
int  sg_state_pair(const char *pin, char token_out[33]);
int  sg_state_token_ok(const char *token);
void sg_state_screen_color(char out[8]); /* "#rrggbb" from the remote pad */
uint32_t sg_state_screen_argb(void);
/* Apply one v1 command message (JSON text). Returns 1 if recognised. */
int  sg_state_apply_command(const char *json);
/* Latest event text + its sequence number (for WS event push). */
long sg_state_event_seq(void);
void sg_state_last_event(char *out, size_t out_size);
void sg_state_local_pad_snapshot(SgPad *out);
void sg_state_remote_pad_snapshot(SgPad *out);
/* Build the full state JSON into out. Returns length, or -1 if too small. */
int  sg_state_build_json(char *out, size_t out_size);

#endif
