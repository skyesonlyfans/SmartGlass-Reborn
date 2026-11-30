#include "sg_ws.h"
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static int read_full(int fd, void *buf, size_t len)
{
    char *p = (char *)buf;
    while (len) {
        ssize_t n = recv(fd, p, len, 0);
        if (n <= 0) return 0;
        p += n; len -= (size_t)n;
    }
    return 1;
}

static int write_full(int fd, const void *buf, size_t len)
{
    const char *p = (const char *)buf;
    while (len) {
        ssize_t n = send(fd, p, len, 0);
        if (n <= 0) return 0;
        p += n; len -= (size_t)n;
    }
    return 1;
}

static int send_frame(int fd, int opcode, const char *payload, size_t len)
{
    unsigned char hdr[10];
    size_t h = 0;
    hdr[h++] = (unsigned char)(0x80 | opcode);
    if (len < 126) hdr[h++] = (unsigned char)len;
    else if (len <= 0xFFFF) { hdr[h++] = 126; hdr[h++] = (unsigned char)(len >> 8); hdr[h++] = (unsigned char)len; }
    else {
        hdr[h++] = 127;
        for (int i = 7; i >= 0; i--) hdr[h++] = (unsigned char)(len >> (8 * i));
    }
    if (!write_full(fd, hdr, h)) return 0;
    if (len && !write_full(fd, payload, len)) return 0;
    return 1;
}

int sg_ws_send_text(int fd, const char *text, size_t len) { return send_frame(fd, 1, text, len); }
int sg_ws_send_pong(int fd, const char *payload, size_t len) { return send_frame(fd, 10, payload, len); }

long sg_ws_recv(int fd, char *buf, size_t buf_size)
{
    size_t out_len = 0;
    for (;;) {
        unsigned char hdr[2];
        if (!read_full(fd, hdr, 2)) return -1;
        int fin = (hdr[0] & 0x80) != 0;
        int opcode = hdr[0] & 0x0F;
        int masked = (hdr[1] & 0x80) != 0;
        uint64_t len = hdr[1] & 0x7F;
        if (len == 126) { unsigned char e[2]; if (!read_full(fd, e, 2)) return -1; len = ((uint64_t)e[0] << 8) | e[1]; }
        else if (len == 127) {
            unsigned char e[8]; if (!read_full(fd, e, 8)) return -1;
            len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | e[i];
        }
        unsigned char mask[4] = { 0, 0, 0, 0 };
        if (masked && !read_full(fd, mask, 4)) return -1;
        if (opcode == 8) return 0;                       /* close */
        if (len > 65536) return -1;                      /* protocol cap */
        char payload[65536];
        if (len && !read_full(fd, payload, (size_t)len)) return -1;
        if (masked) for (uint64_t i = 0; i < len; i++) payload[i] = (char)(payload[i] ^ mask[i % 4]);
        if (opcode == 9) { sg_ws_send_pong(fd, payload, (size_t)len); continue; }
        if (opcode == 10) continue;                      /* pong: ignore */
        if (opcode == 1 || opcode == 2 || opcode == 0) {
            size_t room = buf_size - 1 - out_len;
            size_t take = (size_t)len < room ? (size_t)len : room;
            memcpy(buf + out_len, payload, take);
            out_len += take;
            if (fin) { buf[out_len] = 0; return (long)out_len; }
            continue;
        }
        return -1;
    }
}
